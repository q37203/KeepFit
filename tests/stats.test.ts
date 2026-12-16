import { describe, expect, it } from 'vitest'
import {
  buildDailyKcalSeries,
  buildMuscleVolumeSeries,
  buildStrengthProgress,
  buildWeightTrend,
  listTrackedStrengthExercises,
} from '@/core/stats'
import type { BodyLog, ExerciseLog, FoodLog, GoalConfig, Profile } from '@/types/models'

const profile: Profile = {
  id: 'p1',
  sex: 'male',
  birthYear: 1996,
  heightCm: 175,
  neatLevel: 1.375,
  updatedAt: 1,
}

const goal: GoalConfig = {
  id: 'g1',
  mode: 'cut',
  focus: ['chest', 'back'],
  updatedAt: 1,
}

describe('stats 统计图表数据计算测试', () => {
  it('buildWeightTrend 同日去重并正确计算 7 日移动均线与变化值', () => {
    const logs: BodyLog[] = [
      { id: 'b1', date: '2026-04-01', weightKg: 72.0, updatedAt: 10 },
      { id: 'b2', date: '2026-04-01', weightKg: 71.8, updatedAt: 20 }, // 同日更新
      { id: 'b3', date: '2026-04-04', weightKg: 71.2, updatedAt: 30 },
      { id: 'b4', date: '2026-04-08', weightKg: 70.6, updatedAt: 40 },
    ]

    const trend = buildWeightTrend(logs, 30)
    expect(trend.dates).toEqual(['2026-04-01', '2026-04-04', '2026-04-08'])
    expect(trend.weights).toEqual([71.8, 71.2, 70.6])
    // 04-04 往前 7 天包含 04-01 和 04-04 -> (71.8+71.2)/2 = 71.5
    expect(trend.ma7[1]).toBe(71.5)
    // 04-08 往前 7 天(04-02~04-08)包含 04-04 和 04-08 -> (71.2+70.6)/2 = 70.9
    expect(trend.ma7[2]).toBe(70.9)
    expect(trend.latestWeight).toBe(70.6)
    expect(trend.delta7d).toBe(-1.2)
  })

  it('buildDailyKcalSeries 准确聚合每日摄入、运动净消耗与预算', () => {
    const foodLogs: FoodLog[] = [
      {
        id: 'f1',
        date: '2026-04-16',
        meal: 'lunch',
        foodId: 'rice',
        foodName: '米饭',
        qty: 1,
        unit: '碗',
        grams: 200,
        kcal: 500,
        protein: 20,
        carb: 80,
        fat: 5,
        updatedAt: 1,
      },
    ]
    const exLogs: ExerciseLog[] = [
      {
        id: 'e1',
        date: '2026-04-16',
        exerciseId: 'run',
        exerciseName: '跑步',
        kind: 'cardio',
        durationMin: 30,
        primaryMuscles: ['quads'],
        secondaryMuscles: ['calves'],
        kcalGross: 350,
        kcalNet: 300,
        updatedAt: 1,
      },
    ]
    const bodyLogs: BodyLog[] = [{ id: 'b1', date: '2026-04-10', weightKg: 70, updatedAt: 1 }]

    const series = buildDailyKcalSeries(foodLogs, exLogs, profile, goal, bodyLogs, 7, '2026-04-16')
    expect(series.dates).toHaveLength(7)
    expect(series.dates[6]).toBe('2026-04-16')
    expect(series.consumedKcal[6]).toBe(500)
    expect(series.exerciseNetKcal[6]).toBe(300)
    // 当日有 300 净运动消耗，预算应比无运动的前一天高 300
    expect(series.targetKcal[6]! - series.targetKcal[5]!).toBe(300)
  })

  it('buildMuscleVolumeSeries 返回 11 肌群完成组数（主1/辅0.5）与目标组数', () => {
    const exLogs: ExerciseLog[] = [
      {
        id: 'e1',
        date: '2026-04-15',
        exerciseId: 'bench',
        exerciseName: '卧推',
        kind: 'strength',
        durationMin: 10,
        sets: [
          { reps: 10, weightKg: 60 },
          { reps: 10, weightKg: 60 },
          { reps: 10, weightKg: 60 },
          { reps: 10, weightKg: 60 },
        ],
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps', 'shoulders'],
        kcalGross: 60,
        kcalNet: 48,
        updatedAt: 1,
      },
    ]

    const volumes = buildMuscleVolumeSeries(exLogs, goal, '2026-04-16')
    expect(volumes).toHaveLength(11)
    const chest = volumes.find((v) => v.muscle === 'chest')
    const triceps = volumes.find((v) => v.muscle === 'triceps')
    expect(chest?.completedSets).toBe(4)
    expect(chest?.targetSets).toBe(16)
    expect(chest?.isFocus).toBe(true)
    expect(triceps?.completedSets).toBe(2)
    expect(triceps?.targetSets).toBe(6)
  })

  it('listTrackedStrengthExercises 与 buildStrengthProgress 计算最大重量与估算 1RM', () => {
    const exLogs: ExerciseLog[] = [
      {
        id: 'e1',
        date: '2026-04-01',
        exerciseId: 'bench',
        exerciseName: '杠铃卧推',
        kind: 'strength',
        durationMin: 10,
        sets: [
          { reps: 10, weightKg: 60 },
          { reps: 8, weightKg: 65 },
        ],
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps'],
        kcalGross: 60,
        kcalNet: 48,
        updatedAt: 1,
      },
      {
        id: 'e2',
        date: '2026-04-10',
        exerciseId: 'bench',
        exerciseName: '杠铃卧推',
        kind: 'strength',
        durationMin: 10,
        sets: [{ reps: 6, weightKg: 75 }],
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps'],
        kcalGross: 65,
        kcalNet: 52,
        updatedAt: 2,
      },
    ]

    const list = listTrackedStrengthExercises(exLogs)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ exerciseId: 'bench', sessions: 2, lastDate: '2026-04-10' })

    const progress = buildStrengthProgress(exLogs, 'bench')
    expect(progress.dates).toEqual(['2026-04-01', '2026-04-10'])
    expect(progress.maxWeightKg).toEqual([65, 75])
    // 65 * (1 + 8/30) = 82.33 -> 82.3; 75 * (1 + 6/30) = 90.0
    expect(progress.estimated1Rm).toEqual([82.3, 90])
  })
})
