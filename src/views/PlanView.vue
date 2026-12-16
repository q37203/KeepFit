<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import type { GirthMap, GoalMode, MuscleGroup, Phase } from '@/types/models'
import { EQUIPMENT_OPTIONS, GOAL_MODE_OPTIONS, MUSCLES, getMuscleName } from '@/core/muscles'
import BodyMap from '@/components/BodyMap.vue'

const store = useAppStore()

// ==================== 短期偏好与体型目标 ====================
const weeklyDays = ref<number | string>(store.preferences.weeklyDays)
const sessionMin = ref<number | string>(store.preferences.sessionMin)
const selectedEquipment = ref<string[]>([...store.preferences.equipment])

const targetBodyFatPct = ref<string>(
  store.goal.targetBodyFatPct !== undefined ? String(store.goal.targetBodyFatPct) : ''
)
const targetWaist = ref<string>(
  store.goal.targetGirth?.waist !== undefined ? String(store.goal.targetGirth.waist) : ''
)
const targetChest = ref<string>(
  store.goal.targetGirth?.chest !== undefined ? String(store.goal.targetGirth.chest) : ''
)
const targetArm = ref<string>(
  store.goal.targetGirth?.arm !== undefined ? String(store.goal.targetGirth.arm) : ''
)
const targetThigh = ref<string>(
  store.goal.targetGirth?.thigh !== undefined ? String(store.goal.targetGirth.thigh) : ''
)
const targetHip = ref<string>(
  store.goal.targetGirth?.hip !== undefined ? String(store.goal.targetGirth.hip) : ''
)

watch(
  () => store.preferences,
  (prefs) => {
    weeklyDays.value = prefs.weeklyDays
    sessionMin.value = prefs.sessionMin
    selectedEquipment.value = [...prefs.equipment]
  },
  { deep: true }
)

watch(
  () => store.goal,
  (goal) => {
    targetBodyFatPct.value =
      goal.targetBodyFatPct !== undefined ? String(goal.targetBodyFatPct) : ''
    targetWaist.value = goal.targetGirth?.waist !== undefined ? String(goal.targetGirth.waist) : ''
    targetChest.value = goal.targetGirth?.chest !== undefined ? String(goal.targetGirth.chest) : ''
    targetArm.value = goal.targetGirth?.arm !== undefined ? String(goal.targetGirth.arm) : ''
    targetThigh.value = goal.targetGirth?.thigh !== undefined ? String(goal.targetGirth.thigh) : ''
    targetHip.value = goal.targetGirth?.hip !== undefined ? String(goal.targetGirth.hip) : ''
  },
  { deep: true }
)

async function setGoalMode(mode: GoalMode) {
  await store.saveGoal({ mode })
  const label = GOAL_MODE_OPTIONS.find((item) => item.id === mode)?.name ?? mode
  showToast(`已切换为「${label}」模式`)
}

async function onFocusChange(muscles: MuscleGroup[]) {
  await store.saveGoal({ focus: muscles })
}

function toggleEquipment(id: string) {
  if (selectedEquipment.value.includes(id)) {
    selectedEquipment.value = selectedEquipment.value.filter((item) => item !== id)
  } else {
    selectedEquipment.value = [...selectedEquipment.value, id]
  }
}

async function saveTrainingPrefs() {
  const daysNum = Math.round(Number(weeklyDays.value))
  const minNum = Math.round(Number(sessionMin.value))
  await store.savePreferences({
    weeklyDays: Number.isFinite(daysNum) ? Math.max(1, Math.min(7, daysNum)) : 4,
    sessionMin: Number.isFinite(minNum) ? Math.max(15, Math.min(180, minNum)) : 60,
    equipment: [...selectedEquipment.value],
  })
  showToast('训练频率与器械已保存')
}

function parseOptionalNumber(raw: string | number | null | undefined): number | undefined {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return undefined
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num <= 0) return undefined
  return Math.round(num * 10) / 10
}

