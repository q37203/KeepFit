import dayjs from 'dayjs'
import { calcExerciseKcal, estimateStrengthDurationMin } from '@/core/met'
import { getMuscleName, MUSCLE_ORDER } from '@/core/muscles'
import type {
  Exercise,
  ExerciseLog,
  GoalConfig,
  MuscleGroup,
  Preferences,
  WorkoutRecExercise,
  WorkoutRecommendation,
} from '@/types/models'

export interface RecommendWorkoutParams {
  date: string
  goal: GoalConfig
  preferences: Preferences
  recentLogs7d: ExerciseLog[]
  allExerciseLogs: ExerciseLog[]
  exercises: Exercise[]
  weightKg: number
  overrideEquipment?: string[]
  overrideSessionMin?: number
}

const MAJOR_MUSCLES = new Set<MuscleGroup>([
  'chest',
  'back',
  'shoulders',
  'glutes',
  'quads',
  'hamstrings',
])

const SYNERGY_MAP: Record<MuscleGroup, MuscleGroup[]> = {
  chest: ['shoulders', 'triceps', 'core'],
  shoulders: ['chest', 'triceps', 'back', 'core'],
  triceps: ['chest', 'shoulders'],
  back: ['biceps', 'forearms', 'shoulders', 'core'],
  biceps: ['back', 'forearms'],
  forearms: ['back', 'biceps'],
  core: ['chest', 'back', 'quads', 'glutes'],
  quads: ['glutes', 'hamstrings', 'calves', 'core'],
  glutes: ['quads', 'hamstrings', 'calves', 'core'],
  hamstrings: ['glutes', 'quads', 'calves'],
  calves: ['quads', 'hamstrings', 'glutes'],
}

export function getTargetWeeklySets(muscle: MuscleGroup, focusMuscles: MuscleGroup[]): number {
  if (focusMuscles.includes(muscle)) {
    return 16
  }
  if (MAJOR_MUSCLES.has(muscle)) {
    return 8
  }
  if (muscle === 'forearms') {
    return 4
  }
  return 6
}

function dedupeActiveLogs(a: ExerciseLog[], b: ExerciseLog[]): ExerciseLog[] {
  const map = new Map<string, ExerciseLog>()
  for (const log of [...a, ...b]) {
    if (!log || log.deleted) continue
    map.set(log.id, log)
  }
  return Array.from(map.values())
}

function getMondayDate(date: string): string {
  const d = dayjs(date)
  const offsetFromMonday = (d.day() + 6) % 7
  return d.subtract(offsetFromMonday, 'day').format('YYYY-MM-DD')
}

function calcConsecutiveDaysBefore(date: string, trainedDates: Set<string>): number {
  let streak = 0
  let cursor = dayjs(date).subtract(1, 'day')
  while (trainedDates.has(cursor.format('YYYY-MM-DD'))) {
    streak++
    cursor = cursor.subtract(1, 'day')
    if (streak >= 14) break
  }
  return streak
}

function countLogSets(log: ExerciseLog): number {
  if (log.sets && log.sets.length > 0) {
    return log.sets.length
  }
  if (log.kind === 'strength') {
    return Math.max(1, Math.round(log.durationMin / 2.5))
  }
  return 0
}

export function calcCompletedSets7d(
  logs: ExerciseLog[],
  refDate: string,
): Record<MuscleGroup, number> {
  const result = MUSCLE_ORDER.reduce(
    (acc, m) => {
      acc[m] = 0
      return acc
    },
    {} as Record<MuscleGroup, number>,
  )

  const ref = dayjs(refDate)
  for (const log of logs) {
    if (log.deleted || log.kind !== 'strength') continue
    const diff = ref.diff(dayjs(log.date), 'day')
    if (diff < 0 || diff > 6) continue

    const sets = countLogSets(log)
    if (sets <= 0) continue

    for (const m of log.primaryMuscles ?? []) {
      result[m] = Math.round((result[m] + sets) * 10) / 10
    }
    for (const m of log.secondaryMuscles ?? []) {
      result[m] = Math.round((result[m] + sets * 0.5) * 10) / 10
    }
  }

  return result
}

