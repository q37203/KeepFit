import { describe, expect, it } from 'vitest'
import { calcExerciseKcal, estimateStrengthDurationMin } from '@/core/met'

describe('met 运动消耗算法测试', () => {
  it('estimateStrengthDurationMin 按每组 2.5 分钟估算且不低于 5 分钟', () => {
    expect(estimateStrengthDurationMin(0)).toBe(5)
    expect(estimateStrengthDurationMin(1)).toBe(5)
    expect(estimateStrengthDurationMin(2)).toBe(5)
    expect(estimateStrengthDurationMin(3)).toBe(8)
    expect(estimateStrengthDurationMin(4)).toBe(10)
    expect(estimateStrengthDurationMin(12)).toBe(30)
  })

  it('calcExerciseKcal 正确计算毛消耗与净消耗', () => {
    // 跑步 MET=9.0, 体重 70kg, 30 分钟 (0.5h)
    // gross = round(9 * 70 * 0.5) = 315
    // net = round((9 - 1) * 70 * 0.5) = 280
    expect(calcExerciseKcal(9.0, 70, 30)).toEqual({
      kcalGross: 315,
      kcalNet: 280,
    })

    // 力量训练 MET=5.0, 体重 65kg, 45 分钟 (0.75h)
    // gross = round(5 * 65 * 0.75) = round(243.75) = 244
    // net = round(4 * 65 * 0.75) = 195
    expect(calcExerciseKcal(5.0, 65, 45)).toEqual({
      kcalGross: 244,
      kcalNet: 195,
    })
  })

  it('calcExerciseKcal 正确处理边界值（MET<=1、时长<=0、体重<=0）', () => {
    // MET <= 1 时净消耗为 0
    expect(calcExerciseKcal(0.9, 70, 60)).toEqual({
      kcalGross: 63,
      kcalNet: 0,
    })
    expect(calcExerciseKcal(8, 70, 0)).toEqual({ kcalGross: 0, kcalNet: 0 })
    expect(calcExerciseKcal(8, 0, 30)).toEqual({ kcalGross: 0, kcalNet: 0 })
    expect(calcExerciseKcal(-2, 70, 30)).toEqual({ kcalGross: 0, kcalNet: 0 })
  })
})
