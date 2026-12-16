import { describe, expect, it } from 'vitest'
import { recommendDiet } from '@/core/recommend/diet'
import type { DailyBudget, Food, Preferences } from '@/types/models'

const sampleFoods: Food[] = [
  {
    id: 'p_chicken',
    name: '鸡胸肉',
    alias: ['鸡脯肉'],
    py: 'jxr',
    category: '肉禽蛋',
    source: 'cfct',
    per100g: { kcal: 133, protein: 24.6, carb: 0.6, fat: 3.2 },
    units: [{ name: '块', grams: 150 }],
    tags: ['高蛋白', '减脂推荐'],
    allergens: [],
  },
  {
    id: 'p_beef',
    name: '瘦牛肉',
    alias: ['牛腱子'],
    py: 'snr',
    category: '肉禽蛋',
    source: 'cfct',
    per100g: { kcal: 125, protein: 21.0, carb: 0.5, fat: 4.2 },
    units: [{ name: '份', grams: 120 }],
    tags: ['高蛋白'],
    allergens: [],
  },
  {
    id: 'p_shrimp',
    name: '基围虾',
    alias: ['大虾'],
    py: 'jwx',
    category: '水产海鲜',
    source: 'cfct',
    per100g: { kcal: 93, protein: 18.6, carb: 1.0, fat: 0.8 },
    units: [{ name: '只', grams: 15 }],
    tags: ['高蛋白', '海鲜'],
    allergens: ['甲壳类', '虾'],
  },
  {
    id: 'p_egg',
    name: '水煮鸡蛋',
    alias: ['鸡蛋'],
    py: 'szjd',
    category: '肉禽蛋',
    source: 'cfct',
    per100g: { kcal: 144, protein: 13.3, carb: 2.8, fat: 8.8 },
    units: [{ name: '个', grams: 50 }],
    tags: ['高蛋白'],
    allergens: ['蛋'],
  },
  {
    id: 'p_tofu',
    name: '北豆腐',
    alias: ['老豆腐'],
    py: 'bdf',
    category: '豆乳制品',
    source: 'cfct',
    per100g: { kcal: 98, protein: 12.2, carb: 1.5, fat: 4.8 },
    units: [{ name: '块', grams: 150 }],
    tags: ['植物蛋白'],
    allergens: ['大豆'],
  },
  {
    id: 's_rice',
    name: '米饭',
    alias: ['白米饭'],
    py: 'mf',
    category: '谷薯主食',
    source: 'estimate',
    per100g: { kcal: 116, protein: 2.6, carb: 25.9, fat: 0.3 },
    units: [{ name: '碗', grams: 200 }],
    tags: ['主食'],
    allergens: [],
  },
  {
    id: 's_sweetpotato',
    name: '蒸红薯',
    alias: ['红薯'],
    py: 'zhs',
    category: '谷薯主食',
    source: 'estimate',
    per100g: { kcal: 86, protein: 1.6, carb: 20.1, fat: 0.1 },
    units: [{ name: '个', grams: 180 }],
    tags: ['全谷物', '减脂推荐'],
    allergens: [],
  },
  {
    id: 's_oat',
    name: '燕麦片',
    alias: ['即食燕麦'],
    py: 'ymp',
    category: '谷薯主食',
    source: 'cfct',
    per100g: { kcal: 367, protein: 14.0, carb: 61.6, fat: 6.7 },
    units: [{ name: '勺', grams: 30 }],
    tags: ['全谷物'],
    allergens: [],
  },
  {
    id: 'v_broccoli',
    name: '西兰花',
    alias: ['绿花菜'],
    py: 'xlh',
    category: '蔬菜菌藻',
    source: 'cfct',
    per100g: { kcal: 34, protein: 2.8, carb: 6.6, fat: 0.4 },
    units: [{ name: '份', grams: 150 }],
    tags: ['低卡蔬菜'],
    allergens: [],
  },
  {
    id: 'v_choysum',
    name: '菜心',
    alias: ['广东菜心'],
    py: 'cx',
    category: '蔬菜菌藻',
    source: 'cfct',
    per100g: { kcal: 19, protein: 1.7, carb: 3.1, fat: 0.2 },
    units: [{ name: '份', grams: 150 }],
    tags: ['粤菜', '低卡蔬菜'],
    allergens: [],
  },
  {
    id: 'v_spinach',
    name: '菠菜',
    alias: [],
    py: 'bc',
    category: '蔬菜菌藻',
    source: 'cfct',
    per100g: { kcal: 24, protein: 2.6, carb: 4.5, fat: 0.3 },
    units: [{ name: '份', grams: 150 }],
    tags: ['低卡蔬菜'],
    allergens: [],
  },
  {
    id: 't_baichieji',
    name: '白切鸡配米饭',
    alias: ['白斩鸡饭'],
    py: 'bqjpmf',
    category: '粤菜茶点',
    source: 'estimate',
    per100g: { kcal: 165, protein: 13.5, carb: 16.0, fat: 5.2 },
    units: [{ name: '份', grams: 350 }],
    tags: ['粤菜', '高蛋白'],
    allergens: [],
  },
  {
    id: 't_salad',
    name: '鸡胸肉轻食沙拉',
    alias: ['轻食餐'],
    py: 'jxrqssl',
    category: '快餐轻食',
    source: 'estimate',
    per100g: { kcal: 120, protein: 12.0, carb: 10.5, fat: 3.5 },
    units: [{ name: '份', grams: 360 }],
    tags: ['减脂推荐', '轻食'],
    allergens: [],
  },
  {
    id: 't_beef_noodle',
    name: '清汤牛肉面',
    alias: ['牛肉面'],
    py: 'qtnrm',
    category: '家常菜',
    source: 'estimate',
    per100g: { kcal: 130, protein: 7.5, carb: 18.0, fat: 3.2 },
    units: [{ name: '碗', grams: 420 }],
    tags: ['家常菜'],
    allergens: [],
  },
  {
    id: 't_shrimp_dumpling',
    name: '广式虾饺皇',
    alias: ['虾饺'],
    py: 'gsxjh',
    category: '粤菜茶点',
    source: 'estimate',
    per100g: { kcal: 170, protein: 11.0, carb: 21.0, fat: 4.5 },
    units: [{ name: '笼', grams: 160 }],
    tags: ['粤菜'],
    allergens: ['甲壳类', '虾'],
  },
  {
    id: 'f_apple',
    name: '苹果',
    alias: [],
    py: 'pg',
    category: '水果干果',
    source: 'cfct',
    per100g: { kcal: 53, protein: 0.3, carb: 13.7, fat: 0.2 },
    units: [{ name: '个', grams: 180 }],
    tags: ['水果'],
    allergens: [],
  },
]

