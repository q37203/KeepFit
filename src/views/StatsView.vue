<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { useAppStore } from '@/stores/app'
import {
  buildDailyKcalSeries,
  buildMuscleVolumeSeries,
  buildStrengthProgress,
  buildWeightTrend,
  listTrackedStrengthExercises,
} from '@/core/stats'
import BodyMap from '@/components/BodyMap.vue'

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])

const store = useAppStore()

// ==================== 顶部核心指标 ====================
const sevenDayStats = computed(() => {
  const logs = store.recentExerciseLogs
  const activeDates = new Set(logs.map((l) => l.date))
  const totalMin = logs.reduce((sum, l) => sum + (l.durationMin || 0), 0)
  const totalNetKcal = logs.reduce((sum, l) => sum + (l.kcalNet || 0), 0)
  const totalGrossKcal = logs.reduce((sum, l) => sum + (l.kcalGross || 0), 0)
  return {
    sessions: logs.length,
    activeDays: activeDates.size,
    totalMin,
    totalNetKcal: Math.round(totalNetKcal),
    totalGrossKcal: Math.round(totalGrossKcal),
  }
})

// ==================== 4 组图表数据 ====================
const weightTrend = computed(() => buildWeightTrend(store.bodyLogs, 30))

const latestBf = computed(
  () =>
    store.bodyLogs.find((b) => typeof b.bodyFatPct === 'number' && Number.isFinite(b.bodyFatPct))
      ?.bodyFatPct ?? null
)

const dailyKcalSeries = computed(() =>
  buildDailyKcalSeries(
    store.allFoodLogs,
    store.allExerciseLogs,
    store.profile,
    store.goal,
    store.bodyLogs,
    14
  )
)

const muscleVolumeSeries = computed(() =>
  buildMuscleVolumeSeries(store.recentExerciseLogs, store.goal)
)

const trackedExercises = computed(() => listTrackedStrengthExercises(store.allExerciseLogs))
const selectedExerciseId = ref<string>('')

watch(
  trackedExercises,
  (list) => {
    if (list.length === 0) {
      selectedExerciseId.value = ''
      return
    }
    if (!selectedExerciseId.value || !list.some((item) => item.exerciseId === selectedExerciseId.value)) {
      selectedExerciseId.value = list[0]!.exerciseId
    }
  },
  { immediate: true }
)

const strengthProgress = computed(() =>
  selectedExerciseId.value
    ? buildStrengthProgress(store.allExerciseLogs, selectedExerciseId.value)
    : null
)

// ==================== ECharts 实例管理 ====================
const weightChartRef = ref<HTMLElement | null>(null)
const kcalChartRef = ref<HTMLElement | null>(null)
const muscleChartRef = ref<HTMLElement | null>(null)
const strengthChartRef = ref<HTMLElement | null>(null)

let weightChart: echarts.ECharts | null = null
let kcalChart: echarts.ECharts | null = null
let muscleChart: echarts.ECharts | null = null
let strengthChart: echarts.ECharts | null = null

function ensureChart(
  el: HTMLElement | null,
  current: echarts.ECharts | null
): echarts.ECharts | null {
  if (!el) {
    current?.dispose()
    return null
  }
  if (current && !current.isDisposed()) {
    return current
  }
  return echarts.init(el)
}

function renderWeightChart() {
  const data = weightTrend.value
  if (data.dates.length === 0) {
    weightChart?.dispose()
    weightChart = null
    return
  }
  weightChart = ensureChart(weightChartRef.value, weightChart)
  if (!weightChart) return

  weightChart.setOption(
    {
      tooltip: { trigger: 'axis', confine: true },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8, textStyle: { fontSize: 11, color: '#64748b' } },
      grid: { top: 30, left: 40, right: 14, bottom: 26 },
      xAxis: {
        type: 'category',
        data: data.labels,
        axisLine: { lineStyle: { color: '#e2e8f0' } },
        axisLabel: { fontSize: 10, color: '#64748b' },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { fontSize: 10, color: '#64748b' },
      },
      series: [
        {
          name: '实际体重',
          type: 'line',
          data: data.weights,
          smooth: false,
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: { color: '#10b981' },
          lineStyle: { width: 2, color: '#10b981' },
        },
        {
          name: '7日均线',
          type: 'line',
          data: data.ma7,
          smooth: true,
          symbol: 'none',
          itemStyle: { color: '#f97316' },
          lineStyle: { width: 2, type: 'dashed', color: '#f97316' },
        },
      ],
    },
    true
  )
}

