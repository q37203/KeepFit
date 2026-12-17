<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Exercise, ExerciseKind, Intensity, MuscleGroup, StrengthSet } from '@/types/models'
import { calcExerciseKcal, estimateStrengthDurationMin } from '@/core/met'
import { getEquipmentName, getMuscleName, INTENSITY_LABELS } from '@/core/muscles'
import { useAppStore } from '@/stores/app'
import SetEditor from './SetEditor.vue'
import ExerciseTutorialSheet from './ExerciseTutorialSheet.vue'

export interface ExercisePickResult {
  exerciseId: string
  exerciseName: string
  kind: ExerciseKind
  durationMin: number
  intensity: Intensity
  sets?: StrengthSet[]
  primaryMuscles: MuscleGroup[]
  secondaryMuscles: MuscleGroup[]
  kcalGross: number
  kcalNet: number
  note?: string
}

const props = defineProps<{
  show: boolean
  exercises: Exercise[]
  weightKg: number
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'confirm', payload: ExercisePickResult): void
}>()

const store = useAppStore()

const KIND_TABS: ReadonlyArray<{ id: 'all' | ExerciseKind; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'strength', label: '力量' },
  { id: 'cardio', label: '有氧' },
  { id: 'sport', label: '球类' },
]

const KIND_LABELS: Record<ExerciseKind, string> = {
  strength: '力量',
  cardio: '有氧',
  sport: '球类',
}

const INTENSITY_OPTIONS: ReadonlyArray<Intensity> = ['low', 'mid', 'high']
const CARDIO_DURATION_PRESETS = [15, 20, 30, 45, 60]

const query = ref('')
const selectedKind = ref<'all' | ExerciseKind>('all')
const activeExercise = ref<Exercise | null>(null)

// 编辑态字段
const sets = ref<StrengthSet[]>([])
const loadedLastSets = ref(false)
const customStrengthMin = ref<string>('')
const cardioDurationMin = ref<number | string>(30)
const intensity = ref<Intensity>('mid')
const note = ref('')

// 教程弹窗状态
const showTutorial = ref(false)
const tutorialExercise = ref<Exercise | null>(null)

function openTutorial(ex: Exercise) {
  tutorialExercise.value = ex
  showTutorial.value = true
}

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      activeExercise.value = null
      query.value = ''
      selectedKind.value = 'all'
    }
  }
)

const filteredExercises = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.exercises.filter((ex) => {
    if (selectedKind.value !== 'all' && ex.kind !== selectedKind.value) return false
    if (!q) return true
    if (ex.name.toLowerCase().includes(q)) return true
    if (ex.primary.some((m) => getMuscleName(m).toLowerCase().includes(q))) return true
    if (ex.equipment.some((eq) => getEquipmentName(eq).toLowerCase().includes(q))) return true
    return false
  })
})

const estimatedStrengthMin = computed(() => estimateStrengthDurationMin(sets.value.length))

const effectiveDurationMin = computed(() => {
  if (!activeExercise.value) return 0
  if (activeExercise.value.kind === 'strength') {
    const rawMin = String(customStrengthMin.value ?? '').trim()
    const manual = Number(rawMin)
    if (rawMin !== '' && Number.isFinite(manual) && manual > 0) {
      return Math.round(manual)
    }
    return estimatedStrengthMin.value
  }
  return Math.max(1, Math.round(Number(cardioDurationMin.value) || 0))
})

const currentMet = computed(() => {
  if (!activeExercise.value) return 0
  return activeExercise.value.met?.[intensity.value] ?? activeExercise.value.met?.mid ?? 4
})

const caloriePreview = computed(() =>
  calcExerciseKcal(currentMet.value, props.weightKg || 65, effectiveDurationMin.value)
)

