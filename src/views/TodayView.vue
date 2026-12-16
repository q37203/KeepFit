<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import type { MealType } from '@/types/models'
import { GOAL_MODE_OPTIONS, MEAL_LABELS } from '@/core/muscles'
import KcalRing from '@/components/KcalRing.vue'
import FoodPicker, { type FoodPickResult } from '@/components/FoodPicker.vue'
import ExercisePicker, { type ExercisePickResult } from '@/components/ExercisePicker.vue'
import WorkoutRecCard from '@/components/WorkoutRecCard.vue'
import DietRecCard from '@/components/DietRecCard.vue'

const store = useAppStore()
const router = useRouter()

const todayStr = computed(() => dayjs().format('YYYY-MM-DD'))
const isToday = computed(() => store.selectedDate === todayStr.value)

const displayDate = computed(() => {
  const d = dayjs(store.selectedDate)
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const prefix = isToday.value ? '今天 · ' : ''
  return `${prefix}${d.format('M月D日')} ${weekdays[d.day()]}`
})

function shiftDate(days: number) {
  const next = dayjs(store.selectedDate).add(days, 'day').format('YYYY-MM-DD')
  void store.setDate(next)
}

function backToToday() {
  void store.setDate(todayStr.value)
}

// 顶部同步状态胶囊
const syncPillInfo = computed(() => {
  if (!store.syncConfigured) {
    return { text: '未同步', cls: 'is-idle', title: '前往「我的」配置 GitHub 私有仓库同步' }
  }
  if (store.syncState.status === 'syncing') {
    return { text: '同步中...', cls: 'is-syncing', title: '正在与 GitHub 同步' }
  }
  if (store.syncState.status === 'error') {
    return { text: '同步失败', cls: 'is-error', title: store.syncState.lastError || '点击重试同步' }
  }
  if (store.syncState.pendingShards > 0) {
    return { text: `待同步(${store.syncState.pendingShards})`, cls: 'is-pending', title: '点击立即同步' }
  }
  if (store.syncState.lastSyncAt) {
    return {
      text: `已同步 ${dayjs(store.syncState.lastSyncAt).format('HH:mm')}`,
      cls: 'is-ok',
      title: '点击立即同步',
    }
  }
  return { text: '点击同步', cls: 'is-ok', title: '点击立即同步' }
})

async function onSyncPillClick() {
  if (!store.syncConfigured) {
    void router.push('/me')
    return
  }
  if (store.syncState.status === 'syncing') return
  try {
    const res = await store.syncNow()
    showToast(`同步完成（拉取 ${res.pulledShards.length} / 推送 ${res.pushedShards.length}）`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '同步失败，请检查配置')
  }
}

// 阶段到期提醒
function getModeLabel(mode: string): string {
  return GOAL_MODE_OPTIONS.find((item) => item.id === mode)?.name ?? mode
}

async function switchToNextPhase() {
  const next = store.phaseStatus.nextPhase
  if (!next) {
    void router.push('/plan')
    return
  }
  await store.activatePhase(next, { startTodayIfFuture: true })
  showToast(`已切换至下一阶段「${next.name || getModeLabel(next.mode)}」`)
}

function inferDefaultMeal(): MealType {
  const h = new Date().getHours()
  if (h < 10) return 'breakfast'
  if (h < 15) return 'lunch'
  if (h < 21) return 'dinner'
  return 'snack'
}

// 弹窗状态
const showFoodPicker = ref(false)
const activeMeal = ref<MealType>(inferDefaultMeal())
const showExercisePicker = ref(false)
const showWeightPopup = ref(false)
const quickWeight = ref<string>('')
const quickBodyFat = ref<string>('')

function openQuickFood() {
  activeMeal.value = inferDefaultMeal()
  showFoodPicker.value = true
}

function openQuickWeight() {
  quickWeight.value = String(store.latestWeightKg)
  quickBodyFat.value = ''
  showWeightPopup.value = true
}

