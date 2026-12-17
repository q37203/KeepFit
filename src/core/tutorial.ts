import type { Exercise, ExerciseKind } from '@/types/models'

const BILIBILI_SEARCH_BASE = 'https://search.bilibili.com/all?keyword='

/**
 * 构造适合 B 站搜索动作教学视频的中文关键词：
 * - 若提供非空 customKeyword，直接使用它；
 * - 力量动作（或未传 kind）：`${cleanName} 动作教学`；
 * - 有氧 / 球类专项：`${cleanName} 教学`。
 */
export function buildTutorialSearchKeyword(
  exerciseName: string,
  kind?: ExerciseKind,
  customKeyword?: string,
): string {
  const custom = customKeyword?.trim()
  if (custom) {
    return custom
  }

  const cleanName = exerciseName.trim()
  if (!cleanName) {
    return '健身动作 教学'
  }

  if (kind === 'cardio' || kind === 'sport') {
    return `${cleanName} 教学`
  }

  return `${cleanName} 动作教学`
}

/**
 * 生成 B 站搜索链接（UTF-8 编码）
 */
export function buildBilibiliSearchUrl(
  exerciseName: string,
  kind?: ExerciseKind,
  customKeyword?: string,
): string {
  const keyword = buildTutorialSearchKeyword(exerciseName, kind, customKeyword)
  return `${BILIBILI_SEARCH_BASE}${encodeURIComponent(keyword)}`
}

function normalizeExactName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase()
}

function stripParensName(name: string): string {
  return name
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

/**
 * 将 AI 推荐的动作条目解析映射到本地动作库 Exercise，便于命中完整离线教程与肌群图：
 * 1) 精确 exerciseId 匹配
 * 2) 精确名称匹配（去空格、大小写不敏感）
 * 3) 去除中文/英文括号注释后的名称匹配
 * 4) 长度 >= 2 的子串包含匹配（优先长度最接近的条目）
 */
export function resolveExerciseForAi(
  exercises: Exercise[],
  item: { exerciseId?: string; name: string },
): Exercise | undefined {
  if (!exercises || exercises.length === 0) {
    return undefined
  }

  // 1. 精确 exerciseId
  const rawId = item.exerciseId?.trim()
  if (rawId) {
    const byId = exercises.find((ex) => ex.id === rawId)
    if (byId) return byId
  }

  const rawName = item.name?.trim() ?? ''
  if (!rawName) {
    return undefined
  }

  // 2. 精确名称（去空格 / 大小写不敏感）
  const targetExact = normalizeExactName(rawName)
  const byExact = exercises.find((ex) => normalizeExactName(ex.name) === targetExact)
  if (byExact) return byExact

  // 3. 去除中/英文括号注释后的名称匹配
  const targetBare = stripParensName(rawName)
  if (targetBare) {
    const byBare = exercises.find((ex) => stripParensName(ex.name) === targetBare)
    if (byBare) return byBare
  }

  // 4. 长度 >= 2 的子串包含匹配
  if (targetBare.length < 2) {
    return undefined
  }

  const candidates = exercises
    .map((ex) => {
      const exBare = stripParensName(ex.name)
      if (exBare.length < 2) return null
      const matched = exBare.includes(targetBare) || targetBare.includes(exBare)
      if (!matched) return null
      return {
        ex,
        lenDiff: Math.abs(exBare.length - targetBare.length),
      }
    })
    .filter((entry): entry is { ex: Exercise; lenDiff: number } => entry !== null)

  if (candidates.length === 0) {
    return undefined
  }

  candidates.sort((a, b) => a.lenDiff - b.lenDiff)
  return candidates[0]!.ex
}
