import { MEAL_LABELS } from '@/core/muscles'
import { calcFoodNutrition } from '@/core/units'
import type {
  DailyBudget,
  DietMealItem,
  DietMealPlan,
  DietRecommendation,
  DietScene,
  Food,
  MealType,
  Preferences,
} from '@/types/models'

export interface RecommendDietParams {
  date: string
  budget: DailyBudget
  preferences: Preferences
  foods: Food[]
  eatenMeals: MealType[]
  mealScenes: Partial<Record<MealType, DietScene>>
  seed?: number
}

const MEAL_ORDER: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']

const MEAL_WEIGHTS: Record<MealType, number> = {
  breakfast: 0.25,
  lunch: 0.35,
  dinner: 0.3,
  snack: 0.1,
}

const PROTEIN_CATEGORIES = new Set(['肉禽蛋', '水产海鲜', '豆乳制品'])
const STAPLE_CATEGORIES = new Set(['谷薯主食'])
const VEGGIE_CATEGORIES = new Set(['蔬菜菌藻'])
const FRUIT_SNACK_CATEGORIES = new Set(['水果干果', '豆乳制品', '饮品'])
const TAKEOUT_CATEGORIES = new Set(['粤菜茶点', '家常菜', '快餐轻食'])

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function roundTo10g(grams: number, minG = 40, maxG = 400): number {
  const clamped = Math.max(minG, Math.min(maxG, grams))
  return Math.max(10, Math.round(clamped / 10) * 10)
}

