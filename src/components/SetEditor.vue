<script setup lang="ts">
import { computed } from 'vue'
import type { StrengthSet } from '@/types/models'

const props = withDefaults(
  defineProps<{
    modelValue: StrengthSet[]
    defaultReps?: [number, number]
  }>(),
  {
    defaultReps: () => [8, 12] as [number, number],
  }
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: StrengthSet[]): void
}>()

const totalVolume = computed(() =>
  Math.round(
    props.modelValue.reduce(
      (sum, s) => sum + Math.max(0, Number(s.weightKg) || 0) * Math.max(0, Number(s.reps) || 0),
      0
    )
  )
)

const totalReps = computed(() =>
  props.modelValue.reduce((sum, s) => sum + Math.max(0, Number(s.reps) || 0), 0)
)

function updateSet(index: number, patch: Partial<StrengthSet>) {
  const next = props.modelValue.map((item, idx) =>
    idx === index ? { ...item, ...patch } : item
  )
  emit('update:modelValue', next)
}

function onWeightInput(index: number, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const val = raw === '' ? 0 : Math.max(0, Number(raw))
  updateSet(index, { weightKg: Number.isFinite(val) ? val : 0 })
}

function onRepsInput(index: number, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const val = raw === '' ? 0 : Math.max(0, Math.round(Number(raw)))
  updateSet(index, { reps: Number.isFinite(val) ? val : 0 })
}

function addSet() {
  const last = props.modelValue[props.modelValue.length - 1]
  const fallbackReps = props.defaultReps?.[0] ?? 10
  const nextSet: StrengthSet = last
    ? { weightKg: last.weightKg, reps: last.reps }
    : { weightKg: 20, reps: fallbackReps }
  emit('update:modelValue', [...props.modelValue, nextSet])
}

function removeSet(index: number) {
  if (props.modelValue.length <= 1) return
  emit(
    'update:modelValue',
    props.modelValue.filter((_, idx) => idx !== index)
  )
}
</script>

<template>
  <div class="set-editor">
    <div class="set-editor__header">
      <span class="col-idx">组别</span>
      <span class="col-weight">重量 (kg)</span>
      <span class="col-reps">次数 (次)</span>
      <span class="col-act"></span>
    </div>

    <div class="set-editor__list">
      <div v-for="(item, idx) in modelValue" :key="idx" class="set-row">
        <div class="col-idx">
          <span class="set-badge">{{ idx + 1 }}</span>
        </div>

        <div class="col-weight">
          <input
            type="number"
            inputmode="decimal"
            step="0.5"
            min="0"
            class="set-input"
            :value="item.weightKg"
            :aria-label="`第 ${idx + 1} 组重量`"
            @input="onWeightInput(idx, $event)"
          />
        </div>

        <div class="col-reps">
          <input
            type="number"
            inputmode="numeric"
            step="1"
            min="0"
            class="set-input"
            :value="item.reps"
            :aria-label="`第 ${idx + 1} 组次数`"
            @input="onRepsInput(idx, $event)"
          />
        </div>

        <div class="col-act">
          <button
            type="button"
            class="remove-btn"
            :disabled="modelValue.length <= 1"
            aria-label="删除该组"
            @click="removeSet(idx)"
          >
            ×
          </button>
        </div>
      </div>
    </div>

    <div class="set-editor__footer">
      <van-button size="small" plain type="primary" round icon="plus" @click="addSet">
        加一组
      </van-button>
      <div class="set-editor__summary">
        共 <strong>{{ modelValue.length }}</strong> 组 · {{ totalReps }} 次
        <template v-if="totalVolume > 0"> · 容量 {{ totalVolume }} kg</template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.set-editor {
  background: #f8fafc;
  border-radius: 12px;
  padding: 10px 10px 12px;
  border: 1px solid #e2e8f0;
}

.set-editor__header {
  display: grid;
  grid-template-columns: 42px 1fr 1fr 32px;
  gap: 8px;
  font-size: 12px;
  color: #64748b;
  font-weight: 600;
  padding: 0 2px 6px;
  text-align: center;
}

.set-editor__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.set-row {
  display: grid;
  grid-template-columns: 42px 1fr 1fr 32px;
  gap: 8px;
  align-items: center;
}

.col-idx {
  display: flex;
  justify-content: center;
}

.set-badge {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #334155;
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}

.set-input {
  width: 100%;
  height: 36px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  background: #ffffff;
  color: #0f172a;
  font-size: 15px;
  font-weight: 600;
  text-align: center;
  font-variant-numeric: tabular-nums;
  outline: none;
  transition: border-color 0.15s ease;
}

.set-input:focus {
  border-color: var(--kf-primary, #10b981);
}

.col-act {
  display: flex;
  justify-content: center;
}

.remove-btn {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: none;
  background: #fee2e2;
  color: #dc2626;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.remove-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.set-editor__footer {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #cbd5e1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.set-editor__summary {
  font-size: 12px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.set-editor__summary strong {
  color: #0f172a;
}
</style>
