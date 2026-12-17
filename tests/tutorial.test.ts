import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  buildBilibiliSearchUrl,
  buildTutorialSearchKeyword,
  resolveExerciseForAi,
} from '@/core/tutorial'
import { useAppStore } from '@/stores/app'
import type { Exercise, ExerciseTutorial } from '@/types/models'

const sampleExercises: Exercise[] = [
  {
    id: 'ex_chest_barbell_bench',
    name: '杠铃平板卧推',
    kind: 'strength',
    equipment: ['gym'],
    primary: ['chest'],
    secondary: ['triceps', 'shoulders'],
    met: { low: 3.5, mid: 5.0, high: 6.5 },
    compound: true,
    defaultReps: [6, 12],
  },
  {
    id: 'ex_back_pullup',
    name: '标准引体向上（正手宽握）',
    kind: 'strength',
    equipment: ['pullup_bar'],
    primary: ['back'],
    secondary: ['biceps', 'forearms'],
    met: { low: 3.8, mid: 5.5, high: 7.2 },
    compound: true,
    defaultReps: [5, 10],
  },
  {
    id: 'ex_cardio_hiit',
    name: 'HIIT 高强度间歇',
    kind: 'cardio',
    equipment: ['bodyweight'],
    primary: ['quads', 'core'],
    secondary: ['calves'],
    met: { low: 6.0, mid: 8.5, high: 11.0 },
    compound: true,
    defaultReps: [1, 1],
  },
  {
    id: 'ex_legs_squat',
    name: '杠铃深蹲',
    kind: 'strength',
    equipment: ['gym'],
    primary: ['quads', 'glutes'],
    secondary: ['hamstrings', 'core'],
    met: { low: 4.0, mid: 5.8, high: 7.5 },
    compound: true,
    defaultReps: [6, 10],
  },
]

describe('tutorial 动作教程工具与 Store 懒加载测试', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('buildTutorialSearchKeyword 根据动作类型和自定义关键词准确生成搜索词', () => {
    expect(buildTutorialSearchKeyword('杠铃平板卧推', 'strength')).toBe('杠铃平板卧推 动作教学')
    expect(buildTutorialSearchKeyword('哑铃划船')).toBe('哑铃划船 动作教学')
    expect(buildTutorialSearchKeyword('户外跑步', 'cardio')).toBe('户外跑步 教学')
    expect(buildTutorialSearchKeyword('羽毛球单打', 'sport')).toBe('羽毛球单打 教学')
    expect(buildTutorialSearchKeyword('标准引体向上（正手宽握）', 'strength', '  引体向上 动作教学  ')).toBe(
      '引体向上 动作教学',
    )
    expect(buildTutorialSearchKeyword('  杠铃深蹲  ', 'strength', '   ')).toBe('杠铃深蹲 动作教学')
  })

  it('buildBilibiliSearchUrl 正确进行 URL 编码并支持自定义关键词', () => {
    const url1 = buildBilibiliSearchUrl('杠铃平板卧推', 'strength')
    expect(url1).toBe(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('杠铃平板卧推 动作教学')}`,
    )

    const url2 = buildBilibiliSearchUrl('户外跑步', 'cardio')
    expect(url2).toBe(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('户外跑步 教学')}`,
    )

    const url3 = buildBilibiliSearchUrl('宽握引体', 'strength', '引体向上 发力教学')
    expect(url3).toBe(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('引体向上 发力教学')}`,
    )
  })

  it('resolveExerciseForAi 按精确 ID > 精确名称 > 去括号名称 > 子串包含匹配，并避免误命中', () => {
    // 1. 精确 exerciseId
    expect(
      resolveExerciseForAi(sampleExercises, {
        exerciseId: 'ex_chest_barbell_bench',
        name: '任意名称',
      })?.id,
    ).toBe('ex_chest_barbell_bench')

    // 2. 精确名称（去空格、大小写不敏感）
    expect(
      resolveExerciseForAi(sampleExercises, {
        name: '  hiit 高强度间歇 ',
      })?.id,
    ).toBe('ex_cardio_hiit')

    // 3. 去除中/英文括号注释后匹配
    expect(
      resolveExerciseForAi(sampleExercises, {
        name: '标准引体向上(健身房)',
      })?.id,
    ).toBe('ex_back_pullup')

    // 4. 长度 >= 2 的子串包含匹配
    expect(
      resolveExerciseForAi(sampleExercises, {
        name: '平板卧推',
      })?.id,
    ).toBe('ex_chest_barbell_bench')

    // 单字不走模糊包含，避免误命中
    expect(
      resolveExerciseForAi(sampleExercises, {
        name: '蹲',
      }),
    ).toBeUndefined()

    // 完全未命中返回 undefined
    expect(
      resolveExerciseForAi(sampleExercises, {
        name: '土耳其起立壶铃版',
      }),
    ).toBeUndefined()
  })

  it('useAppStore.ensureTutorialsLoaded 懒加载、并发去重且失败时优雅降级', async () => {
    const tutorialMap: Record<string, ExerciseTutorial> = {
      ex_chest_barbell_bench: {
        exerciseId: 'ex_chest_barbell_bench',
        steps: ['仰卧于平板凳，双脚稳踩地面', '沉肩收紧肩胛骨，缓慢下放至胸中下部', '胸大肌发力沿微弧线推起'],
        cues: '全程保持肩胛下沉内收，避免耸肩',
        breathing: '下放吸气，推起发力呼气',
        commonMistakes: ['肘关节过度外展成90度', '臀部离开凳面借力'],
        safetyTips: '大重量务必使用安全杆或同伴保护',
      },
    }

    const mockFetch = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
      return new Response(JSON.stringify(tutorialMap), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    globalThis.fetch = mockFetch as unknown as typeof fetch

    const store = useAppStore()
    expect(store.tutorialsLoaded).toBe(false)

    // 并发调用两次，应只发一次请求
    const [r1, r2] = await Promise.all([
      store.ensureTutorialsLoaded(),
      store.ensureTutorialsLoaded(),
    ])
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(store.tutorialsLoaded).toBe(true)
    expect(store.tutorialsLoading).toBe(false)
    expect(r1.ex_chest_barbell_bench?.cues).toContain('肩胛')
    expect(r2).toBe(r1)
    expect(store.getExerciseTutorial('ex_chest_barbell_bench')?.steps).toHaveLength(3)

    // 已加载后再次调用不再请求
    await store.ensureTutorialsLoaded()
    expect(mockFetch).toHaveBeenCalledTimes(1)

    // 网络失败场景优雅降级不抛异常
    setActivePinia(createPinia())
    const store2 = useAppStore()
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Network error')
    }) as unknown as typeof fetch

    await expect(store2.ensureTutorialsLoaded()).resolves.toEqual({})
    expect(store2.tutorialsLoaded).toBe(false)
    expect(store2.tutorialsLoading).toBe(false)
  })
})
