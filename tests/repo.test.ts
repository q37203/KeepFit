import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { db } from '@/db/dexie'
import {
  addBodyLog,
  addExerciseLog,
  addFoodLog,
  createSyncStorageAdapter,
  deleteBodyLog,
  deleteCustomFood,
  deleteExerciseLog,
  deleteFoodLog,
  deletePhase,
  getBodyLogs,
  getCustomFoods,
  getDirtyShards,
  getExerciseLogsByDate,
  getFoodLogsByDate,
  getImportedFoods,
  getLastExerciseLog,
  getLatestWeight,
  getPhases,
  getProfile,
  importFoodsBatch,
  saveCustomFood,
  saveGoalConfig,
  savePhase,
  saveProfile,
} from '@/db/repo'
import { exportAllData, importAllData } from '@/core/backup'
import { useAppStore } from '@/stores/app'
import type { Food } from '@/types/models'

async function resetDb() {
  await Promise.all([
    db.profile.clear(),
    db.bodyLogs.clear(),
    db.foodLogs.clear(),
    db.exerciseLogs.clear(),
    db.goalConfig.clear(),
    db.preferences.clear(),
    db.phases.clear(),
    db.customFoods.clear(),
    db.importedFoods.clear(),
    db.dirtyShards.clear(),
  ])
}