async function onFoodConfirm(payload: FoodPickResult) {
  await store.addFoodLog({
    date: store.selectedDate,
    ...payload,
  })
  showToast(`已添加 ${payload.foodName}`)
}

async function onExerciseConfirm(payload: ExercisePickResult) {
  await store.addExerciseLog({
    date: store.selectedDate,
    ...payload,
  })
  showToast(`已记录 ${payload.exerciseName}`)
}

async function saveQuickWeight() {
  const w = Number(quickWeight.value)
  if (!Number.isFinite(w) || w <= 20 || w > 300) {
    showToast('请输入有效体重 (20-300 kg)')
    return
  }
  const bfRaw = String(quickBodyFat.value ?? '').trim()
  const bf = bfRaw ? Number(bfRaw) : undefined
  await store.addBodyLog({
    date: store.selectedDate,
    weightKg: Math.round(w * 10) / 10,
    bodyFatPct:
      bf && Number.isFinite(bf) && bf > 0 && bf < 70 ? Math.round(bf * 10) / 10 : undefined,
  })
  showWeightPopup.value = false
  showToast('体重已记录')
}

const macroBars = computed(() => {
  const b = store.dailyBudget
  const calcPct = (val: number, target: number) =>
    target > 0 ? Math.min(100, Math.round((val / target) * 100)) : 0
  return [
    {
      key: 'protein',
      label: '蛋白质',
      consumed: Math.round(b.consumedProteinG * 10) / 10,
      target: b.proteinG,
      pct: calcPct(b.consumedProteinG, b.proteinG),
      color: 'var(--kf-protein)',
    },
    {
      key: 'carb',
      label: '碳水',
      consumed: Math.round(b.consumedCarbG * 10) / 10,
      target: b.carbG,
      pct: calcPct(b.consumedCarbG, b.carbG),
      color: 'var(--kf-carb)',
    },
    {
      key: 'fat',
      label: '脂肪',
      consumed: Math.round(b.consumedFatG * 10) / 10,
      target: b.fatG,
      pct: calcPct(b.consumedFatG, b.fatG),
      color: 'var(--kf-fat)',
    },
  ]
})

const goalModeMeta = computed(
  () => GOAL_MODE_OPTIONS.find((item) => item.id === store.goal.mode) ?? GOAL_MODE_OPTIONS[1]
)

const totalExerciseMin = computed(() =>
  store.todayExerciseLogs.reduce((sum, item) => sum + (item.durationMin || 0), 0)
)

const showStarterNotice = computed(
  () =>
    store.ready &&
    (store.foodLibraryStatus.source === 'starter' || store.foodLibraryStatus.source === 'empty')
)
</script>

