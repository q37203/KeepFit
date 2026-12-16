import { db } from '@/db/dexie'
import { markShardDirty } from '@/db/repo'
import type {
  BodyLog,
  ExerciseLog,
  Food,
  FoodLog,
  GoalConfig,
  Phase,
  Preferences,
  Profile,
} from '@/types/models'

export const BACKUP_SCHEMA_VERSION = 2

export interface BackupDataTables {
  profile: Profile[]
  goalConfig: GoalConfig[]
  preferences: Preferences[]
  phases: Phase[]
  bodyLogs: BodyLog[]
  foodLogs: FoodLog[]
  exerciseLogs: ExerciseLog[]
  customFoods: Food[]
}

export interface BackupPayload {
  app: 'keepfit'
  version: number
  exportedAt: string
  data: BackupDataTables
}

export interface ImportAllDataResult {
  version: number
  counts: {
    profile: number
    goalConfig: number
    preferences: number
    phases: number
    bodyLogs: number
    foodLogs: number
    exerciseLogs: number
    customFoods: number
  }
}

/**
 * 导出全部用户记录与设置（含 phases 与 customFoods，绝不含 importedFoods 大库及 GitHub 令牌）
 */
export async function exportAllData(): Promise<string> {
  const [profile, goalConfig, preferences, phases, bodyLogs, foodLogs, exerciseLogs, customFoods] =
    await Promise.all([
      db.profile.toArray(),
      db.goalConfig.toArray(),
      db.preferences.toArray(),
      db.phases.toArray(),
      db.bodyLogs.toArray(),
      db.foodLogs.toArray(),
      db.exerciseLogs.toArray(),
      db.customFoods.toArray(),
    ])

  const payload: BackupPayload = {
    app: 'keepfit',
    version: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      profile: profile.filter((r) => !r.deleted),
      goalConfig: goalConfig.filter((r) => !r.deleted),
      preferences: preferences.filter((r) => !r.deleted),
      phases: phases.filter((r) => !r.deleted),
      bodyLogs: bodyLogs.filter((r) => !r.deleted),
      foodLogs: foodLogs.filter((r) => !r.deleted),
      exerciseLogs: exerciseLogs.filter((r) => !r.deleted),
      customFoods: customFoods.filter((r) => !r.deleted),
    },
  }

  return JSON.stringify(payload, null, 2)
}

function assertArrayField<T>(obj: Record<string, unknown>, key: string): T[] {
  const val = obj[key]
  if (val === undefined) return []
  if (!Array.isArray(val)) {
    throw new Error(`备份文件格式无效：data.${key} 必须是数组`)
  }
  return val as T[]
}

function shouldApplyIncoming(
  existingUpdatedAt: number | undefined,
  incomingUpdatedAt: number | undefined,
): boolean {
  if (existingUpdatedAt === undefined) return true
  if (incomingUpdatedAt === undefined) return true
  return incomingUpdatedAt >= existingUpdatedAt
}

/**
 * 校验版本化备份 JSON（兼容 v1 与 v2），并按 updatedAt 较新优先（LWW）合并导入到本地 Dexie
 */
export async function importAllData(jsonText: string): Promise<ImportAllDataResult> {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件内容无效')
  }

  const root = parsed as Record<string, unknown>
  if (root.app !== 'keepfit') {
    throw new Error('备份文件来源不匹配（缺少 app: "keepfit"）')
  }
  if (typeof root.version !== 'number' || root.version < 1 || root.version > BACKUP_SCHEMA_VERSION) {
    throw new Error(`不支持的备份版本号：${String(root.version)}`)
  }
  if (!root.data || typeof root.data !== 'object' || Array.isArray(root.data)) {
    throw new Error('备份文件缺少 data 字段')
  }

  const dataObj = root.data as Record<string, unknown>
  const profiles = assertArrayField<Profile>(dataObj, 'profile')
  const goals = assertArrayField<GoalConfig>(dataObj, 'goalConfig')
  const prefs = assertArrayField<Preferences>(dataObj, 'preferences')
  const phases = assertArrayField<Phase>(dataObj, 'phases')
  const bodyLogs = assertArrayField<BodyLog>(dataObj, 'bodyLogs')
  const foodLogs = assertArrayField<FoodLog>(dataObj, 'foodLogs')
  const exerciseLogs = assertArrayField<ExerciseLog>(dataObj, 'exerciseLogs')
  const customFoods = assertArrayField<Food>(dataObj, 'customFoods')

  const now = Date.now()
  const counts = {
    profile: 0,
    goalConfig: 0,
    preferences: 0,
    phases: 0,
    bodyLogs: 0,
    foodLogs: 0,
    exerciseLogs: 0,
    customFoods: 0,
  }

  await db.transaction(
    'rw',
    [
      db.profile,
      db.goalConfig,
      db.preferences,
      db.phases,
      db.bodyLogs,
      db.foodLogs,
      db.exerciseLogs,
      db.customFoods,
      db.dirtyShards,
    ],
    async () => {
      for (const item of profiles) {
        if (!item?.id) continue
        const existing = await db.profile.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.profile.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty('profile', now)
          counts.profile++
        }
      }

      for (const item of goals) {
        if (!item?.id) continue
        const existing = await db.goalConfig.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.goalConfig.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty('goal', now)
          counts.goalConfig++
        }
      }

      for (const item of prefs) {
        if (!item?.id) continue
        const existing = await db.preferences.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.preferences.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty('preferences', now)
          counts.preferences++
        }
      }

      for (const item of phases) {
        if (!item?.id || !item?.startDate) continue
        const existing = await db.phases.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.phases.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty('phases', now)
          counts.phases++
        }
      }

      for (const item of bodyLogs) {
        if (!item?.id || !item?.date) continue
        const existing = await db.bodyLogs.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.bodyLogs.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty(`body:${item.date.slice(0, 7)}`, now)
          counts.bodyLogs++
        }
      }

      for (const item of foodLogs) {
        if (!item?.id || !item?.date) continue
        const existing = await db.foodLogs.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.foodLogs.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty(`food:${item.date.slice(0, 7)}`, now)
          counts.foodLogs++
        }
      }

      for (const item of exerciseLogs) {
        if (!item?.id || !item?.date) continue
        const existing = await db.exerciseLogs.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.exerciseLogs.put({ ...item, updatedAt: item.updatedAt ?? now })
          await markShardDirty(`exercise:${item.date.slice(0, 7)}`, now)
          counts.exerciseLogs++
        }
      }

      for (const item of customFoods) {
        if (!item?.id || !item?.name) continue
        const existing = await db.customFoods.get(item.id)
        if (shouldApplyIncoming(existing?.updatedAt, item.updatedAt)) {
          await db.customFoods.put({
            ...item,
            source: item.source ?? 'custom',
            updatedAt: item.updatedAt ?? now,
          })
          await markShardDirty('customFoods', now)
          counts.customFoods++
        }
      }
    },
  )

  return {
    version: root.version,
    counts,
  }
}
