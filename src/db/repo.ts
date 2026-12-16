import { nanoid } from 'nanoid'
import { db } from './dexie'
import type { SyncStorageAdapter } from '@/sync/github'
import type {
  BodyLog,
  DirtyShard,
  ExerciseLog,
  Food,
  FoodLog,
  GoalConfig,
  Phase,
  Preferences,
  Profile,
  Syncable,
} from '@/types/models'

export const DEFAULT_PROFILE_ID = 'default-profile'
export const DEFAULT_GOAL_ID = 'default-goal'
export const DEFAULT_PREFERENCES_ID = 'default-preferences'

export function createDefaultProfile(): Profile {
  return {
    id: DEFAULT_PROFILE_ID,
    sex: 'male',
    birthYear: 1995,
    heightCm: 175,
    neatLevel: 1.375,
    updatedAt: Date.now(),
    deleted: false,
  }
}

export function createDefaultGoalConfig(): GoalConfig {
  return {
    id: DEFAULT_GOAL_ID,
    mode: 'maintain',
    focus: ['chest', 'back', 'core'],
    updatedAt: Date.now(),
    deleted: false,
  }
}

export function createDefaultPreferences(): Preferences {
  return {
    id: DEFAULT_PREFERENCES_ID,
    weeklyDays: 4,
    sessionMin: 60,
    equipment: ['gym', 'dumbbell', 'bodyweight'],
    avoidFoods: [],
    allergens: [],
    likedTags: [],
    updatedAt: Date.now(),
    deleted: false,
  }
}

function monthShard(prefix: string, date: string): string {
  const ym = date && date.length >= 7 ? date.slice(0, 7) : 'unknown'
  return `${prefix}:${ym}`
}

/**
 * 彻底剥离任意层级的 Vue 3 Reactive Proxy，确保传给浏览器 IndexedDB 的记录 100% 满足 Structured Clone
 */
function toPlainData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export async function markShardDirty(shard: string, updatedAt = Date.now()): Promise<void> {
  await db.dirtyShards.put({ shard, updatedAt })
}

export async function getDirtyShards(): Promise<DirtyShard[]> {
  return db.dirtyShards.toArray()
}

export async function clearDirtyShards(shards?: string[]): Promise<void> {
  if (!shards) {
    await db.dirtyShards.clear()
    return
  }
  await db.dirtyShards.bulkDelete(shards)
}

// ==================== Profile ====================

export async function getProfile(): Promise<Profile | undefined> {
  const all = await db.profile.toArray()
  const active = all.filter((item) => !item.deleted)
  if (active.length === 0) return undefined
  active.sort((a, b) => b.updatedAt - a.updatedAt)
  return active[0]
}