async function saveBodyTargets() {
  const girth: GirthMap = {}
  const waist = parseOptionalNumber(targetWaist.value)
  const chest = parseOptionalNumber(targetChest.value)
  const arm = parseOptionalNumber(targetArm.value)
  const thigh = parseOptionalNumber(targetThigh.value)
  const hip = parseOptionalNumber(targetHip.value)
  if (waist !== undefined) girth.waist = waist
  if (chest !== undefined) girth.chest = chest
  if (arm !== undefined) girth.arm = arm
  if (thigh !== undefined) girth.thigh = thigh
  if (hip !== undefined) girth.hip = hip

  await store.saveGoal({
    targetBodyFatPct: parseOptionalNumber(targetBodyFatPct.value),
    targetGirth: Object.keys(girth).length > 0 ? girth : undefined,
  })
  showToast('体型目标已保存')
}

const SESSION_PRESETS = [30, 45, 60, 75, 90]

// ==================== 长期阶段规划时间轴 ====================
const showPhasePopup = ref(false)
const editingPhaseId = ref<string | undefined>(undefined)
const phaseName = ref('')
const phaseMode = ref<GoalMode>('cut')
const phaseStartDate = ref(dayjs().format('YYYY-MM-DD'))
const phaseWeeks = ref<number | string>(8)
const phaseFocus = ref<MuscleGroup[]>([])
const phaseTargetBf = ref('')
const phaseTargetWaist = ref('')

const sortedPhases = computed(() =>
  [...store.phases].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order
    return a.startDate.localeCompare(b.startDate)
  })
)

function getPhaseEndDate(phase: Phase): string {
  const totalDays = Math.max(1, Math.round(phase.weeks)) * 7
  return dayjs(phase.startDate).add(totalDays - 1, 'day').format('YYYY-MM-DD')
}

function getPhaseBadge(phase: Phase): { text: string; cls: string } {
  const today = store.selectedDate || dayjs().format('YYYY-MM-DD')
  const end = getPhaseEndDate(phase)
  if (today < phase.startDate) return { text: '待开始', cls: 'is-upcoming' }
  if (today > end) return { text: '已到期', cls: 'is-expired' }
  return { text: '进行中', cls: 'is-running' }
}

function getPhaseProgressPct(phase: Phase): number {
  const today = dayjs(store.selectedDate || dayjs().format('YYYY-MM-DD')).startOf('day')
  const start = dayjs(phase.startDate).startOf('day')
  const totalDays = Math.max(1, Math.round(phase.weeks) * 7)
  const elapsed = today.diff(start, 'day') + 1
  return Math.max(0, Math.min(100, Math.round((elapsed / totalDays) * 100)))
}

function getModeLabel(mode: GoalMode): string {
  return GOAL_MODE_OPTIONS.find((item) => item.id === mode)?.name ?? mode
}

function openCreatePhase() {
  editingPhaseId.value = undefined
  const last = sortedPhases.value[sortedPhases.value.length - 1]
  phaseName.value = ''
  phaseMode.value = last?.mode === 'cut' ? 'bulk' : store.goal.mode
  phaseStartDate.value = last
    ? dayjs(getPhaseEndDate(last)).add(1, 'day').format('YYYY-MM-DD')
    : dayjs().format('YYYY-MM-DD')
  phaseWeeks.value = 8
  phaseFocus.value = [...store.goal.focus]
  phaseTargetBf.value =
    store.goal.targetBodyFatPct !== undefined ? String(store.goal.targetBodyFatPct) : ''
  phaseTargetWaist.value =
    store.goal.targetGirth?.waist !== undefined ? String(store.goal.targetGirth.waist) : ''
  showPhasePopup.value = true
}

function openEditPhase(phase: Phase) {
  editingPhaseId.value = phase.id
  phaseName.value = phase.name ?? ''
  phaseMode.value = phase.mode
  phaseStartDate.value = phase.startDate
  phaseWeeks.value = phase.weeks
  phaseFocus.value = [...phase.focus]
  phaseTargetBf.value =
    phase.targetBodyFatPct !== undefined ? String(phase.targetBodyFatPct) : ''
  phaseTargetWaist.value =
    phase.targetGirth?.waist !== undefined ? String(phase.targetGirth.waist) : ''
  showPhasePopup.value = true
}

function togglePhaseMuscle(m: MuscleGroup) {
  if (phaseFocus.value.includes(m)) {
    phaseFocus.value = phaseFocus.value.filter((item) => item !== m)
  } else {
    phaseFocus.value = [...phaseFocus.value, m]
  }
}

