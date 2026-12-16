import { describe, expect, it } from 'vitest'
import { recommendWorkout } from '@/core/recommend/workout'
import type { Exercise, ExerciseLog, GoalConfig, Preferences } from '@/types/models'

const sampleExercises: Exercise[] = [
  {
    id: 'bench_barbell',
    name: '杠铃平板卧推',
    kind: 'strength',
    equipment: ['gym'],
    primary: ['chest'],
    secondary: ['triceps', 'shoulders'],
    met: { low: 3.5, mid: 5.0, high: 6.5 },
    compound: true,
    defaultReps: [8, 12],
  },
  {
    id: 'pushup',
    name: '标准俯卧撑',
    kind: 'strength',
    equipment: ['bodyweight'],
    primary: ['chest'],
    secondary: ['triceps', 'core'],
    met: { low: 3.0, mid: 4.5, high: 6.0 },
    compound: true,
    defaultReps: [10, 15],
  },
  {
    id: 'pullup',
    name: '引体向上',
    kind: 'strength',
    equipment: ['pullup_bar', 'gym'],
    primary: ['back'],
    secondary: ['biceps'],
    met: { low: 3.5, mid: 5.5, high: 7.0 },
    compound: true,
    defaultReps: [6, 10],
  },
  {
    id: 'db_row',
    name: '哑铃单臂划船',
    kind: 'strength',
    equipment: ['dumbbell', 'gym'],
    primary: ['back'],
    secondary: ['biceps', 'forearms'],
    met: { low: 3.2, mid: 4.8, high: 6.2 },
    compound: true,
    defaultReps: [8, 12],
  },
  {
    id: 'db_curl',
    name: '哑铃弯举',
    kind: 'strength',
    equipment: ['dumbbell', 'gym'],
    primary: ['biceps'],
    secondary: ['forearms'],
    met: { low: 2.8, mid: 3.8, high: 5.0 },
    compound: false,
    defaultReps: [10, 15],
  },
  {
    id: 'ohp_db',
    name: '哑铃推举',
    kind: 'strength',
    equipment: ['dumbbell', 'gym'],
    primary: ['shoulders'],
    secondary: ['triceps'],
    met: { low: 3.2, mid: 4.8, high: 6.0 },
    compound: true,
    defaultReps: [8, 12],
  },
  {
    id: 'squat_barbell',
    name: '杠铃深蹲',
    kind: 'strength',
    equipment: ['gym'],
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'core'],
    met: { low: 4.0, mid: 5.8, high: 7.5 },
    compound: true,
    defaultReps: [6, 10],
  },
  {
    id: 'plank',
    name: '平板支撑',
    kind: 'strength',
    equipment: ['bodyweight'],
    primary: ['core'],
    secondary: ['shoulders'],
    met: { low: 2.5, mid: 3.5, high: 4.5 },
    compound: false,
    defaultReps: [12, 20],
  },
  {
    id: 'triceps_dip',
    name: '凳上臂屈伸',
    kind: 'strength',
    equipment: ['bodyweight', 'gym'],
    primary: ['triceps'],
    secondary: ['chest', 'shoulders'],
    met: { low: 3.0, mid: 4.2, high: 5.5 },
    compound: false,
    defaultReps: [10, 15],
  },
  {
    id: 'treadmill_run',
    name: '跑步机慢跑',
    kind: 'cardio',
    equipment: ['gym'],
    primary: ['quads', 'calves'],
    secondary: ['glutes', 'core'],
    met: { low: 5.0, mid: 7.5, high: 10.0 },
    compound: true,
    defaultReps: [1, 1],
  },
  {
    id: 'outdoor_walk',
    name: '户外快走',
    kind: 'cardio',
    equipment: ['outdoor', 'bodyweight'],
    primary: ['quads', 'calves'],
    secondary: ['glutes'],
    met: { low: 3.3, mid: 4.3, high: 5.5 },
    compound: true,
    defaultReps: [1, 1],
  },
]

const baseGoal: GoalConfig = {
  id: 'g1',
  mode: 'cut',
  focus: ['chest', 'back'],
  updatedAt: 1,
}

const basePrefs: Preferences = {
  id: 'p1',
  weeklyDays: 4,
  sessionMin: 60,
  equipment: ['gym', 'dumbbell', 'bodyweight'],
  avoidFoods: [],
  allergens: [],
  likedTags: [],
  updatedAt: 1,
}

