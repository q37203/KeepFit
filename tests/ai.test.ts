import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  AI_PROVIDER_PRESETS,
  clearAiApiKey,
  generateAiDietRecommendation,
  generateAiWorkoutRecommendation,
  isAiConfigured,
  loadAiConfig,
  saveAiConfig,
  testAiConnection,
} from '@/ai/openai'
import { exportAllData } from '@/core/backup'
import { db } from '@/db/dexie'
import { useAppStore } from '@/stores/app'
import type { AiConfig, DailyBudget, Exercise, GoalConfig, Preferences } from '@/types/models'

const sampleCfg: AiConfig = {
  enabled: true,
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-test-secret-ai-key-999',
  model: 'deepseek-chat',
}

const sampleGoal: GoalConfig = {
  id: 'g1',
  mode: 'cut',
  focus: ['back', 'biceps'],
  updatedAt: 1,
}

const samplePrefs: Preferences = {
  id: 'p1',
  weeklyDays: 4,
  sessionMin: 45,
  equipment: ['gym', 'dumbbell'],
  avoidFoods: ['香菜'],
  allergens: ['虾'],
  likedTags: ['粤菜'],
  updatedAt: 1,
}

const sampleExercises: Exercise[] = [
  {
    id: 'ex_lat_pulldown',
    name: '高位下拉',
    kind: 'strength',
    equipment: ['gym'],
    primary: ['back'],
    secondary: ['biceps'],
    met: { low: 3.2, mid: 4.5, high: 5.8 },
    compound: true,
    defaultReps: [8, 12],
  },
  {
    id: 'ex_db_curl',
    name: '哑铃弯举',
    kind: 'strength',
    equipment: ['dumbbell'],
    primary: ['biceps'],
    secondary: ['forearms'],
    met: { low: 2.8, mid: 3.8, high: 5.0 },
    compound: false,
    defaultReps: [10, 15],
  },
]

const sampleBudget: DailyBudget = {
  bmr: 1650,
  baseTdee: 2269,
  exerciseNetKcal: 200,
  exerciseGrossKcal: 250,
  targetKcal: 2069,
  proteinG: 140,
  carbG: 220,
  fatG: 60,
  consumedKcal: 500,
  consumedProteinG: 35,
  consumedCarbG: 50,
  consumedFatG: 15,
  remainingKcal: 1569,
}

function mockChatResponse(content: string, status = 200) {
  return async () =>
    new Response(
      status === 200
        ? JSON.stringify({
            model: 'deepseek-chat',
            choices: [{ message: { content } }],
          })
        : JSON.stringify({ error: { message: 'mock error' } }),
      {
        status,
        headers: { 'Content-Type': 'application/json' },
      },
    )
}

