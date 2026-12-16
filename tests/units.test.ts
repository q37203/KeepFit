import { describe, expect, it } from 'vitest'
import { calcFoodNutrition, toGrams } from '@/core/units'
import type { FoodUnit, MacroPer100g } from '@/types/models'

const riceUnits: FoodUnit[] = [
  { name: '碗', grams: 150 },
  { name: '小碗', grams: 100 },
  { name: '大碗', grams: 220 },
]

describe('units 单位换算与营养计算测试', () => {
  it('toGrams 支持克/g/毫升/ml 按 1:1 换算', () => {
    expect(toGrams(150, 'g', riceUnits)).toBe(150)
    expect(toGrams(150, 'G', riceUnits)).toBe(150)
    expect(toGrams(200, '克', riceUnits)).toBe(200)
    expect(toGrams(250, 'ml', [])).toBe(250)
    expect(toGrams(300, '毫升', [])).toBe(300)
  })

  it('toGrams 支持食物自定义常用单位换算', () => {
    expect(toGrams(1, '碗', riceUnits)).toBe(150)
    expect(toGrams(1.5, '碗', riceUnits)).toBe(225)
    expect(toGrams(2, '小碗', riceUnits)).toBe(200)
    expect(toGrams(0, '碗', riceUnits)).toBe(0)
    expect(toGrams(-1, '碗', riceUnits)).toBe(0)
    expect(toGrams(1, '未知单位', riceUnits)).toBe(0)
  })

  it('calcFoodNutrition 正确计算热量（取整）与三大营养素（保留 1 位小数）', () => {
    const chickenBreast: MacroPer100g = {
      kcal: 133,
      protein: 24.6,
      carb: 0.6,
      fat: 3.2,
    }

    // 150g: kcal=round(199.5)=200, protein=36.9, carb=0.9, fat=4.8
    expect(calcFoodNutrition(chickenBreast, 150)).toEqual({
      kcal: 200,
      protein: 36.9,
      carb: 0.9,
      fat: 4.8,
    })

    // 33g: kcal=round(43.89)=44, protein=round1(8.118)=8.1, carb=round1(0.198)=0.2, fat=round1(1.056)=1.1
    expect(calcFoodNutrition(chickenBreast, 33)).toEqual({
      kcal: 44,
      protein: 8.1,
      carb: 0.2,
      fat: 1.1,
    })

    expect(calcFoodNutrition(chickenBreast, 0)).toEqual({
      kcal: 0,
      protein: 0,
      carb: 0,
      fat: 0,
    })
  })
})
