<script setup lang="ts">
import { computed, ref } from 'vue'
import type { MuscleGroup } from '@/types/models'

export interface MuscleHeatInfo {
  hoursAgo?: number
  sets7d: number
}

const props = withDefaults(
  defineProps<{
    modelValue: MuscleGroup[]
    secondaryMuscles?: MuscleGroup[]
    readonly?: boolean
    compact?: boolean
    recentHeat?: Partial<Record<MuscleGroup, MuscleHeatInfo>>
  }>(),
  {
    secondaryMuscles: () => [],
    readonly: false,
    compact: false,
    recentHeat: () => ({}),
  }
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: MuscleGroup[]): void
  (e: 'select', muscle: MuscleGroup): void
}>()

const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  chest: '胸肌',
  back: '背部',
  shoulders: '肩部',
  biceps: '肱二头肌',
  triceps: '肱三头肌',
  forearms: '前臂',
  core: '核心/腹肌',
  glutes: '臀部',
  quads: '股四头肌',
  hamstrings: '腿后侧',
  calves: '小腿',
}

const activeInfoMuscle = ref<MuscleGroup | null>(null)

const selectedSet = computed(() => new Set<MuscleGroup>(props.modelValue ?? []))
const secondarySet = computed(() => new Set<MuscleGroup>(props.secondaryMuscles ?? []))

function getHeat(muscle: MuscleGroup): MuscleHeatInfo | undefined {
  return props.recentHeat?.[muscle]
}

function isSelected(muscle: MuscleGroup): boolean {
  return selectedSet.value.has(muscle)
}

function isSecondary(muscle: MuscleGroup): boolean {
  return secondarySet.value.has(muscle) && !selectedSet.value.has(muscle)
}

function isRecovering(muscle: MuscleGroup): boolean {
  const heat = getHeat(muscle)
  return heat?.hoursAgo !== undefined && heat.hoursAgo <= 48
}

function getHeatLevel(muscle: MuscleGroup): 0 | 1 | 2 | 3 {
  const sets = getHeat(muscle)?.sets7d ?? 0
  if (sets <= 0) return 0
  if (sets <= 5) return 1
  if (sets <= 12) return 2
  return 3
}

function muscleClasses(muscle: MuscleGroup) {
  const level = getHeatLevel(muscle)
  return {
    'muscle-group': true,
    'is-clickable': !props.readonly,
    'is-selected': isSelected(muscle),
    'is-secondary': isSecondary(muscle),
    'is-recovering': isRecovering(muscle),
    'is-heat-1': level === 1,
    'is-heat-2': level === 2,
    'is-heat-3': level === 3,
    'is-focused': activeInfoMuscle.value === muscle,
  }
}

function onMuscleClick(muscle: MuscleGroup) {
  activeInfoMuscle.value = muscle
  emit('select', muscle)
  if (props.readonly) return

  const next = new Set<MuscleGroup>(props.modelValue ?? [])
  if (next.has(muscle)) {
    next.delete(muscle)
  } else {
    next.add(muscle)
  }
  emit('update:modelValue', Array.from(next))
}

function removeSelected(muscle: MuscleGroup) {
  if (props.readonly) return
  emit(
    'update:modelValue',
    (props.modelValue ?? []).filter((m) => m !== muscle)
  )
}

const activeSummary = computed(() => {
  const m = activeInfoMuscle.value
  if (!m) return null
  const heat = getHeat(m)
  return {
    muscle: m,
    label: MUSCLE_LABELS[m],
    selected: isSelected(m),
    sets7d: heat?.sets7d ?? 0,
    hoursAgo: heat?.hoursAgo,
    recovering: isRecovering(m),
  }
})
</script>