async function submitPhase() {
  const start = String(phaseStartDate.value ?? '').trim()
  if (!start) {
    showToast('请选择开始日期')
    return
  }
  const weeksNum = Math.max(1, Math.min(52, Math.round(Number(phaseWeeks.value) || 8)))
  const bf = parseOptionalNumber(phaseTargetBf.value)
  const waist = parseOptionalNumber(phaseTargetWaist.value)

  const existing = editingPhaseId.value
    ? store.phases.find((p) => p.id === editingPhaseId.value)
    : undefined
  const nextOrder = existing
    ? existing.order
    : sortedPhases.value.length > 0
      ? Math.max(...sortedPhases.value.map((p) => p.order)) + 1
      : 1

  await store.savePhase({
    id: editingPhaseId.value,
    order: nextOrder,
    name: String(phaseName.value ?? '').trim() || `${weeksNum}周${getModeLabel(phaseMode.value)}`,
    mode: phaseMode.value,
    focus: [...phaseFocus.value],
    startDate: start,
    weeks: weeksNum,
    targetBodyFatPct: bf,
    targetGirth: waist !== undefined ? { waist } : undefined,
  })
  showPhasePopup.value = false
  showToast(editingPhaseId.value ? '阶段计划已更新' : '已添加新阶段')
}

async function applyPhaseToGoal(phase: Phase) {
  await store.activatePhase(phase, { startTodayIfFuture: false })
  showToast(`已将「${phase.name || getModeLabel(phase.mode)}」应用为当前目标`)
}

async function removePhase(id: string) {
  await store.deletePhase(id)
  showToast('已删除阶段')
}
</script>

