<script setup lang="ts">
import { computed } from 'vue'
import type { DailyBudget } from '@/types/models'

const props = defineProps<{
  budget: DailyBudget
}>()

const SIZE = 188
const STROKE = 14
const RADIUS = (SIZE - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const isOver = computed(() => props.budget.remainingKcal < 0)

const ratio = computed(() => {
  if (props.budget.targetKcal <= 0) return 0
  return Math.max(0, props.budget.consumedKcal / props.budget.targetKcal)
})

const clampedRatio = computed(() => Math.min(1, ratio.value))

const dashOffset = computed(() => CIRCUMFERENCE * (1 - clampedRatio.value))

const ringColor = computed(() => {
  if (isOver.value) return '#ef4444'
  if (ratio.value >= 0.9) return '#f97316'
  return '#10b981'
})

const displayRemaining = computed(() => Math.abs(Math.round(props.budget.remainingKcal)))
</script>

<template>
  <div class="kcal-ring">
    <div class="kcal-ring__chart">
      <svg
        :width="SIZE"
        :height="SIZE"
        :viewBox="`0 0 ${SIZE} ${SIZE}`"
        role="img"
        :aria-label="isOver ? `已超标 ${displayRemaining} 千卡` : `还可摄入 ${displayRemaining} 千卡`"
      >
        <circle
          class="kcal-ring__track"
          :cx="SIZE / 2"
          :cy="SIZE / 2"
          :r="RADIUS"
          :stroke-width="STROKE"
        />
        <circle
          class="kcal-ring__progress"
          :cx="SIZE / 2"
          :cy="SIZE / 2"
          :r="RADIUS"
          :stroke-width="STROKE"
          :stroke="ringColor"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
          :transform="`rotate(-90 ${SIZE / 2} ${SIZE / 2})`"
        />
      </svg>

      <div class="kcal-ring__center">
        <div class="kcal-ring__label" :class="{ 'is-over': isOver }">
          {{ isOver ? '已超标' : '还可摄入' }}
        </div>
        <div class="kcal-ring__value" :class="{ 'is-over': isOver }">
          {{ displayRemaining }}
        </div>
        <div class="kcal-ring__unit">kcal</div>
      </div>
    </div>

    <div class="kcal-ring__stats">
      <div class="stat-col">
        <div class="stat-col__label">今日预算</div>
        <div class="stat-col__value">{{ Math.round(budget.targetKcal) }}</div>
        <div class="stat-col__sub">基础 {{ Math.round(budget.baseTdee) }}</div>
      </div>
      <div class="stat-col__divider"></div>
      <div class="stat-col">
        <div class="stat-col__label">已摄入</div>
        <div class="stat-col__value" :class="{ 'is-over': isOver }">
          {{ Math.round(budget.consumedKcal) }}
        </div>
        <div class="stat-col__sub">{{ Math.round(ratio * 100) }}% 进度</div>
      </div>
      <div class="stat-col__divider"></div>
      <div class="stat-col">
        <div class="stat-col__label">运动消耗</div>
        <div class="stat-col__value is-accent">
          +{{ Math.round(budget.exerciseNetKcal) }}
        </div>
        <div class="stat-col__sub">毛消耗 {{ Math.round(budget.exerciseGrossKcal) }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.kcal-ring {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.kcal-ring__chart {
  position: relative;
  width: 188px;
  height: 188px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.kcal-ring__track {
  fill: none;
  stroke: #eef2f6;
}

.kcal-ring__progress {
  fill: none;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.45s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.25s ease;
}

.kcal-ring__center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
}

.kcal-ring__label {
  font-size: 13px;
  color: #64748b;
  font-weight: 500;
}

.kcal-ring__label.is-over {
  color: #ef4444;
  font-weight: 600;
}

.kcal-ring__value {
  font-size: 36px;
  line-height: 1.1;
  font-weight: 800;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
  margin: 2px 0;
}

.kcal-ring__value.is-over {
  color: #ef4444;
}

.kcal-ring__unit {
  font-size: 12px;
  color: #94a3b8;
  font-weight: 600;
}

.kcal-ring__stats {
  width: 100%;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #f1f5f9;
  display: grid;
  grid-template-columns: 1fr 1px 1fr 1px 1fr;
  align-items: center;
}

.stat-col {
  text-align: center;
  padding: 0 4px;
}

.stat-col__label {
  font-size: 12px;
  color: #64748b;
}

.stat-col__value {
  font-size: 18px;
  font-weight: 700;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
  margin: 2px 0;
}

.stat-col__value.is-accent {
  color: #10b981;
}

.stat-col__value.is-over {
  color: #ef4444;
}

.stat-col__sub {
  font-size: 11px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}

.stat-col__divider {
  width: 1px;
  height: 30px;
  background: #e2e8f0;
}
</style>