describe('AI OpenAI 兼容适配器测试', () => {
  beforeEach(async () => {
    clearAiApiKey()
    await db.profile.clear()
    await db.customFoods.clear()
    setActivePinia(createPinia())
  })

  it('提供全部 5 个主流厂商预设，且配置存取与清除正常', () => {
    expect(AI_PROVIDER_PRESETS.map((p) => p.id)).toEqual([
      'deepseek',
      'qwen',
      'kimi',
      'zhipu',
      'openai',
    ])

    saveAiConfig(sampleCfg)
    const loaded = loadAiConfig()
    expect(loaded.apiKey).toBe('sk-test-secret-ai-key-999')
    expect(isAiConfigured(loaded)).toBe(true)

    clearAiApiKey()
    const cleared = loadAiConfig()
    expect(cleared.apiKey).toBe('')
    expect(cleared.enabled).toBe(false)
    expect(isAiConfigured(cleared)).toBe(false)
  })

  it('generateAiWorkoutRecommendation 支持标准 JSON 与 markdown 代码块包裹，并自动映射 exerciseId', async () => {
    const markdownJson = [
      '以下是为您生成的今日训练方案：',
      '```json',
      JSON.stringify({
        summary: '40分钟轻松背臂训练，避开昨日疲劳肌群',
        isRestDay: false,
        targetMuscles: ['back', 'biceps'],
        exercises: [
          {
            name: '高位下拉',
            sets: 4,
            repsRange: [10, 12],
            weightHint: '中等重量控制离心',
            reason: '高效刺激背阔肌',
          },
          {
            name: '哑铃弯举',
            sets: 3,
            repsRange: [12, 15],
            weightHint: '8-10kg',
            reason: '强化肱二头肌',
          },
        ],
        cardio: {
          name: '坡度快走',
          durationMin: 15,
          intensity: 'low',
          reason: '轻松燃脂恢复',
        },
      }),
      '```',
    ].join('\n')

    const res = await generateAiWorkoutRecommendation(
      sampleCfg,
      {
        date: '2026-04-16',
        goal: sampleGoal,
        preferences: samplePrefs,
        recentLogs7d: [],
        exercises: sampleExercises,
        weightKg: 70,
        userNote: '今天有点累，想要 40 分钟偏轻松的背臂训练',
      },
      mockChatResponse(markdownJson),
    )

    expect(res.parsed).not.toBeNull()
    expect(res.parsed?.targetMuscles).toEqual(['back', 'biceps'])
    expect(res.parsed?.exercises[0]?.exerciseId).toBe('ex_lat_pulldown')
    expect(res.parsed?.exercises[1]?.exerciseId).toBe('ex_db_curl')
    expect(res.parsed?.cardio?.durationMin).toBe(15)
  })

  it('generateAiDietRecommendation 解析 JSON 成功，且模型返回非 JSON 文本时优雅降级为 rawText', async () => {
    const dietJson = JSON.stringify({
      summary: '粤式与高蛋白结合，贴合剩余热量与蛋白目标',
      meals: [
        {
          meal: 'lunch',
          scene: 'takeout',
          title: '点都德高蛋白轻享餐',
          items: [
            {
              name: '干蒸烧卖（瘦肉）',
              grams: 120,
              unit: '笼',
              qty: 1,
              kcal: 240,
              protein: 18,
              carb: 22,
              fat: 8,
            },
            {
              name: '白灼菜心',
              grams: 200,
              unit: '份',
              qty: 1,
              kcal: 70,
              protein: 3.5,
              carb: 7,
              fat: 2.5,
            },
          ],
          totalKcal: 310,
          totalProtein: 21.5,
          totalCarb: 29,
          totalFat: 10.5,
          reason: '满足想吃点都德诉求同时控制油脂',
        },
      ],
    })

    const okRes = await generateAiDietRecommendation(
      sampleCfg,
      {
        date: '2026-04-16',
        goal: sampleGoal,
        budget: sampleBudget,
        preferences: samplePrefs,
        eatenMeals: ['breakfast'],
        mealScenes: { lunch: 'takeout' },
        userNote: '中午想吃点都德',
      },
      mockChatResponse(dietJson),
    )

    expect(okRes.parsed).not.toBeNull()
    expect(okRes.parsed?.meals).toHaveLength(1)
    expect(okRes.parsed?.meals[0]?.totalKcal).toBe(310)

    // 非 JSON 纯文本降级不抛错
    const plainText = '建议中午选择白切鸡配菜心与小碗米饭，晚餐吃清蒸鱼配杂粮饭，控制油盐。'
    const fallbackRes = await generateAiDietRecommendation(
      sampleCfg,
      {
        date: '2026-04-16',
        goal: sampleGoal,
        budget: sampleBudget,
        preferences: samplePrefs,
        eatenMeals: ['breakfast'],
        mealScenes: { lunch: 'takeout' },
      },
      mockChatResponse(plainText),
    )

    expect(fallbackRes.parsed).toBeNull()
    expect(fallbackRes.rawText).toBe(plainText)
  })

  it('testAiConnection 对 401、404 与浏览器 CORS TypeError 给出清晰中文说明', async () => {
    const r401 = await testAiConnection(sampleCfg, mockChatResponse('', 401))
    expect(r401.ok).toBe(false)
    expect(r401.message).toContain('401')

    const r404 = await testAiConnection(sampleCfg, mockChatResponse('', 404))
    expect(r404.ok).toBe(false)
    expect(r404.message).toContain('404')

    const rCors = await testAiConnection(sampleCfg, async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(rCors.ok).toBe(false)
    expect(rCors.message).toContain('CORS')
  })

  it('导出 JSON 备份绝对不包含 AI API Key', async () => {
    const store = useAppStore()
    await store.init()
    store.saveAiConfig(sampleCfg)

    const exported = await exportAllData()
    expect(exported).not.toContain('sk-test-secret-ai-key-999')
    expect(exported).not.toContain('apiKey')
  })
})