<template>
  <div class="kf-page plan-page">
    <header class="page-header">
      <h1 class="page-title">训练与目标计划</h1>
      <p class="page-sub">设定近期目的、主练部位与长期多阶段周期路线</p>
    </header>

    <!-- 近期目的 -->
    <section class="kf-card">
      <h2 class="kf-section-title">近期目的</h2>
      <div class="mode-grid">
        <button
          v-for="item in GOAL_MODE_OPTIONS"
          :key="item.id"
          type="button"
          class="mode-card"
          :class="{ 'is-active': store.goal.mode === item.id }"
          @click="setGoalMode(item.id)"
        >
          <span class="mode-card__name">{{ item.name }}</span>
          <span class="mode-card__delta">{{ item.deltaText }}</span>
          <span class="mode-card__desc">{{ item.description }}</span>
        </button>
      </div>
    </section>

    <!-- 长期阶段规划时间轴 -->
    <section class="kf-card phase-timeline-card">
      <div class="section-head">
        <div>
          <h2 class="kf-section-title" style="margin-bottom: 2px">长期阶段规划时间轴</h2>
          <p class="kf-muted" style="margin: 0">编排减脂 → 维持 → 增肌多阶段周期，到期自动提醒</p>
        </div>
        <van-button size="mini" type="primary" round icon="plus" @click="openCreatePhase">
          新建阶段
        </van-button>
      </div>

      <!-- 当前阶段状态概览 -->
      <div v-if="store.phaseStatus.activePhase" class="phase-status-box">
        <div class="phase-status-box__top">
          <span class="phase-status-box__name">
            {{
              store.phaseStatus.activePhase.name ||
              getModeLabel(store.phaseStatus.activePhase.mode)
            }}
          </span>
          <span
            class="status-badge"
            :class="store.phaseStatus.isExpired ? 'is-expired' : 'is-running'"
          >
            {{
              store.phaseStatus.isExpired
                ? '已到期'
                : `第 ${store.phaseStatus.currentWeek}/${store.phaseStatus.totalWeeks} 周 · 余 ${store.phaseStatus.daysRemaining} 天`
            }}
          </span>
        </div>
        <div class="phase-progress-track">
          <div
            class="phase-progress-fill"
            :class="{ 'is-expired': store.phaseStatus.isExpired }"
            :style="{ width: `${getPhaseProgressPct(store.phaseStatus.activePhase)}%` }"
          ></div>
        </div>
      </div>

      <!-- 时间轴节点 -->
      <div v-if="sortedPhases.length > 0" class="timeline-list">
        <div
          v-for="(phase, idx) in sortedPhases"
          :key="phase.id"
          class="timeline-item"
          :class="{ 'is-active': store.phaseStatus.activePhase?.id === phase.id }"
        >
          <div class="timeline-rail">
            <span class="timeline-dot">{{ idx + 1 }}</span>
            <span v-if="idx < sortedPhases.length - 1" class="timeline-line"></span>
          </div>

          <div class="timeline-body">
            <div class="timeline-body__top">
              <strong class="timeline-title">
                {{ phase.name || `${phase.weeks}周${getModeLabel(phase.mode)}` }}
              </strong>
              <span class="status-badge" :class="getPhaseBadge(phase).cls">
                {{ getPhaseBadge(phase).text }}
              </span>
            </div>

            <div class="timeline-meta">
              <span>{{ getModeLabel(phase.mode) }}</span>
              <span>· {{ phase.weeks }} 周</span>
              <span>· {{ phase.startDate }} ~ {{ getPhaseEndDate(phase) }}</span>
            </div>

            <div v-if="phase.focus.length > 0" class="timeline-focus">
              <span v-for="m in phase.focus" :key="m" class="mini-muscle-tag">
                {{ getMuscleName(m) }}
              </span>
            </div>

            <div
              v-if="phase.targetBodyFatPct !== undefined || phase.targetGirth?.waist !== undefined"
              class="timeline-targets"
            >
              <span v-if="phase.targetBodyFatPct !== undefined">
                目标体脂 {{ phase.targetBodyFatPct }}%
              </span>
              <span v-if="phase.targetGirth?.waist !== undefined">
                目标腰围 {{ phase.targetGirth.waist }}cm
              </span>
            </div>

            <div class="timeline-actions">
              <button type="button" class="txt-btn is-primary" @click="applyPhaseToGoal(phase)">
                应用为当前目标
              </button>
              <button type="button" class="txt-btn" @click="openEditPhase(phase)">编辑</button>
              <button type="button" class="txt-btn is-danger" @click="removePhase(phase.id)">
                删除
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="phase-empty">
        暂无长期阶段计划，点击右上角「新建阶段」可串联多周期目标（如 12 周减脂 → 8 周增肌）
      </div>
    </section>

    <!-- 主练部位交互人体图 -->
    <section class="kf-card">
      <div class="section-head">
        <div>
          <h2 class="kf-section-title" style="margin-bottom: 2px">主练部位与近期热力</h2>
          <p class="kf-muted" style="margin: 0">点击人体部位设定重点强化肌群，同步展示近 7 天训练状态</p>
        </div>
      </div>

      <div style="margin-top: 10px">
        <BodyMap
          :model-value="store.goal.focus"
          :recent-heat="store.recentMuscleHeat"
          @update:model-value="onFocusChange"
        />
      </div>
    </section>

    <!-- 每周训练安排与可用器械 -->
    <section class="kf-card pref-card">
      <h2 class="kf-section-title">训练频率与可用器械</h2>

      <div class="pref-row">
        <div>
          <div class="pref-label">每周训练天数</div>
          <div class="kf-muted">建议 3–5 天，保留恢复日</div>
        </div>
        <van-stepper v-model="weeklyDays" :min="1" :max="7" integer />
      </div>

      <div class="pref-block">
        <div class="pref-row">
          <div class="pref-label">单次训练时长（分钟）</div>
          <van-stepper v-model="sessionMin" :min="15" :max="180" :step="5" integer />
        </div>
        <div class="preset-row">
          <button
            v-for="m in SESSION_PRESETS"
            :key="m"
            type="button"
            class="preset-chip"
            :class="{ 'is-active': Number(sessionMin) === m }"
            @click="sessionMin = m"
          >
            {{ m }} 分钟
          </button>
        </div>
      </div>

      <div class="pref-block">
        <div class="pref-label" style="margin-bottom: 8px">可用器械与训练环境（多选）</div>
        <div class="eq-grid">
          <button
            v-for="eq in EQUIPMENT_OPTIONS"
            :key="eq.id"
            type="button"
            class="eq-card"
            :class="{ 'is-active': selectedEquipment.includes(eq.id) }"
            @click="toggleEquipment(eq.id)"
          >
            <span class="eq-card__name">{{ eq.name }}</span>
            <span class="eq-card__desc">{{ eq.description }}</span>
          </button>
        </div>
      </div>

      <van-button type="primary" block round @click="saveTrainingPrefs">
        保存训练偏好
      </van-button>
    </section>

    <!-- 目标体脂与围度 -->
    <section class="kf-card target-card">
      <h2 class="kf-section-title">目标体脂与围度（选填）</h2>

      <div class="target-grid">
        <div class="input-group">
          <label>目标体脂率 (%)</label>
          <input
            v-model="targetBodyFatPct"
            type="number"
            inputmode="decimal"
            step="0.5"
            placeholder="例如 15"
          />
        </div>
        <div class="input-group">
          <label>目标腰围 (cm)</label>
          <input v-model="targetWaist" type="number" inputmode="decimal" step="0.5" placeholder="例如 78" />
        </div>
        <div class="input-group">
          <label>目标胸围 (cm)</label>
          <input v-model="targetChest" type="number" inputmode="decimal" step="0.5" placeholder="选填" />
        </div>
        <div class="input-group">
          <label>目标臂围 (cm)</label>
          <input v-model="targetArm" type="number" inputmode="decimal" step="0.5" placeholder="选填" />
        </div>
        <div class="input-group">
          <label>目标大腿 (cm)</label>
          <input v-model="targetThigh" type="number" inputmode="decimal" step="0.5" placeholder="选填" />
        </div>
        <div class="input-group">
          <label>目标臀围 (cm)</label>
          <input v-model="targetHip" type="number" inputmode="decimal" step="0.5" placeholder="选填" />
        </div>
      </div>

      <van-button plain type="primary" block round @click="saveBodyTargets">
        保存体型目标
      </van-button>
    </section>

    <!-- 新建/编辑阶段弹窗 -->
    <van-popup
      v-model:show="showPhasePopup"
      position="bottom"
      round
      :style="{
        maxWidth: '480px',
        left: '50%',
        transform: 'translateX(-50%)',
        maxHeight: '85vh',
        overflowY: 'auto',
        padding: '18px 16px 24px',
      }"
    >
      <div class="phase-sheet">
        <div class="phase-sheet__title">
          {{ editingPhaseId ? '编辑阶段计划' : '新建长期阶段' }}
        </div>

        <div class="input-group">
          <label>阶段名称（选填）</label>
          <input v-model="phaseName" type="text" placeholder="如：春季 12 周减脂期" />
        </div>

        <div class="input-group">
          <label>阶段模式</label>
          <div class="mode-grid">
            <button
              v-for="item in GOAL_MODE_OPTIONS"
              :key="item.id"
              type="button"
              class="mode-card is-compact"
              :class="{ 'is-active': phaseMode === item.id }"
              @click="phaseMode = item.id"
            >
              <span class="mode-card__name">{{ item.name }}</span>
              <span class="mode-card__delta">{{ item.deltaText }}</span>
            </button>
          </div>
        </div>

        <div class="target-grid">
          <div class="input-group">
            <label>开始日期</label>
            <input v-model="phaseStartDate" type="date" />
          </div>
          <div class="input-group">
            <label>持续周数（周）</label>
            <div style="padding-top: 3px">
              <van-stepper v-model="phaseWeeks" :min="1" :max="52" integer />
            </div>
          </div>
        </div>

        <div class="input-group">
          <label>主练部位（多选）</label>
          <div class="muscle-chip-wrap">
            <button
              v-for="m in MUSCLES"
              :key="m.id"
              type="button"
              class="muscle-toggle-chip"
              :class="{ 'is-active': phaseFocus.includes(m.id) }"
              @click="togglePhaseMuscle(m.id)"
            >
              {{ m.shortName }}
            </button>
          </div>
        </div>

        <div class="target-grid">
          <div class="input-group">
            <label>目标体脂 %（选填）</label>
            <input v-model="phaseTargetBf" type="number" inputmode="decimal" step="0.5" placeholder="例如 15" />
          </div>
          <div class="input-group">
            <label>目标腰围 cm（选填）</label>
            <input v-model="phaseTargetWaist" type="number" inputmode="decimal" step="0.5" placeholder="例如 78" />
          </div>
        </div>

        <div class="target-grid" style="margin-top: 4px">
          <van-button plain round block @click="showPhasePopup = false">取消</van-button>
          <van-button type="primary" round block @click="submitPhase">保存阶段</van-button>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<style scoped>
