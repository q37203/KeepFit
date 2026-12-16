import dayjs from 'dayjs'
import { calcDailyBudget } from '@/core/energy'
import { MUSCLES } from '@/core/muscles'
import { calcCompletedSets7d, getTargetWeeklySets } from '@/core/recommend/workout'
import type {
  BodyLog,
  ExerciseLog,
  FoodLog,
  GoalConfig,
  MuscleGroup,
  Profile,
} from '@/types/models'

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export interface WeightTrendSeries {
  dates: string[]
  labels: string[]
  weights: number[]
  ma7: number[]
  latestWeight?: number
  delta7d?: number
}

/**
 * 构建体重趋势与 7 日移动均线序列
 */
export function buildWeightTrend(bodyLogs: BodyLog[], days = 30): WeightTrendSeries {
  // 同一天保留 updatedAt 最新的一条有效体重记录
  const byDate = new Map<string, BodyLog>()
  for (const log of bodyLogs) {
    if (log.deleted) continue
    if (typeof log.weightKg !== 'number' || !Number.isFinite(log.weightKg) || log.weightKg <= 0) {
      continue
    }
    const prev = byDate.get(log.date)
    if (!prev || log.updatedAt >= prev.updatedAt) {
      byDate.set(log.date, log)
    }
  }

  const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date))
  if (sorted.length === 0) {
    return { dates: [], labels: [], weights: [], ma7: [] }
  }

  const latestDate = dayjs(sorted[sorted.length - 1]!.date)
  const cutoffDate = latestDate.subtract(Math.max(1, days) - 1, 'day').format('YYYY-MM-DD')
  const sliced = sorted.filter((item) => item.date >= cutoffDate)

  const dates: string[] = []
  const labels: string[] = []
  const weights: number[] = []
  const ma7: number[] = []

  for (const item of sliced) {
    const itemDay = dayjs(item.date)
    const winStart = itemDay.subtract(6, 'day').format('YYYY-MM-DD')
    const windowPoints = sorted.filter((p) => p.date >= winStart && p.date <= item.date)
    const avg =
      windowPoints.reduce((sum, p) => sum + (p.weightKg ?? 0), 0) /
      Math.max(1, windowPoints.length)

    dates.push(item.date)
    labels.push(item.date.slice(5))
    weights.push(round1(item.weightKg!))
    ma7.push(round1(avg))
  }

  const latestWeight = weights[weights.length - 1]
  const ref7dDate = latestDate.subtract(7, 'day').format('YYYY-MM-DD')
  const earlierPoints = sorted.filter((p) => p.date <= ref7dDate)
  const compareBase =
    earlierPoints.length > 0 ? earlierPoints[earlierPoints.length - 1]!.weightKg : weights[0]
  const delta7d =
    latestWeight !== undefined && compareBase !== undefined && weights.length >= 2
      ? round1(latestWeight - compareBase)
      : undefined

  return {
    dates,
    labels,
    weights,
    ma7,
    latestWeight,
    delta7d,
  }
}

export interface DailyKcalSeries {
  dates: string[]
  labels: string[]
  consumedKcal: number[]
  targetKcal: number[]
  exerciseNetKcal: number[]
}

/**
 * 构建近 N 天每日热量摄入 vs 预算对比序列
 */
export function buildDailyKcalSeries(
  foodLogs: FoodLog[],
  exerciseLogs: ExerciseLog[],
  profile: Profile,
  goal: GoalConfig,
  bodyLogs: BodyLog[],
  days = 14,
  endDate: string = dayjs().format('YYYY-MM-DD'),
): DailyKcalSeries {
  const safeDays = Math.max(1, Math.round(days))
  const end = dayjs(endDate)

  const validBodyLogs = bodyLogs
    .filter((b) => !b.deleted && typeof b.weightKg === 'number' && b.weightKg > 0)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return a.updatedAt - b.updatedAt
    })

  const foodByDate = new Map<string, { kcal: number; protein: number; carb: number; fat: number }>()
  for (const log of foodLogs) {
    if (log.deleted) continue
    const cur = foodByDate.get(log.date) ?? { kcal: 0, protein: 0, carb: 0, fat: 0 }
    cur.kcal += log.kcal || 0
    cur.protein += log.protein || 0
    cur.carb += log.carb || 0
    cur.fat += log.fat || 0
    foodByDate.set(log.date, cur)
  }

  const exByDate = new Map<string, { net: number; gross: number }>()
  for (const log of exerciseLogs) {
    if (log.deleted) continue
    const cur = exByDate.get(log.date) ?? { net: 0, gross: 0 }
    cur.net += log.kcalNet || 0
    cur.gross += log.kcalGross || 0
    exByDate.set(log.date, cur)
  }

  const dates: string[] = []
  const labels: string[] = []
  const consumedKcal: number[] = []
  const targetKcal: number[] = []
  const exerciseNetKcal: number[] = []

  const getWeightOnOrBefore = (date: string): number => {
    let latest = 65
    for (const b of validBodyLogs) {
      if (b.date <= date) {
        latest = b.weightKg!
      } else {
        break
      }
    }
    return latest
  }

  for (let i = safeDays - 1; i >= 0; i--) {
    const d = end.subtract(i, 'day').format('YYYY-MM-DD')
    const consumed = foodByDate.get(d) ?? { kcal: 0, protein: 0, carb: 0, fat: 0 }
    const ex = exByDate.get(d) ?? { net: 0, gross: 0 }
    const weightKg = getWeightOnOrBefore(d)

    const budget = calcDailyBudget({
      profile,
      weightKg,
      mode: goal.mode,
      exerciseNetKcal: ex.net,
      exerciseGrossKcal: ex.gross,
      consumed,
      currentYear: Number(d.slice(0, 4)) || new Date().getFullYear(),
    })

    dates.push(d)
    labels.push(d.slice(5))
    consumedKcal.push(budget.consumedKcal)
    targetKcal.push(budget.targetKcal)
    exerciseNetKcal.push(budget.exerciseNetKcal)
  }

  return {
    dates,
    labels,
    consumedKcal,
    targetKcal,
    exerciseNetKcal,
  }
}

