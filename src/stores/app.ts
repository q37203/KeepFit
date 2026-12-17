import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import {
  clearAiApiKey as clearLocalAiApiKey,
  isAiConfigured,
  loadAiConfig,
  saveAiConfig as saveLocalAiConfig,
  testAiConnection as testOpenAiConnection,
} from '@/ai/openai'
import { calcDailyBudget } from '@/core/energy'
import { evaluatePhaseStatus } from '@/core/phase'
import {
  addBodyLog as repoAddBodyLog,
  addExerciseLog as repoAddExerciseLog,
  addFoodLog as repoAddFoodLog,
  createDefaultGoalConfig,
  createDefaultPreferences,
  createDefaultProfile,
  createSyncStorageAdapter,
  deleteBodyLog as repoDeleteBodyLog,
  deleteCustomFood as repoDeleteCustomFood,
  deleteExerciseLog as repoDeleteExerciseLog,
  deleteFoodLog as repoDeleteFoodLog,
  deletePhase as repoDeletePhase,
  getAllExerciseLogs,
  getAllFoodLogs,
  getBodyLogs,
  getCustomFoods,
  getDirtyShards,
  getExerciseLogsByDate,
  getExerciseLogsByDateRange,
  getFoodLogsByDate,
  getGoalConfig,
  getImportedFoods,
  getLastExerciseLog,
  getPhases,
  getPreferences,
  getProfile,
  importFoodsBatch,
  saveCustomFood as repoSaveCustomFood,
  saveCustomFoodsBatch as repoSaveCustomFoodsBatch,
  saveGoalConfig as repoSaveGoalConfig,
  savePhase as repoSavePhase,
  savePreferences as repoSavePreferences,
  saveProfile as repoSaveProfile,
  type BodyLogInput,
  type CustomFoodInput,
  type ExerciseLogInput,
  type FoodLogInput,
  type GoalConfigInput,
  type PhaseInput,
  type PreferencesInput,
  type ProfileInput,
} from '@/db/repo'
import {
  clearSyncToken as clearGhSyncToken,
  DebouncedSyncScheduler,
  isSyncConfigured,
  loadSyncConfig,
  pullPrivateFoods,
  saveSyncConfig as saveGhSyncConfig,
  syncWithGitHub,
  testConnection,
  uploadPrivateFoods,
  type FetchLike,
  type SyncResult,
  type UploadPrivateFoodsResult,
} from '@/sync/github'
import type {
  AiConfig,
  BodyLog,
  DailyBudget,
  Exercise,
  ExerciseLog,
  ExerciseTutorial,
  Food,
  FoodLog,
  GitHubSyncConfig,
  GoalConfig,
  MealType,
  MuscleGroup,
  Phase,
  PhaseStatus,
  Preferences,
  Profile,
  StrengthSet,
  SyncState,
} from '@/types/models'

export type FoodLibrarySource = 'imported' | 'private-dev' | 'starter' | 'empty'

export interface FoodLibraryStatus {
  source: FoodLibrarySource
  count: number
  customCount: number
  label: string
}

export interface MuscleHeatInfo {
  hoursAgo?: number
  sets7d: number
}

const DEFAULT_WEIGHT_KG = 65

let syncScheduler: DebouncedSyncScheduler | null = null
let tutorialsLoadPromise: Promise<Record<string, ExerciseTutorial>> | null = null

function buildLibraryLabel(source: FoodLibrarySource, count: number): string {
  switch (source) {
    case 'imported':
      return `已导入本地完整食物库（${count} 条）`
    case 'private-dev':
      return `已加载私有食物库（${count} 条）`
    case 'starter':
      return `精简样例食物库（${count} 条）`
    default:
      return '暂未加载食物库'
  }
}

function resolvePublicDataUrl(relativePath: string): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
      ? import.meta.env.BASE_URL
      : '/'
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  const cleanRel = relativePath.replace(/^\/+/, '')
  return `${normalizedBase}${cleanRel}`
}

