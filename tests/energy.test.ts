import { describe, expect, it } from 'vitest'
import { calcBmr, calcDailyBudget } from '@/core/energy'
import type { Profile } from '@/types/models'

const maleProfile: Profile = {
  id: 'p1',
  sex: 'male',
  birthYear: 1996,
  heightCm: 175,
  neatLevel: 1.375,
  updatedAt: 1,
}

const femaleProfile: Profile = {
  id: 'p2',
  sex: 'female',
  birthYear: 1996,
  heightCm: 162,
  neatLevel: 1.2,
  updatedAt: 1,
}

describe('energy 算法测试', () => {
  it('calcBmr 正确按 Mifflin-St Jeor 公式计算男女基础代谢', () => {
    // 男 30岁, 70kg, 175cm: 10*70 + 6.25*175 - 5*30 + 5 = 700 + 1093.75 - 150 + 5 = 1648.75 -> 1649
    expect(calcBmr(maleProfile, 70, 2026)).toBe(1649)

    // 女 30岁, 55kg, 162cm: 10*55 + 6.25*162 - 5*30 - 161 = 550 + 1012.5 - 150 - 161 = 1251.5 -> 1252
    expect(calcBmr(femaleProfile, 55, 2026)).toBe(1252)
  })

  it('calcDailyBudget 正确计算减脂/增肌/维持目标与宏量营养素', () => {
    // 减脂模式 (-400), 蛋白 2.0g/kg
    const cut = calcDailyBudget({
      profile: maleProfile,
      weightKg: 70,
      mode: 'cut',
      exerciseNetKcal: 300,
      exerciseGrossKcal: 360,
      consumed: { kcal: 1500, protein: 110.45, carb: 150.24, fat: 45.12 },
      currentYear: 2026,
    })

    // bmr=1649, baseTdee=round(1649*1.375)=2267
    // targetKcal=2267 + 300 - 400 = 2167
    expect(cut.bmr).toBe(1649)
    expect(cut.baseTdee).toBe(2267)
    expect(cut.targetKcal).toBe(2167)
    expect(cut.proteinG).toBe(140)
    // fatG = max(round(70*0.8)=56, round(2167*0.25/9)=60) = 60
    expect(cut.fatG).toBe(60)
    // carbG = round((2167 - 140*4 - 60*9)/4) = round((2167 - 560 - 540)/4) = round(266.75) = 267
    expect(cut.carbG).toBe(267)
    expect(cut.remainingKcal).toBe(667)
    expect(cut.consumedProteinG).toBe(110.5)
    expect(cut.consumedCarbG).toBe(150.2)
    expect(cut.consumedFatG).toBe(45.1)

    // 增肌模式 (+250), 蛋白 1.8g/kg
    const bulk = calcDailyBudget({
      profile: maleProfile,
      weightKg: 70,
      mode: 'bulk',
      exerciseNetKcal: 200,
      exerciseGrossKcal: 260,
      consumed: { kcal: 0, protein: 0, carb: 0, fat: 0 },
      currentYear: 2026,
    })
    expect(bulk.targetKcal).toBe(2267 + 200 + 250)
    expect(bulk.proteinG).toBe(Math.round(70 * 1.8))

    // 维持模式 (0), 蛋白 1.6g/kg
    const maintain = calcDailyBudget({
      profile: maleProfile,
      weightKg: 70,
      mode: 'maintain',
      exerciseNetKcal: 0,
      exerciseGrossKcal: 0,
      consumed: { kcal: 2500, protein: 120, carb: 300, fat: 80 },
      currentYear: 2026,
    })
    expect(maintain.targetKcal).toBe(2267)
    expect(maintain.proteinG).toBe(Math.round(70 * 1.6))
    expect(maintain.remainingKcal).toBe(2267 - 2500)
  })

  it('calcDailyBudget 遵守 1200 kcal 最低安全下限与手动覆盖值', () => {
    // 极低基础代谢 + 减脂模式触发 1200 下限
    const lowFloor = calcDailyBudget({
      profile: femaleProfile,
      weightKg: 42,
      mode: 'cut',
      exerciseNetKcal: 0,
      exerciseGrossKcal: 0,
      consumed: { kcal: 800, protein: 60, carb: 90, fat: 25 },
      currentYear: 2026,
    })
    expect(lowFloor.targetKcal).toBe(1200)

    // 手动覆盖热量与蛋白质优先
    const overridden = calcDailyBudget({
      profile: {
        ...maleProfile,
        kcalOverride: 1800,
        proteinOverride: 160,
      },
      weightKg: 70,
      mode: 'cut',
      exerciseNetKcal: 400,
      exerciseGrossKcal: 480,
      consumed: { kcal: 1000, protein: 80, carb: 100, fat: 30 },
      currentYear: 2026,
    })
    expect(overridden.targetKcal).toBe(1800)
    expect(overridden.proteinG).toBe(160)
    expect(overridden.remainingKcal).toBe(800)
  })
})