async function selectExercise(ex: Exercise) {
  activeExercise.value = ex
  intensity.value = 'mid'
  note.value = ''
  customStrengthMin.value = ''
  cardioDurationMin.value = 30
  loadedLastSets.value = false

  if (ex.kind === 'strength') {
    const lastSets = await store.getLastSetsForExercise(ex.id)
    if (lastSets.length > 0) {
      sets.value = lastSets
      loadedLastSets.value = true
    } else {
      const defaultRep = ex.defaultReps?.[0] ?? 10
      const isBodyweightOnly =
        ex.equipment.length > 0 && ex.equipment.every((eq) => eq === 'bodyweight' || eq === 'band')
      const defaultWeight = isBodyweightOnly ? 0 : 20
      sets.value = [
        { weightKg: defaultWeight, reps: defaultRep },
        { weightKg: defaultWeight, reps: defaultRep },
        { weightKg: defaultWeight, reps: defaultRep },
      ]
    }
  } else {
    sets.value = []
  }
}

function close() {
  emit('update:show', false)
}

function confirmPick() {
  const ex = activeExercise.value
  if (!ex || effectiveDurationMin.value <= 0) return

  emit('confirm', {
    exerciseId: ex.id,
    exerciseName: ex.name,
    kind: ex.kind,
    durationMin: effectiveDurationMin.value,
    intensity: intensity.value,
    sets: ex.kind === 'strength' ? sets.value.map((s) => ({ ...s })) : undefined,
    primaryMuscles: [...ex.primary],
    secondaryMuscles: [...ex.secondary],
    kcalGross: caloriePreview.value.kcalGross,
    kcalNet: caloriePreview.value.kcalNet,
    note: note.value.trim() || undefined,
  })
  close()
}
</script>