function getMusclesTrainedWithin48h(logs: ExerciseLog[], refDate: string): Set<MuscleGroup> {
  const recovering = new Set<MuscleGroup>()
  const ref = dayjs(refDate)
  for (const log of logs) {
    if (log.deleted || log.kind !== 'strength') continue
    const diff = ref.diff(dayjs(log.date), 'day')
    if (diff >= 0 && diff <= 1) {
      for (const m of log.primaryMuscles ?? []) {
        recovering.add(m)
      }
    }
  }
  return recovering
}

function pickCardioExercise(
  exercises: Exercise[],
  equipSet: Set<string>,
  preferLowIntensity: boolean,
): Exercise | undefined {
  const candidates = exercises.filter((ex) => ex.kind === 'cardio' || ex.kind === 'sport')
  if (candidates.length === 0) return undefined

  const matchedEquip = candidates.filter((ex) => ex.equipment.some((e) => equipSet.has(e)))
  const pool = matchedEquip.length > 0 ? matchedEquip : candidates

  const sorted = [...pool].sort((a, b) => {
    if (preferLowIntensity) {
      // 休息日优先轻度步行/散步/低 MET
      const aWalk = a.name.includes('走') || a.name.includes('散步') ? 0 : 1
      const bWalk = b.name.includes('走') || b.name.includes('散步') ? 0 : 1
      if (aWalk !== bWalk) return aWalk - bWalk
      return a.met.low - b.met.low
    }
    // 减脂有氧优先 cardio 类型且中等 MET 适中（5.5~8.5）
    const aKind = a.kind === 'cardio' ? 0 : 1
    const bKind = b.kind === 'cardio' ? 0 : 1
    if (aKind !== bKind) return aKind - bKind
    return Math.abs(a.met.mid - 7.0) - Math.abs(b.met.mid - 7.0)
  })

  return sorted[0]
}

function findLatestLogForExercise(
  allLogs: ExerciseLog[],
  exerciseId: string,
  beforeOrOnDate: string,
): ExerciseLog | undefined {
  const matches = allLogs
    .filter(
      (log) =>
        !log.deleted &&
        log.exerciseId === exerciseId &&
        log.date <= beforeOrOnDate &&
        Array.isArray(log.sets) &&
        log.sets.length > 0,
    )
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date)
      return b.updatedAt - a.updatedAt
    })
  return matches[0]
}

function buildWeightSuggestion(
  exercise: Exercise,
  lastLog: ExerciseLog | undefined,
): { suggestedWeightKg?: number; weightHint: string } {
  const [minReps, maxReps] = exercise.defaultReps

  if (!lastLog?.sets || lastLog.sets.length === 0) {
    const isBodyweightOnly =
      exercise.equipment.length === 1 && exercise.equipment[0] === 'bodyweight'
    if (isBodyweightOnly) {
      return {
        suggestedWeightKg: 0,
        weightHint: `首次记录，徒手完成 ${minReps}-${maxReps} 次标准动作`,
      }
    }
    return {
      weightHint: `首次记录，建议选择能标准完成 ${minReps}-${maxReps} 次的中等重量`,
    }
  }

  const allReachedTop = lastLog.sets.every((s) => s.reps >= maxReps)
  const workingWeight = Math.max(...lastLog.sets.map((s) => s.weightKg))

  if (workingWeight <= 0) {
    if (allReachedTop) {
      return {
        suggestedWeightKg: 0,
        weightHint: `上次徒手全部达到 ${maxReps} 次，可放慢离心节奏或进阶负重`,
      }
    }
    return {
      suggestedWeightKg: 0,
      weightHint: `继续徒手练习，争取每组稳定完成 ${maxReps} 次`,
    }
  }

  if (allReachedTop) {
    const nextWeight = Math.round((workingWeight + 2.5) * 2) / 2
    return {
      suggestedWeightKg: nextWeight,
      weightHint: `上次每组均 ≥ ${maxReps} 次，渐进超负荷 +2.5kg（建议 ${nextWeight}kg）`,
    }
  }

  return {
    suggestedWeightKg: workingWeight,
    weightHint: `保持上次工作重量 ${workingWeight}kg，争取每组补满 ${maxReps} 次`,
  }
}

