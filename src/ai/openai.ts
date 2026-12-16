import dayjs from 'dayjs'
import { getMuscleName, MEAL_LABELS, MUSCLE_ORDER } from '@/core/muscles'
import { calcCompletedSets7d } from '@/core/recommend/workout'
import type {
  AiConfig,
  AiDietItem,
  AiDietMeal,
  AiDietPlan,
  AiDietResponse,
  AiWorkoutExercise,
  AiWorkoutPlan,
  AiWorkoutResponse,
  DailyBudget,
  DietScene,
  Exercise,
  ExerciseLog,
  GoalConfig,
  Intensity,
  MealType,
  MuscleGroup,
  Preferences,
} from '@/types/models'

export const AI_CONFIG_STORAGE_KEY = 'keepfit_ai_config_v1'

export type FetchLike = typeof fetch

export interface AiProviderPreset {
  id: string
  name: string
  baseUrl: string
  model: string
  corsNote: string
}

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    corsNote: '支持 OpenAI 兼容协议与浏览器直连',
  },
  {
    id: 'qwen',
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    corsNote: '阿里云百炼 OpenAI 兼容模式',
  },
  {
    id: 'kimi',
    name: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    corsNote: '月之暗面 OpenAI 兼容接口',
  },
  {
    id: 'zhipu',
    name: '智谱',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    corsNote: '智谱开放平台 OpenAI 兼容接口',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    corsNote: '官方接口（需可访问 OpenAI 的网络环境）',
  },
] as const

const VALID_MUSCLES = new Set<string>(MUSCLE_ORDER)
const VALID_MEALS = new Set<string>(['breakfast', 'lunch', 'dinner', 'snack'])
const VALID_SCENES = new Set<string>(['cook', 'takeout'])
const VALID_INTENSITIES = new Set<string>(['low', 'mid', 'high'])

// ==================== 本地配置（仅存本机，绝不同步与导出） ====================

const memoryStorage = new Map<string, string>()

function getStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return globalThis.localStorage
  }
  return {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryStorage.set(key, value)
    },
    removeItem: (key: string) => {
      memoryStorage.delete(key)
    },
  }
}

export function createDefaultAiConfig(): AiConfig {
  return {
    enabled: false,
    baseUrl: AI_PROVIDER_PRESETS[0]!.baseUrl,
    apiKey: '',
    model: AI_PROVIDER_PRESETS[0]!.model,
  }
}

function normalizeAiConfig(raw: Partial<AiConfig> | null | undefined): AiConfig {
  const defaults = createDefaultAiConfig()
  return {
    enabled: Boolean(raw?.enabled),
    baseUrl:
      typeof raw?.baseUrl === 'string' && raw.baseUrl.trim()
        ? raw.baseUrl.trim()
        : defaults.baseUrl,
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '',
    model:
      typeof raw?.model === 'string' && raw.model.trim() ? raw.model.trim() : defaults.model,
  }
}

export function loadAiConfig(): AiConfig {
  const storage = getStorage()
  try {
    const raw = storage.getItem(AI_CONFIG_STORAGE_KEY)
    if (!raw) return createDefaultAiConfig()
    const parsed = JSON.parse(raw) as Partial<AiConfig>
    return normalizeAiConfig(parsed)
  } catch {
    return createDefaultAiConfig()
  }
}

export function saveAiConfig(cfg: AiConfig): void {
  const storage = getStorage()
  const normalized = normalizeAiConfig(cfg)
  storage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(normalized))
}

export function clearAiApiKey(): void {
  const current = loadAiConfig()
  saveAiConfig({
    ...current,
    apiKey: '',
    enabled: false,
  })
}

export function isAiConfigured(cfg: AiConfig): boolean {
  const c = normalizeAiConfig(cfg)
  return Boolean(c.enabled && c.baseUrl && c.apiKey && c.model)
}

// ==================== OpenAI 兼容 HTTP 封装 ====================

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