<template>
  <div class="body-map" :class="{ 'is-compact': compact }">
    <!-- 前后双视图 -->
    <div class="body-map__views">
      <!-- 正面视图 -->
      <div class="body-map__panel">
        <div class="body-map__side-label">正面</div>
        <svg
          class="body-map__svg"
          viewBox="0 0 180 380"
          role="img"
          aria-label="人体正面肌群图"
        >
          <defs>
            <linearGradient id="bm-base" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#f1f5f9" />
              <stop offset="100%" stop-color="#e2e8f0" />
            </linearGradient>
          </defs>

          <!-- 头部、颈部、非交互轮廓 -->
          <g class="silhouette" pointer-events="none">
            <!-- 头 -->
            <ellipse cx="90" cy="27" rx="15" ry="19" />
            <!-- 颈 -->
            <path d="M81,44 L99,44 L103,60 L77,60 Z" />
            <!-- 骨盆与裆部连接 -->
            <path d="M67,174 L113,174 L118,192 L95,200 L85,200 L62,192 Z" />
            <!-- 双手 -->
            <path d="M35,184 L46,184 L44,205 C43,210 35,210 34,204 Z" />
            <path d="M134,184 L145,184 L146,204 C145,210 137,210 136,205 Z" />
            <!-- 正面膝盖与胫骨/脚轮廓 -->
            <path d="M62,276 L85,276 L82,344 L66,344 Z" />
            <path d="M95,276 L118,276 L114,344 L98,344 Z" />
            <path d="M66,345 L83,345 L85,364 C85,368 62,368 61,363 Z" />
            <path d="M97,345 L114,345 L119,363 C118,368 95,368 95,364 Z" />
          </g>

          <!-- 肩部（前中束） -->
          <g
            data-muscle="shoulders"
            :class="muscleClasses('shoulders')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.shoulders}`"
            @click="onMuscleClick('shoulders')"
            @keydown.enter.prevent="onMuscleClick('shoulders')"
          >
            <path d="M65,61 C52,62 43,72 42,88 L56,95 C61,85 64,74 66,64 Z" />
            <path d="M115,61 C128,62 137,72 138,88 L124,95 C119,85 116,74 114,64 Z" />
          </g>

          <!-- 胸肌 -->
          <g
            data-muscle="chest"
            :class="muscleClasses('chest')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.chest}`"
            @click="onMuscleClick('chest')"
            @keydown.enter.prevent="onMuscleClick('chest')"
          >
            <path d="M67,63 L88,63 L88,101 C80,104 68,101 63,92 C61,82 63,71 67,63 Z" />
            <path d="M92,63 L113,63 C117,71 119,82 117,92 C112,101 100,104 92,101 Z" />
          </g>

          <!-- 肱二头肌 -->
          <g
            data-muscle="biceps"
            :class="muscleClasses('biceps')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.biceps}`"
            @click="onMuscleClick('biceps')"
            @keydown.enter.prevent="onMuscleClick('biceps')"
          >
            <path d="M43,92 L57,97 C58,113 55,128 52,138 L40,136 C39,122 40,106 43,92 Z" />
            <path d="M137,92 L123,97 C122,113 125,128 128,138 L140,136 C141,122 140,106 137,92 Z" />
          </g>

          <!-- 前臂 -->
          <g
            data-muscle="forearms"
            :class="muscleClasses('forearms')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.forearms}`"
            @click="onMuscleClick('forearms')"
            @keydown.enter.prevent="onMuscleClick('forearms')"
          >
            <path d="M40,140 L52,142 C51,158 49,172 46,182 L35,182 C34,168 36,154 40,140 Z" />
            <path d="M140,140 L128,142 C129,158 131,172 134,182 L145,182 C146,168 144,154 140,140 Z" />
          </g>

          <!-- 核心 / 腹肌 -->
          <g
            data-muscle="core"
            :class="muscleClasses('core')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.core}`"
            @click="onMuscleClick('core')"
            @keydown.enter.prevent="onMuscleClick('core')"
          >
            <path d="M66,104 L114,104 L112,172 L68,172 Z" />
            <!-- 腹肌刻线装饰 -->
            <g class="muscle-detail" pointer-events="none">
              <line x1="90" y1="108" x2="90" y2="168" />
              <line x1="77" y1="122" x2="103" y2="122" />
              <line x1="78" y1="138" x2="102" y2="138" />
              <line x1="80" y1="154" x2="100" y2="154" />
            </g>
          </g>

          <!-- 股四头肌 -->
          <g
            data-muscle="quads"
            :class="muscleClasses('quads')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.quads}`"
            @click="onMuscleClick('quads')"
            @keydown.enter.prevent="onMuscleClick('quads')"
          >
            <path d="M62,194 L87,201 L85,273 L63,273 C58,248 58,219 62,194 Z" />
            <path d="M118,194 L93,201 L95,273 L117,273 C122,248 122,219 118,194 Z" />
          </g>
        </svg>
      </div>

      <!-- 背面视图 -->
      <div class="body-map__panel">
        <div class="body-map__side-label">背面</div>
        <svg
          class="body-map__svg"
          viewBox="0 0 180 380"
          role="img"
          aria-label="人体背面肌群图"
        >
          <!-- 头部、颈部、非交互轮廓 -->
          <g class="silhouette" pointer-events="none">
            <!-- 头 -->
            <ellipse cx="90" cy="27" rx="15" ry="19" />
            <!-- 颈 -->
            <path d="M81,44 L99,44 L102,55 L78,55 Z" />
            <!-- 背面小臂与手轮廓 -->
            <path d="M40,140 L52,142 L46,184 L35,184 Z" />
            <path d="M140,140 L128,142 L134,184 L145,184 Z" />
            <path d="M35,185 L46,185 L44,205 C43,210 35,210 34,204 Z" />
            <path d="M134,185 L145,185 L146,204 C145,210 137,210 136,205 Z" />
            <!-- 脚踝与脚跟轮廓 -->
            <path d="M66,348 L82,348 L84,364 C84,368 62,368 62,363 Z" />
            <path d="M98,348 L114,348 L118,363 C118,368 96,368 96,364 Z" />
          </g>

          <!-- 肩部（后束，与正面联动） -->
          <g
            data-muscle="shoulders"
            :class="muscleClasses('shoulders')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.shoulders}（后束）`"
            @click="onMuscleClick('shoulders')"
            @keydown.enter.prevent="onMuscleClick('shoulders')"
          >
            <path d="M65,61 C52,62 43,72 42,88 L56,95 C61,85 64,74 66,64 Z" />
            <path d="M115,61 C128,62 137,72 138,88 L124,95 C119,85 116,74 114,64 Z" />
          </g>

          <!-- 背部（斜方肌 + 背阔肌 + 下背） -->
          <g
            data-muscle="back"
            :class="muscleClasses('back')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.back}`"
            @click="onMuscleClick('back')"
            @keydown.enter.prevent="onMuscleClick('back')"
          >
            <path d="M77,56 L103,56 L115,66 C119,86 117,112 111,134 L108,166 L90,170 L72,166 L69,134 C63,112 61,86 65,66 Z" />
            <g class="muscle-detail" pointer-events="none">
              <line x1="90" y1="60" x2="90" y2="165" />
              <path d="M74,80 L90,94 L106,80" fill="none" />
            </g>
          </g>

          <!-- 肱三头肌 -->
          <g
            data-muscle="triceps"
            :class="muscleClasses('triceps')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.triceps}`"
            @click="onMuscleClick('triceps')"
            @keydown.enter.prevent="onMuscleClick('triceps')"
          >
            <path d="M43,92 L57,97 C58,113 55,128 52,138 L40,136 C39,122 40,106 43,92 Z" />
            <path d="M137,92 L123,97 C122,113 125,128 128,138 L140,136 C141,122 140,106 137,92 Z" />
          </g>

          <!-- 臀部 -->
          <g
            data-muscle="glutes"
            :class="muscleClasses('glutes')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.glutes}`"
            @click="onMuscleClick('glutes')"
            @keydown.enter.prevent="onMuscleClick('glutes')"
          >
            <path d="M67,170 L88,173 L88,212 C76,216 64,210 61,197 C59,186 62,176 67,170 Z" />
            <path d="M113,170 L92,173 L92,212 C104,216 116,210 119,197 C121,186 118,176 113,170 Z" />
          </g>

          <!-- 腿后侧（腘绳肌） -->
          <g
            data-muscle="hamstrings"
            :class="muscleClasses('hamstrings')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.hamstrings}`"
            @click="onMuscleClick('hamstrings')"
            @keydown.enter.prevent="onMuscleClick('hamstrings')"
          >
            <path d="M62,214 C72,219 82,218 87,215 L85,278 L64,278 C60,258 59,235 62,214 Z" />
            <path d="M118,214 C108,219 98,218 93,215 L95,278 L116,278 C120,258 121,235 118,214 Z" />
          </g>

          <!-- 小腿 -->
          <g
            data-muscle="calves"
            :class="muscleClasses('calves')"
            role="button"
            tabindex="0"
            :aria-label="`${MUSCLE_LABELS.calves}`"
            @click="onMuscleClick('calves')"
            @keydown.enter.prevent="onMuscleClick('calves')"
          >
            <path d="M65,284 L84,284 C87,302 86,320 82,345 L66,345 C61,322 60,302 65,284 Z" />
            <path d="M115,284 L96,284 C93,302 94,320 98,345 L114,345 C119,322 120,302 115,284 Z" />
          </g>
        </svg>
      </div>
    </div>

    <!-- 点击部位提示条 -->
    <div v-if="!compact && activeSummary" class="body-map__detail-bar">
      <div class="body-map__detail-main">
        <span class="body-map__detail-name">{{ activeSummary.label }}</span>
        <span v-if="activeSummary.selected" class="body-map__pill is-primary">主练</span>
        <span v-if="activeSummary.recovering" class="body-map__pill is-recover">
          恢复中 ({{ Math.round(activeSummary.hoursAgo ?? 0) }}h前)
        </span>
      </div>
      <div class="body-map__detail-stat">
        近 7 天 <strong>{{ activeSummary.sets7d }}</strong> 组
      </div>
    </div>

    <!-- 图例 -->
    <div class="body-map__legend">
      <template v-if="compact">
        <span class="legend-item">
          <i class="legend-dot is-selected"></i>主练部位
        </span>
        <span class="legend-item">
          <i class="legend-dot is-secondary"></i>协同肌群
        </span>
      </template>
      <template v-else>
        <span class="legend-item">
          <i class="legend-dot is-selected"></i>主练部位
        </span>
        <span v-if="secondaryMuscles.length > 0" class="legend-item">
          <i class="legend-dot is-secondary"></i>协同肌群
        </span>
        <span class="legend-item">
          <i class="legend-dot is-heat"></i>近7天训练
        </span>
        <span class="legend-item">
          <i class="legend-dot is-recovering"></i>48h恢复中
        </span>
      </template>
    </div>

    <!-- 已选主练部位标签 -->
    <div v-if="!readonly && !compact" class="body-map__tags">
      <template v-if="modelValue.length > 0">
        <button
          v-for="m in modelValue"
          :key="m"
          type="button"
          class="selected-chip"
          @click="removeSelected(m)"
        >
          <span>{{ MUSCLE_LABELS[m] }}</span>
          <span class="selected-chip__x" aria-hidden="true">×</span>
        </button>
      </template>
      <span v-else class="body-map__hint">点击人体部位选择近期主练肌群（可多选）</span>
    </div>
  </div>