describe('workout 训练推荐引擎测试', () => {
  it('连续训练 >= 3 天或本周达标时返回休息日并附轻量恢复建议', () => {
    // 2026-04-16 是周四，周一/周二/周三连续练了 3 天
    const streakLogs: ExerciseLog[] = [
      {
        id: 'l1',
        date: '2026-04-13',
        exerciseId: 'bench_barbell',
        exerciseName: '杠铃平板卧推',
        kind: 'strength',
        durationMin: 15,
        sets: [{ reps: 10, weightKg: 60 }],
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps'],
        kcalGross: 90,
        kcalNet: 72,
        updatedAt: 1,
      },
      {
        id: 'l2',
        date: '2026-04-14',
        exerciseId: 'pullup',
        exerciseName: '引体向上',
        kind: 'strength',
        durationMin: 15,
        sets: [{ reps: 8, weightKg: 0 }],
        primaryMuscles: ['back'],
        secondaryMuscles: ['biceps'],
        kcalGross: 90,
        kcalNet: 72,
        updatedAt: 2,
      },
      {
        id: 'l3',
        date: '2026-04-15',
        exerciseId: 'squat_barbell',
        exerciseName: '杠铃深蹲',
        kind: 'strength',
        durationMin: 15,
        sets: [{ reps: 8, weightKg: 80 }],
        primaryMuscles: ['quads'],
        secondaryMuscles: ['glutes'],
        kcalGross: 100,
        kcalNet: 82,
        updatedAt: 3,
      },
    ]

    const rec = recommendWorkout({
      date: '2026-04-16',
      goal: baseGoal,
      preferences: basePrefs,
      recentLogs7d: streakLogs,
      allExerciseLogs: streakLogs,
      exercises: sampleExercises,
      weightKg: 70,
    })

    expect(rec.isRestDay).toBe(true)
    expect(rec.restReason).toContain('连续训练 3 天')
    expect(rec.strengthItems).toHaveLength(0)
    expect(rec.cardioItem?.intensity).toBe('low')
  })

  it('排除 48 小时内主练肌群、减脂模式预留有氧、并按历史记录给出 +2.5kg 渐进超负荷', () => {
    // 昨天刚练过胸，今天应避开 chest 并优先主练缺口最大的 back；
    // 历史上 5 天前做过哑铃单臂划船且每组均达到上限 12 次 -> 建议 +2.5kg
    const logs: ExerciseLog[] = [
      {
        id: 'recent_chest',
        date: '2026-04-15',
        exerciseId: 'bench_barbell',
        exerciseName: '杠铃平板卧推',
        kind: 'strength',
        durationMin: 15,
        sets: [
          { reps: 10, weightKg: 60 },
          { reps: 10, weightKg: 60 },
          { reps: 10, weightKg: 60 },
          { reps: 10, weightKg: 60 },
        ],
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps', 'shoulders'],
        kcalGross: 90,
        kcalNet: 72,
        updatedAt: 20,
      },
      {
        id: 'old_row',
        date: '2026-04-08',
        exerciseId: 'db_row',
        exerciseName: '哑铃单臂划船',
        kind: 'strength',
        durationMin: 10,
        sets: [
          { reps: 12, weightKg: 20 },
          { reps: 12, weightKg: 20 },
          { reps: 12, weightKg: 20 },
        ],
        primaryMuscles: ['back'],
        secondaryMuscles: ['biceps'],
        kcalGross: 60,
        kcalNet: 48,
        updatedAt: 10,
      },
    ]

    const rec = recommendWorkout({
      date: '2026-04-16',
      goal: baseGoal,
      preferences: basePrefs,
      recentLogs7d: [logs[0]!],
      allExerciseLogs: logs,
      exercises: sampleExercises,
      weightKg: 70,
    })

    expect(rec.isRestDay).toBe(false)
    // 48h 内练过的胸必须被排除
    expect(rec.targetMuscles).not.toContain('chest')
    // 主练缺口最大的 back 应入选
    expect(rec.targetMuscles).toContain('back')
    // 减脂模式且 60 分钟，应预留 15-25 分钟有氧
    expect(rec.cardioItem).toBeDefined()
    expect(rec.cardioItem!.durationMin).toBeGreaterThanOrEqual(15)
    expect(rec.cardioItem!.durationMin).toBeLessThanOrEqual(25)

    // 检查哑铃单臂划船的渐进超负荷 +2.5kg
    const rowItem = rec.strengthItems.find((i) => i.exercise.id === 'db_row')
    expect(rowItem).toBeDefined()
    expect(rowItem?.suggestedWeightKg).toBe(22.5)
    expect(rowItem?.weightHint).toContain('+2.5kg')
  })

  it('支持临时覆盖器械（如只用徒手）与时长', () => {
    const rec = recommendWorkout({
      date: '2026-04-16',
      goal: { ...baseGoal, mode: 'bulk', focus: ['chest', 'core'] },
      preferences: basePrefs,
      recentLogs7d: [],
      allExerciseLogs: [],
      exercises: sampleExercises,
      weightKg: 70,
      overrideEquipment: ['bodyweight'],
      overrideSessionMin: 30,
    })

    expect(rec.isRestDay).toBe(false)
    // 增肌模式不强制安排有氧
    expect(rec.cardioItem).toBeUndefined()
    // 推荐动作均应支持徒手
    expect(rec.strengthItems.length).toBeGreaterThan(0)
    expect(rec.strengthItems.every((i) => i.exercise.equipment.includes('bodyweight'))).toBe(true)
  })
})