async function fetchJsonArray<T>(url: string): Promise<T[] | null> {
  if (typeof fetch !== 'function') return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const contentType = res.headers.get('content-type') ?? ''
    const text = await res.text()
    if (!text.trim()) return null
    if (contentType.includes('text/html') || text.trimStart().startsWith('<')) {
      return null
    }
    const parsed = JSON.parse(text) as unknown
    if (Array.isArray(parsed)) {
      return parsed as T[]
    }
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { foods?: unknown }).foods)) {
      return (parsed as { foods: T[] }).foods
    }
    return null
  } catch {
    return null
  }
}

function isValidFoodEntry(item: unknown): item is Food {
  if (!item || typeof item !== 'object') return false
  const f = item as Record<string, unknown>
  if (typeof f.id !== 'string' || !f.id.trim()) return false
  if (typeof f.name !== 'string' || !f.name.trim()) return false
  const p = f.per100g as Record<string, unknown> | undefined
  if (!p || typeof p !== 'object') return false
  return (
    typeof p.kcal === 'number' &&
    typeof p.protein === 'number' &&
    typeof p.carb === 'number' &&
    typeof p.fat === 'number'
  )
}

export const useAppStore = defineStore('app', {
  state: () => ({
    ready: false,
    selectedDate: dayjs().format('YYYY-MM-DD'),
    profile: createDefaultProfile() as Profile,
    goal: createDefaultGoalConfig() as GoalConfig,
    preferences: createDefaultPreferences() as Preferences,
    phases: [] as Phase[],
    bodyLogs: [] as BodyLog[],
    todayFoodLogs: [] as FoodLog[],
    todayExerciseLogs: [] as ExerciseLog[],
    recentExerciseLogs: [] as ExerciseLog[],
    allFoodLogs: [] as FoodLog[],
    allExerciseLogs: [] as ExerciseLog[],
    baseFoods: [] as Food[],
    customFoods: [] as Food[],
    exercises: [] as Exercise[],
    exerciseTutorials: {} as Record<string, ExerciseTutorial>,
    tutorialsLoaded: false,
    tutorialsLoading: false,
    foodLibraryStatus: {
      source: 'empty',
      count: 0,
      customCount: 0,
      label: buildLibraryLabel('empty', 0),
    } as FoodLibraryStatus,
    syncConfig: loadSyncConfig() as GitHubSyncConfig,
    syncState: {
      status: 'idle',
      pendingShards: 0,
    } as SyncState,
    aiConfig: loadAiConfig() as AiConfig,
  }),

  getters: {
    foods(state): Food[] {
      const merged = new Map<string, Food>()
      for (const food of state.customFoods) {
        if (!food.deleted) {
          merged.set(food.id, food)
        }
      }
      for (const food of state.baseFoods) {
        if (!food.deleted && !merged.has(food.id)) {
          merged.set(food.id, food)
        }
      }
      return Array.from(merged.values())
    },

    latestWeightKg(state): number {
      for (const log of state.bodyLogs) {
        if (typeof log.weightKg === 'number' && Number.isFinite(log.weightKg) && log.weightKg > 0) {
          return log.weightKg
        }
      }
      return DEFAULT_WEIGHT_KG
    },

    dailyBudget(state): DailyBudget {
      const weightKg = this.latestWeightKg
      const exerciseNetKcal = state.todayExerciseLogs.reduce((sum, item) => sum + (item.kcalNet || 0), 0)
      const exerciseGrossKcal = state.todayExerciseLogs.reduce((sum, item) => sum + (item.kcalGross || 0), 0)
      const consumed = state.todayFoodLogs.reduce(
        (acc, item) => {
          acc.kcal += item.kcal || 0
          acc.protein += item.protein || 0
          acc.carb += item.carb || 0
          acc.fat += item.fat || 0
          return acc
        },
        { kcal: 0, protein: 0, carb: 0, fat: 0 },
      )

      return calcDailyBudget({
        profile: state.profile,
        weightKg,
        mode: state.goal.mode,
        exerciseNetKcal,
        exerciseGrossKcal,
        consumed,
      })
    },

    todayFoodByMeal(state): Record<MealType, FoodLog[]> {
      const grouped: Record<MealType, FoodLog[]> = {
        breakfast: [],
        lunch: [],
        dinner: [],
        snack: [],
      }
      for (const log of state.todayFoodLogs) {
        if (grouped[log.meal]) {
          grouped[log.meal].push(log)
        }
      }
      return grouped
    },

    phaseStatus(state): PhaseStatus {
      return evaluatePhaseStatus(state.phases, state.selectedDate)
    },

    syncConfigured(state): boolean {
      return isSyncConfigured(state.syncConfig)
    },

    aiConfigured(state): boolean {
      return isAiConfigured(state.aiConfig)
    },

    getExerciseTutorial(state) {
      return (exerciseId: string): ExerciseTutorial | undefined => state.exerciseTutorials[exerciseId]
    },

    recentMuscleHeat(state): Partial<Record<MuscleGroup, MuscleHeatInfo>> {
      const nowMs = Date.now()
      const heat: Partial<Record<MuscleGroup, MuscleHeatInfo>> = {}

      const recordMuscle = (muscle: MuscleGroup, sets: number, hoursAgo: number) => {
        const current = heat[muscle] ?? { sets7d: 0 }
        current.sets7d = Math.round((current.sets7d + sets) * 10) / 10
        if (current.hoursAgo === undefined || hoursAgo < current.hoursAgo) {
          current.hoursAgo = Math.max(0, Math.round(hoursAgo))
        }
        heat[muscle] = current
      }

      for (const log of state.recentExerciseLogs) {
        const logTimeMs = log.updatedAt || dayjs(log.date).endOf('day').valueOf()
        const hoursAgo = Math.max(0, (nowMs - logTimeMs) / (1000 * 60 * 60))
        const primarySets =
          log.sets && log.sets.length > 0 ? log.sets.length : Math.max(1, Math.round(log.durationMin / 10))
        const secondarySets = Math.max(0.5, Math.round(primarySets * 0.5 * 10) / 10)

        for (const m of log.primaryMuscles ?? []) {
          recordMuscle(m, primarySets, hoursAgo)
        }
        for (const m of log.secondaryMuscles ?? []) {
          recordMuscle(m, secondarySets, hoursAgo)
        }
      }

      return heat
    },
  },

  actions: {
    updateFoodLibraryStatus(source: FoodLibrarySource, baseCount: number) {
      this.foodLibraryStatus = {
        source,
        count: baseCount,
        customCount: this.customFoods.length,
        label: buildLibraryLabel(source, baseCount),
      }
    },

    async refreshPendingShards() {
      const dirty = await getDirtyShards()
      this.syncState.pendingShards = dirty.length
    },

    scheduleAutoSync() {
      if (!isSyncConfigured(this.syncConfig)) return
      if (!syncScheduler) {
        syncScheduler = new DebouncedSyncScheduler(async () => {
          await this.syncNow().catch(() => {
            // 错误已记录到 syncState.lastError，不抛出未捕获异常
          })
        }, 30_000)
      }
      syncScheduler.schedule()
    },

    async notifyLocalMutation() {
      await this.refreshPendingShards()
      this.scheduleAutoSync()
    },

    async loadUserDataFromDb() {
      const [
        storedProfile,
        storedGoal,
        storedPrefs,
        phases,
        bodyLogs,
        customFoods,
        allFoodLogs,
        allExerciseLogs,
      ] = await Promise.all([
        getProfile(),
        getGoalConfig(),
        getPreferences(),
        getPhases(),
        getBodyLogs(),
        getCustomFoods(),
        getAllFoodLogs(),
        getAllExerciseLogs(),
      ])

      this.profile = storedProfile ?? (await repoSaveProfile(createDefaultProfile()))
      this.goal = storedGoal ?? (await repoSaveGoalConfig(createDefaultGoalConfig()))
      this.preferences = storedPrefs ?? (await repoSavePreferences(createDefaultPreferences()))
      this.phases = phases
      this.bodyLogs = bodyLogs
      this.customFoods = customFoods
      this.allFoodLogs = allFoodLogs
      this.allExerciseLogs = allExerciseLogs

      await Promise.all([
        this.refreshDayLogs(this.selectedDate),
        this.refreshRecentExerciseLogs(),
        this.refreshPendingShards(),
      ])
    },

    async loadStaticLibraries() {
      const exercisesData = await fetchJsonArray<Exercise>(resolvePublicDataUrl('data/exercises.json'))
      if (exercisesData) {
        this.exercises = exercisesData
      }

      const imported = await getImportedFoods()
      if (imported.length > 0) {
        this.baseFoods = imported
        this.updateFoodLibraryStatus('imported', imported.length)
        return
      }

      const privateFoods = await fetchJsonArray<Food>('/private-data/foods.json')
      if (privateFoods && privateFoods.length > 0) {
        this.baseFoods = privateFoods
        this.updateFoodLibraryStatus('private-dev', privateFoods.length)
        return
      }

      const starterFoods = await fetchJsonArray<Food>(
        resolvePublicDataUrl('data/foods-starter.json'),
      )
      if (starterFoods && starterFoods.length > 0) {
        this.baseFoods = starterFoods
        this.updateFoodLibraryStatus('starter', starterFoods.length)
        return
      }

      this.baseFoods = []
      this.updateFoodLibraryStatus('empty', 0)
    },

    async init() {
      this.syncConfig = loadSyncConfig()
      this.aiConfig = loadAiConfig()
      await Promise.all([this.loadUserDataFromDb(), this.loadStaticLibraries()])
      this.updateFoodLibraryStatus(this.foodLibraryStatus.source, this.baseFoods.length)
      this.ready = true

      // 若已配置 GitHub 同步令牌，启动后自动拉取合并并自动同步私有食物库
      if (isSyncConfigured(this.syncConfig)) {
        void this.syncNow().catch(() => {
          // 同步错误已写入 syncState
        })
      }
    },

    async reloadFromDb() {
      await this.loadUserDataFromDb()
      const imported = await getImportedFoods()
      if (imported.length > 0) {
        this.baseFoods = imported
        this.updateFoodLibraryStatus('imported', imported.length)
      } else {
        this.updateFoodLibraryStatus(this.foodLibraryStatus.source, this.baseFoods.length)
      }
    },

    async setDate(date: string) {
      this.selectedDate = date
      await this.refreshDayLogs(date)
    },

    async refreshDayLogs(date?: string) {
      const targetDate = date ?? this.selectedDate
      const [foodLogs, exerciseLogs] = await Promise.all([
        getFoodLogsByDate(targetDate),
        getExerciseLogsByDate(targetDate),
      ])
      if (targetDate === this.selectedDate) {
        this.todayFoodLogs = foodLogs
        this.todayExerciseLogs = exerciseLogs
      }
    },

    async refreshRecentExerciseLogs() {
      const endDate = dayjs().format('YYYY-MM-DD')
      const startDate = dayjs().subtract(6, 'day').format('YYYY-MM-DD')
      this.recentExerciseLogs = await getExerciseLogsByDateRange(startDate, endDate)
    },

    async saveProfile(patch: Partial<ProfileInput>) {
      const merged: ProfileInput = {
        id: this.profile.id,
        sex: patch.sex ?? this.profile.sex,
        birthYear: patch.birthYear ?? this.profile.birthYear,
        heightCm: patch.heightCm ?? this.profile.heightCm,
        neatLevel: patch.neatLevel ?? this.profile.neatLevel,
        kcalOverride: 'kcalOverride' in patch ? patch.kcalOverride : this.profile.kcalOverride,
        proteinOverride:
          'proteinOverride' in patch ? patch.proteinOverride : this.profile.proteinOverride,
      }
      this.profile = await repoSaveProfile(merged)
      await this.notifyLocalMutation()
      return this.profile
    },

    async saveGoal(patch: Partial<GoalConfigInput>) {
      const merged: GoalConfigInput = {
        id: this.goal.id,
        mode: patch.mode ?? this.goal.mode,
        focus: patch.focus ?? this.goal.focus,
        targetBodyFatPct:
          'targetBodyFatPct' in patch ? patch.targetBodyFatPct : this.goal.targetBodyFatPct,
        targetGirth: 'targetGirth' in patch ? patch.targetGirth : this.goal.targetGirth,
      }
      this.goal = await repoSaveGoalConfig(merged)
      await this.notifyLocalMutation()
      return this.goal
    },

    async savePreferences(patch: Partial<PreferencesInput>) {
      const merged: PreferencesInput = {
        id: this.preferences.id,
        weeklyDays: patch.weeklyDays ?? this.preferences.weeklyDays,
        sessionMin: patch.sessionMin ?? this.preferences.sessionMin,
        equipment: patch.equipment ?? this.preferences.equipment,
        avoidFoods: patch.avoidFoods ?? this.preferences.avoidFoods,
        allergens: patch.allergens ?? this.preferences.allergens,
        likedTags: patch.likedTags ?? this.preferences.likedTags,
      }
      this.preferences = await repoSavePreferences(merged)
      await this.notifyLocalMutation()
      return this.preferences
    },

    // ==================== 长期阶段规划 ====================

    async savePhase(input: PhaseInput) {
      const saved = await repoSavePhase(input)
      this.phases = await getPhases()
      await this.notifyLocalMutation()
      return saved
    },

    async deletePhase(id: string) {
      await repoDeletePhase(id)
      this.phases = await getPhases()
      await this.notifyLocalMutation()
    },

    async activatePhase(phase: Phase, options?: { startTodayIfFuture?: boolean }) {
      const today = this.selectedDate || dayjs().format('YYYY-MM-DD')
      if (options?.startTodayIfFuture !== false && phase.startDate > today) {
        await repoSavePhase({
          id: phase.id,
          order: phase.order,
          name: phase.name,
          mode: phase.mode,
          focus: [...phase.focus],
          startDate: today,
          weeks: phase.weeks,
          targetBodyFatPct: phase.targetBodyFatPct,
          targetGirth: phase.targetGirth ? { ...phase.targetGirth } : undefined,
        })
        this.phases = await getPhases()
      }

      await this.saveGoal({
        mode: phase.mode,
        focus: [...phase.focus],
        targetBodyFatPct: phase.targetBodyFatPct,
        targetGirth: phase.targetGirth ? { ...phase.targetGirth } : undefined,
      })
    },

    // ==================== 身体 / 饮食 / 运动记录 ====================

    async addBodyLog(input: BodyLogInput) {
      const saved = await repoAddBodyLog(input)
      this.bodyLogs = await getBodyLogs()
      await this.notifyLocalMutation()
      return saved
    },

    async deleteBodyLog(id: string) {
      await repoDeleteBodyLog(id)
      this.bodyLogs = await getBodyLogs()
      await this.notifyLocalMutation()
    },

    async addFoodLog(input: FoodLogInput) {
      const saved = await repoAddFoodLog(input)
      const [, allFoods] = await Promise.all([
        this.refreshDayLogs(this.selectedDate),
        getAllFoodLogs(),
      ])
      this.allFoodLogs = allFoods
      await this.notifyLocalMutation()
      return saved
    },

    async deleteFoodLog(id: string) {
      await repoDeleteFoodLog(id)
      const [, allFoods] = await Promise.all([
        this.refreshDayLogs(this.selectedDate),
        getAllFoodLogs(),
      ])
      this.allFoodLogs = allFoods
      await this.notifyLocalMutation()
    },

    async addExerciseLog(input: ExerciseLogInput) {
      const saved = await repoAddExerciseLog(input)
      const [, , allEx] = await Promise.all([
        this.refreshDayLogs(this.selectedDate),
        this.refreshRecentExerciseLogs(),
        getAllExerciseLogs(),
      ])
      this.allExerciseLogs = allEx
      await this.notifyLocalMutation()
      return saved
    },

    async deleteExerciseLog(id: string) {
      await repoDeleteExerciseLog(id)
      const [, , allEx] = await Promise.all([
        this.refreshDayLogs(this.selectedDate),
        this.refreshRecentExerciseLogs(),
        getAllExerciseLogs(),
      ])
      this.allExerciseLogs = allEx
      await this.notifyLocalMutation()
    },

    async saveCustomFood(food: CustomFoodInput) {
      const saved = await repoSaveCustomFood(food)
      this.customFoods = await getCustomFoods()
      this.updateFoodLibraryStatus(this.foodLibraryStatus.source, this.baseFoods.length)
      await this.notifyLocalMutation()
      return saved
    },

    async importCustomFoodsBatch(foods: Food[]): Promise<number> {
      if (!Array.isArray(foods) || foods.length === 0) return 0
      const saved = await repoSaveCustomFoodsBatch(foods)
      this.customFoods = await getCustomFoods()
      this.updateFoodLibraryStatus(this.foodLibraryStatus.source, this.baseFoods.length)
      await this.notifyLocalMutation()
      return saved.length
    },

    async deleteCustomFood(id: string) {
      await repoDeleteCustomFood(id)
      this.customFoods = await getCustomFoods()
      this.updateFoodLibraryStatus(this.foodLibraryStatus.source, this.baseFoods.length)
      await this.notifyLocalMutation()
    },

    async importFoodLibraryJson(jsonText: string): Promise<number> {
      let parsed: unknown
      try {
        parsed = JSON.parse(jsonText)
      } catch {
        throw new Error('食物库文件不是有效的 JSON 格式')
      }

      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { foods?: unknown }).foods)
          ? (parsed as { foods: unknown[] }).foods
          : null

      if (!rawList) {
        throw new Error('食物库 JSON 格式无效，应为食物数组或包含 foods 数组的对象')
      }

      const validFoods = rawList.filter(isValidFoodEntry).map((item) => ({
        ...item,
        alias: Array.isArray(item.alias) ? item.alias : [],
        py: typeof item.py === 'string' ? item.py : '',
        units: Array.isArray(item.units) ? item.units : [],
        tags: Array.isArray(item.tags) ? item.tags : [],
        allergens: Array.isArray(item.allergens) ? item.allergens : [],
      }))

      if (validFoods.length === 0) {
        throw new Error('未在文件中找到有效的食物条目')
      }

      const importedCount = await importFoodsBatch(validFoods)
      this.baseFoods = await getImportedFoods()
      this.updateFoodLibraryStatus('imported', this.baseFoods.length)
      return importedCount
    },

    async getLastSetsForExercise(exerciseId: string): Promise<StrengthSet[]> {
      const last = await getLastExerciseLog(exerciseId)
      if (!last?.sets || last.sets.length === 0) {
        return []
      }
      return last.sets.map((s) => ({ reps: s.reps, weightKg: s.weightKg }))
    },

    // ==================== 动作教程懒加载（不阻塞首屏 init） ====================

    async ensureTutorialsLoaded(): Promise<Record<string, ExerciseTutorial>> {
      if (this.tutorialsLoaded) {
        return this.exerciseTutorials
      }
      if (tutorialsLoadPromise) {
        return tutorialsLoadPromise
      }

      this.tutorialsLoading = true
      const promise = (async (): Promise<Record<string, ExerciseTutorial>> => {
        try {
          if (typeof fetch !== 'function') {
            return this.exerciseTutorials
          }
          const res = await fetch(resolvePublicDataUrl('data/exercise-tutorials.json'))
          if (!res.ok) {
            return this.exerciseTutorials
          }
          const contentType = res.headers.get('content-type') ?? ''
          const text = await res.text()
          if (!text.trim() || contentType.includes('text/html') || text.trimStart().startsWith('<')) {
            return this.exerciseTutorials
          }
          const parsed = JSON.parse(text) as unknown
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            this.exerciseTutorials = parsed as Record<string, ExerciseTutorial>
            this.tutorialsLoaded = true
          }
        } catch {
          // 优雅降级，不抛出未捕获异常
        } finally {
          this.tutorialsLoading = false
          tutorialsLoadPromise = null
        }
        return this.exerciseTutorials
      })()

      tutorialsLoadPromise = promise
      return promise
    },

    // ==================== GitHub 私有仓库同步 ====================

    saveSyncConfig(patch: Partial<GitHubSyncConfig>): GitHubSyncConfig {
      const merged: GitHubSyncConfig = {
        ...this.syncConfig,
        ...patch,
      }
      saveGhSyncConfig(merged)
      this.syncConfig = loadSyncConfig()
      if (!isSyncConfigured(this.syncConfig) && syncScheduler) {
        syncScheduler.cancel()
      }
      return this.syncConfig
    },

    clearSyncToken(): GitHubSyncConfig {
      if (syncScheduler) {
        syncScheduler.cancel()
      }
      clearGhSyncToken()
      this.syncConfig = loadSyncConfig()
      this.syncState = {
        status: 'idle',
        pendingShards: this.syncState.pendingShards,
      }
      return this.syncConfig
    },

    async testSyncConnection(
      cfg?: GitHubSyncConfig,
      fetchFn?: FetchLike,
    ): Promise<{ ok: boolean; message: string }> {
      return testConnection(cfg ?? this.syncConfig, fetchFn)
    },

    async syncNow(fetchFn?: FetchLike): Promise<SyncResult> {
      if (!isSyncConfigured(this.syncConfig)) {
        const msg = '尚未配置并启用 GitHub 私有仓库同步'
        this.syncState = {
          ...this.syncState,
          status: 'error',
          lastError: msg,
        }
        throw new Error(msg)
      }

      if (syncScheduler) {
        syncScheduler.cancel()
      }

      this.syncState = {
        ...this.syncState,
        status: 'syncing',
        lastError: undefined,
      }

      try {
        const result = await syncWithGitHub(
          this.syncConfig,
          createSyncStorageAdapter(),
          fetchFn,
        )

        if (result.pulledShards.length > 0 || result.foodsUpdated) {
          await this.reloadFromDb()
        } else {
          await this.refreshPendingShards()
        }

        this.syncState = {
          status: 'success',
          lastSyncAt: result.syncedAt,
          lastError: undefined,
          pendingShards: this.syncState.pendingShards,
          remoteFoodCount: result.remoteFoodCount ?? this.syncState.remoteFoodCount,
        }

        return result
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        await this.refreshPendingShards()
        this.syncState = {
          ...this.syncState,
          status: 'error',
          lastError: msg,
        }
        throw error
      }
    },

    async pullPrivateFoodsFromRemote(fetchFn?: FetchLike): Promise<number> {
      const res = await pullPrivateFoods(this.syncConfig, fetchFn, { force: true })
      const importedCount = await importFoodsBatch(res.foods)
      this.baseFoods = await getImportedFoods()
      this.updateFoodLibraryStatus('imported', this.baseFoods.length)
      this.syncState = {
        ...this.syncState,
        remoteFoodCount: importedCount,
      }
      return importedCount
    },

    async uploadPrivateFoodsToRemote(fetchFn?: FetchLike): Promise<UploadPrivateFoodsResult> {
      const foodsToUpload = this.baseFoods.length > 0 ? this.baseFoods : this.foods
      if (foodsToUpload.length === 0) {
        throw new Error('本地食物库为空，无法上传')
      }
      const res = await uploadPrivateFoods(this.syncConfig, foodsToUpload, fetchFn)
      this.syncState = {
        ...this.syncState,
        remoteFoodCount: res.count,
      }
      return res
    },

    // ==================== AI 大模型配置（仅存本机，不同步与导出） ====================

    saveAiConfig(patch: Partial<AiConfig>): AiConfig {
      const merged: AiConfig = {
        ...this.aiConfig,
        ...patch,
      }
      saveLocalAiConfig(merged)
      this.aiConfig = loadAiConfig()
      return this.aiConfig
    },

    clearAiApiKey(): AiConfig {
      clearLocalAiApiKey()
      this.aiConfig = loadAiConfig()
      return this.aiConfig
    },

    async testAiConnection(
      cfg?: AiConfig,
      fetchFn?: FetchLike,
    ): Promise<{ ok: boolean; message: string }> {
      return testOpenAiConnection(cfg ?? this.aiConfig, fetchFn)
    },
  },
})