export type ProfileInput = Omit<Profile, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function saveProfile(input: ProfileInput): Promise<Profile> {
  const now = Date.now()
  const record: Profile = toPlainData({
    ...input,
    id: input.id ?? DEFAULT_PROFILE_ID,
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.profile, db.dirtyShards, async () => {
    await db.profile.put(record)
    await markShardDirty('profile', now)
  })
  return record
}

// ==================== GoalConfig ====================

export async function getGoalConfig(): Promise<GoalConfig | undefined> {
  const all = await db.goalConfig.toArray()
  const active = all.filter((item) => !item.deleted)
  if (active.length === 0) return undefined
  active.sort((a, b) => b.updatedAt - a.updatedAt)
  return active[0]
}

export type GoalConfigInput = Omit<GoalConfig, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function saveGoalConfig(input: GoalConfigInput): Promise<GoalConfig> {
  const now = Date.now()
  const record: GoalConfig = toPlainData({
    ...input,
    id: input.id ?? DEFAULT_GOAL_ID,
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.goalConfig, db.dirtyShards, async () => {
    await db.goalConfig.put(record)
    await markShardDirty('goal', now)
  })
  return record
}

// ==================== Preferences ====================

export async function getPreferences(): Promise<Preferences | undefined> {
  const all = await db.preferences.toArray()
  const active = all.filter((item) => !item.deleted)
  if (active.length === 0) return undefined
  active.sort((a, b) => b.updatedAt - a.updatedAt)
  return active[0]
}

export type PreferencesInput = Omit<Preferences, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function savePreferences(input: PreferencesInput): Promise<Preferences> {
  const now = Date.now()
  const record: Preferences = toPlainData({
    ...input,
    id: input.id ?? DEFAULT_PREFERENCES_ID,
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.preferences, db.dirtyShards, async () => {
    await db.preferences.put(record)
    await markShardDirty('preferences', now)
  })
  return record
}

// ==================== Phases (长期阶段规划) ====================

export type PhaseInput = Omit<Phase, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function getPhases(): Promise<Phase[]> {
  const rows = await db.phases.toArray()
  return rows
    .filter((item) => !item.deleted)
    .sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order
      return a.startDate.localeCompare(b.startDate)
    })
}

export async function savePhase(input: PhaseInput): Promise<Phase> {
  const now = Date.now()
  const record: Phase = toPlainData({
    ...input,
    id: input.id ?? nanoid(),
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.phases, db.dirtyShards, async () => {
    await db.phases.put(record)
    await markShardDirty('phases', now)
  })
  return record
}

export async function deletePhase(id: string): Promise<void> {
  const existing = await db.phases.get(id)
  if (!existing) return
  const now = Date.now()
  await db.transaction('rw', db.phases, db.dirtyShards, async () => {
    await db.phases.put({
      ...existing,
      deleted: true,
      updatedAt: now,
    })
    await markShardDirty('phases', now)
  })
}

// ==================== BodyLogs ====================

export type BodyLogInput = Omit<BodyLog, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function addBodyLog(input: BodyLogInput): Promise<BodyLog> {
  const now = Date.now()
  const record: BodyLog = toPlainData({
    ...input,
    id: input.id ?? nanoid(),
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.bodyLogs, db.dirtyShards, async () => {
    await db.bodyLogs.put(record)
    await markShardDirty(monthShard('body', record.date), now)
  })
  return record
}

export async function deleteBodyLog(id: string): Promise<void> {
  const existing = await db.bodyLogs.get(id)
  if (!existing) return
  const now = Date.now()
  await db.transaction('rw', db.bodyLogs, db.dirtyShards, async () => {
    await db.bodyLogs.put({
      ...existing,
      deleted: true,
      updatedAt: now,
    })
    await markShardDirty(monthShard('body', existing.date), now)
  })
}

export async function getBodyLogs(limit?: number): Promise<BodyLog[]> {
  const rows = await db.bodyLogs.toArray()
  const active = rows
    .filter((item) => !item.deleted)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date)
      return b.updatedAt - a.updatedAt
    })
  return limit !== undefined ? active.slice(0, Math.max(0, limit)) : active
}

export async function getLatestWeight(): Promise<number | undefined> {
  const logs = await getBodyLogs()
  for (const log of logs) {
    if (typeof log.weightKg === 'number' && Number.isFinite(log.weightKg) && log.weightKg > 0) {
      return log.weightKg
    }
  }
  return undefined
}

// ==================== FoodLogs ====================

export type FoodLogInput = Omit<FoodLog, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function addFoodLog(input: FoodLogInput): Promise<FoodLog> {
  const now = Date.now()
  const record: FoodLog = toPlainData({
    ...input,
    id: input.id ?? nanoid(),
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.foodLogs, db.dirtyShards, async () => {
    await db.foodLogs.put(record)
    await markShardDirty(monthShard('food', record.date), now)
  })
  return record
}

export async function deleteFoodLog(id: string): Promise<void> {
  const existing = await db.foodLogs.get(id)
  if (!existing) return
  const now = Date.now()
  await db.transaction('rw', db.foodLogs, db.dirtyShards, async () => {
    await db.foodLogs.put({
      ...existing,
      deleted: true,
      updatedAt: now,
    })
    await markShardDirty(monthShard('food', existing.date), now)
  })
}

export async function getFoodLogsByDate(date: string): Promise<FoodLog[]> {
  const rows = await db.foodLogs.where('date').equals(date).toArray()
  return rows.filter((item) => !item.deleted).sort((a, b) => a.updatedAt - b.updatedAt)
}

export async function getFoodLogsByDateRange(startDate: string, endDate: string): Promise<FoodLog[]> {
  const rows = await db.foodLogs.where('date').between(startDate, endDate, true, true).toArray()
  return rows.filter((item) => !item.deleted).sort((a, b) => a.date.localeCompare(b.date))
}

export async function getAllFoodLogs(): Promise<FoodLog[]> {
  const rows = await db.foodLogs.toArray()
  return rows
    .filter((item) => !item.deleted)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date)
      return b.updatedAt - a.updatedAt
    })
}

// ==================== ExerciseLogs ====================

export type ExerciseLogInput = Omit<ExerciseLog, 'id' | 'updatedAt' | 'deleted'> & {
  id?: string
}

