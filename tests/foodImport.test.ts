import 'fake-indexeddb/auto'
import { isProxy, ref } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  generateFoodCsvTemplate,
  generateFoodJsonTemplate,
  parseFoodImportText,
} from '@/core/foodImport'
import { db } from '@/db/dexie'
import { getDirtyShards } from '@/db/repo'
import { useAppStore } from '@/stores/app'

describe('foodImport 食物批量导入解析与校验测试', () => {
  beforeEach(async () => {
    await db.customFoods.clear()
    await db.dirtyShards.clear()
    setActivePinia(createPinia())
  })

  it('CSV 模板带 UTF-8 BOM 且可直接无错往返解析并自动生成拼音首字母', async () => {
    const csv = generateFoodCsvTemplate()
    expect(csv.startsWith('\uFEFF')).toBe(true)

    const preview = await parseFoodImportText(csv, 'auto')
    expect(preview.format).toBe('csv')
    expect(preview.rows).toHaveLength(2)
    expect(preview.errorCount).toBe(0)
    expect(preview.validFoods).toHaveLength(2)
    expect(preview.validFoods[0]?.name).toBe('自制鸡胸肉能量碗')
    expect(preview.validFoods[0]?.py).toBe('zzjxrnlw')
    expect(preview.validFoods[0]?.units[0]).toEqual({ name: '份', grams: 350 })
    expect(preview.validFoods[1]?.brand).toBe('街坊肠粉店')
    expect(preview.validFoods[1]?.allergens).toEqual(['蛋', '麸质'])
  })

  it('JSON 模板可直接无错往返解析', async () => {
    const json = generateFoodJsonTemplate()
    const preview = await parseFoodImportText(json, 'auto')
    expect(preview.format).toBe('json')
    expect(preview.errorCount).toBe(0)
    expect(preview.validFoods).toHaveLength(2)
  })

  it('正确处理 CSV 双引号内逗号/CRLF，并准确识别错误行与热量/重名告警行', async () => {
    const mixedCsv = [
      '\uFEFF名称,分类,品牌,来源,每100g热量,每100g蛋白质,每100g碳水,每100g脂肪,常用单位,别名,标签,过敏原',
      '"招牌烧鸭饭,少汁",粤菜茶点,太兴,estimate,180,14,20,5,份:360,"烧鸭饭|太兴烧鸭",粤式|外卖,',
      '热量偏离告警餐,快餐轻食,测试品牌,custom,300,5,10,2,份:250,,测试,',
      '已存在重名餐,家常菜,,custom,120,10,15,2,碗:200,,,',
      ',错误缺名,,custom,100,10,10,2,份:100,,,',
      '宏量超标食材,自定义,,custom,500,50,40,30,份:100,,,',
      '单位克数为零,自定义,,custom,100,10,10,2,份:0,,,',
    ].join('\r\n')

    const preview = await parseFoodImportText(mixedCsv, 'csv', ['已存在重名餐'])

    expect(preview.rows).toHaveLength(6)
    expect(preview.validFoods).toHaveLength(3)
    expect(preview.errorCount).toBe(3)
    expect(preview.warningCount).toBe(2)

    // 第 1 行双引号字段解析正确
    expect(preview.rows[0]?.valid).toBe(true)
    expect(preview.rows[0]?.food?.name).toBe('招牌烧鸭饭,少汁')

    // 第 2 行能量恒等式偏差 > 20% 触发 warning 但仍允许导入
    expect(preview.rows[1]?.valid).toBe(true)
    expect(preview.rows[1]?.warnings.some((w) => w.includes('偏差'))).toBe(true)

    // 第 3 行重名告警
    expect(preview.rows[2]?.valid).toBe(true)
    expect(preview.rows[2]?.warnings.some((w) => w.includes('重名'))).toBe(true)

    // 第 4/5/6 行均为错误阻断
    expect(preview.rows[3]?.valid).toBe(false)
    expect(preview.rows[4]?.valid).toBe(false)
    expect(preview.rows[5]?.valid).toBe(false)

    // 模拟 Vue 3 ref() 深层 Reactive Proxy 传入，确保 structuredClone 与 IndexedDB 落盘零 DataCloneError
    const reactivePreview = ref(preview)
    expect(isProxy(reactivePreview.value.validFoods[0]?.per100g)).toBe(true)

    // 批量写入 Store 并在 foods 列表立即可用，同时标记 customFoods 脏分片
    const store = useAppStore()
    await store.init()
    const importedCount = await store.importCustomFoodsBatch(reactivePreview.value.validFoods)
    expect(importedCount).toBe(3)
    expect(store.foods.some((f) => f.name === '招牌烧鸭饭,少汁')).toBe(true)

    const storedRows = await db.customFoods.toArray()
    expect(storedRows.every((r) => !isProxy(r) && !isProxy(r.per100g) && !isProxy(r.units))).toBe(true)
    expect(() => structuredClone(storedRows)).not.toThrow()

    const dirty = await getDirtyShards()
    expect(dirty.some((d) => d.shard === 'customFoods')).toBe(true)
  })
})