<template>
  <div class="kf-page today-page">
    <!-- 顶部栏：日期切换 + 同步状态小胶囊 -->
    <header class="top-row">
      <div class="date-bar">
        <button type="button" class="date-nav-btn" aria-label="前一天" @click="shiftDate(-1)">
          ‹
        </button>
        <div class="date-bar__center" @click="backToToday">
          <span class="date-bar__title">{{ displayDate }}</span>
          <span v-if="!isToday" class="date-bar__back">回今天</span>
        </div>
        <button type="button" class="date-nav-btn" aria-label="后一天" @click="shiftDate(1)">
          ›
        </button>
      </div>

      <button
        type="button"
        class="sync-pill"
        :class="syncPillInfo.cls"
        :title="syncPillInfo.title"
        @click="onSyncPillClick"
      >
        <i class="sync-pill__dot"></i>
        <span>{{ syncPillInfo.text }}</span>
      </button>
    </header>

    <!-- 阶段到期提醒条 -->
    <div v-if="store.phaseStatus.isExpired && store.phaseStatus.activePhase" class="phase-expired-banner">
      <div class="phase-expired-banner__text">
        <strong>阶段已到期：</strong>
        「{{ store.phaseStatus.activePhase.name || getModeLabel(store.phaseStatus.activePhase.mode) }}」
        （{{ store.phaseStatus.totalWeeks }} 周）已完成周期。
      </div>
      <div class="phase-expired-banner__actions">
        <van-button
          v-if="store.phaseStatus.nextPhase"
          size="mini"
          type="primary"
          round
          @click="switchToNextPhase"
        >
          切换下一阶段
        </van-button>
        <van-button size="mini" plain type="warning" round @click="router.push('/plan')">
          调整计划
        </van-button>
      </div>
    </div>

    <!-- 食物库精简提示条 -->
    <div
      v-if="showStarterNotice"
      class="lib-notice"
      role="button"
      tabindex="0"
      @click="router.push('/me')"
    >
      <span class="lib-notice__text">
        当前使用{{ store.foodLibraryStatus.label }}，可前往「我的」导入完整食物库
      </span>
      <span class="lib-notice__link">去导入 ›</span>
    </div>

    <!-- 热量预算环 + 三大营养素卡片 -->
    <section class="kf-card budget-card">
      <div class="card-head">
        <span class="card-head__title">今日热量预算</span>
        <div class="card-head__badges">
          <span
            v-if="store.phaseStatus.activePhase && !store.phaseStatus.isExpired"
            class="phase-mini-badge"
          >
            第 {{ store.phaseStatus.currentWeek }}/{{ store.phaseStatus.totalWeeks }} 周
          </span>
          <span class="mode-badge">
            {{ goalModeMeta.name }} {{ goalModeMeta.deltaText }}
          </span>
        </div>
      </div>

      <KcalRing :budget="store.dailyBudget" />

      <div class="macro-list">
        <div v-for="m in macroBars" :key="m.key" class="macro-row">
          <div class="macro-row__head">
            <span class="macro-row__name">
              <i class="macro-dot" :style="{ background: m.color }"></i>
              {{ m.label }}
            </span>
            <span class="macro-row__num">
              <strong>{{ m.consumed }}</strong> / {{ m.target }} g
            </span>
          </div>
          <div class="macro-track">
            <div
              class="macro-fill"
              :style="{ width: `${m.pct}%`, backgroundColor: m.color }"
            ></div>
          </div>
        </div>
      </div>
    </section>

    <!-- 快捷操作区 -->
    <section class="quick-actions">
      <button type="button" class="quick-btn is-food" @click="openQuickFood">
        <span class="quick-btn__icon">🍱</span>
        <span class="quick-btn__label">记饮食</span>
      </button>
      <button type="button" class="quick-btn is-exercise" @click="showExercisePicker = true">
        <span class="quick-btn__icon">🏋️</span>
        <span class="quick-btn__label">记运动</span>
      </button>
      <button type="button" class="quick-btn is-weight" @click="openQuickWeight">
        <span class="quick-btn__icon">⚖️</span>
        <span class="quick-btn__label">记体重</span>
      </button>
    </section>

    <!-- 二期智能训练推荐卡片 -->
    <WorkoutRecCard />

    <!-- 二期智能食谱推荐卡片 -->
    <DietRecCard />

    <!-- 今日记录摘要 -->
    <section class="kf-card summary-card">
      <div class="summary-block">
        <div class="summary-block__head">
          <span class="summary-block__title">今日饮食</span>
          <button
            type="button"
            class="link-btn"
            @click="router.push({ path: '/records', query: { tab: 'food' } })"
          >
            {{ store.todayFoodLogs.length }} 条 · {{ Math.round(store.dailyBudget.consumedKcal) }} kcal ›
          </button>
        </div>

        <div v-if="store.todayFoodLogs.length > 0" class="mini-list">
          <div
            v-for="item in store.todayFoodLogs.slice(0, 4)"
            :key="item.id"
            class="mini-row"
          >
            <div class="mini-row__left">
              <span class="mini-meal">{{ MEAL_LABELS[item.meal] }}</span>
              <span class="mini-name">{{ item.foodName }}</span>
              <span class="mini-sub">{{ item.qty }}{{ item.unit }}</span>
            </div>
            <span class="mini-val">{{ Math.round(item.kcal) }} kcal</span>
          </div>
        </div>
        <div v-else class="mini-empty">还没有饮食记录，点击上方「记饮食」或一键采纳食谱推荐</div>
      </div>

      <div class="summary-divider"></div>

      <div class="summary-block">
        <div class="summary-block__head">
          <span class="summary-block__title">今日运动</span>
          <button
            type="button"
            class="link-btn"
            @click="router.push({ path: '/records', query: { tab: 'exercise' } })"
          >
            {{ store.todayExerciseLogs.length }} 项 · {{ totalExerciseMin }} 分钟 ›
          </button>
        </div>

        <div v-if="store.todayExerciseLogs.length > 0" class="mini-list">
          <div
            v-for="ex in store.todayExerciseLogs.slice(0, 4)"
            :key="ex.id"
            class="mini-row"
          >
            <div class="mini-row__left">
              <span class="mini-name">{{ ex.exerciseName }}</span>
              <span class="mini-sub">
                {{ ex.sets?.length ? `${ex.sets.length}组` : `${ex.durationMin}分钟` }}
              </span>
            </div>
            <span class="mini-val is-accent">+{{ Math.round(ex.kcalNet) }} kcal</span>
          </div>
        </div>
        <div v-else class="mini-empty">还没有运动记录，动起来自动增加今日预算</div>
      </div>
    </section>

    <FoodPicker
      v-model:show="showFoodPicker"
      :meal="activeMeal"
      :foods="store.foods"
      @confirm="onFoodConfirm"
    />

    <ExercisePicker
      v-model:show="showExercisePicker"
      :exercises="store.exercises"
      :weight-kg="store.latestWeightKg"
      @confirm="onExerciseConfirm"
    />

    <!-- 快捷记体重弹窗 -->
    <van-popup
      v-model:show="showWeightPopup"
      position="bottom"
      round
      :style="{
        maxWidth: '480px',
        left: '50%',
        transform: 'translateX(-50%)',
        padding: '18px 16px 24px',
      }"
    >
      <div class="weight-sheet">
        <div class="weight-sheet__title">记录身体数据（{{ store.selectedDate }}）</div>

        <div class="weight-field">
          <label>今日体重 (kg)</label>
          <input
            v-model="quickWeight"
            type="number"
            inputmode="decimal"
            step="0.1"
            placeholder="例如 68.5"
          />
        </div>

        <div class="weight-field">
          <label>体脂率 %（选填）</label>
          <input
            v-model="quickBodyFat"
            type="number"
            inputmode="decimal"
            step="0.1"
            placeholder="例如 18.5"
          />
        </div>

        <div class="weight-sheet__actions">
          <van-button plain round block @click="showWeightPopup = false">取消</van-button>
          <van-button type="primary" round block @click="saveQuickWeight">保存</van-button>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<style scoped>