export async function addExerciseLog(input: ExerciseLogInput): Promise<ExerciseLog> {
  const now = Date.now()
  const record: ExerciseLog = toPlainData({
    ...input,
    id: input.id ?? nanoid(),
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.exerciseLogs, db.dirtyShards, async () => {
    await db.exerciseLogs.put(record)
    await markShardDirty(monthShard('exercise', record.date), now)
  })
  return record
}

export async function deleteExerciseLog(id: string): Promise<void> {
  const existing = await db.exerciseLogs.get(id)
  if (!existing) return
  const now = Date.now()
  await db.transaction('rw', db.exerciseLogs, db.dirtyShards, async () => {
    await db.exerciseLogs.put({
      ...existing,
      deleted: true,
      updatedAt: now,
    })
    await markShardDirty(monthShard('exercise', existing.date), now)
  })
}

export async function getExerciseLogsByDate(date: string): Promise<ExerciseLog[]> {
  const rows = await db.exerciseLogs.where('date').equals(date).toArray()
  return rows.filter((item) => !item.deleted).sort((a, b) => a.updatedAt - b.updatedAt)
}

export async function getExerciseLogsByDateRange(
  startDate: string,
  endDate: string,
): Promise<ExerciseLog[]> {
  const rows = await db.exerciseLogs.where('date').between(startDate, endDate, true, true).toArray()
  return rows
    .filter((item) => !item.deleted)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date)
      return b.updatedAt - a.updatedAt
    })
}

export async function getAllExerciseLogs(): Promise<ExerciseLog[]> {
  const rows = await db.exerciseLogs.toArray()
  return rows
    .filter((item) => !item.deleted)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date)
      return b.updatedAt - a.updatedAt
    })
}

export async function getLastExerciseLog(exerciseId: string): Promise<ExerciseLog | undefined> {
  const rows = await db.exerciseLogs.where('exerciseId').equals(exerciseId).toArray()
  const active = rows
    .filter((item) => !item.deleted)
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date)
      return b.updatedAt - a.updatedAt
    })
  return active[0]
}

// ==================== CustomFoods ====================

export type CustomFoodInput = Omit<Food, 'id' | 'source' | 'updatedAt' | 'deleted'> & {
  id?: string
  source?: Food['source']
}