function renderKcalChart() {
  const data = dailyKcalSeries.value
  kcalChart = ensureChart(kcalChartRef.value, kcalChart)
  if (!kcalChart) return

  kcalChart.setOption(
    {
      tooltip: { trigger: 'axis', confine: true },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8, textStyle: { fontSize: 11, color: '#64748b' } },
      grid: { top: 30, left: 44, right: 12, bottom: 26 },
      xAxis: {
        type: 'category',
        data: data.labels,
        axisLine: { lineStyle: { color: '#e2e8f0' } },
        axisLabel: { fontSize: 10, color: '#64748b', interval: 1 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { fontSize: 10, color: '#64748b' },
      },
      series: [
        {
          name: '已摄入',
          type: 'bar',
          barMaxWidth: 14,
          data: data.consumedKcal.map((val, idx) => ({
            value: val,
            itemStyle: {
              color: val > (data.targetKcal[idx] ?? Infinity) ? '#ef4444' : '#10b981',
              borderRadius: [4, 4, 0, 0],
            },
          })),
        },
        {
          name: '当日预算',
          type: 'line',
          data: data.targetKcal,
          smooth: true,
          symbol: 'circle',
          symbolSize: 4,
          itemStyle: { color: '#3b82f6' },
          lineStyle: { width: 2, color: '#3b82f6' },
        },
      ],
    },
    true
  )
}