.plan-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.page-header {
  padding: 2px 2px 0;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
  color: #0f172a;
}

.page-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: #64748b;
}

.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.mode-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.mode-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 4px;
  padding: 12px 6px;
  border-radius: 12px;
  border: 1.5px solid #e2e8f0;
  background: #f8fafc;
  cursor: pointer;
  transition: all 0.15s ease;
}

.mode-card.is-compact {
  padding: 8px 6px;
}

.mode-card.is-active {
  border-color: #10b981;
  background: #ecfdf5;
}

.mode-card__name {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.mode-card__delta {
  font-size: 12px;
  font-weight: 700;
  color: #10b981;
  font-variant-numeric: tabular-nums;
}

.mode-card__desc {
  font-size: 10px;
  line-height: 1.35;
  color: #64748b;
}

.phase-timeline-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.phase-status-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.phase-status-box__top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.phase-status-box__name {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
}

.phase-progress-track {
  height: 7px;
  border-radius: 999px;
  background: #e2e8f0;
  overflow: hidden;
}

.phase-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #10b981, #34d399);
  transition: width 0.3s ease;
}

.phase-progress-fill.is-expired {
  background: linear-gradient(90deg, #f97316, #ef4444);
}

.status-badge {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

.status-badge.is-running {
  background: #d1fae5;
  color: #047857;
}

.status-badge.is-expired {
  background: #fee2e2;
  color: #dc2626;
}

.status-badge.is-upcoming {
  background: #eff6ff;
  color: #1d4ed8;
}

.timeline-list {
  display: flex;
  flex-direction: column;
}

.timeline-item {
  display: grid;
  grid-template-columns: 26px 1fr;
  gap: 10px;
}

.timeline-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.timeline-dot {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.timeline-item.is-active .timeline-dot {
  background: #10b981;
  color: #ffffff;
}

.timeline-line {
  width: 2px;
  flex: 1;
  background: #e2e8f0;
  margin: 4px 0;
  min-height: 20px;
}

.timeline-body {
  padding: 0 0 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.timeline-body__top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.timeline-title {
  font-size: 14px;
  color: #0f172a;
}

.timeline-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.timeline-focus {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.mini-muscle-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #065f46;
  font-weight: 600;
}

.timeline-targets {
  display: flex;
  gap: 10px;
  font-size: 11px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.timeline-actions {
  display: flex;
  gap: 12px;
  padding-top: 2px;
}

.txt-btn {
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  cursor: pointer;
}

.txt-btn.is-primary {
  color: #10b981;
}

.txt-btn.is-danger {
  color: #ef4444;
}

.phase-empty {
  padding: 14px 10px;
  border-radius: 10px;
  background: #f8fafc;
  font-size: 12px;
  color: #94a3b8;
  text-align: center;
}

.pref-card,
.target-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pref-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.pref-label {
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
}

.pref-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
}

.preset-chip.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #059669;
  font-weight: 600;
}

.eq-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.eq-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  gap: 3px;
  padding: 10px;
  border-radius: 12px;
  border: 1.5px solid #e2e8f0;
  background: #ffffff;
  cursor: pointer;
}

.eq-card.is-active {
  border-color: #10b981;
  background: #ecfdf5;
}

.eq-card__name {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
}

.eq-card__desc {
  font-size: 11px;
  line-height: 1.35;
  color: #64748b;
}

.target-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.input-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.input-group label {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}

.input-group input {
  width: 100%;
  height: 38px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  font-size: 14px;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.input-group input:focus {
  border-color: #10b981;
}

.phase-sheet {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.phase-sheet__title {
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
  text-align: center;
}

.muscle-chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.muscle-toggle-chip {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
}

.muscle-toggle-chip.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #065f46;
  font-weight: 700;
}
</style>