const baseBudget: DailyBudget = {
  bmr: 1650,
  baseTdee: 2269,
  exerciseNetKcal: 200,
  exerciseGrossKcal: 250,
  targetKcal: 2069,
  proteinG: 140,
  carbG: 220,
  fatG: 60,
  consumedKcal: 469,
  consumedProteinG: 30,
  consumedCarbG: 50,
  consumedFatG: 15,
  remainingKcal: 1600,
}

const basePrefs: Preferences = {
  id: 'p1',
  weeklyDays: 4,
  sessionMin: 60,
  equipment: ['gym'],
  avoidFoods: ['豆腐'],
  allergens: ['虾'],
  likedTags: ['粤菜'],
  updatedAt: 1,
}

describe('diet 食谱推荐引擎测试', () => {
  it('严格扣除已吃餐次并过滤过敏原与忌口食物', () => {
    const rec = recommendDiet({
      date: '2026-04-16',
      budget: baseBudget,
      preferences: basePrefs,
      foods: sampleFoods,
      eatenMeals: ['breakfast'],
      mealScenes: { lunch: 'cook', dinner: 'takeout', snack: 'cook' },
      seed: 0,
    })

    expect(rec.remainingMeals).toEqual(['lunch', 'dinner', 'snack'])
    expect(rec.meals.breakfast).toBeUndefined()
    expect(rec.meals.lunch?.length).toBe(3)
    expect(rec.meals.dinner?.length).toBeGreaterThanOrEqual(2)

    // 校验所有方案绝对不包含忌口「豆腐」和过敏原「虾」
    const allItems = Object.values(rec.meals)
      .flat()
      .flatMap((plan) => plan?.items ?? [])
    expect(allItems.length).toBeGreaterThan(0)
    for (const item of allItems) {
      expect(item.food.name).not.toContain('豆腐')
      expect(item.food.name).not.toContain('虾')
      expect(item.food.allergens).not.toContain('虾')
    }
  })

  it('cook 模式克数取整到 10g 且热量贴合餐次预算，seed 变化可轮换不同方案', () => {
    const rec0 = recommendDiet({
      date: '2026-04-16',
      budget: baseBudget,
      preferences: basePrefs,
      foods: sampleFoods,
      eatenMeals: ['breakfast', 'snack'],
      mealScenes: { lunch: 'cook', dinner: 'cook' },
      seed: 0,
    })
    const rec1 = recommendDiet({
      date: '2026-04-16',
      budget: baseBudget,
      preferences: basePrefs,
      foods: sampleFoods,
      eatenMeals: ['breakfast', 'snack'],
      mealScenes: { lunch: 'cook', dinner: 'cook' },
      seed: 1,
    })

    const lunchPlan = rec0.meals.lunch?.[0]
    expect(lunchPlan).toBeDefined()
    // 剩余 1600 kcal 按午(35)/晚(30) 归一化，午餐目标约 1600 * (0.35 / 0.65) = 862 kcal
    expect(lunchPlan!.items.every((i) => i.grams % 10 === 0)).toBe(true)
    expect(lunchPlan!.totalKcal).toBeGreaterThan(600)
    expect(lunchPlan!.totalKcal).toBeLessThan(1100)
    expect(lunchPlan!.reason).toContain('今日蛋白还差')

    // seed 轮换产生不同方案 ID
    expect(rec0.meals.lunch?.[0]?.id).not.toBe(rec1.meals.lunch?.[0]?.id)
  })
})