.today-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.top-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.date-bar {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #ffffff;
  border-radius: 14px;
  padding: 6px 8px;
  box-shadow: var(--kf-shadow-sm);
  border: 1px solid rgba(229, 231, 235, 0.7);
}

.date-nav-btn {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  border: none;
  background: #f1f5f9;
  color: #334155;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.date-bar__center {
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  min-width: 0;
}

.date-bar__title {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.date-bar__back {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #059669;
  font-weight: 600;
  flex-shrink: 0;
}

.sync-pill {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 42px;
  padding: 0 10px;
  border-radius: 14px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--kf-shadow-sm);
  font-variant-numeric: tabular-nums;
}

.sync-pill__dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #94a3b8;
  display: inline-block;
}

.sync-pill.is-ok {
  border-color: #a7f3d0;
  background: #ecfdf5;
  color: #047857;
}
.sync-pill.is-ok .sync-pill__dot {
  background: #10b981;
}

.sync-pill.is-syncing {
  border-color: #bfdbfe;
  background: #eff6ff;
  color: #1d4ed8;
}
.sync-pill.is-syncing .sync-pill__dot {
  background: #3b82f6;
}

.sync-pill.is-pending {
  border-color: #fde68a;
  background: #fffbeb;
  color: #b45309;
}
.sync-pill.is-pending .sync-pill__dot {
  background: #f59e0b;
}