function renderMuscleChart() {
  const items = [...muscleVolumeSeries.value].reverse()
  muscleChart = ensureChart(muscleChartRef.value, muscleChart)
  if (!muscleChart) return

  muscleChart.setOption(
    {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8, textStyle: { fontSize: 11, color: '#64748b' } },
      grid: { top: 28, left: 58, right: 18, bottom: 22 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { fontSize: 10, color: '#64748b' },
      },
      yAxis: {
        type: 'category',
        data: items.map((i) => (i.isFocus ? `★${i.shortName}` : i.shortName)),
        axisLine: { lineStyle: { color: '#e2e8f0' } },
        axisLabel: { fontSize: 11, color: '#334155' },
      },
      series: [
        {
          name: '目标组数',
          type: 'bar',
          barGap: '-100%',
          barMaxWidth: 12,
          data: items.map((i) => i.targetSets),
          itemStyle: { color: '#e2e8f0', borderRadius: [0, 4, 4, 0] },
        },
        {
          name: '已完成',
          type: 'bar',
          barMaxWidth: 12,
          data: items.map((i) => ({
            value: i.completedSets,
            itemStyle: {
              color: i.isFocus ? '#10b981' : '#f97316',
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    },
    true
  )
}

function renderStrengthChart() {
  const data = strengthProgress.value
  if (!data || data.dates.length === 0) {
    strengthChart?.dispose()
    strengthChart = null
    return
  }
  strengthChart = ensureChart(strengthChartRef.value, strengthChart)
  if (!strengthChart) return

  strengthChart.setOption(
    {
      tooltip: { trigger: 'axis', confine: true },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8, textStyle: { fontSize: 11, color: '#64748b' } },
      grid: { top: 30, left: 42, right: 14, bottom: 26 },
      xAxis: {
        type: 'category',
        data: data.labels,
        axisLine: { lineStyle: { color: '#e2e8f0' } },
        axisLabel: { fontSize: 10, color: '#64748b' },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { fontSize: 10, color: '#64748b', formatter: '{value}kg' },
      },
      series: [
        {
          name: '最大重量',
          type: 'line',
          data: data.maxWeightKg,
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: { color: '#3b82f6' },
          lineStyle: { width: 2, color: '#3b82f6' },
        },
        {
          name: '估算 1RM',
          type: 'line',
          data: data.estimated1Rm,
          smooth: true,
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: { color: '#10b981' },
          lineStyle: { width: 2, type: 'dashed', color: '#10b981' },
        },
      ],
    },
    true
  )
}

function renderAllCharts() {
  void nextTick(() => {
    renderWeightChart()
    renderKcalChart()
    renderMuscleChart()
    renderStrengthChart()
  })
}

function handleResize() {
  weightChart?.resize()
  kcalChart?.resize()
  muscleChart?.resize()
  strengthChart?.resize()
}

onMounted(() => {
  renderAllCharts()
  window.addEventListener('resize', handleResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
  weightChart?.dispose()
  kcalChart?.dispose()
  muscleChart?.dispose()
  strengthChart?.dispose()
  weightChart = null
  kcalChart = null
  muscleChart = null
  strengthChart = null
})

watch([weightTrend, dailyKcalSeries, muscleVolumeSeries, strengthProgress], () => {
  renderAllCharts()
})
</script>

<template>
  <div class="kf-page stats-page">
    <header class="page-header">
      <h1 class="page-title">数据统计与趋势</h1>
      <p class="page-sub">体重变化、热量预算执行、肌群容量与力量进步一览</p>
    </header>

    <!-- 核心指标 2x2 -->
    <section class="metric-grid">
      <div class="kf-card metric-card">
        <span class="metric-card__label">近 7 天训练</span>
        <strong class="metric-card__val">
          {{ sevenDayStats.activeDays }} <small>天 / {{ sevenDayStats.sessions }} 次</small>
        </strong>
        <span class="metric-card__sub">累计 {{ sevenDayStats.totalMin }} 分钟</span>
      </div>

      <div class="kf-card metric-card">
        <span class="metric-card__label">7 天运动净消耗</span>
        <strong class="metric-card__val is-accent">
          {{ sevenDayStats.totalNetKcal }} <small>kcal</small>
        </strong>
        <span class="metric-card__sub">毛消耗 {{ sevenDayStats.totalGrossKcal }} kcal</span>
      </div>

      <div class="kf-card metric-card">
        <span class="metric-card__label">最新体重</span>
        <strong class="metric-card__val">
          <template v-if="weightTrend.latestWeight !== undefined">
            {{ weightTrend.latestWeight }} <small>kg</small>
          </template>
          <template v-else>--</template>
        </strong>
        <span class="metric-card__sub">
          <template v-if="weightTrend.delta7d !== undefined">
            较前期 {{ weightTrend.delta7d > 0 ? `+${weightTrend.delta7d}` : weightTrend.delta7d }} kg
          </template>
          <template v-else>记录 2 天以上显示趋势</template>
        </span>
      </div>

      <div class="kf-card metric-card">
        <span class="metric-card__label">最新体脂率</span>
        <strong class="metric-card__val">
          <template v-if="latestBf !== null">
            {{ latestBf }} <small>%</small>
          </template>
          <template v-else>--</template>
        </strong>
        <span class="metric-card__sub">
          <template v-if="store.goal.targetBodyFatPct !== undefined">
            目标 {{ store.goal.targetBodyFatPct }}%
          </template>
          <template v-else>可在计划页设置目标</template>
        </span>
      </div>
    </section>

    <!-- 图表 1：体重趋势 + 7日均线 -->
    <section class="kf-card chart-card">
      <div class="chart-head">
        <h2 class="kf-section-title" style="margin: 0">体重趋势（含 7 日均线）</h2>
        <span class="kf-muted">近 30 天</span>
      </div>
      <div v-if="weightTrend.dates.length > 0" ref="weightChartRef" class="chart-box"></div>
      <div v-else class="chart-empty">暂未记录体重，在「今日」或「记录 → 身体」录入后即刻生成趋势曲线</div>
    </section>

    <!-- 图表 2：近 14 天热量摄入 vs 预算 -->
    <section class="kf-card chart-card">
      <div class="chart-head">
        <h2 class="kf-section-title" style="margin: 0">每日热量摄入 vs 预算</h2>
        <span class="kf-muted">近 14 天（超标标红）</span>
      </div>
      <div ref="kcalChartRef" class="chart-box"></div>
    </section>

    <!-- 图表 3：近 7 天 11 肌群完成组数 vs 目标组数 -->
    <section class="kf-card chart-card">
      <div class="chart-head">
        <h2 class="kf-section-title" style="margin: 0">近 7 天肌群容量 vs 目标</h2>
        <span class="kf-muted">★ 为主练部位</span>
      </div>
      <div ref="muscleChartRef" class="chart-box is-tall"></div>
    </section>

    <!-- 图表 4：力量动作进步曲线 -->
    <section class="kf-card chart-card">
      <div class="chart-head">
        <h2 class="kf-section-title" style="margin: 0">力量进步曲线（最大重量 / 1RM）</h2>
      </div>

      <template v-if="trackedExercises.length > 0">
        <div class="ex-selector">
          <label for="strength-ex-select" class="ex-selector__label">选择动作</label>
          <select
            id="strength-ex-select"
            v-model="selectedExerciseId"
            class="ex-selector__select"
          >
            <option
              v-for="item in trackedExercises"
              :key="item.exerciseId"
              :value="item.exerciseId"
            >
              {{ item.exerciseName }}（{{ item.sessions }}次）
            </option>
          </select>
        </div>

        <div ref="strengthChartRef" class="chart-box"></div>
      </template>
      <div v-else class="chart-empty">暂无力量训练记录，记录一次带重量与次数的动作即可追踪 1RM 进步</div>
    </section>

    <!-- 只读近 7 天人体热力分布 -->
    <section class="kf-card">
      <div class="chart-head">
        <h2 class="kf-section-title" style="margin: 0">近 7 天肌群训练热力</h2>
        <span class="kf-muted">点击部位查看组数与恢复状态</span>
      </div>

      <div style="margin-top: 10px">
        <BodyMap
          :model-value="store.goal.focus"
          :recent-heat="store.recentMuscleHeat"
          readonly
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.stats-page {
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

.metric-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.metric-card {
  margin-top: 0 !important;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.metric-card__label {
  font-size: 12px;
  color: #64748b;
}

.metric-card__val {
  font-size: 22px;
  font-weight: 800;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}

.metric-card__val.is-accent {
  color: #10b981;
}

.metric-card__val small {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}

.metric-card__sub {
  font-size: 11px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}

.chart-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.chart-box {
  width: 100%;
  height: 215px;
}

.chart-box.is-tall {
  height: 290px;
}

.chart-empty {
  padding: 24px 12px;
  text-align: center;
  font-size: 12px;
  color: #94a3b8;
  background: #f8fafc;
  border-radius: 10px;
}

.ex-selector {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ex-selector__label {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  flex-shrink: 0;
}

.ex-selector__select {
  flex: 1;
  height: 36px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 13px;
  outline: none;
}

.ex-selector__select:focus {
  border-color: #10b981;
}
</style>