</template>

<style scoped>
.body-map {
  width: 100%;
}

.body-map__views {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  align-items: start;
}

.body-map__panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  background: #f8fafc;
  border-radius: 14px;
  padding: 8px 4px 6px;
}

.body-map__side-label {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  letter-spacing: 0.04em;
  margin-bottom: 2px;
}

.body-map__svg {
  width: 100%;
  max-width: 168px;
  height: auto;
  display: block;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.silhouette path,
.silhouette ellipse {
  fill: #e2e8f0;
  stroke: #cbd5e1;
  stroke-width: 1;
}

.muscle-group {
  outline: none;
}

.muscle-group.is-clickable {
  cursor: pointer;
}

.muscle-group path {
  fill: #dbe4ef;
  stroke: #ffffff;
  stroke-width: 1.5;
  stroke-linejoin: round;
  transition: fill 0.18s ease, stroke 0.18s ease, stroke-width 0.18s ease, opacity 0.18s ease;
}

.muscle-group.is-clickable:hover path {
  fill: #cbd5e1;
}

.muscle-detail line,
.muscle-detail path {
  stroke: rgba(255, 255, 255, 0.55);
  stroke-width: 1.2;
  stroke-linecap: round;
}

/* 近7天橙色热度渐变 */
.muscle-group.is-heat-1 path {
  fill: #fed7aa;
}
.muscle-group.is-heat-2 path {
  fill: #fb923c;
}
.muscle-group.is-heat-3 path {
  fill: #ea580c;
}

/* 48h 恢复中红色脉动 */
.muscle-group.is-recovering path {
  fill: #fca5a5;
  stroke: #ef4444;
  stroke-width: 2;
  animation: bm-pulse 1.8s ease-in-out infinite;
}

/* 选中为主练部位（粗主色描边 + 高亮） */
.muscle-group.is-selected path {
  fill: #10b981;
  stroke: #047857;
  stroke-width: 2.6;
}

/* 协同肌群（柔和蓝紫色，与主练翡翠绿清晰区分） */
.muscle-group.is-secondary path {
  fill: #a5b4fc;
  stroke: #6366f1;
  stroke-width: 1.8;
}

/* 选中且在恢复中：保留翡翠绿填充 + 红色脉冲边框提示 */
.muscle-group.is-selected.is-recovering path {
  fill: #10b981;
  stroke: #ef4444;
  stroke-width: 2.8;
  animation: bm-pulse 1.8s ease-in-out infinite;
}

@keyframes bm-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.65;
  }
}