export interface MuscleVolumeItem {
  muscle: MuscleGroup
  name: string
  shortName: string
  completedSets: number
  targetSets: number
  isFocus: boolean
  ratioPct: number
}

/**
 * 构建近 7 天 11 肌群完成组数 vs 目标组数对比序列
 */
export function buildMuscleVolumeSeries(
  recentLogs7d: ExerciseLog[],
  goal: GoalConfig,
  refDate: string = dayjs().format('YYYY-MM-DD'),
): MuscleVolumeItem[] {
  const completedMap = calcCompletedSets7d(recentLogs7d, refDate)
  const focusSet = new Set<MuscleGroup>(goal.focus ?? [])

  return MUSCLES.map((meta) => {
    const completedSets = completedMap[meta.id] ?? 0
    const targetSets = getTargetWeeklySets(meta.id, goal.focus ?? [])
    const ratioPct = Math.min(200, Math.round((completedSets / Math.max(1, targetSets)) * 100))
    return {
      muscle: meta.id,
      name: meta.name,
      shortName: meta.shortName,
      completedSets,
      targetSets,
      isFocus: focusSet.has(meta.id),
      ratioPct,
    }
  })
}

export interface TrackedStrengthExercise {
  exerciseId: string
  exerciseName: string
  sessions: number
  lastDate: string
}

/**
 * 列出历史做过的力量动作（按最近训练时间降序，供统计页下拉切换）
 */
export function listTrackedStrengthExercises(
  allExerciseLogs: ExerciseLog[],
): TrackedStrengthExercise[] {
  const map = new Map<string, TrackedStrengthExercise>()
  for (const log of allExerciseLogs) {
    if (log.deleted || log.kind !== 'strength' || !log.sets || log.sets.length === 0) continue
    const prev = map.get(log.exerciseId)
    if (!prev) {
      map.set(log.exerciseId, {
        exerciseId: log.exerciseId,
        exerciseName: log.exerciseName,
        sessions: 1,
        lastDate: log.date,
      })
    } else {
      prev.sessions += 1
      if (log.date > prev.lastDate) {
        prev.lastDate = log.date
        prev.exerciseName = log.exerciseName
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.lastDate !== a.lastDate) return b.lastDate.localeCompare(a.lastDate)
    return b.sessions - a.sessions
  })
}

export interface StrengthProgressSeries {
  exerciseId: string
  exerciseName: string
  dates: string[]
  labels: string[]
  maxWeightKg: number[]
  estimated1Rm: number[]
  totalVolume: number[]
}

function calcEpley1Rm(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0) return 0
  if (reps === 1) return round1(weightKg)
  return round1(weightKg * (1 + reps / 30))
}

/**
 * 构建指定力量动作的进步曲线（最大单组重量、Epley 估算 1RM、当次总容量）
 */
export function buildStrengthProgress(
  allExerciseLogs: ExerciseLog[],
  exerciseId: string,
): StrengthProgressSeries {
  const matched = allExerciseLogs
    .filter(
      (log) =>
        !log.deleted &&
        log.exerciseId === exerciseId &&
        Array.isArray(log.sets) &&
        log.sets.length > 0,
    )
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return a.updatedAt - b.updatedAt
    })

  if (matched.length === 0) {
    return {
      exerciseId,
      exerciseName: '',
      dates: [],
      labels: [],
      maxWeightKg: [],
      estimated1Rm: [],
      totalVolume: [],
    }
  }

  const byDate = new Map<
    string,
    { maxWeightKg: number; estimated1Rm: number; totalVolume: number }
  >()
  let exerciseName = matched[matched.length - 1]!.exerciseName

  for (const log of matched) {
    exerciseName = log.exerciseName
    let dayMaxW = 0
    let dayMax1Rm = 0
    let dayVol = 0

    for (const s of log.sets ?? []) {
      const w = Number.isFinite(s.weightKg) ? Math.max(0, s.weightKg) : 0
      const r = Number.isFinite(s.reps) ? Math.max(0, s.reps) : 0
      dayMaxW = Math.max(dayMaxW, w)
      dayMax1Rm = Math.max(dayMax1Rm, calcEpley1Rm(w, r))
      dayVol += w * r
    }

    const prev = byDate.get(log.date)
    if (!prev) {
      byDate.set(log.date, {
        maxWeightKg: round1(dayMaxW),
        estimated1Rm: round1(dayMax1Rm),
        totalVolume: Math.round(dayVol),
      })
    } else {
      prev.maxWeightKg = round1(Math.max(prev.maxWeightKg, dayMaxW))
      prev.estimated1Rm = round1(Math.max(prev.estimated1Rm, dayMax1Rm))
      prev.totalVolume = Math.round(prev.totalVolume + dayVol)
    }
  }

  const dates = Array.from(byDate.keys()).sort()
  return {
    exerciseId,
    exerciseName,
    dates,
    labels: dates.map((d) => d.slice(5)),
    maxWeightKg: dates.map((d) => byDate.get(d)!.maxWeightKg),
    estimated1Rm: dates.map((d) => byDate.get(d)!.estimated1Rm),
    totalVolume: dates.map((d) => byDate.get(d)!.totalVolume),
  }
}