function isFoodAllowed(food: Food, preferences: Preferences): boolean {
  if (food.deleted) return false
  if (!food.per100g || food.per100g.kcal <= 0) return false

  const avoidList = (preferences.avoidFoods ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const allergenList = (preferences.allergens ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  const searchableText = [
    food.name,
    ...(food.alias ?? []),
    ...(food.tags ?? []),
    food.category,
    ...(food.allergens ?? []),
  ]
    .join(' ')
    .toLowerCase()

  for (const allergen of allergenList) {
    if (
      (food.allergens ?? []).some((a) => a.toLowerCase().includes(allergen)) ||
      searchableText.includes(allergen)
    ) {
      return false
    }
  }

  for (const avoid of avoidList) {
    if (searchableText.includes(avoid)) {
      return false
    }
  }

  return true
}

function likedTagScore(food: Food, likedTags: string[]): number {
  if (!likedTags || likedTags.length === 0) return 0
  const haystack = [food.name, food.category, ...(food.tags ?? []), ...(food.alias ?? [])]
    .join(' ')
    .toLowerCase()

  let hits = 0
  for (const tag of likedTags) {
    const t = tag.trim().toLowerCase()
    if (t && haystack.includes(t)) {
      hits++
    }
  }
  return hits
}

function makeGramItem(food: Food, grams: number): DietMealItem {
  const nutrition = calcFoodNutrition(food.per100g, grams)
  return {
    food,
    qty: grams,
    unit: '克',
    grams,
    kcal: nutrition.kcal,
    protein: nutrition.protein,
    carb: nutrition.carb,
    fat: nutrition.fat,
  }
}

function makePortionItem(food: Food, targetGrams?: number): DietMealItem {
  const preferredUnit =
    food.units.find((u) => u.name !== '克' && u.name.toLowerCase() !== 'g' && u.grams > 0) ??
    food.units[0]

  if (preferredUnit && preferredUnit.grams > 1) {
    const qty = targetGrams
      ? Math.max(0.5, Math.round((targetGrams / preferredUnit.grams) * 2) / 2)
      : 1
    const grams = Math.round(qty * preferredUnit.grams)
    const nutrition = calcFoodNutrition(food.per100g, grams)
    return {
      food,
      qty,
      unit: preferredUnit.name,
      grams,
      kcal: nutrition.kcal,
      protein: nutrition.protein,
      carb: nutrition.carb,
      fat: nutrition.fat,
    }
  }

  const grams = roundTo10g(targetGrams ?? 250, 50, 450)
  return makeGramItem(food, grams)
}

function sumItems(items: DietMealItem[]) {
  return items.reduce(
    (acc, item) => {
      acc.kcal += item.kcal
      acc.protein = round1(acc.protein + item.protein)
      acc.carb = round1(acc.carb + item.carb)
      acc.fat = round1(acc.fat + item.fat)
      return acc
    },
    { kcal: 0, protein: 0, carb: 0, fat: 0 },
  )
}

function pickFromPool<T>(pool: T[], index: number): T | undefined {
  if (pool.length === 0) return undefined
  return pool[((index % pool.length) + pool.length) % pool.length]
}

function buildCookPlans(params: {
  meal: MealType
  mealTargetKcal: number
  mealTargetProtein: number
  totalRemainingProtein: number
  foods: Food[]
  likedTags: string[]
  seed: number
}): DietMealPlan[] {
  const { meal, mealTargetKcal, mealTargetProtein, totalRemainingProtein, foods, likedTags, seed } =
    params

  const proteinPool = foods
    .filter(
      (f) =>
        (PROTEIN_CATEGORIES.has(f.category) || f.per100g.protein >= 14) &&
        !TAKEOUT_CATEGORIES.has(f.category) &&
        f.per100g.protein >= 8 &&
        f.per100g.kcal <= 320,
    )
    .sort((a, b) => {
      const aLike = likedTagScore(a, likedTags)
      const bLike = likedTagScore(b, likedTags)
      if (bLike !== aLike) return bLike - aLike
      // 高蛋白密度优先
      const aRatio = a.per100g.protein / Math.max(30, a.per100g.kcal)
      const bRatio = b.per100g.protein / Math.max(30, b.per100g.kcal)
      return bRatio - aRatio
    })

  const staplePool = foods
    .filter(
      (f) =>
        (STAPLE_CATEGORIES.has(f.category) || f.tags.includes('主食')) &&
        !TAKEOUT_CATEGORIES.has(f.category) &&
        f.per100g.carb >= 12 &&
        f.per100g.kcal >= 60 &&
        f.per100g.kcal <= 420,
    )
    .sort((a, b) => {
      const aLike = likedTagScore(a, likedTags)
      const bLike = likedTagScore(b, likedTags)
      if (bLike !== aLike) return bLike - aLike
      // 早餐优先燕麦/面包/红薯/馒头等
      if (meal === 'breakfast') {
        const aBk = /燕麦|面包|吐司|红薯|玉米|粥|馒头/.test(a.name) ? 1 : 0
        const bBk = /燕麦|面包|吐司|红薯|玉米|粥|馒头/.test(b.name) ? 1 : 0
        if (bBk !== aBk) return bBk - aBk
      }
      return a.per100g.kcal - b.per100g.kcal
    })

  const veggiePool = foods
    .filter(
      (f) =>
        (VEGGIE_CATEGORIES.has(f.category) || f.category.includes('蔬菜')) &&
        f.per100g.kcal > 5 &&
        f.per100g.kcal <= 80,
    )
    .sort((a, b) => likedTagScore(b, likedTags) - likedTagScore(a, likedTags))

  const snackFruitPool = foods
    .filter(
      (f) =>
        FRUIT_SNACK_CATEGORIES.has(f.category) &&
        f.per100g.kcal > 20 &&
        f.per100g.kcal <= 220,
    )
    .sort((a, b) => likedTagScore(b, likedTags) - likedTagScore(a, likedTags))

  const plans: DietMealPlan[] = []
  const mealOffset = MEAL_ORDER.indexOf(meal) * 3

  for (let variant = 0; variant < 3; variant++) {
    const idx = seed * 3 + variant + mealOffset
    const items: DietMealItem[] = []

    if (meal === 'snack') {
      const pFood = pickFromPool(proteinPool, idx) ?? pickFromPool(snackFruitPool, idx)
      const fFood = pickFromPool(snackFruitPool, idx + 1)

      if (pFood) {
        const desiredProteinG = Math.max(8, mealTargetProtein * 0.75)
        const rawG = (desiredProteinG / Math.max(1, pFood.per100g.protein)) * 100
        const maxByKcal = ((mealTargetKcal * 0.65) / Math.max(1, pFood.per100g.kcal)) * 100
        const grams = roundTo10g(Math.min(rawG, maxByKcal), 50, 280)
        items.push(makeGramItem(pFood, grams))
      }

      if (fFood && (!pFood || fFood.id !== pFood.id)) {
        const usedKcal = sumItems(items).kcal
        const leftKcal = Math.max(40, mealTargetKcal - usedKcal)
        const grams = roundTo10g((leftKcal / Math.max(1, fFood.per100g.kcal)) * 100, 60, 250)
        items.push(makeGramItem(fFood, grams))
      }
    } else {
      const pFood = pickFromPool(proteinPool, idx)
      const sFood = pickFromPool(staplePool, idx)
      const vFood = pickFromPool(veggiePool, idx)

      // 1) 蔬菜先固定清爽份量（150g–200g）
      let veggieKcal = 0
      if (vFood && meal !== 'breakfast') {
        const vGrams = mealTargetKcal >= 500 ? 200 : 150
        const vItem = makeGramItem(vFood, vGrams)
        items.push(vItem)
        veggieKcal = vItem.kcal
      } else if (vFood && meal === 'breakfast') {
        const vItem = makeGramItem(vFood, 100)
        items.push(vItem)
        veggieKcal = vItem.kcal
      }

      // 2) 优质蛋白按本餐蛋白缺口反推克数，但不超过本餐预算的 55%
      let proteinKcal = 0
      if (pFood) {
        const targetP = Math.max(15, mealTargetProtein * 0.85)
        const byProteinG = (targetP / Math.max(1, pFood.per100g.protein)) * 100
        const maxByKcalG =
          ((Math.max(120, mealTargetKcal - veggieKcal) * 0.55) /
            Math.max(1, pFood.per100g.kcal)) *
          100
        const pGrams = roundTo10g(Math.min(byProteinG, maxByKcalG), 60, 280)
        const pItem = makeGramItem(pFood, pGrams)
        items.unshift(pItem)
        proteinKcal = pItem.kcal
      }

      // 3) 主食填补剩余预算，使总热量尽量落在 mealTargetKcal ±15% 内
      if (sFood) {
        const leftKcal = Math.max(80, mealTargetKcal - veggieKcal - proteinKcal)
        const sGrams = roundTo10g((leftKcal / Math.max(1, sFood.per100g.kcal)) * 100, 40, 350)
        const sItem = makeGramItem(sFood, sGrams)
        items.splice(Math.min(1, items.length), 0, sItem)
      }
    }

    if (items.length === 0) continue

    const totals = sumItems(items)
    const title = items
      .slice(0, 2)
      .map((i) => i.food.name)
      .join(' + ')

    const reason = `今日蛋白还差 ${Math.max(0, Math.round(totalRemainingProtein))}g，本餐搭配提供 ${totals.protein}g 优质蛋白、${totals.kcal} kcal，贴合${MEAL_LABELS[meal]}预算（约 ${Math.round(mealTargetKcal)} kcal）。`

    plans.push({
      id: `cook_${meal}_${seed}_${variant}`,
      meal,
      scene: 'cook',
      title,
      items,
      totalKcal: totals.kcal,
      totalProtein: totals.protein,
      totalCarb: totals.carb,
      totalFat: totals.fat,
      reason,
    })
  }

  return plans
}

function buildTakeoutPlans(params: {
  meal: MealType
  mealTargetKcal: number
  mealTargetProtein: number
  totalRemainingProtein: number
  foods: Food[]
  likedTags: string[]
  seed: number
}): DietMealPlan[] {
  const { meal, mealTargetKcal, mealTargetProtein, totalRemainingProtein, foods, likedTags, seed } =
    params

  let mainPool = foods.filter(
    (f) =>
      TAKEOUT_CATEGORIES.has(f.category) ||
      f.tags.some((t) => /外卖|快餐|家常菜|粤菜|轻食|简餐|便当|盖饭|炒饭|套餐/.test(t)),
  )

  if (mainPool.length < 3) {
    mainPool = foods.filter((f) => f.source === 'estimate' || f.per100g.kcal >= 80)
  }

  const proteinBoosters = foods
    .filter(
      (f) =>
        (PROTEIN_CATEGORIES.has(f.category) || f.per100g.protein >= 10) &&
        f.per100g.kcal <= 220 &&
        /蛋|奶|酸奶|鸡胸|白切鸡|牛肉|豆浆|豆腐/.test(f.name),
    )
    .sort((a, b) => b.per100g.protein / Math.max(20, b.per100g.kcal) - a.per100g.protein / Math.max(20, a.per100g.kcal))

  const scoredMain = mainPool
    .map((food) => {
      const sample = makePortionItem(food)
      const kcalDiffRatio =
        Math.abs(sample.kcal - mealTargetKcal) / Math.max(150, mealTargetKcal)
      const proteinRatio = Math.min(1.2, sample.protein / Math.max(10, mealTargetProtein))
      const likeBonus = likedTagScore(food, likedTags) * 0.35
      // 早餐偏向粥/肠粉/三明治/轻食类
      const breakfastBonus =
        meal === 'breakfast' && /粥|肠粉|三明治|全麦|蛋|包|粉|面/.test(food.name) ? 0.3 : 0
      const score = proteinRatio * 1.1 + likeBonus + breakfastBonus - kcalDiffRatio * 1.2
      return { food, sample, score }
    })
    .sort((a, b) => b.score - a.score)

  const plans: DietMealPlan[] = []
  const topWindow = scoredMain.slice(0, Math.min(18, scoredMain.length))
  if (topWindow.length === 0) return plans

  const usedIds = new Set<string>()
  const startOffset = (seed * 3) % topWindow.length

  for (let variant = 0; variant < 3; variant++) {
    const candidate = topWindow[(startOffset + variant) % topWindow.length]
    if (!candidate || usedIds.has(candidate.food.id)) continue
    usedIds.add(candidate.food.id)

    const items: DietMealItem[] = [candidate.sample]
    let totals = sumItems(items)

    // 若蛋白质不足目标 75% 且仍有热量余量，补一份便捷高蛋白单品
    const kcalGap = mealTargetKcal - totals.kcal
    if (
      totals.protein < mealTargetProtein * 0.75 &&
      kcalGap >= 70 &&
      proteinBoosters.length > 0
    ) {
      const booster = pickFromPool(proteinBoosters, seed + variant)
      if (booster && booster.id !== candidate.food.id) {
        const boosterItem = makePortionItem(booster, Math.min(180, (kcalGap / Math.max(1, booster.per100g.kcal)) * 100))
        if (boosterItem.kcal <= kcalGap + 80) {
          items.push(boosterItem)
          totals = sumItems(items)
        }
      }
    }

    const title = items.map((i) => i.food.name).join(' + ')
    const boostHint = items.length > 1 ? `，额外搭配${items[1]!.food.name}补足蛋白` : ''
    const reason = `外卖堂食优选方案：提供 ${totals.kcal} kcal 与 ${totals.protein}g 蛋白（今日蛋白尚缺 ${Math.max(0, Math.round(totalRemainingProtein))}g${boostHint}）。`

    plans.push({
      id: `takeout_${meal}_${seed}_${variant}`,
      meal,
      scene: 'takeout',
      title,
      items,
      totalKcal: totals.kcal,
      totalProtein: totals.protein,
      totalCarb: totals.carb,
      totalFat: totals.fat,
      reason,
    })
  }

  return plans
}

export function recommendDiet(params: RecommendDietParams): DietRecommendation {
  const { date, budget, preferences, foods, eatenMeals, mealScenes, seed = 0 } = params

  const eatenSet = new Set<MealType>(eatenMeals)
  const remainingMeals = MEAL_ORDER.filter((m) => !eatenSet.has(m))
  const remainingKcal = Math.max(0, Math.round(budget.remainingKcal))
  const remainingProteinG = Math.max(0, round1(budget.proteinG - budget.consumedProteinG))

  const allowedFoods = foods.filter((f) => isFoodAllowed(f, preferences))
  const weightSum = remainingMeals.reduce((sum, m) => sum + MEAL_WEIGHTS[m], 0)
  const meals: Partial<Record<MealType, DietMealPlan[]>> = {}

  if (remainingMeals.length === 0 || allowedFoods.length === 0 || weightSum <= 0) {
    return {
      date,
      remainingKcal,
      remainingProteinG,
      remainingMeals,
      meals,
    }
  }

  for (const meal of remainingMeals) {
    const share = MEAL_WEIGHTS[meal] / weightSum
    const mealTargetKcal = Math.max(120, Math.round(remainingKcal * share))
    const mealTargetProtein = Math.max(10, round1(remainingProteinG * share))
    const scene: DietScene = mealScenes[meal] ?? 'cook'

    const plans =
      scene === 'takeout'
        ? buildTakeoutPlans({
            meal,
            mealTargetKcal,
            mealTargetProtein,
            totalRemainingProtein: remainingProteinG,
            foods: allowedFoods,
            likedTags: preferences.likedTags ?? [],
            seed,
          })
        : buildCookPlans({
            meal,
            mealTargetKcal,
            mealTargetProtein,
            totalRemainingProtein: remainingProteinG,
            foods: allowedFoods,
            likedTags: preferences.likedTags ?? [],
            seed,
          })

    meals[meal] = plans
  }

  return {
    date,
    remainingKcal,
    remainingProteinG,
    remainingMeals,
    meals,
  }
}
