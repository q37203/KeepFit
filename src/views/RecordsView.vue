<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import dayjs from 'dayjs'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import type { GirthMap, MealType } from '@/types/models'
import { INTENSITY_LABELS, MEAL_OPTIONS, getMuscleName } from '@/core/muscles'
import FoodPicker, { type FoodPickResult } from '@/components/FoodPicker.vue'
import ExercisePicker, { type ExercisePickResult } from '@/components/ExercisePicker.vue'

const store = useAppStore()
const route = useRoute()

type RecordTab = 'food' | 'exercise' | 'body'
const activeTab = ref<RecordTab>('food')

watch(
  () => route.query.tab,
  (tab) => {
    if (tab === 'food' || tab === 'exercise' || tab === 'body') {
      activeTab.value = tab
    }
  },
  { immediate: true }
)

// 日期切换
const todayStr = computed(() => dayjs().format('YYYY-MM-DD'))
const isToday = computed(() => store.selectedDate === todayStr.value)

const displayDate = computed(() => {
  const d = dayjs(store.selectedDate)
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${isToday.value ? '今天 · ' : ''}${d.format('M月D日')} ${weekdays[d.day()]}`
})

function shiftDate(days: number) {
  const next = dayjs(store.selectedDate).add(days, 'day').format('YYYY-MM-DD')
  void store.setDate(next)
}

function backToToday() {
  void store.setDate(todayStr.value)
}

// 饮食相关
const showFoodPicker = ref(false)
const activeMeal = ref<MealType>('breakfast')

function openFoodPicker(meal: MealType) {
  activeMeal.value = meal
  showFoodPicker.value = true
}

function mealTotalKcal(meal: MealType): number {
  return Math.round(
    (store.todayFoodByMeal[meal] ?? []).reduce((sum, item) => sum + (item.kcal || 0), 0)
  )
}

async function onFoodConfirm(payload: FoodPickResult) {
  await store.addFoodLog({
    date: store.selectedDate,
    ...payload,
  })
  showToast(`已添加到${MEAL_OPTIONS.find((m) => m.id === payload.meal)?.name ?? '餐次'}`)
}

async function removeFoodLog(id: string) {
  await store.deleteFoodLog(id)
  showToast('已删除饮食记录')
}

// 运动相关
const showExercisePicker = ref(false)

const todayExerciseTotals = computed(() => {
  return store.todayExerciseLogs.reduce(
    (acc, ex) => {
      acc.durationMin += ex.durationMin || 0
      acc.kcalNet += ex.kcalNet || 0
      acc.kcalGross += ex.kcalGross || 0
      return acc
    },
    { durationMin: 0, kcalNet: 0, kcalGross: 0 }
  )
})

async function onExerciseConfirm(payload: ExercisePickResult) {
  await store.addExerciseLog({
    date: store.selectedDate,
    ...payload,
  })
  showToast(`已记录 ${payload.exerciseName}`)
}

async function removeExerciseLog(id: string) {
  await store.deleteExerciseLog(id)
  showToast('已删除运动记录')
}

// 身体记录相关
const weightInput = ref('')
const bodyFatInput = ref('')
const showGirthFields = ref(false)
const girthWaist = ref('')
const girthChest = ref('')
const girthArm = ref('')
const girthThigh = ref('')
const girthHip = ref('')
const bodyNote = ref('')

function parseOptionalNumber(raw: string | number | null | undefined): number | undefined {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return undefined
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num <= 0) return undefined
  return Math.round(num * 10) / 10
}

async function submitBodyLog() {
  const weightKg = parseOptionalNumber(weightInput.value)
  const bodyFatPct = parseOptionalNumber(bodyFatInput.value)

  const girth: GirthMap = {}
  const waist = parseOptionalNumber(girthWaist.value)
  const chest = parseOptionalNumber(girthChest.value)
  const arm = parseOptionalNumber(girthArm.value)
  const thigh = parseOptionalNumber(girthThigh.value)
  const hip = parseOptionalNumber(girthHip.value)
  if (waist !== undefined) girth.waist = waist
  if (chest !== undefined) girth.chest = chest
  if (arm !== undefined) girth.arm = arm
  if (thigh !== undefined) girth.thigh = thigh
  if (hip !== undefined) girth.hip = hip

  const hasGirth = Object.keys(girth).length > 0
  if (weightKg === undefined && bodyFatPct === undefined && !hasGirth) {
    showToast('请至少填写体重、体脂或任意一项围度')
    return
  }

  await store.addBodyLog({
    date: store.selectedDate,
    weightKg,
    bodyFatPct,
    girth: hasGirth ? girth : undefined,
    note: bodyNote.value.trim() || undefined,
  })

  weightInput.value = ''
  bodyFatInput.value = ''
  girthWaist.value = ''
  girthChest.value = ''
  girthArm.value = ''
  girthThigh.value = ''
  girthHip.value = ''
  bodyNote.value = ''
  showToast('身体记录已保存')
}

async function removeBodyLog(id: string) {
  await store.deleteBodyLog(id)
  showToast('已删除身体记录')
}

const GIRTH_NAMES: Record<keyof GirthMap, string> = {
  waist: '腰围',
  chest: '胸围',
  arm: '臂围',
  thigh: '大腿',
  hip: '臀围',
}

function formatGirthSummary(girth?: GirthMap): string {
  if (!girth) return ''
  return (Object.keys(GIRTH_NAMES) as Array<keyof GirthMap>)
    .filter((k) => girth[k] !== undefined)
    .map((k) => `${GIRTH_NAMES[k]} ${girth[k]}cm`)
    .join(' · ')
}
</script>

<template>
  <div class="kf-page records-page">
    <!-- 顶部日期切换 -->
    <header class="date-bar">
      <button type="button" class="date-nav-btn" aria-label="前一天" @click="shiftDate(-1)">
        ‹
      </button>
      <div class="date-bar__center" @click="backToToday">
        <span class="date-bar__title">{{ displayDate }}</span>
        <span v-if="!isToday" class="date-bar__back">回到今天</span>
      </div>
      <button type="button" class="date-nav-btn" aria-label="后一天" @click="shiftDate(1)">
        ›
      </button>
    </header>

    <!-- 三分段 Tabs -->
    <van-tabs v-model:active="activeTab" shrink animated class="records-tabs">
      <!-- ==================== 饮食 Tab ==================== -->
      <van-tab name="food" title="饮食">
        <div class="tab-content">
          <div class="kf-card day-strip">
            <div class="strip-item">
              <span class="strip-label">当日摄入</span>
              <strong class="strip-val">
                {{ Math.round(store.dailyBudget.consumedKcal) }} <small>kcal</small>
              </strong>
            </div>
            <div class="strip-macros">
              <span>蛋 {{ Math.round(store.dailyBudget.consumedProteinG) }}g</span>
              <span>碳 {{ Math.round(store.dailyBudget.consumedCarbG) }}g</span>
              <span>脂 {{ Math.round(store.dailyBudget.consumedFatG) }}g</span>
            </div>
          </div>

          <section v-for="meal in MEAL_OPTIONS" :key="meal.id" class="kf-card meal-card">
            <div class="meal-card__head">
              <div class="meal-card__title">
                <span>{{ meal.name }}</span>
                <span class="meal-card__kcal">{{ mealTotalKcal(meal.id) }} kcal</span>
              </div>
              <van-button
                size="mini"
                type="primary"
                plain
                round
                icon="plus"
                @click="openFoodPicker(meal.id)"
              >
                添加
              </van-button>
            </div>

            <div v-if="store.todayFoodByMeal[meal.id].length > 0" class="log-list">
              <van-swipe-cell
                v-for="item in store.todayFoodByMeal[meal.id]"
                :key="item.id"
              >
                <div class="food-log-row">
                  <div class="food-log-row__main">
                    <div class="food-log-row__name">{{ item.foodName }}</div>
                    <div class="food-log-row__sub">
                      {{ item.qty }}{{ item.unit }}（{{ item.grams }}g）· 蛋{{ item.protein }} 碳{{
                        item.carb
                      }}
                      脂{{ item.fat }}
                    </div>
                  </div>
                  <div class="food-log-row__right">
                    <span class="food-log-row__kcal">{{ Math.round(item.kcal) }} kcal</span>
                    <button
                      type="button"
                      class="icon-del-btn"
                      aria-label="删除"
                      @click="removeFoodLog(item.id)"
                    >
                      ×
                    </button>
                  </div>
                </div>
                <template #right>
                  <van-button
                    square
                    type="danger"
                    text="删除"
                    class="swipe-del"
                    @click="removeFoodLog(item.id)"
                  />
                </template>
              </van-swipe-cell>
            </div>
            <div v-else class="meal-empty">暂无{{ meal.name }}记录</div>
          </section>
        </div>
      </van-tab>

      <!-- ==================== 运动 Tab ==================== -->
      <van-tab name="exercise" title="运动">
        <div class="tab-content">
          <div class="kf-card day-strip">
            <div class="strip-item">
              <span class="strip-label">运动净消耗</span>
              <strong class="strip-val is-accent">
                +{{ Math.round(todayExerciseTotals.kcalNet) }} <small>kcal</small>
              </strong>
            </div>
            <div class="strip-macros">
              <span>毛消耗 {{ Math.round(todayExerciseTotals.kcalGross) }} kcal</span>
              <span>总时长 {{ todayExerciseTotals.durationMin }} 分钟</span>
            </div>
          </div>

          <van-button
            type="primary"
            block
            round
            icon="plus"
            @click="showExercisePicker = true"
          >
            添加今日运动 / 力量训练
          </van-button>

          <div v-if="store.todayExerciseLogs.length > 0" class="ex-log-list">
            <article v-for="ex in store.todayExerciseLogs" :key="ex.id" class="kf-card ex-card">
              <div class="ex-card__head">
                <div>
                  <div class="ex-card__title">{{ ex.exerciseName }}</div>
                  <div class="ex-card__sub">
                    <span>{{ ex.durationMin }} 分钟</span>
                    <span v-if="ex.intensity">· {{ INTENSITY_LABELS[ex.intensity] }}</span>
                    <span v-if="ex.primaryMuscles.length > 0">
                      · {{ ex.primaryMuscles.map(getMuscleName).join('、') }}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  class="icon-del-btn"
                  aria-label="删除运动记录"
                  @click="removeExerciseLog(ex.id)"
                >
                  ×
                </button>
              </div>

              <div v-if="ex.sets && ex.sets.length > 0" class="ex-sets">
                <span v-for="(s, idx) in ex.sets" :key="idx" class="set-chip">
                  第{{ idx + 1 }}组: {{ s.weightKg }}kg × {{ s.reps }}次
                </span>
              </div>

              <div class="ex-card__footer">
                <span class="ex-kcal-net">净消耗 +{{ Math.round(ex.kcalNet) }} kcal</span>
                <span class="ex-kcal-gross">毛消耗 {{ Math.round(ex.kcalGross) }} kcal</span>
              </div>
              <div v-if="ex.note" class="ex-card__note">备注：{{ ex.note }}</div>
            </article>
          </div>

          <div v-else class="kf-card">
            <van-empty description="当日还没有运动记录" />
          </div>
        </div>
      </van-tab>

      <!-- ==================== 身体 Tab ==================== -->
      <van-tab name="body" title="身体">
        <div class="tab-content">
          <section class="kf-card body-form">
            <div class="body-form__title">录入身体指标（{{ store.selectedDate }}）</div>

            <div class="form-grid-2">
              <div class="input-group">
                <label>体重 (kg)</label>
                <input
                  v-model="weightInput"
                  type="number"
                  inputmode="decimal"
                  step="0.1"
                  :placeholder="`最近 ${store.latestWeightKg}`"
                />
              </div>
              <div class="input-group">
                <label>体脂率 (%)</label>
                <input
                  v-model="bodyFatInput"
                  type="number"
                  inputmode="decimal"
                  step="0.1"
                  placeholder="选填"
                />
              </div>
            </div>

            <button
              type="button"
              class="toggle-girth-btn"
              @click="showGirthFields = !showGirthFields"
            >
              {{ showGirthFields ? '收起围度记录 ▲' : '展开围度记录（腰/胸/臂/大腿/臀）▼' }}
            </button>

            <div v-if="showGirthFields" class="form-grid-3">
              <div class="input-group">
                <label>腰围 (cm)</label>
                <input v-model="girthWaist" type="number" inputmode="decimal" step="0.1" />
              </div>
              <div class="input-group">
                <label>胸围 (cm)</label>
                <input v-model="girthChest" type="number" inputmode="decimal" step="0.1" />
              </div>
              <div class="input-group">
                <label>臂围 (cm)</label>
                <input v-model="girthArm" type="number" inputmode="decimal" step="0.1" />
              </div>
              <div class="input-group">
                <label>大腿 (cm)</label>
                <input v-model="girthThigh" type="number" inputmode="decimal" step="0.1" />
              </div>
              <div class="input-group">
                <label>臀围 (cm)</label>
                <input v-model="girthHip" type="number" inputmode="decimal" step="0.1" />
              </div>
            </div>

            <div class="input-group">
              <label>备注（选填）</label>
              <input v-model="bodyNote" type="text" maxlength="60" placeholder="例如：晨起空腹称重" />
            </div>

            <van-button type="primary" block round @click="submitBodyLog">
              保存身体记录
            </van-button>
          </section>

          <!-- 历史身体记录 -->
          <section class="kf-card">
            <h3 class="kf-section-title">历史身体记录（{{ store.bodyLogs.length }}）</h3>

            <div v-if="store.bodyLogs.length > 0" class="body-history">
              <div v-for="log in store.bodyLogs" :key="log.id" class="body-row">
                <div class="body-row__main">
                  <div class="body-row__top">
                    <span class="body-row__date">{{ log.date }}</span>
                    <span v-if="log.weightKg !== undefined" class="body-row__weight">
                      {{ log.weightKg }} kg
                    </span>
                    <span v-if="log.bodyFatPct !== undefined" class="body-row__bf">
                      体脂 {{ log.bodyFatPct }}%
                    </span>
                  </div>
                  <div v-if="formatGirthSummary(log.girth)" class="body-row__girth">
                    {{ formatGirthSummary(log.girth) }}
                  </div>
                  <div v-if="log.note" class="body-row__note">{{ log.note }}</div>
                </div>
                <button
                  type="button"
                  class="icon-del-btn"
                  aria-label="删除身体记录"
                  @click="removeBodyLog(log.id)"
                >
                  ×
                </button>
              </div>
            </div>
            <van-empty v-else description="还没有身体记录，记下今天的第一笔吧" />
          </section>
        </div>
      </van-tab>
    </van-tabs>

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
  </div>
</template>

<style scoped>
.records-page {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.date-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #ffffff;
  border-radius: 14px;
  padding: 8px 10px;
  box-shadow: var(--kf-shadow-sm);
  border: 1px solid rgba(229, 231, 235, 0.7);
}

.date-nav-btn {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: none;
  background: #f1f5f9;
  color: #334155;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.date-bar__center {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.date-bar__title {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}

.date-bar__back {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #059669;
  font-weight: 600;
}

.records-tabs :deep(.van-tabs__nav) {
  background: transparent;
}

.tab-content {
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.day-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.strip-label {
  display: block;
  font-size: 11px;
  color: #64748b;
}

.strip-val {
  font-size: 20px;
  font-weight: 800;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}

.strip-val.is-accent {
  color: #10b981;
}

.strip-val small {
  font-size: 12px;
  font-weight: 600;
}

.strip-macros {
  display: flex;
  gap: 10px;
  font-size: 12px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.meal-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.meal-card__title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.meal-card__kcal {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.log-list {
  display: flex;
  flex-direction: column;
}

.food-log-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 0;
  border-top: 1px solid #f1f5f9;
}

.food-log-row__main {
  min-width: 0;
  flex: 1;
}

.food-log-row__name {
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
}

.food-log-row__sub {
  margin-top: 2px;
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.food-log-row__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.food-log-row__kcal {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}

.swipe-del {
  height: 100%;
}

.icon-del-btn {
  width: 24px;
  height: 24px;
  border-radius: 999px;
  border: none;
  background: #f1f5f9;
  color: #64748b;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.icon-del-btn:hover {
  background: #fee2e2;
  color: #dc2626;
}

.meal-empty {
  font-size: 12px;
  color: #94a3b8;
  padding: 4px 0 2px;
}

.ex-log-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ex-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ex-card__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.ex-card__title {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.ex-card__sub {
  margin-top: 3px;
  font-size: 12px;
  color: #64748b;
}

.ex-sets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.set-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 8px;
  background: #f1f5f9;
  color: #334155;
  font-variant-numeric: tabular-nums;
}

.ex-card__footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 8px;
  border-top: 1px solid #f1f5f9;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.ex-kcal-net {
  font-weight: 700;
  color: #10b981;
}

.ex-kcal-gross {
  color: #64748b;
}

.ex-card__note {
  font-size: 12px;
  color: #64748b;
}

.body-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.body-form__title {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.form-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.form-grid-3 {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.input-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.input-group label {
  font-size: 12px;
  color: #475569;
  font-weight: 600;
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

.toggle-girth-btn {
  align-self: flex-start;
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  font-weight: 600;
  color: #10b981;
  cursor: pointer;
}

.body-history {
  display: flex;
  flex-direction: column;
}

.body-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid #f1f5f9;
}

.body-row:first-child {
  border-top: none;
  padding-top: 2px;
}

.body-row__top {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.body-row__date {
  font-size: 12px;
  color: #64748b;
}

.body-row__weight {
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
}

.body-row__bf {
  font-size: 12px;
  padding: 1px 7px;
  border-radius: 999px;
  background: #eff6ff;
  color: #1d4ed8;
  font-weight: 600;
}

.body-row__girth {
  margin-top: 4px;
  font-size: 12px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.body-row__note {
  margin-top: 3px;
  font-size: 12px;
  color: #94a3b8;
}
</style>
