import type { FoodUnit, MacroPer100g } from '@/types/models'

const DIRECT_GRAM_UNITS = new Set(['g', '克', 'ml', '毫升'])

const BUILTIN_WEIGHT_UNITS: Record<string, number> = {
  kg: 1000,
  千克: 1000,
  公斤: 1000,
  斤: 500,
  两: 50,
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * 将「数量 + 单位名」换算为克数（g）。
 * 支持 'g'/'克'/'ml'/'毫升'（1:1），常用重量单位，以及食物自身的 units 列表。
 */
export function toGrams(qty: number, unitName: string, units: FoodUnit[]): number {
  if (!Number.isFinite(qty) || qty <= 0) {
    return 0
  }

  const normalized = unitName.trim().toLowerCase()
  if (!normalized) {
    return 0
  }

  // 优先匹配食物自定义单位（大小写不敏感）
  const matched = units.find((u) => u.name.trim().toLowerCase() === normalized)
  if (matched && Number.isFinite(matched.grams) && matched.grams > 0) {
    return round1(qty * matched.grams)
  }

  if (DIRECT_GRAM_UNITS.has(normalized)) {
    return round1(qty)
  }

  const builtinGrams = BUILTIN_WEIGHT_UNITS[normalized]
  if (builtinGrams !== undefined) {
    return round1(qty * builtinGrams)
  }

  return 0
}

/**
 * 根据每 100g 营养成分与实际克数，计算热量（取整）与三大营养素（保留 1 位小数）
 */
export function calcFoodNutrition(per100g: MacroPer100g, grams: number): MacroPer100g {
  if (!Number.isFinite(grams) || grams <= 0) {
    return { kcal: 0, protein: 0, carb: 0, fat: 0 }
  }

  const ratio = grams / 100
  return {
    kcal: Math.round(per100g.kcal * ratio),
    protein: round1(per100g.protein * ratio),
    carb: round1(per100g.carb * ratio),
    fat: round1(per100g.fat * ratio),
  }
}