.sync-pill.is-error {
  border-color: #fecaca;
  background: #fef2f2;
  color: #dc2626;
}
.sync-pill.is-error .sync-pill__dot {
  background: #ef4444;
}

.phase-expired-banner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 13px;
  border-radius: 14px;
  background: linear-gradient(135deg, #fff7ed 0%, #fef2f2 100%);
  border: 1px solid #fdba74;
}

.phase-expired-banner__text {
  font-size: 12px;
  line-height: 1.5;
  color: #9a3412;
}

.phase-expired-banner__actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.lib-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 12px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  font-size: 12px;
  color: #92400e;
  cursor: pointer;
}

.lib-notice__link {
  flex-shrink: 0;
  font-weight: 700;
  color: #b45309;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.card-head__title {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.card-head__badges {
  display: flex;
  align-items: center;
  gap: 6px;
}

.phase-mini-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: #eff6ff;
  color: #1d4ed8;
  font-variant-numeric: tabular-nums;
}

.mode-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #047857;
  font-variant-numeric: tabular-nums;
}

.macro-list {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #f1f5f9;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.macro-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.macro-row__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.macro-row__name {
  font-size: 12px;
  color: #64748b;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.macro-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  display: inline-block;
}

.macro-row__num {
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.macro-row__num strong {
  font-size: 13px;
  color: #0f172a;
}

.macro-track {
  height: 6px;
  border-radius: 999px;
  background: #eef2f6;
  overflow: hidden;
}

.macro-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.35s ease;
}

.quick-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.quick-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 13px 8px;
  border-radius: 16px;
  border: 1px solid rgba(229, 231, 235, 0.8);
  background: #ffffff;
  box-shadow: var(--kf-shadow-sm);
  cursor: pointer;
  transition: transform 0.12s ease;
}

.quick-btn:active {
  transform: scale(0.97);
}

.quick-btn__icon {
  font-size: 22px;
  line-height: 1;
}

.quick-btn__label {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
}

.quick-btn.is-food {
  border-color: #a7f3d0;
  background: linear-gradient(180deg, #ffffff 0%, #f0fdf4 100%);
}

.quick-btn.is-exercise {
  border-color: #fed7aa;
  background: linear-gradient(180deg, #ffffff 0%, #fff7ed 100%);
}

.quick-btn.is-weight {
  border-color: #bfdbfe;
  background: linear-gradient(180deg, #ffffff 0%, #eff6ff 100%);
}

.summary-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.summary-block__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.summary-block__title {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
}

.link-btn {
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  color: #10b981;
  font-weight: 600;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}

.mini-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mini-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.mini-row__left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.mini-meal {
  flex-shrink: 0;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 6px;
  background: #f1f5f9;
  color: #475569;
}

.mini-name {
  color: #0f172a;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-sub {
  flex-shrink: 0;
  font-size: 12px;
  color: #94a3b8;
}

.mini-val {
  flex-shrink: 0;
  font-weight: 600;
  color: #334155;
  font-variant-numeric: tabular-nums;
}

.mini-val.is-accent {
  color: #10b981;
}

.mini-empty {
  font-size: 12px;
  color: #94a3b8;
  padding: 4px 0;
}

.summary-divider {
  height: 1px;
  background: #f1f5f9;
}

.weight-sheet {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.weight-sheet__title {
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
  text-align: center;
}

.weight-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.weight-field label {
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}

.weight-field input {
  height: 42px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  font-size: 16px;
  font-weight: 600;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}

.weight-sheet__actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 4px;
}
</style>