<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    :style="{ height: '86vh', maxWidth: '480px', left: '50%', transform: 'translateX(-50%)' }"
    @update:show="emit('update:show', $event)"
  >
    <div class="ex-picker">
      <!-- 顶部栏 -->
      <div class="ex-picker__header">
        <button
          v-if="activeExercise"
          type="button"
          class="header-action"
          @click="activeExercise = null"
        >
          ← 返回
        </button>
        <div v-else class="header-spacer"></div>

        <div class="ex-picker__title">
          {{ activeExercise ? activeExercise.name : '选择运动 / 动作' }}
        </div>

        <button type="button" class="header-action" @click="close">关闭</button>
      </div>

      <!-- 一级：动作列表 -->
      <template v-if="!activeExercise">
        <div class="ex-picker__filters">
          <van-search
            v-model="query"
            shape="round"
            placeholder="搜动作名、部位（如 胸/背）或器械"
            clearable
          />
          <div class="kind-tabs">
            <button
              v-for="tab in KIND_TABS"
              :key="tab.id"
              type="button"
              class="kind-pill"
              :class="{ 'is-active': selectedKind === tab.id }"
              @click="selectedKind = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>
        </div>

        <div class="ex-picker__list">
          <div
            v-for="ex in filteredExercises"
            :key="ex.id"
            class="ex-item"
            @click="selectExercise(ex)"
          >
            <div class="ex-item__main">
              <div class="ex-item__name-row">
                <span class="ex-item__name">{{ ex.name }}</span>
                <span class="kind-tag" :class="`is-${ex.kind}`">{{ KIND_LABELS[ex.kind] }}</span>
              </div>
              <div class="ex-item__meta">
                <span v-if="ex.primary.length > 0" class="meta-muscles">
                  主练：{{ ex.primary.map(getMuscleName).join('、') }}
                </span>
                <span v-if="ex.equipment.length > 0" class="meta-eq">
                  {{ ex.equipment.map(getEquipmentName).join(' / ') }}
                </span>
              </div>
            </div>
            <div class="ex-item__right">
              <div class="ex-item__met">
                <span>MET</span>
                <strong>{{ ex.met.mid }}</strong>
              </div>
              <button
                type="button"
                class="tut-list-btn"
                @click.stop="openTutorial(ex)"
              >
                教程
              </button>
            </div>
          </div>

          <van-empty
            v-if="filteredExercises.length === 0"
            image="search"
            description="未找到匹配的动作"
          />
        </div>
      </template>

      <!-- 二级：录入详情 -->
      <div v-else class="ex-detail">
        <!-- 动作标签与动作教程入口 -->
        <div class="ex-detail__tags-bar">
          <div class="ex-detail__tags">
            <span class="kind-tag" :class="`is-${activeExercise.kind}`">
              {{ KIND_LABELS[activeExercise.kind] }}
            </span>
            <span v-for="m in activeExercise.primary" :key="m" class="muscle-tag">
              {{ getMuscleName(m) }}
            </span>
            <span v-for="eq in activeExercise.equipment" :key="eq" class="eq-tag">
              {{ getEquipmentName(eq) }}
            </span>
          </div>
          <button
            type="button"
            class="tut-detail-btn"
            @click="openTutorial(activeExercise)"
          >
            动作教程
          </button>
        </div>

        <!-- 力量训练编辑 -->
        <template v-if="activeExercise.kind === 'strength'">
          <div v-if="loadedLastSets" class="autofill-banner">
            已自动带出上次训练的重量与次数，可直接微调
          </div>

          <SetEditor v-model="sets" :default-reps="activeExercise.defaultReps" />

          <div class="field-block">
            <div class="field-block__head">
              <span class="field-block__label">训练时长（选填，分钟）</span>
              <span class="field-block__hint">留空估算为 {{ estimatedStrengthMin }} 分钟</span>
            </div>
            <input
              v-model="customStrengthMin"
              type="number"
              inputmode="numeric"
              min="1"
              max="240"
              class="text-input"
              :placeholder="`按组数×2.5min估算：${estimatedStrengthMin} 分钟`"
            />
          </div>
        </template>

        <!-- 有氧 / 球类编辑 -->
        <template v-else>
          <div class="field-block">
            <div class="field-block__head">
              <span class="field-block__label">运动时长（分钟）</span>
              <span class="field-block__hint">当前体重按 {{ weightKg }} kg 计算</span>
            </div>

            <div class="stepper-center">
              <van-stepper
                v-model="cardioDurationMin"
                :min="1"
                :max="300"
                :step="5"
                input-width="88px"
                button-size="36px"
              />
            </div>

            <div class="preset-row">
              <button
                v-for="m in CARDIO_DURATION_PRESETS"
                :key="m"
                type="button"
                class="preset-btn"
                :class="{ 'is-active': Number(cardioDurationMin) === m }"
                @click="cardioDurationMin = m"
              >
                {{ m }} 分钟
              </button>
            </div>
          </div>
        </template>

        <!-- 强度选择 -->
        <div class="field-block">
          <div class="field-block__head">
            <span class="field-block__label">运动强度</span>
            <span class="field-block__hint">MET {{ currentMet }}</span>
          </div>
          <div class="intensity-grid">
            <button
              v-for="lv in INTENSITY_OPTIONS"
              :key="lv"
              type="button"
              class="intensity-btn"
              :class="{ 'is-active': intensity === lv }"
              @click="intensity = lv"
            >
              <span>{{ INTENSITY_LABELS[lv] }}</span>
              <small>MET {{ activeExercise.met[lv] }}</small>
            </button>
          </div>
        </div>

        <!-- 备注 -->
        <div class="field-block">
          <div class="field-block__head">
            <span class="field-block__label">备注（选填）</span>
          </div>
          <input
            v-model="note"
            type="text"
            maxlength="80"
            class="text-input"
            placeholder="例如：状态不错、最后一组力竭"
          />
        </div>

        <!-- 实时热量预览 -->
        <div class="kcal-preview">
          <div class="kcal-preview__item">
            <span class="label">计入今日预算（净消耗）</span>
            <strong class="value is-net">+{{ caloriePreview.kcalNet }} <small>kcal</small></strong>
          </div>
          <div class="kcal-preview__divider"></div>
          <div class="kcal-preview__item">
            <span class="label">总消耗（毛消耗）</span>
            <strong class="value">{{ caloriePreview.kcalGross }} <small>kcal</small></strong>
          </div>
        </div>

        <div class="ex-detail__footer">
          <van-button
            type="primary"
            block
            round
            size="large"
            :disabled="effectiveDurationMin <= 0"
            @click="confirmPick"
          >
            确认记录（净消耗 {{ caloriePreview.kcalNet }} kcal）
          </van-button>
        </div>
      </div>
    </div>

    <ExerciseTutorialSheet v-model:show="showTutorial" :exercise="tutorialExercise" />
  </van-popup>
</template>

<style scoped>
.ex-picker {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
}