describe('Dexie repo、backup 与 Pinia store 集成测试', () => {
  beforeEach(async () => {
    await resetDb()
    setActivePinia(createPinia())
  })

  it('写入自动生成 id/updatedAt 并标记 dirtyShard，删除采用软删除墓碑且查询自动过滤', async () => {
    const saved = await addFoodLog({
      date: '2026-04-10',
      meal: 'lunch',
      foodId: 'f1',
      foodName: '米饭',
      qty: 1,
      unit: '碗',
      grams: 150,
      kcal: 174,
      protein: 3.9,
      carb: 38.9,
      fat: 0.5,
    })

    expect(saved.id).toBeTruthy()
    expect(saved.updatedAt).toBeGreaterThan(0)

    const logsBefore = await getFoodLogsByDate('2026-04-10')
    expect(logsBefore).toHaveLength(1)

    const shards = await getDirtyShards()
    expect(shards.some((s) => s.shard === 'food:2026-04')).toBe(true)

    await deleteFoodLog(saved.id)

    // 活跃查询自动过滤软删除记录
    const logsAfter = await getFoodLogsByDate('2026-04-10')
    expect(logsAfter).toHaveLength(0)

    // 底层保留墓碑标记
    const raw = await db.foodLogs.get(saved.id)
    expect(raw?.deleted).toBe(true)
  })

  it('getLatestWeight 与 getBodyLogs 按日期倒序返回最新有效体重', async () => {
    await addBodyLog({ date: '2026-04-01', weightKg: 72.5 })
    const latest = await addBodyLog({ date: '2026-04-10', weightKg: 70.8 })
    await addBodyLog({ date: '2026-04-11', bodyFatPct: 18.2 }) // 无体重

    expect(await getLatestWeight()).toBe(70.8)
    expect((await getBodyLogs(2)).map((b) => b.date)).toEqual(['2026-04-11', '2026-04-10'])

    await deleteBodyLog(latest.id)
    expect(await getLatestWeight()).toBe(72.5)
  })

  it('getLastExerciseLog 自动返回同一动作最近一次记录（用于带出上次组数与重量）', async () => {
    await addExerciseLog({
      date: '2026-04-01',
      exerciseId: 'bench_press',
      exerciseName: '杠铃卧推',
      kind: 'strength',
      durationMin: 10,
      sets: [
        { reps: 10, weightKg: 60 },
        { reps: 10, weightKg: 60 },
      ],
      primaryMuscles: ['chest'],
      secondaryMuscles: ['triceps', 'shoulders'],
      kcalGross: 60,
      kcalNet: 48,
    })

    const newer = await addExerciseLog({
      date: '2026-04-08',
      exerciseId: 'bench_press',
      exerciseName: '杠铃卧推',
      kind: 'strength',
      durationMin: 10,
      sets: [
        { reps: 8, weightKg: 65 },
        { reps: 8, weightKg: 65 },
      ],
      primaryMuscles: ['chest'],
      secondaryMuscles: ['triceps', 'shoulders'],
      kcalGross: 62,
      kcalNet: 50,
    })

    const last = await getLastExerciseLog('bench_press')
    expect(last?.id).toBe(newer.id)
    expect(last?.sets?.[0]?.weightKg).toBe(65)

    await deleteExerciseLog(newer.id)
    const fallback = await getLastExerciseLog('bench_press')
    expect(fallback?.sets?.[0]?.weightKg).toBe(60)
    expect(await getExerciseLogsByDate('2026-04-08')).toHaveLength(0)
  })

  it('customFoods 与 importedFoods 分表存储且互不影响', async () => {
    const importedFood: Food = {
      id: 'cfct_001',
      name: '鸡胸肉',
      alias: [],
      py: 'jxr',
      category: '肉禽蛋',
      source: 'cfct',
      per100g: { kcal: 133, protein: 24.6, carb: 0.6, fat: 3.2 },
      units: [{ name: '块', grams: 150 }],
      tags: [],
      allergens: [],
    }
    await importFoodsBatch([importedFood])
    const custom = await saveCustomFood({
      name: '自制蛋白奶昔',
      alias: ['蛋白粉'],
      py: 'zzdbnx',
      category: '饮品',
      per100g: { kcal: 80, protein: 12, carb: 5, fat: 1.2 },
      units: [{ name: '杯', grams: 300 }],
      tags: ['高蛋白'],
      allergens: ['乳制品'],
    })

    expect(await getImportedFoods()).toHaveLength(1)
    expect(await getCustomFoods()).toHaveLength(1)

    await deleteCustomFood(custom.id)
    expect(await getCustomFoods()).toHaveLength(0)
    expect(await getImportedFoods()).toHaveLength(1)
  })

  it('exportAllData 不包含 importedFoods，importAllData 能正确校验并恢复数据', async () => {
    await saveProfile({ sex: 'female', birthYear: 1998, heightCm: 165, neatLevel: 1.375 })
    await saveGoalConfig({ mode: 'cut', focus: ['glutes', 'core'] })
    await saveCustomFood({
      name: '自制燕麦碗',
      alias: [],
      py: 'zzymw',
      category: '主食',
      per100g: { kcal: 150, protein: 6, carb: 24, fat: 3 },
      units: [{ name: '碗', grams: 200 }],
      tags: [],
      allergens: [],
    })
    await importFoodsBatch([
      {
        id: 'big_lib_1',
        name: '大库食材',
        alias: [],
        py: 'dksc',
        category: '蔬菜',
        source: 'cfct',
        per100g: { kcal: 20, protein: 1, carb: 4, fat: 0.1 },
        units: [{ name: '份', grams: 100 }],
        tags: [],
        allergens: [],
      },
    ])

    const exported = await exportAllData()
    const parsed = JSON.parse(exported) as Record<string, unknown>
    expect(parsed.app).toBe('keepfit')
    expect(parsed.version).toBe(2)
    expect((parsed.data as Record<string, unknown>).importedFoods).toBeUndefined()
    expect(exported).not.toContain('github_pat_')

    // 清空后导入恢复
    await resetDb()
    const result = await importAllData(exported)
    expect(result.counts.profile).toBe(1)
    expect(result.counts.goalConfig).toBe(1)
    expect(result.counts.customFoods).toBe(1)

    const restoredProfile = await getProfile()
    expect(restoredProfile?.sex).toBe('female')
    expect(restoredProfile?.heightCm).toBe(165)

    // 非法 JSON 报错
    await expect(importAllData('{bad json')).rejects.toThrow()
    await expect(importAllData(JSON.stringify({ app: 'other', version: 1, data: {} }))).rejects.toThrow()
  })

  it('useAppStore 支持导入食物库 JSON、custom 优先去重、以及获取上次力量组数', async () => {
    const store = useAppStore()
    await store.init()

    expect(store.ready).toBe(true)
    expect(store.latestWeightKg).toBe(65)

    const importedCount = await store.importFoodLibraryJson(
      JSON.stringify([
        {
          id: 'food_dup',
          name: '原始鸡胸肉',
          alias: [],
          py: 'ysjxr',
          category: '肉禽蛋',
          source: 'cfct',
          per100g: { kcal: 133, protein: 24.6, carb: 0.6, fat: 3.2 },
          units: [{ name: '块', grams: 150 }],
          tags: [],
          allergens: [],
        },
      ]),
    )
    expect(importedCount).toBe(1)
    expect(store.foodLibraryStatus.source).toBe('imported')
    expect(store.foods).toHaveLength(1)

    // customFoods 与 baseFoods 同 id 时 custom 优先
    await store.saveCustomFood({
      id: 'food_dup',
      name: '我的定制鸡胸肉',
      alias: [],
      py: 'wddzjxr',
      category: '肉禽蛋',
      per100g: { kcal: 120, protein: 26, carb: 0, fat: 2 },
      units: [{ name: '块', grams: 150 }],
      tags: [],
      allergens: [],
    })
    expect(store.foods).toHaveLength(1)
    expect(store.foods[0]?.name).toBe('我的定制鸡胸肉')

    await store.addExerciseLog({
      date: store.selectedDate,
      exerciseId: 'squat',
      exerciseName: '杠铃深蹲',
      kind: 'strength',
      durationMin: 15,
      sets: [
        { reps: 5, weightKg: 80 },
        { reps: 5, weightKg: 85 },
      ],
      primaryMuscles: ['quads', 'glutes'],
      secondaryMuscles: ['core'],
      kcalGross: 95,
      kcalNet: 78,
    })

    const lastSets = await store.getLastSetsForExercise('squat')
    expect(lastSets).toEqual([
      { reps: 5, weightKg: 80 },
      { reps: 5, weightKg: 85 },
    ])
    expect(store.dailyBudget.exerciseNetKcal).toBe(78)
  })

  it('phases CRUD、SyncStorageAdapter 分片读写与备份绝不含 GitHub 令牌', async () => {
    const store = useAppStore()
    await store.init()

    store.saveSyncConfig({
      owner: 'demo-user',
      repo: 'keepfit-data',
      branch: 'main',
      token: 'github_pat_secret_123456',
      enabled: true,
    })

    const p1 = await savePhase({
      order: 1,
      name: '12周减脂',
      mode: 'cut',
      focus: ['chest', 'core'],
      startDate: '2026-01-01',
      weeks: 12,
    })
    expect((await getPhases()).map((p) => p.id)).toEqual([p1.id])

    // 导出备份包含 phases 但绝对不含 GitHub 令牌
    const exported = await exportAllData()
    expect(exported).toContain('12周减脂')
    expect(exported).not.toContain('github_pat_secret_123456')

    // 适配器读写与软删除墓碑保留
    const adapter = createSyncStorageAdapter()
    await deletePhase(p1.id)
    expect(await getPhases()).toHaveLength(0)
    const rawPhases = await adapter.readShard('phases.json')
    expect(Array.isArray(rawPhases)).toBe(true)
    expect((rawPhases as Array<{ deleted?: boolean }>)[0]?.deleted).toBe(true)

    // 清除令牌并确认不会残留
    store.clearSyncToken()
    expect(store.syncConfig.token).toBe('')
    expect(store.syncConfig.enabled).toBe(false)
  })
})
