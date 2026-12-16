import type { Food } from '@/types/models'

export interface SearchFoodsOptions {
  category?: string
  limit?: number
}

function scoreFoodMatch(food: Food, q: string): number {
  const name = food.name.trim().toLowerCase()
  if (name === q) return 1000
  if (name.startsWith(q)) return 800
  if (name.includes(q)) return 600

  // 别名匹配
  let bestSecondary = 0
  for (const rawAlias of food.alias ?? []) {
    const alias = rawAlias.trim().toLowerCase()
    if (!alias) continue
    if (alias === q) {
      bestSecondary = Math.max(bestSecondary, 500)
    } else if (alias.startsWith(q)) {
      bestSecondary = Math.max(bestSecondary, 450)
    } else if (alias.includes(q)) {
      bestSecondary = Math.max(bestSecondary, 400)
    }
  }

  // 品牌匹配
  if (food.brand) {
    const brand = food.brand.trim().toLowerCase()
    if (brand === q) {
      bestSecondary = Math.max(bestSecondary, 380)
    } else if (brand.startsWith(q)) {
      bestSecondary = Math.max(bestSecondary, 360)
    } else if (brand.includes(q)) {
      bestSecondary = Math.max(bestSecondary, 340)
    }
  }

  // 拼音首字母匹配（大小写不敏感，支持逗号/空格分隔多别名拼音）
  if (food.py) {
    const pyRaw = food.py.trim().toLowerCase()
    const pyTokens = pyRaw.split(/[\s,;/|]+/).filter(Boolean)
    if (pyRaw === q || pyTokens.some((t) => t === q)) {
      bestSecondary = Math.max(bestSecondary, 320)
    } else if (pyRaw.startsWith(q) || pyTokens.some((t) => t.startsWith(q))) {
      bestSecondary = Math.max(bestSecondary, 280)
    } else if (pyRaw.includes(q)) {
      bestSecondary = Math.max(bestSecondary, 240)
    }
  }

  return bestSecondary
}

/**
 * 食物搜索：支持中文名、alias 别名、brand 品牌、py 拼音首字母（大小写不敏感）。
 * 排序规则：完全命中 > 前缀命中 > 包含命中 > 别名/品牌/拼音命中。
 */
export function searchFoods(
  foods: Food[],
  query: string,
  opts?: SearchFoodsOptions,
): Food[] {
  const categoryFilter = opts?.category?.trim()
  const limit = opts?.limit

  const filtered = foods.filter((food) => {
    if (food.deleted) return false
    if (categoryFilter && categoryFilter !== '全部' && food.category !== categoryFilter) {
      return false
    }
    return true
  })

  const q = query.trim().toLowerCase()
  if (!q) {
    return limit !== undefined ? filtered.slice(0, Math.max(0, limit)) : filtered
  }

  const scored: Array<{ food: Food; score: number }> = []
  for (const food of filtered) {
    const score = scoreFoodMatch(food, q)
    if (score > 0) {
      scored.push({ food, score })
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    // 同分时自定义食物优先
    const aCustom = a.food.source === 'custom' ? 1 : 0
    const bCustom = b.food.source === 'custom' ? 1 : 0
    if (bCustom !== aCustom) return bCustom - aCustom
    // 名称更短的更贴近搜索词
    if (a.food.name.length !== b.food.name.length) {
      return a.food.name.length - b.food.name.length
    }
    return a.food.name.localeCompare(b.food.name, 'zh-CN')
  })

  const result = scored.map((entry) => entry.food)
  return limit !== undefined ? result.slice(0, Math.max(0, limit)) : result
}