.ex-picker__header {
  display: grid;
  grid-template-columns: 64px 1fr 64px;
  align-items: center;
  padding: 14px 14px 10px;
  border-bottom: 1px solid #f1f5f9;
  flex-shrink: 0;
}

.ex-picker__title {
  text-align: center;
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-action {
  background: none;
  border: none;
  padding: 4px 0;
  font-size: 14px;
  color: #10b981;
  font-weight: 600;
  cursor: pointer;
}

.header-action:last-child {
  text-align: right;
  color: #64748b;
  font-weight: 500;
}

.ex-picker__filters {
  flex-shrink: 0;
  border-bottom: 1px solid #f1f5f9;
  padding-bottom: 8px;
}

.ex-picker__filters :deep(.van-search) {
  padding: 8px 12px 6px;
}

.kind-tabs {
  display: flex;
  gap: 8px;
  padding: 2px 12px;
}

.kind-pill {
  flex: 1;
  padding: 6px 0;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.kind-pill.is-active {
  background: #10b981;
  border-color: #10b981;
  color: #ffffff;
  font-weight: 600;
}

.ex-picker__list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 12px 20px;
}

.ex-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 4px;
  border-bottom: 1px solid #f1f5f9;
  cursor: pointer;
}

.ex-item:active {
  background: #f8fafc;
}

.ex-item__main {
  min-width: 0;
  flex: 1;
}

.ex-item__name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ex-item__name {
  font-size: 15px;
  font-weight: 600;
  color: #0f172a;
}

.ex-item__meta {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: #64748b;
}

.ex-item__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ex-item__met {
  text-align: right;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.tut-list-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid #a7f3d0;
  background: #ecfdf5;
  color: #047857;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.tut-list-btn:active {
  background: #d1fae5;
}

.ex-item__met span {
  display: block;
  font-size: 10px;
  color: #94a3b8;
}

.ex-item__met strong {
  font-size: 15px;
  color: #334155;
}

.kind-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  font-weight: 600;
}

.kind-tag.is-strength {
  background: #dbeafe;
  color: #1d4ed8;
}

.kind-tag.is-cardio {
  background: #dcfce7;
  color: #15803d;
}

.kind-tag.is-sport {
  background: #ffedd5;
  color: #c2410c;
}

.ex-detail {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ex-detail__tags-bar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.ex-detail__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.tut-detail-btn {
  flex-shrink: 0;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid #10b981;
  background: #ecfdf5;
  color: #047857;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.tut-detail-btn:active {
  background: #d1fae5;
}

.muscle-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #065f46;
  font-weight: 600;
}

.eq-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
}

.autofill-banner {
  font-size: 12px;
  color: #065f46;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 10px;
  padding: 7px 10px;
}

.field-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.field-block__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.field-block__label {
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
}

.field-block__hint {
  font-size: 12px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.text-input {
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  font-size: 14px;
  color: #0f172a;
  background: #ffffff;
  outline: none;
}

.text-input:focus {
  border-color: #10b981;
}

.stepper-center {
  display: flex;
  justify-content: center;
  padding: 2px 0;
}

.preset-row {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.preset-btn {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
}

.preset-btn.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #059669;
  font-weight: 600;
}

.intensity-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.intensity-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 9px 6px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.intensity-btn small {
  font-size: 11px;
  font-weight: 400;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.intensity-btn.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #065f46;
}

.kcal-preview {
  display: grid;
  grid-template-columns: 1fr 1px 1fr;
  align-items: center;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 12px 8px;
}

.kcal-preview__item {
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.kcal-preview__item .label {
  display: block;
  font-size: 11px;
  color: #64748b;
  margin-bottom: 4px;
}

.kcal-preview__item .value {
  font-size: 20px;
  font-weight: 800;
  color: #0f172a;
}

.kcal-preview__item .value.is-net {
  color: #10b981;
}

.kcal-preview__item small {
  font-size: 12px;
  font-weight: 600;
}

.kcal-preview__divider {
  width: 1px;
  height: 32px;
  background: #e2e8f0;
}

.ex-detail__footer {
  margin-top: auto;
  padding-top: 4px;
}
</style>