function resolveFetch(fetchFn?: FetchLike): FetchLike {
  const fn = fetchFn ?? globalThis.fetch
  if (typeof fn !== 'function') {
    throw new Error('当前运行环境不支持 fetch 请求')
  }
  return fn
}

function buildChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '')
  if (clean.endsWith('/chat/completions')) {
    return clean
  }
  return `${clean}/chat/completions`
}

function formatAiNetworkError(error: unknown): string {
  if (error instanceof TypeError) {
    return '网络请求失败，可能是该 AI 接口未开启浏览器跨域（CORS）或网络不可达，请更换支持浏览器 CORS 的接口或配置代理'
  }
  const msg = error instanceof Error ? error.message : String(error)
  if (/failed to fetch|networkerror|load failed|cors/i.test(msg)) {
    return '网络请求失败，可能是该 AI 接口未开启浏览器跨域（CORS）或网络不可达，请更换支持浏览器 CORS 的接口或配置代理'
  }
  return `请求失败：${msg}`
}

async function readApiErrorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text()
    if (!text) return ''
    const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string }
    if (typeof parsed.error?.message === 'string') return parsed.error.message
    if (typeof parsed.message === 'string') return parsed.message
    return text.slice(0, 160)
  } catch {
    return ''
  }
}

function formatAiHttpError(status: number, detail: string): string {
  if (status === 401) {
    return 'API Key 无效或已过期（401），请检查并重新填写密钥'
  }
  if (status === 403) {
    return '接口拒绝访问（403），请检查账号权限或余额是否充足'
  }
  if (status === 404) {
    return '接口路径或模型不存在（404），请检查 Base URL 与模型名是否正确'
  }
  if (status === 429) {
    return '请求频率超限或配额不足（429），请稍后再试'
  }
  return `AI 接口返回错误（HTTP ${status}）${detail ? `：${detail}` : ''}`
}