.body-map__detail-bar {
  margin-top: 10px;
  padding: 8px 12px;
  background: #f1f5f9;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.body-map__detail-main {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.body-map__detail-name {
  font-weight: 700;
  color: #0f172a;
}

.body-map__pill {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  font-weight: 600;
}

.body-map__pill.is-primary {
  background: #d1fae5;
  color: #047857;
}

.body-map__pill.is-recover {
  background: #fee2e2;
  color: #dc2626;
}

.body-map__detail-stat {
  color: #475569;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.body-map__detail-stat strong {
  color: #0f172a;
}

.body-map__legend {
  margin-top: 10px;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12px;
  color: #64748b;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  display: inline-block;
}

.legend-dot.is-selected {
  background: #10b981;
  border: 1.5px solid #047857;
}

.legend-dot.is-secondary {
  background: #a5b4fc;
  border: 1.5px solid #6366f1;
}

.legend-dot.is-heat {
  background: linear-gradient(135deg, #fed7aa, #ea580c);
}

.legend-dot.is-recovering {
  background: #fca5a5;
  border: 1.5px solid #ef4444;
}

.body-map__tags {
  margin-top: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 28px;
  align-items: center;
}

.selected-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid #a7f3d0;
  background: #ecfdf5;
  color: #065f46;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.selected-chip__x {
  font-size: 14px;
  line-height: 1;
  color: #059669;
}

.body-map__hint {
  font-size: 12px;
  color: #94a3b8;
}

/* 紧凑模式（用于动作教程弹窗） */
.body-map.is-compact .body-map__panel {
  padding: 5px 4px 4px;
  border-radius: 12px;
}

.body-map.is-compact .body-map__svg {
  max-width: 108px;
}

.body-map.is-compact .body-map__legend {
  margin-top: 6px;
  font-size: 11px;
  gap: 12px;
}
</style>