export function recommendWorkout(params: RecommendWorkoutParams): WorkoutRecommendation {
  const {
    date,
    goal,
    preferences,
    recentLogs7d,
    allExerciseLogs,
    exercises,
    weightKg,
    overrideEquipment,
    overrideSessionMin,
  } = params

  const safeWeight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 65
  const effectiveEquipment =
    overrideEquipment && overrideEquipment.length > 0
      ? overrideEquipment
      : preferences.equipment.length > 0
        ? preferences.equipment
        : ['bodyweight']
  const equipSet = new Set(effectiveEquipment)
  const sessionMin = Math.max(15, Math.round(overrideSessionMin ?? preferences.sessionMin ?? 60))

  const combinedLogs = dedupeActiveLogs(allExerciseLogs, recentLogs7d)

  // 1. 统计本周（周一至 date）已练天数 & 截至昨天的连续训练天数
  const weekStart = getMondayDate(date)
  const trainedDatesAll = new Set<string>()
  const trainedDatesThisWeek = new Set<string>()

  for (const log of combinedLogs) {
    if (log.date <= date) {
      trainedDatesAll.add(log.date)
      if (log.date >= weekStart) {
        trainedDatesThisWeek.add(log.date)
      }
    }
  }

  const weekTrainedDays = trainedDatesThisWeek.size
  const consecutiveBeforeToday = calcConsecutiveDaysBefore(date, trainedDatesAll)

  const hitWeeklyCap = preferences.weeklyDays > 0 && weekTrainedDays >= preferences.weeklyDays
  const hitStreakCap = consecutiveBeforeToday >= 3

  if (hitWeeklyCap || hitStreakCap) {
    const restReason = hitStreakCap
      ? `已连续训练 ${consecutiveBeforeToday} 天，建议今天安排主动恢复日，避免中枢与肌群过度疲劳。`
      : `本周已完成 ${weekTrainedDays}/${preferences.weeklyDays} 天训练目标，建议充分休息促进肌肉修复与超量恢复。`

    const recoveryCardio = pickCardioExercise(exercises, equipSet, true)
    const recoveryMin = 20
    const cardioItem = recoveryCardio
      ? {
          exercise: recoveryCardio,
          durationMin: recoveryMin,
          intensity: 'low' as const,
          estimatedNetKcal: calcExerciseKcal(recoveryCardio.met.low, safeWeight, recoveryMin)
            .kcalNet,
          reason: '休息日安排 20 分钟低强度散步/拉伸，促进血液循环、加速乳酸清除',
        }
      : undefined

    return {
      date,
      isRestDay: true,
      restReason,
      targetMuscles: [],
      strengthItems: [],
      cardioItem,
      totalEstimatedMin: cardioItem ? cardioItem.durationMin : 0,
      totalEstimatedNetKcal: cardioItem ? cardioItem.estimatedNetKcal : 0,
      summaryReasons: [
        restReason,
        '可进行 15–20 分钟轻度散步、泡沫轴放松或全身静态拉伸，保证充足睡眠与蛋白摄入。',
      ],
    }
  }

  // 2. 计算近 7 天已完成组数、目标组数，并排除 48 小时内主练肌群
  const completedSets7d = calcCompletedSets7d(combinedLogs, date)
  const recovering48h = getMusclesTrainedWithin48h(combinedLogs, date)
  const focusSet = new Set<MuscleGroup>(goal.focus ?? [])

  const scoredMuscles = MUSCLE_ORDER.map((muscle) => {
    const target = getTargetWeeklySets(muscle, goal.focus ?? [])
    const completed = completedSets7d[muscle] ?? 0
    const deficit = Math.max(0, target - completed)
    const isFocus = focusSet.has(muscle)
    const weightFactor = isFocus ? 2.0 : 1.0
    const baseScore = (deficit > 0 ? deficit : 0.5) * weightFactor
    return {
      muscle,
      target,
      completed,
      deficit,
      isFocus,
      baseScore,
      inRecovery: recovering48h.has(muscle),
    }
  })

  const availablePool = scoredMuscles.filter((m) => !m.inRecovery)
  const selectionPool = availablePool.length > 0 ? availablePool : scoredMuscles
  selectionPool.sort((a, b) => b.baseScore - a.baseScore)

  const targetCount = sessionMin <= 35 ? 2 : 3
  const selectedInfos: typeof selectionPool = []

  if (selectionPool.length > 0) {
    const primaryPick = selectionPool[0]!
    selectedInfos.push(primaryPick)

    const remaining = selectionPool.slice(1)
    const synergyPeers = new Set(SYNERGY_MAP[primaryPick.muscle] ?? [])

    remaining.sort((a, b) => {
      const scoreA = a.baseScore * (synergyPeers.has(a.muscle) ? 1.35 : 1.0)
      const scoreB = b.baseScore * (synergyPeers.has(b.muscle) ? 1.35 : 1.0)
      return scoreB - scoreA
    })

    for (const candidate of remaining) {
      if (selectedInfos.length >= targetCount) break
      selectedInfos.push(candidate)
    }
  }

  const targetMuscles = selectedInfos.map((i) => i.muscle)

  // 3. 按时间预算分配有氧（cut 模式预留 15-25 分钟）与力量组数
  let cardioItem: WorkoutRecommendation['cardioItem']
  let cardioMin = 0

  if (goal.mode === 'cut' && sessionMin >= 35) {
    const cardioEx = pickCardioExercise(exercises, equipSet, false)
    if (cardioEx) {
      cardioMin = Math.min(25, Math.max(15, Math.round(sessionMin * 0.3)))
      const cardioKcal = calcExerciseKcal(cardioEx.met.mid, safeWeight, cardioMin)
      cardioItem = {
        exercise: cardioEx,
        durationMin: cardioMin,
        intensity: 'mid',
        estimatedNetKcal: cardioKcal.kcalNet,
        reason: `当前处于减脂模式，预留 ${cardioMin} 分钟中等强度有氧扩大安全热量缺口`,
      }
    }
  }

  const strengthTimeBudget = Math.max(15, sessionMin - cardioMin)
  const totalSetsBudget = Math.max(6, Math.min(24, Math.round(strengthTimeBudget / 2.5)))

  // 4. 按可用器械为目标部位选动作（复合动作优先）
  const strengthExercises = exercises.filter((ex) => ex.kind === 'strength')
  const matchedStrength = strengthExercises.filter((ex) =>
    ex.equipment.some((e) => equipSet.has(e)),
  )

  const usedExerciseIds = new Set<string>()
  const pickedWithMuscle: Array<{
    exercise: Exercise
    muscleInfo: (typeof selectedInfos)[number]
  }> = []

  const maxExercisesPerMuscle = totalSetsBudget >= 14 ? 2 : 1

  for (const info of selectedInfos) {
    const primaryMatches = matchedStrength.filter(
      (ex) => !usedExerciseIds.has(ex.id) && ex.primary.includes(info.muscle),
    )
    // 若当前器械下完全没有匹配该肌群的动作，回退到徒手动作
    const fallbackMatches =
      primaryMatches.length > 0
        ? primaryMatches
        : strengthExercises.filter(
            (ex) =>
              !usedExerciseIds.has(ex.id) &&
              ex.primary.includes(info.muscle) &&
              ex.equipment.includes('bodyweight'),
          )

    const ranked = [...fallbackMatches].sort((a, b) => {
      // 复合动作优先
      if (a.compound !== b.compound) return a.compound ? -1 : 1
      // 优先能兼顾今日其他目标部位的动作
      const aOverlap = a.secondary.filter((m) => targetMuscles.includes(m)).length
      const bOverlap = b.secondary.filter((m) => targetMuscles.includes(m)).length
      if (bOverlap !== aOverlap) return bOverlap - aOverlap
      // 优先匹配用户主器械（非 bodyweight 优先于 bodyweight，除非只选了 bodyweight）
      const aNonBw = a.equipment.some((e) => e !== 'bodyweight' && equipSet.has(e)) ? 1 : 0
      const bNonBw = b.equipment.some((e) => e !== 'bodyweight' && equipSet.has(e)) ? 1 : 0
      return bNonBw - aNonBw
    })

    const countForMuscle =
      info.isFocus || info.deficit >= 6 ? Math.min(maxExercisesPerMuscle, ranked.length) : Math.min(1, ranked.length)

    for (let i = 0; i < countForMuscle; i++) {
      const chosen = ranked[i]
      if (!chosen) break
      usedExerciseIds.add(chosen.id)
      pickedWithMuscle.push({ exercise: chosen, muscleInfo: info })
    }
  }

  // 为选出的动作分配组数（每动作 3~4 组，契合总组数预算）
  const strengthItems: WorkoutRecExercise[] = []
  let remainingSets = totalSetsBudget

  for (let i = 0; i < pickedWithMuscle.length; i++) {
    const entry = pickedWithMuscle[i]!
    const leftCount = pickedWithMuscle.length - i
    const avgSets = Math.round(remainingSets / leftCount)
    const sets = Math.max(
      2,
      Math.min(entry.exercise.compound ? 4 : 3, Math.max(3, avgSets)),
    )
    remainingSets = Math.max(0, remainingSets - sets)

    const estimatedMin = estimateStrengthDurationMin(sets)
    const estimatedNetKcal = calcExerciseKcal(
      entry.exercise.met.mid,
      safeWeight,
      estimatedMin,
    ).kcalNet

    const lastLog = findLatestLogForExercise(combinedLogs, entry.exercise.id, date)
    const { suggestedWeightKg, weightHint } = buildWeightSuggestion(entry.exercise, lastLog)

    const muscleName = getMuscleName(entry.muscleInfo.muscle)
    const tagText = entry.muscleInfo.isFocus ? '主练部位' : '维持部位'
    const compoundText = entry.exercise.compound ? '复合主项优先安排' : '孤立精细强化'
    const reason = `${muscleName}（${tagText}）近 7 天完成 ${entry.muscleInfo.completed}/${entry.muscleInfo.target} 组，${compoundText}`

    strengthItems.push({
      exercise: entry.exercise,
      sets,
      repsRange: entry.exercise.defaultReps,
      suggestedWeightKg,
      weightHint,
      reason,
      estimatedMin,
      estimatedNetKcal,
    })
  }

  const totalStrengthMin = strengthItems.reduce((sum, item) => sum + item.estimatedMin, 0)
  const totalStrengthNetKcal = strengthItems.reduce((sum, item) => sum + item.estimatedNetKcal, 0)
  const totalEstimatedMin = totalStrengthMin + (cardioItem?.durationMin ?? 0)
  const totalEstimatedNetKcal = totalStrengthNetKcal + (cardioItem?.estimatedNetKcal ?? 0)

  const summaryReasons: string[] = []
  if (targetMuscles.length > 0) {
    summaryReasons.push(
      `今日优先安排 ${targetMuscles.map(getMuscleName).join(' + ')}，兼顾周容量缺口与推/拉/腿协同。`,
    )
  }
  if (recovering48h.size > 0) {
    summaryReasons.push(
      `已自动避开 48 小时内主练过的部位：${Array.from(recovering48h).map(getMuscleName).join('、')}。`,
    )
  }
  if (cardioItem) {
    summaryReasons.push(
      `减脂模式搭配 ${cardioItem.exercise.name} ${cardioItem.durationMin} 分钟，预计总净消耗约 ${totalEstimatedNetKcal} kcal。`,
    )
  } else {
    summaryReasons.push(
      `按 ${sessionMin} 分钟可用时长分配 ${strengthItems.length} 个动作，预计净消耗约 ${totalEstimatedNetKcal} kcal。`,
    )
  }

  return {
    date,
    isRestDay: false,
    targetMuscles,
    strengthItems,
    cardioItem,
    totalEstimatedMin,
    totalEstimatedNetKcal,
    summaryReasons,
  }
}