async function callChatCompletions(
  cfg: AiConfig,
  messages: ChatMessage[],
  options: { fetchFn?: FetchLike; maxTokens?: number; temperature?: number } = {},
): Promise<{ content: string; model: string }> {
  const normalized = normalizeAiConfig(cfg)
  if (!normalized.baseUrl) {
    throw new Error('请先填写 AI 接口 Base URL')
  }
  if (!normalized.apiKey) {
    throw new Error('请先填写 AI API Key')
  }
  if (!normalized.model) {
    throw new Error('请先填写 AI 模型名称')
  }

  const doFetch = resolveFetch(options.fetchFn)
  const url = buildChatCompletionsUrl(normalized.baseUrl)

  let res: Response
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${normalized.apiKey}`,
      },
      body: JSON.stringify({
        model: normalized.model,
        messages,
        temperature: options.temperature ?? 0.4,
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
      }),
    })
  } catch (error) {
    throw new Error(formatAiNetworkError(error))
  }

  if (!res.ok) {
    const detail = await readApiErrorDetail(res)
    throw new Error(formatAiHttpError(res.status, detail))
  }

  const data = (await res.json()) as {
    model?: string
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> }
    }>
  }

  const rawContent = data.choices?.[0]?.message?.content
  let content = ''
  if (typeof rawContent === 'string') {
    content = rawContent
  } else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('\n')
  }

  if (!content.trim()) {
    throw new Error('AI 接口返回内容为空，请稍后重试')
  }

  return {
    content: content.trim(),
    model: typeof data.model === 'string' && data.model ? data.model : normalized.model,
  }
}

/**
 * 测试 AI 接口连通性（极简 Chat Completions 请求）
 */
export async function testAiConnection(
  cfg: AiConfig,
  fetchFn?: FetchLike,
): Promise<{ ok: boolean; message: string }> {
  const normalized = normalizeAiConfig(cfg)
  if (!normalized.baseUrl) {
    return { ok: false, message: '请先填写 Base URL' }
  }
  if (!normalized.apiKey) {
    return { ok: false, message: '请先填写 API Key' }
  }
  if (!normalized.model) {
    return { ok: false, message: '请先填写模型名称' }
  }

  try {
    const res = await callChatCompletions(
      normalized,
      [{ role: 'user', content: '请仅回复 OK' }],
      { fetchFn, maxTokens: 16, temperature: 0 },
    )
    return {
      ok: true,
      message: `连接成功（模型：${res.model}）`,
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

// ==================== 稳健 JSON 提取 ====================

export function extractJsonFromText(rawText: string): unknown | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null

  // 1. 直接解析
  try {
    return JSON.parse(trimmed)
  } catch {
    // continue
  }

  // 2. 提取 ```json ... ``` 或 ``` ... ``` 代码块
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim())
    } catch {
      // continue
    }
  }

  // 3. 提取首个 { 与最后一个 } 之间内容
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1))
    } catch {
      // continue
    }
  }

  return null
}

// ==================== AI 训练推荐 ====================

export interface AiWorkoutContext {
  date: string
  goal: GoalConfig
  preferences: Preferences
  recentLogs7d: ExerciseLog[]
  exercises: Exercise[]
  weightKg: number
  overrideEquipment?: string[]
  overrideSessionMin?: number
  userNote?: string
}

function get48hPrimaryMuscles(logs: ExerciseLog[], refDate: string): MuscleGroup[] {
  const set = new Set<MuscleGroup>()
  const ref = dayjs(refDate)
  for (const log of logs) {
    if (log.deleted || log.kind !== 'strength') continue
    const diff = ref.diff(dayjs(log.date), 'day')
    if (diff >= 0 && diff <= 1) {
      for (const m of log.primaryMuscles ?? []) {
        set.add(m)
      }
    }
  }
  return Array.from(set)
}

function matchExerciseId(
  rawId: string | undefined,
  rawName: string,
  exercises: Exercise[],
): string | undefined {
  if (rawId) {
    const exactId = exercises.find((e) => e.id === rawId)
    if (exactId) return exactId.id
  }
  const cleanName = rawName.trim().toLowerCase()
  if (!cleanName) return undefined

  const exactName = exercises.find((e) => e.name.trim().toLowerCase() === cleanName)
  if (exactName) return exactName.id

  const partial = exercises.find(
    (e) =>
      e.name.trim().toLowerCase().includes(cleanName) ||
      cleanName.includes(e.name.trim().toLowerCase()),
  )
  return partial?.id
}

function normalizeWorkoutPlan(raw: unknown, exercises: Exercise[]): AiWorkoutPlan | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>

  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : ''
  const isRestDay = Boolean(obj.isRestDay)
  const restReason = typeof obj.restReason === 'string' ? obj.restReason.trim() : undefined

  const targetMuscles: MuscleGroup[] = Array.isArray(obj.targetMuscles)
    ? obj.targetMuscles.filter((m): m is MuscleGroup => typeof m === 'string' && VALID_MUSCLES.has(m))
    : []

  const rawExercises = Array.isArray(obj.exercises) ? obj.exercises : []
  const parsedExercises: AiWorkoutExercise[] = []

  for (const item of rawExercises) {
    if (!item || typeof item !== 'object') continue
    const e = item as Record<string, unknown>
    const name = typeof e.name === 'string' ? e.name.trim() : ''
    if (!name) continue

    const sets = Math.max(1, Math.min(10, Math.round(Number(e.sets) || 3)))
    let repsRange: [number, number] = [8, 12]
    if (Array.isArray(e.repsRange) && e.repsRange.length >= 2) {
      const low = Math.max(1, Math.round(Number(e.repsRange[0]) || 8))
      const high = Math.max(low, Math.round(Number(e.repsRange[1]) || 12))
      repsRange = [low, high]
    }

    const rawId = typeof e.exerciseId === 'string' ? e.exerciseId.trim() : undefined
    const matchedId = matchExerciseId(rawId, name, exercises)

    parsedExercises.push({
      name,
      ...(matchedId ? { exerciseId: matchedId } : {}),
      sets,
      repsRange,
      weightHint: typeof e.weightHint === 'string' && e.weightHint.trim() ? e.weightHint.trim() : '中等控制重量',
      reason: typeof e.reason === 'string' && e.reason.trim() ? e.reason.trim() : '符合今日训练目标',
    })
  }

  let cardio: AiWorkoutPlan['cardio']
  if (obj.cardio && typeof obj.cardio === 'object' && !Array.isArray(obj.cardio)) {
    const c = obj.cardio as Record<string, unknown>
    const cName = typeof c.name === 'string' ? c.name.trim() : ''
    if (cName) {
      const intensity: Intensity =
        typeof c.intensity === 'string' && VALID_INTENSITIES.has(c.intensity)
          ? (c.intensity as Intensity)
          : 'mid'
      cardio = {
        name: cName,
        durationMin: Math.max(5, Math.min(120, Math.round(Number(c.durationMin) || 20))),
        intensity,
        reason: typeof c.reason === 'string' && c.reason.trim() ? c.reason.trim() : '配合当前目标进行有氧训练',
      }
    }
  }

  if (!summary && !isRestDay && parsedExercises.length === 0 && !cardio) {
    return null
  }

  return {
    summary: summary || (isRestDay ? '建议今天以主动恢复为主' : '已为你定制今日训练方案'),
    isRestDay,
    ...(restReason ? { restReason } : {}),
    targetMuscles,
    exercises: parsedExercises,
    ...(cardio ? { cardio } : {}),
  }
}

export async function generateAiWorkoutRecommendation(
  cfg: AiConfig,
  context: AiWorkoutContext,
  fetchFn?: FetchLike,
): Promise<AiWorkoutResponse> {
  const effectiveEquipment =
    context.overrideEquipment && context.overrideEquipment.length > 0
      ? context.overrideEquipment
      : context.preferences.equipment.length > 0
        ? context.preferences.equipment
        : ['bodyweight']
  const equipSet = new Set(effectiveEquipment)
  const sessionMin = context.overrideSessionMin ?? context.preferences.sessionMin ?? 60

  const sets7d = calcCompletedSets7d(context.recentLogs7d, context.date)
  const recovering48h = get48hPrimaryMuscles(context.recentLogs7d, context.date)

  const candidateExercises = context.exercises
    .filter((ex) => ex.equipment.some((e) => equipSet.has(e)))
    .slice(0, 45)
    .map((ex) => ({
      id: ex.id,
      name: ex.name,
      kind: ex.kind,
      primary: ex.primary,
      compound: ex.compound,
      defaultReps: ex.defaultReps,
    }))

  const modeLabel =
    context.goal.mode === 'cut' ? '减脂' : context.goal.mode === 'bulk' ? '增肌' : '维持'

  const systemPrompt = `你是专业中文健身教练助手 KeepFit AI。请严格仅输出合法 JSON（不要输出解释性前缀或后缀），数据结构如下：
{
  "summary": "一句话总结今日训练思路",
  "isRestDay": false,
  "restReason": "仅当 isRestDay 为 true 时填写",
  "targetMuscles": ["back", "biceps"],
  "exercises": [
    {
      "name": "动作中文名（优先使用候选动作库里的准确名称）",
      "exerciseId": "候选动作的 id（若命中候选库请填写）",
      "sets": 4,
      "repsRange": [8, 12],
      "weightHint": "重量与发力建议",
      "reason": "为什么推荐该动作（简短中文）"
    }
  ],
  "cardio": {
    "name": "有氧名称（不需要有氧可省略该字段）",
    "durationMin": 20,
    "intensity": "low|mid|high",
    "reason": "有氧原因"
  }
}
允许的 MuscleGroup 枚举仅限：chest, back, shoulders, biceps, triceps, forearms, core, glutes, quads, hamstrings, calves。`

  const userPayload = {
    date: context.date,
    goalMode: modeLabel,
    focusMuscles: context.goal.focus.map((m) => `${m}(${getMuscleName(m)})`),
    weightKg: context.weightKg,
    weeklyTargetDays: context.preferences.weeklyDays,
    sessionMin,
    availableEquipment: effectiveEquipment,
    completedSets7d: sets7d,
    trainedWithin48h: recovering48h.map((m) => `${m}(${getMuscleName(m)})`),
    userNote: context.userNote?.trim() || '无额外补充',
    candidateExercises,
  }

  const res = await callChatCompletions(
    cfg,
    [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `请根据以下训练上下文，避开 48 小时内主练肌群并贴合用户补充诉求，生成今日训练计划 JSON：\n${JSON.stringify(userPayload)}`,
      },
    ],
    { fetchFn, temperature: 0.4 },
  )

  const extracted = extractJsonFromText(res.content)
  const parsed = normalizeWorkoutPlan(extracted, context.exercises)

  return {
    parsed,
    rawText: res.content,
    model: res.model,
    generatedAt: Date.now(),
  }
}

// ==================== AI 食谱推荐 ====================

export interface AiDietContext {
  date: string
  goal: GoalConfig
  budget: DailyBudget
  preferences: Preferences
  eatenMeals: MealType[]
  mealScenes: Partial<Record<MealType, DietScene>>
  userNote?: string
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function normalizeDietPlan(raw: unknown): AiDietPlan | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>

  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : ''
  const rawMeals = Array.isArray(obj.meals) ? obj.meals : []
  const meals: AiDietMeal[] = []

  for (const m of rawMeals) {
    if (!m || typeof m !== 'object') continue
    const mealObj = m as Record<string, unknown>
    const mealKey =
      typeof mealObj.meal === 'string' && VALID_MEALS.has(mealObj.meal)
        ? (mealObj.meal as MealType)
        : null
    if (!mealKey) continue

    const scene: DietScene =
      typeof mealObj.scene === 'string' && VALID_SCENES.has(mealObj.scene)
        ? (mealObj.scene as DietScene)
        : 'cook'

    const rawItems = Array.isArray(mealObj.items) ? mealObj.items : []
    const items: AiDietItem[] = []

    for (const it of rawItems) {
      if (!it || typeof it !== 'object') continue
      const io = it as Record<string, unknown>
      const name = typeof io.name === 'string' ? io.name.trim() : ''
      if (!name) continue

      const grams = Math.max(1, Math.round(Number(io.grams) || 100))
      const unit = typeof io.unit === 'string' && io.unit.trim() ? io.unit.trim() : '克'
      const qty = Number.isFinite(Number(io.qty)) && Number(io.qty) > 0 ? round1(Number(io.qty)) : grams
      const kcal = Math.max(0, Math.round(Number(io.kcal) || 0))
      const protein = Math.max(0, round1(Number(io.protein) || 0))
      const carb = Math.max(0, round1(Number(io.carb) || 0))
      const fat = Math.max(0, round1(Number(io.fat) || 0))

      items.push({ name, grams, unit, qty, kcal, protein, carb, fat })
    }

    if (items.length === 0) continue

    const sumKcal = items.reduce((s, i) => s + i.kcal, 0)
    const sumProtein = round1(items.reduce((s, i) => s + i.protein, 0))
    const sumCarb = round1(items.reduce((s, i) => s + i.carb, 0))
    const sumFat = round1(items.reduce((s, i) => s + i.fat, 0))

    meals.push({
      meal: mealKey,
      scene,
      title:
        typeof mealObj.title === 'string' && mealObj.title.trim()
          ? mealObj.title.trim()
          : items.map((i) => i.name).join(' + '),
      items,
      totalKcal: Number.isFinite(Number(mealObj.totalKcal)) && Number(mealObj.totalKcal) > 0
        ? Math.round(Number(mealObj.totalKcal))
        : sumKcal,
      totalProtein:
        Number.isFinite(Number(mealObj.totalProtein)) && Number(mealObj.totalProtein) > 0
          ? round1(Number(mealObj.totalProtein))
          : sumProtein,
      totalCarb:
        Number.isFinite(Number(mealObj.totalCarb)) && Number(mealObj.totalCarb) >= 0
          ? round1(Number(mealObj.totalCarb))
          : sumCarb,
      totalFat:
        Number.isFinite(Number(mealObj.totalFat)) && Number(mealObj.totalFat) >= 0
          ? round1(Number(mealObj.totalFat))
          : sumFat,
      reason:
        typeof mealObj.reason === 'string' && mealObj.reason.trim()
          ? mealObj.reason.trim()
          : `贴合${MEAL_LABELS[mealKey]}热量与蛋白目标`,
    })
  }

  if (meals.length === 0) return null

  return {
    summary: summary || '已结合当日剩余热量与蛋白缺口为你定制食谱方案',
    meals,
  }
}

export async function generateAiDietRecommendation(
  cfg: AiConfig,
  context: AiDietContext,
  fetchFn?: FetchLike,
): Promise<AiDietResponse> {
  const allMeals: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']
  const eatenSet = new Set<MealType>(context.eatenMeals)
  const remainingMeals = allMeals.filter((m) => !eatenSet.has(m))

  const modeLabel =
    context.goal.mode === 'cut' ? '减脂' : context.goal.mode === 'bulk' ? '增肌' : '维持'

  const remainingProteinG = Math.max(
    0,
    round1(context.budget.proteinG - context.budget.consumedProteinG),
  )
  const remainingCarbG = Math.max(0, round1(context.budget.carbG - context.budget.consumedCarbG))
  const remainingFatG = Math.max(0, round1(context.budget.fatG - context.budget.consumedFatG))

  const systemPrompt = `你是专业中文营养师助手 KeepFit AI。请严格仅输出合法 JSON（不要输出解释性前缀或后缀），数据结构如下：
{
  "summary": "一句话总结剩余餐次营养安排",
  "meals": [
    {
      "meal": "breakfast|lunch|dinner|snack",
      "scene": "cook|takeout",
      "title": "本餐方案标题（简短诱人）",
      "items": [
        {
          "name": "菜品或食材名",
          "grams": 150,
          "unit": "克|份|碗|个|杯",
          "qty": 150,
          "kcal": 200,
          "protein": 30,
          "carb": 10,
          "fat": 4
        }
      ],
      "totalKcal": 520,
      "totalProtein": 42,
      "totalCarb": 55,
      "totalFat": 14,
      "reason": "推荐理由（说明热量与蛋白契合度）"
    }
  ]
}
必须严格避开用户忌口食物与过敏原，所有营养估算须符合科学常量（4*蛋白+4*碳水+9*脂肪≈热量）。`

  const userPayload = {
    date: context.date,
    goalMode: modeLabel,
    remainingKcal: Math.max(0, context.budget.remainingKcal),
    remainingProteinG,
    remainingCarbG,
    remainingFatG,
    remainingMeals: remainingMeals.map((m) => ({
      meal: m,
      mealName: MEAL_LABELS[m],
      scene: context.mealScenes[m] ?? 'cook',
      sceneName: (context.mealScenes[m] ?? 'cook') === 'takeout' ? '外卖堂食' : '自己做',
    })),
    avoidFoods: context.preferences.avoidFoods,
    allergens: context.preferences.allergens,
    likedTags: context.preferences.likedTags,
    userNote: context.userNote?.trim() || '无额外补充',
  }

  const res = await callChatCompletions(
    cfg,
    [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `请根据以下营养目标与剩余餐次，为每个剩余餐次生成推荐方案 JSON：\n${JSON.stringify(userPayload)}`,
      },
    ],
    { fetchFn, temperature: 0.5 },
  )

  const extracted = extractJsonFromText(res.content)
  const parsed = normalizeDietPlan(extracted)

  return {
    parsed,
    rawText: res.content,
    model: res.model,
    generatedAt: Date.now(),
  }
}