export async function getCustomFoods(): Promise<Food[]> {
  const rows = await db.customFoods.toArray()
  return rows.filter((item) => !item.deleted).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

export async function saveCustomFood(input: CustomFoodInput): Promise<Food> {
  const now = Date.now()
  const record: Food = toPlainData({
    ...input,
    id: input.id ?? `custom_${nanoid()}`,
    source: input.source ?? 'custom',
    per100g: {
      kcal: input.per100g.kcal,
      protein: input.per100g.protein,
      carb: input.per100g.carb,
      fat: input.per100g.fat,
    },
    alias: [...(input.alias ?? [])],
    tags: [...(input.tags ?? [])],
    allergens: [...(input.allergens ?? [])],
    units: (input.units ?? []).map((u) => ({ name: u.name, grams: u.grams })),
    py: input.py ?? '',
    updatedAt: now,
    deleted: false,
  })
  await db.transaction('rw', db.customFoods, db.dirtyShards, async () => {
    await db.customFoods.put(record)
    await markShardDirty('customFoods', now)
  })
  return record
}

export async function saveCustomFoodsBatch(inputs: CustomFoodInput[]): Promise<Food[]> {
  if (inputs.length === 0) return []
  const now = Date.now()
  const records: Food[] = inputs.map((input) =>
    toPlainData({
      ...input,
      id: input.id ?? `custom_${nanoid()}`,
      source: input.source ?? 'custom',
      per100g: {
        kcal: input.per100g.kcal,
        protein: input.per100g.protein,
        carb: input.per100g.carb,
        fat: input.per100g.fat,
      },
      alias: [...(input.alias ?? [])],
      tags: [...(input.tags ?? [])],
      allergens: [...(input.allergens ?? [])],
      units: (input.units ?? []).map((u) => ({ name: u.name, grams: u.grams })),
      py: input.py ?? '',
      updatedAt: now,
      deleted: false,
    }),
  )

  await db.transaction('rw', db.customFoods, db.dirtyShards, async () => {
    await db.customFoods.bulkPut(records)
    await markShardDirty('customFoods', now)
  })
  return records
}

export async function deleteCustomFood(id: string): Promise<void> {
  const existing = await db.customFoods.get(id)
  if (!existing) return
  const now = Date.now()
  await db.transaction('rw', db.customFoods, db.dirtyShards, async () => {
    await db.customFoods.put({
      ...existing,
      deleted: true,
      updatedAt: now,
    })
    await markShardDirty('customFoods', now)
  })
}

// ==================== ImportedFoods (私有/导入完整库，独立于 customFoods) ====================

export async function getImportedFoods(): Promise<Food[]> {
  const rows = await db.importedFoods.toArray()
  return rows.filter((item) => !item.deleted)
}

export async function countImportedFoods(): Promise<number> {
  return db.importedFoods.count()
}

export async function importFoodsBatch(foods: Food[]): Promise<number> {
  const validFoods = foods
    .filter(
      (f) => f && typeof f.id === 'string' && f.id.trim() !== '' && typeof f.name === 'string' && f.name.trim() !== '',
    )
    .map((f) => toPlainData(f))
  await db.transaction('rw', db.importedFoods, async () => {
    await db.importedFoods.clear()
    if (validFoods.length > 0) {
      await db.importedFoods.bulkPut(validFoods)
    }
  })
  return validFoods.length
}

export async function clearImportedFoods(): Promise<void> {
  await db.importedFoods.clear()
}

// ==================== GitHub Sync Storage Adapter ====================

function pickLatestSingleton<T extends Syncable>(rows: T[]): T | null {
  if (rows.length === 0) return null
  const sorted = [...rows].sort((a, b) => b.updatedAt - a.updatedAt)
  return sorted[0] ?? null
}

/**
 * 构建供 src/sync/github.ts 使用的本地 Dexie 存储适配器（读写包含墓碑记录，且写回不再次标脏）
 */
export function createSyncStorageAdapter(): SyncStorageAdapter {
  return {
    async readShard(path: string): Promise<Syncable | Syncable[] | null> {
      if (path === 'profile.json') {
        return pickLatestSingleton(await db.profile.toArray())
      }
      if (path === 'goal.json') {
        return pickLatestSingleton(await db.goalConfig.toArray())
      }
      if (path === 'preferences.json') {
        return pickLatestSingleton(await db.preferences.toArray())
      }
      if (path === 'phases.json') {
        return db.phases.toArray()
      }
      if (path === 'customFoods.json') {
        const rows = await db.customFoods.toArray()
        return rows.map((f) => ({ ...f, updatedAt: f.updatedAt ?? 0 })) as unknown as Syncable[]
      }

      const bodyMatch = /^body\/(\d{4})\.json$/.exec(path)
      if (bodyMatch) {
        const yearPrefix = `${bodyMatch[1]}-`
        const rows = await db.bodyLogs.toArray()
        return rows.filter((r) => r.date.startsWith(yearPrefix))
      }

      const foodMatch = /^food\/(\d{4}-\d{2})\.json$/.exec(path)
      if (foodMatch) {
        const ymPrefix = foodMatch[1]!
        const rows = await db.foodLogs.toArray()
        return rows.filter((r) => r.date.startsWith(ymPrefix))
      }

      const exMatch = /^exercise\/(\d{4}-\d{2})\.json$/.exec(path)
      if (exMatch) {
        const ymPrefix = exMatch[1]!
        const rows = await db.exerciseLogs.toArray()
        return rows.filter((r) => r.date.startsWith(ymPrefix))
      }

      return null
    },

    async writeShard(path: string, data: Syncable | Syncable[] | null): Promise<void> {
      if (path === 'profile.json') {
        if (data && !Array.isArray(data)) {
          await db.profile.put(data as Profile)
        }
        return
      }
      if (path === 'goal.json') {
        if (data && !Array.isArray(data)) {
          await db.goalConfig.put(data as GoalConfig)
        }
        return
      }
      if (path === 'preferences.json') {
        if (data && !Array.isArray(data)) {
          await db.preferences.put(data as Preferences)
        }
        return
      }
      if (path === 'phases.json') {
        const items = Array.isArray(data) ? (data as Phase[]) : []
        await db.transaction('rw', db.phases, async () => {
          await db.phases.clear()
          if (items.length > 0) await db.phases.bulkPut(items)
        })
        return
      }
      if (path === 'customFoods.json') {
        const items = Array.isArray(data) ? (data as unknown as Food[]) : []
        await db.transaction('rw', db.customFoods, async () => {
          await db.customFoods.clear()
          if (items.length > 0) await db.customFoods.bulkPut(items)
        })
        return
      }

      const bodyMatch = /^body\/(\d{4})\.json$/.exec(path)
      if (bodyMatch) {
        const yearPrefix = `${bodyMatch[1]}-`
        const items = Array.isArray(data) ? (data as BodyLog[]) : []
        await db.transaction('rw', db.bodyLogs, async () => {
          const existing = await db.bodyLogs.toArray()
          const oldIds = existing.filter((r) => r.date.startsWith(yearPrefix)).map((r) => r.id)
          if (oldIds.length > 0) await db.bodyLogs.bulkDelete(oldIds)
          if (items.length > 0) await db.bodyLogs.bulkPut(items)
        })
        return
      }

      const foodMatch = /^food\/(\d{4}-\d{2})\.json$/.exec(path)
      if (foodMatch) {
        const ymPrefix = foodMatch[1]!
        const items = Array.isArray(data) ? (data as FoodLog[]) : []
        await db.transaction('rw', db.foodLogs, async () => {
          const existing = await db.foodLogs.toArray()
          const oldIds = existing.filter((r) => r.date.startsWith(ymPrefix)).map((r) => r.id)
          if (oldIds.length > 0) await db.foodLogs.bulkDelete(oldIds)
          if (items.length > 0) await db.foodLogs.bulkPut(items)
        })
        return
      }

      const exMatch = /^exercise\/(\d{4}-\d{2})\.json$/.exec(path)
      if (exMatch) {
        const ymPrefix = exMatch[1]!
        const items = Array.isArray(data) ? (data as ExerciseLog[]) : []
        await db.transaction('rw', db.exerciseLogs, async () => {
          const existing = await db.exerciseLogs.toArray()
          const oldIds = existing.filter((r) => r.date.startsWith(ymPrefix)).map((r) => r.id)
          if (oldIds.length > 0) await db.exerciseLogs.bulkDelete(oldIds)
          if (items.length > 0) await db.exerciseLogs.bulkPut(items)
        })
      }
    },

    async listLocalShards(): Promise<string[]> {
      const shards = new Set<string>()
      const [profiles, goals, prefs, phases, customFoods, bodyLogs, foodLogs, exLogs] =
        await Promise.all([
          db.profile.count(),
          db.goalConfig.count(),
          db.preferences.count(),
          db.phases.count(),
          db.customFoods.count(),
          db.bodyLogs.toArray(),
          db.foodLogs.toArray(),
          db.exerciseLogs.toArray(),
        ])

      if (profiles > 0) shards.add('profile.json')
      if (goals > 0) shards.add('goal.json')
      if (prefs > 0) shards.add('preferences.json')
      if (phases > 0) shards.add('phases.json')
      if (customFoods > 0) shards.add('customFoods.json')

      for (const b of bodyLogs) {
        if (b.date && b.date.length >= 4) {
          shards.add(`body/${b.date.slice(0, 4)}.json`)
        }
      }
      for (const f of foodLogs) {
        if (f.date && f.date.length >= 7) {
          shards.add(`food/${f.date.slice(0, 7)}.json`)
        }
      }
      for (const e of exLogs) {
        if (e.date && e.date.length >= 7) {
          shards.add(`exercise/${e.date.slice(0, 7)}.json`)
        }
      }

      return Array.from(shards)
    },

    async getDirtyShards(): Promise<string[]> {
      const rows = await getDirtyShards()
      return rows.map((r) => r.shard)
    },

    async clearDirtyShards(rawShards: string[]): Promise<void> {
      await clearDirtyShards(rawShards)
    },

    async getLocalPrivateFoodCount(): Promise<number> {
      return countImportedFoods()
    },

    async savePrivateFoods(foods: Food[]): Promise<number> {
      return importFoodsBatch(foods)
    },
  }
}

export const repo = {
  getProfile,
  saveProfile,
  getGoalConfig,
  saveGoalConfig,
  getPreferences,
  savePreferences,
  getPhases,
  savePhase,
  deletePhase,
  addBodyLog,
  deleteBodyLog,
  getBodyLogs,
  getLatestWeight,
  addFoodLog,
  deleteFoodLog,
  getFoodLogsByDate,
  getFoodLogsByDateRange,
  getAllFoodLogs,
  addExerciseLog,
  deleteExerciseLog,
  getExerciseLogsByDate,
  getExerciseLogsByDateRange,
  getAllExerciseLogs,
  getLastExerciseLog,
  getCustomFoods,
  saveCustomFood,
  saveCustomFoodsBatch,
  deleteCustomFood,
  getImportedFoods,
  countImportedFoods,
  importFoodsBatch,
  clearImportedFoods,
  getDirtyShards,
  clearDirtyShards,
  markShardDirty,
  createSyncStorageAdapter,
}
