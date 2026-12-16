import { describe, expect, it } from 'vitest'
import { searchFoods } from '@/core/foodSearch'
import type { Food } from '@/types/models'

const sampleFoods: Food[] = [
  {
    id: 'f1',
    name: '米饭',
    alias: ['白米饭', '蒸饭'],
    py: 'mf',
    category: '主食',
    source: 'cfct',
    per100g: { kcal: 116, protein: 2.6, carb: 25.9, fat: 0.3 },
    units: [{ name: '碗', grams: 150 }],
    tags: [],
    allergens: [],
  },
  {
    id: 'f2',
    name: '米饭团',
    alias: ['饭团'],
    py: 'mft',
    category: '主食',
    source: 'estimate',
    per100g: { kcal: 165, protein: 3.8, carb: 32.0, fat: 2.2 },
    units: [{ name: '个', grams: 120 }],
    tags: [],
    allergens: [],
  },
  {
    id: 'f3',
    name: '蛋炒米饭',
    alias: ['扬州炒饭'],
    py: 'dcmf',
    category: '家常菜',
    source: 'estimate',
    per100g: { kcal: 175, protein: 5.5, carb: 26.0, fat: 5.5 },
    units: [{ name: '份', grams: 250 }],
    tags: [],
    allergens: ['蛋'],
  },
  {
    id: 'f4',
    name: '鸡胸肉',
    alias: ['鸡脯肉', '白肉'],
    py: 'jxr',
    category: '肉禽蛋',
    brand: '圣农',
    source: 'cfct',
    per100g: { kcal: 133, protein: 24.6, carb: 0.6, fat: 3.2 },
    units: [{ name: '块', grams: 150 }],
    tags: ['高蛋白'],
    allergens: [],
  },
  {
    id: 'f5',
    name: '已删除食物',
    alias: ['米饭'],
    py: 'mf',
    category: '主食',
    source: 'custom',
    per100g: { kcal: 100, protein: 1, carb: 20, fat: 1 },
    units: [],
    tags: [],
    allergens: [],
    deleted: true,
  },
]

describe('foodSearch 食物搜索测试', () => {
  it('按匹配度排序：完全命中 > 前缀命中 > 包含命中', () => {
    const results = searchFoods(sampleFoods, '米饭')
    expect(results.map((f) => f.id)).toEqual(['f1', 'f2', 'f3'])
  })

  it('支持拼音首字母大小写不敏感匹配', () => {
    expect(searchFoods(sampleFoods, 'mf').map((f) => f.id)).toEqual(['f1', 'f2', 'f3'])
    expect(searchFoods(sampleFoods, 'JXR').map((f) => f.id)).toEqual(['f4'])
  })

  it('支持别名与品牌匹配', () => {
    expect(searchFoods(sampleFoods, '鸡脯肉').map((f) => f.id)).toEqual(['f4'])
    expect(searchFoods(sampleFoods, '圣农').map((f) => f.id)).toEqual(['f4'])
    expect(searchFoods(sampleFoods, '扬州炒饭').map((f) => f.id)).toEqual(['f3'])
  })

  it('支持分类过滤、limit 截断以及自动过滤已删除食物', () => {
    const byCat = searchFoods(sampleFoods, '米饭', { category: '家常菜' })
    expect(byCat.map((f) => f.id)).toEqual(['f3'])

    const limited = searchFoods(sampleFoods, '', { limit: 2 })
    expect(limited).toHaveLength(2)
    expect(limited.every((f) => !f.deleted)).toBe(true)
  })
})
