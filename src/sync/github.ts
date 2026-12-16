import type { Food, GitHubSyncConfig, Syncable } from '@/types/models'
import {
  decodeUtf8Base64,
  encodeUtf8Base64,
  mergeRecords,
  mergeSingleton,
  pruneTombstones,
} from './merge'

export const SYNC_CONFIG_STORAGE_KEY = 'keepfit_gh_sync_v1'
export const SYNC_SHA_CACHE_KEY = 'keepfit_gh_sha_cache_v1'

export const DEFAULT_SYNC_REPO = 'keepfit-data'
export const DEFAULT_SYNC_BRANCH = 'main'
export const MAX_CONFLICT_RETRIES = 3

const GITHUB_API_BASE = 'https://api.github.com'

const SINGLETON_SHARDS = new Set(['profile.json', 'goal.json', 'preferences.json'])
const STATIC_COLLECTION_SHARDS = new Set(['phases.json', 'customFoods.json'])

const BODY_SHARD_RE = /^body\/(\d{4})\.json$/
const FOOD_SHARD_RE = /^food\/(\d{4}-\d{2})\.json$/
const EXERCISE_SHARD_RE = /^exercise\/(\d{4}-\d{2})\.json$/

export type FetchLike = typeof fetch

export class ConflictError extends Error {
  readonly status: number
  readonly path: string

  constructor(path: string, status: number, message?: string) {
    super(message ?? `远端文件发生版本冲突（HTTP ${status}）：${path}`)
    this.name = 'ConflictError'
    this.status = status
    this.path = path
  }
}

export class GitHubApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'GitHubApiError'
    this.status = status
  }
}

export interface RemoteFileResult {
  exists: boolean
  content?: string
  sha?: string
}

export interface PullPrivateFoodsResult {
  foods: Food[]
  sha: string
  unchanged?: boolean
  path?: string
}

export interface UploadPrivateFoodsResult {
  sha: string
  count: number
  path: string
}

export interface SyncStorageAdapter {
  /**
   * 读取指定分片的本地数据（必须包含 deleted: true 的墓碑记录）：
   * - 单例分片（profile.json / goal.json / preferences.json）返回 Syncable | null
   * - 集合分片（phases.json / customFoods.json / body/{YYYY}.json / food/{YYYY-MM}.json / exercise/{YYYY-MM}.json）返回 Syncable[]
   */
  readShard(path: string): Promise<Syncable | Syncable[] | null>

  /**
   * 将合并后的分片写回本地存储（写回合并结果时不应再次将该分片标记为脏）
   */
  writeShard(path: string, data: Syncable | Syncable[] | null): Promise<void>

  /**
   * 返回本地所有存在数据的分片路径（支持 'profile' / 'body:2026-04' 或规范路径 'body/2026.json'）
   */
  listLocalShards(): Promise<string[]>

  /**
   * 返回本地脏分片原始标识列表（如 'profile'、'food:2026-04'、'body:2026-04'）
   */
  getDirtyShards(): Promise<string[]>

  /**
   * 清除已完成同步的脏分片原始标识
   */
  clearDirtyShards(rawShards: string[]): Promise<void>

  /**
   * 可选：获取本地已导入的私有食物库条数（为 0 时同步将自动拉取远端 foods.json）
   */
  getLocalPrivateFoodCount?(): Promise<number>

  /**
   * 可选：保存从私有仓库拉取的 foods.json 到本地存储
   */
  savePrivateFoods?(foods: Food[]): Promise<number | void>
}

export interface SyncResult {
  pulledShards: string[]
  pushedShards: string[]
  unchangedShards: string[]
  remoteFoodCount?: number
  foodsUpdated: boolean
  syncedAt: number
}

// ==================== 本地配置 & SHA 缓存 ====================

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

export function createDefaultSyncConfig(): GitHubSyncConfig {
  return {
    owner: '',
    repo: DEFAULT_SYNC_REPO,
    branch: DEFAULT_SYNC_BRANCH,
    token: '',
    enabled: false,
  }
}

function normalizeConfig(cfg: Partial<GitHubSyncConfig> | null | undefined): GitHubSyncConfig {
  const defaults = createDefaultSyncConfig()
  return {
    owner: typeof cfg?.owner === 'string' ? cfg.owner.trim() : defaults.owner,
    repo:
      typeof cfg?.repo === 'string' && cfg.repo.trim()
        ? cfg.repo.trim()
        : defaults.repo,
    branch:
      typeof cfg?.branch === 'string' && cfg.branch.trim()
        ? cfg.branch.trim()
        : defaults.branch,
    token: typeof cfg?.token === 'string' ? cfg.token.trim() : defaults.token,
    enabled: Boolean(cfg?.enabled),
  }
}

export function loadSyncConfig(): GitHubSyncConfig {
  const storage = getStorage()
  try {
    const raw = storage.getItem(SYNC_CONFIG_STORAGE_KEY)
    if (!raw) return createDefaultSyncConfig()
    const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>
    return normalizeConfig(parsed)
  } catch {
    return createDefaultSyncConfig()
  }
}

export function saveSyncConfig(cfg: GitHubSyncConfig): void {
  const storage = getStorage()
  const normalized = normalizeConfig(cfg)
  storage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(normalized))
}

export function clearSyncToken(): void {
  const current = loadSyncConfig()
  saveSyncConfig({
    ...current,
    token: '',
    enabled: false,
  })
}

export function isSyncConfigured(cfg: GitHubSyncConfig): boolean {
  const c = normalizeConfig(cfg)
  return Boolean(c.enabled && c.owner && c.repo && c.token)
}

function shaScopeKey(cfg: GitHubSyncConfig): string {
  const c = normalizeConfig(cfg)
  return `${c.owner}/${c.repo}@${c.branch}`
}

type ShaCacheStore = Record<string, Record<string, string>>

function readAllShaCaches(): ShaCacheStore {
  const storage = getStorage()
  try {
    const raw = storage.getItem(SYNC_SHA_CACHE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as ShaCacheStore
    }
    return {}
  } catch {
    return {}
  }
}

export function loadShaCache(cfg: GitHubSyncConfig): Record<string, string> {
  const store = readAllShaCaches()
  const scoped = store[shaScopeKey(cfg)]
  return scoped && typeof scoped === 'object' ? { ...scoped } : {}
}

export function saveShaCache(cfg: GitHubSyncConfig, cache: Record<string, string>): void {
  const storage = getStorage()
  const store = readAllShaCaches()
  store[shaScopeKey(cfg)] = { ...cache }
  storage.setItem(SYNC_SHA_CACHE_KEY, JSON.stringify(store))
}

export function clearShaCache(cfg?: GitHubSyncConfig): void {
  const storage = getStorage()
  if (!cfg) {
    storage.removeItem(SYNC_SHA_CACHE_KEY)
    return
  }
  const store = readAllShaCaches()
  delete store[shaScopeKey(cfg)]
  storage.setItem(SYNC_SHA_CACHE_KEY, JSON.stringify(store))
}

// ==================== 分片路径工具 ====================

export function isSingletonShard(path: string): boolean {
  return SINGLETON_SHARDS.has(path)
}

export function isSyncDataShard(path: string): boolean {
  if (SINGLETON_SHARDS.has(path) || STATIC_COLLECTION_SHARDS.has(path)) {
    return true
  }
  return BODY_SHARD_RE.test(path) || FOOD_SHARD_RE.test(path) || EXERCISE_SHARD_RE.test(path)
}

/**
 * 将本地 repo 脏分片名称（如 'profile'、'body:2026-04'、'food:2026-04'）
 * 或远端路径（如 'body/2026.json'）统一映射为标准远端分片路径
 */
export function normalizeShardPath(raw: string): string | null {
  const s = raw.trim().replace(/^\/+/, '')
  if (!s) return null

  if (isSyncDataShard(s)) return s

  if (s === 'profile') return 'profile.json'
  if (s === 'goal' || s === 'goalConfig') return 'goal.json'
  if (s === 'preferences') return 'preferences.json'
  if (s === 'phases') return 'phases.json'
  if (s === 'customFoods') return 'customFoods.json'

  const bodyColon = /^body:(\d{4})(?:-\d{2})?$/.exec(s)
  if (bodyColon) return `body/${bodyColon[1]}.json`

  const foodColon = /^food:(\d{4}-\d{2})$/.exec(s)
  if (foodColon) return `food/${foodColon[1]}.json`

  const exerciseColon = /^exercise:(\d{4}-\d{2})$/.exec(s)
  if (exerciseColon) return `exercise/${exerciseColon[1]}.json`

  return null
}

// ==================== GitHub REST API 封装 ====================

function resolveFetch(fetchFn?: FetchLike): FetchLike {
  const fn = fetchFn ?? globalThis.fetch
  if (typeof fn !== 'function') {
    throw new Error('当前运行环境不支持 fetch 请求')
  }
  return fn
}

function encodePathSegments(path: string): string {
  return path
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
}

function buildHeaders(token: string, withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  }
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json'
  }
  return headers
}

function assertBasicConfig(cfg: GitHubSyncConfig): GitHubSyncConfig {
  const normalized = normalizeConfig(cfg)
  if (!normalized.owner) {
    throw new Error('请先填写 GitHub 用户名（owner）')
  }
  if (!normalized.repo) {
    throw new Error('请先填写私有数据仓库名（repo）')
  }
  if (!normalized.token) {
    throw new Error('请先填写 GitHub 细粒度访问令牌（PAT）')
  }
  return normalized
}

async function readErrorBody(res: Response): Promise<{ message: string; errors?: Array<{ code?: string }> }> {
  try {
    const text = await res.text()
    if (!text) return { message: '' }
    const parsed = JSON.parse(text) as { message?: string; errors?: Array<{ code?: string }> }
    return {
      message: typeof parsed.message === 'string' ? parsed.message : text,
      errors: Array.isArray(parsed.errors) ? parsed.errors : undefined,
    }
  } catch {
    return { message: '' }
  }
}

function formatHttpErrorMessage(status: number, detail: string, context: string): string {
  if (status === 401) {
    return `GitHub 令牌无效或已过期（401），请重新检查细粒度令牌（${context}）`
  }
  if (status === 403) {
    return `GitHub 访问被拒绝或触发限流（403），请确认令牌具备该仓库 Contents 读写权限（${context}）`
  }
  if (status === 404) {
    return `未找到目标仓库或路径（404），请确认用户名、仓库名和分支配置正确（${context}）`
  }
  return `GitHub 请求失败（HTTP ${status}，${context}）${detail ? `：${detail}` : ''}`
}

/**
 * 测试私有仓库连通性与令牌权限
 */
export async function testConnection(
  cfg: GitHubSyncConfig,
  fetchFn?: FetchLike,
): Promise<{ ok: boolean; message: string }> {
  const normalized = normalizeConfig(cfg)
  if (!normalized.owner) {
    return { ok: false, message: '请先填写 GitHub 用户名' }
  }
  if (!normalized.repo) {
    return { ok: false, message: '请先填写私有仓库名（如 keepfit-data）' }
  }
  if (!normalized.token) {
    return { ok: false, message: '请先填写 GitHub 细粒度访问令牌（PAT）' }
  }

  const doFetch = resolveFetch(fetchFn)
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(normalized.owner)}/${encodeURIComponent(normalized.repo)}`

  try {
    const res = await doFetch(url, {
      method: 'GET',
      headers: buildHeaders(normalized.token),
    })

    if (res.status === 401) {
      return {
        ok: false,
        message: '令牌无效或已过期（401），请确认已完整复制 GitHub 细粒度令牌',
      }
    }
    if (res.status === 403) {
      return {
        ok: false,
        message: '权限不足或请求被限流（403），请确认令牌已授予该仓库 Contents 读写权限',
      }
    }
    if (res.status === 404) {
      return {
        ok: false,
        message: `未找到仓库 ${normalized.owner}/${normalized.repo}（404），请检查仓库名或确认令牌已勾选该私有仓库`,
      }
    }
    if (!res.ok) {
      const err = await readErrorBody(res)
      return {
        ok: false,
        message: `连接失败（HTTP ${res.status}）${err.message ? `：${err.message}` : ''}`,
      }
    }

    const repoData = (await res.json()) as {
      private?: boolean
      permissions?: { push?: boolean; pull?: boolean }
    }

    if (repoData.permissions && repoData.permissions.push === false) {
      return {
        ok: false,
        message: '已连接到仓库，但令牌缺少写入权限，请将仓库 Contents 权限设为 Read and write',
      }
    }

    const visibility = repoData.private ? '私有仓库' : '公开仓库'
    return {
      ok: true,
      message: `连接成功：${normalized.owner}/${normalized.repo}（${visibility}，分支 ${normalized.branch}）`,
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      message: `网络请求失败，请检查网络连接：${msg}`,
    }
  }
}

/**
 * 通过 Git Blobs API 拉取文件正文（支持 >1MB 大文件，如完整私有食物库 foods.json）
 */
async function getRemoteBlobContent(
  cfg: GitHubSyncConfig,
  sha: string,
  fetchFn?: FetchLike,
): Promise<string> {
  const normalized = assertBasicConfig(cfg)
  const doFetch = resolveFetch(fetchFn)
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(normalized.owner)}/${encodeURIComponent(normalized.repo)}/git/blobs/${encodeURIComponent(sha)}`

  const res = await doFetch(url, {
    method: 'GET',
    headers: buildHeaders(normalized.token),
  })

  if (!res.ok) {
    const err = await readErrorBody(res)
    throw new GitHubApiError(res.status, formatHttpErrorMessage(res.status, err.message, `blob:${sha}`))
  }

  const blob = (await res.json()) as { content?: string; encoding?: string }
  if (typeof blob.content !== 'string') {
    throw new Error(`远端 Blob 数据缺少内容字段（sha: ${sha}）`)
  }
  if (!blob.encoding || blob.encoding === 'base64') {
    return decodeUtf8Base64(blob.content)
  }
  return blob.content
}

/**
 * 列举远端分支完整文件树（path -> blob sha），空仓库或分支未初始化时返回空 Map
 */
export async function listRemoteTree(
  cfg: GitHubSyncConfig,
  fetchFn?: FetchLike,
): Promise<Map<string, string>> {
  const normalized = assertBasicConfig(cfg)
  const doFetch = resolveFetch(fetchFn)
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(normalized.owner)}/${encodeURIComponent(normalized.repo)}/git/trees/${encodeURIComponent(normalized.branch)}?recursive=1`

  const res = await doFetch(url, {
    method: 'GET',
    headers: buildHeaders(normalized.token),
  })

  if (res.status === 404 || res.status === 409) {
    return new Map()
  }

  if (!res.ok) {
    const err = await readErrorBody(res)
    throw new GitHubApiError(res.status, formatHttpErrorMessage(res.status, err.message, '列举远端目录树'))
  }

  const data = (await res.json()) as {
    tree?: Array<{ path?: string; type?: string; sha?: string }>
  }
  const map = new Map<string, string>()
  for (const node of data.tree ?? []) {
    if (node.type === 'blob' && typeof node.path === 'string' && typeof node.sha === 'string') {
      map.set(node.path, node.sha)
    }
  }
  return map
}

/**
 * 读取远端文件（支持自动通过 Git Blobs API 拉取 >1MB 文件）
 */
export async function getRemoteFile(
  cfg: GitHubSyncConfig,
  path: string,
  fetchFn?: FetchLike,
): Promise<RemoteFileResult> {
  const normalized = assertBasicConfig(cfg)
  const doFetch = resolveFetch(fetchFn)
  const cleanPath = path.replace(/^\/+/, '')
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(normalized.owner)}/${encodeURIComponent(normalized.repo)}/contents/${encodePathSegments(cleanPath)}?ref=${encodeURIComponent(normalized.branch)}`

  const res = await doFetch(url, {
    method: 'GET',
    headers: buildHeaders(normalized.token),
  })

  if (res.status === 404) {
    return { exists: false }
  }

  // GitHub Contents API 对 >1MB 文件有时返回 403 且 errors[].code === 'too_large'
  if (res.status === 403) {
    const err = await readErrorBody(res)
    const isTooLarge =
      err.errors?.some((item) => item.code === 'too_large') ||
      /too large|up to 1 MB/i.test(err.message)
    if (isTooLarge) {
      const tree = await listRemoteTree(normalized, doFetch)
      const blobSha = tree.get(cleanPath)
      if (!blobSha) {
        return { exists: false }
      }
      const content = await getRemoteBlobContent(normalized, blobSha, doFetch)
      return { exists: true, content, sha: blobSha }
    }
    throw new GitHubApiError(res.status, formatHttpErrorMessage(res.status, err.message, cleanPath))
  }

  if (!res.ok) {
    const err = await readErrorBody(res)
    throw new GitHubApiError(res.status, formatHttpErrorMessage(res.status, err.message, cleanPath))
  }

  const data = (await res.json()) as {
    sha?: string
    content?: string
    encoding?: string
    size?: number
  }

  const sha = typeof data.sha === 'string' ? data.sha : undefined
  const hasInlineBase64 =
    typeof data.content === 'string' &&
    data.content.trim().length > 0 &&
    (!data.encoding || data.encoding === 'base64')

  if (hasInlineBase64) {
    return {
      exists: true,
      content: decodeUtf8Base64(data.content as string),
      sha,
    }
  }

  // 当文件 >1MB 时 Contents API 可能返回空 content / encoding='none' 但提供有效 sha
  if (sha) {
    const content = await getRemoteBlobContent(normalized, sha, doFetch)
    return {
      exists: true,
      content,
      sha,
    }
  }

  return {
    exists: true,
    content: '',
    sha,
  }
}

/**
 * 写入/更新远端 JSON 文件，遇 409/422 抛出可识别的 ConflictError
 */
export async function putRemoteFile(
  cfg: GitHubSyncConfig,
  path: string,
  content: string,
  message: string,
  sha?: string,
  fetchFn?: FetchLike,
): Promise<{ sha: string }> {
  const normalized = assertBasicConfig(cfg)
  const doFetch = resolveFetch(fetchFn)
  const cleanPath = path.replace(/^\/+/, '')
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(normalized.owner)}/${encodeURIComponent(normalized.repo)}/contents/${encodePathSegments(cleanPath)}`

  const body: Record<string, unknown> = {
    message,
    content: encodeUtf8Base64(content),
    branch: normalized.branch,
  }
  if (sha) {
    body.sha = sha
  }

  const res = await doFetch(url, {
    method: 'PUT',
    headers: buildHeaders(normalized.token, true),
    body: JSON.stringify(body),
  })

  if (res.status === 409 || res.status === 422) {
    const err = await readErrorBody(res)
    throw new ConflictError(
      cleanPath,
      res.status,
      `远端文件冲突（HTTP ${res.status}）：${cleanPath}${err.message ? `（${err.message}）` : ''}`,
    )
  }

  if (!res.ok) {
    const err = await readErrorBody(res)
    throw new GitHubApiError(res.status, formatHttpErrorMessage(res.status, err.message, cleanPath))
  }

  const data = (await res.json()) as { content?: { sha?: string } }
  return {
    sha: typeof data.content?.sha === 'string' ? data.content.sha : '',
  }
}

// ==================== 私有食物库同步 ====================

function parseFoodArrayJson(text: string): Food[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('远端食物库文件不是合法的 JSON 格式')
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { foods?: unknown }).foods)
      ? (parsed as { foods: unknown[] }).foods
      : null

  if (!rawList) {
    throw new Error('远端食物库 JSON 格式无效，应为食物数组或包含 foods 数组的对象')
  }

  return rawList.filter((item): item is Food => {
    if (!item || typeof item !== 'object') return false
    const f = item as Record<string, unknown>
    return typeof f.id === 'string' && f.id.trim().length > 0 && typeof f.name === 'string' && f.name.trim().length > 0
  })
}

/**
 * 从私有仓库拉取 foods.json（若根目录不存在则回退到 private-data/foods.json）
 */
export async function pullPrivateFoods(
  cfg: GitHubSyncConfig,
  fetchFn?: FetchLike,
  options?: { force?: boolean; knownSha?: string; preferredPath?: string },
): Promise<PullPrivateFoodsResult> {
  const normalized = assertBasicConfig(cfg)
  const shaCache = loadShaCache(normalized)

  const candidates = options?.preferredPath
    ? [options.preferredPath, 'foods.json', 'private-data/foods.json'].filter(
        (item, idx, arr) => arr.indexOf(item) === idx,
      )
    : ['foods.json', 'private-data/foods.json']

  if (!options?.force && options?.knownSha && options?.preferredPath) {
    if (shaCache[options.preferredPath] && shaCache[options.preferredPath] === options.knownSha) {
      return {
        foods: [],
        sha: options.knownSha,
        unchanged: true,
        path: options.preferredPath,
      }
    }
  }

  for (const path of candidates) {
    const file = await getRemoteFile(normalized, path, fetchFn)
    if (!file.exists) continue

    const foods = parseFoodArrayJson(file.content ?? '[]')
    const remoteSha = file.sha ?? ''
    const unchanged = Boolean(!options?.force && remoteSha && shaCache[path] === remoteSha)

    if (remoteSha) {
      shaCache[path] = remoteSha
      saveShaCache(normalized, shaCache)
    }

    return {
      foods,
      sha: remoteSha,
      unchanged,
      path,
    }
  }

  throw new Error('私有仓库中未找到 foods.json（也未找到 private-data/foods.json）')
}

/**
 * 将本地食物库上传至私有仓库根目录 foods.json（遇 SHA 冲突自动获取最新 SHA 重试）
 */
export async function uploadPrivateFoods(
  cfg: GitHubSyncConfig,
  foods: Food[],
  fetchFn?: FetchLike,
): Promise<UploadPrivateFoodsResult> {
  const normalized = assertBasicConfig(cfg)
  const path = 'foods.json'
  const payload = JSON.stringify(foods)
  const shaCache = loadShaCache(normalized)

  let sha: string | undefined = shaCache[path]
  if (!sha) {
    const tree = await listRemoteTree(normalized, fetchFn)
    sha = tree.get(path)
  }

  for (let attempt = 0; attempt <= MAX_CONFLICT_RETRIES; attempt++) {
    try {
      const result = await putRemoteFile(
        normalized,
        path,
        payload,
        `chore(keepfit): upload private foods (${foods.length} items)`,
        sha,
        fetchFn,
      )
      if (result.sha) {
        shaCache[path] = result.sha
        saveShaCache(normalized, shaCache)
      }
      return {
        sha: result.sha,
        count: foods.length,
        path,
      }
    } catch (error) {
      if (error instanceof ConflictError && attempt < MAX_CONFLICT_RETRIES) {
        const tree = await listRemoteTree(normalized, fetchFn)
        sha = tree.get(path)
        if (!sha) {
          const latest = await getRemoteFile(normalized, path, fetchFn)
          sha = latest.exists ? latest.sha : undefined
        }
        continue
      }
      throw error
    }
  }

  throw new Error('上传私有食物库失败：重试次数已用尽')
}

// ==================== 全量增量双向同步引擎 ====================

function parseRemoteSingleton(content: string | undefined): Syncable | null {
  if (!content || !content.trim()) return null
  const parsed = JSON.parse(content) as unknown
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>
    if (typeof obj.id === 'string' && obj.id) {
      return parsed as Syncable
    }
  }
  return null
}

function parseRemoteCollection(content: string | undefined): Syncable[] {
  if (!content || !content.trim()) return []
  const parsed = JSON.parse(content) as unknown
  if (Array.isArray(parsed)) {
    return parsed.filter(
      (item): item is Syncable =>
        Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'),
    )
  }
  return []
}

async function syncSingleShard(
  cfg: GitHubSyncConfig,
  path: string,
  adapter: SyncStorageAdapter,
  remoteTree: Map<string, string>,
  shaCache: Record<string, string>,
  fetchFn?: FetchLike,
): Promise<{ pulled: boolean; pushed: boolean }> {
  const singleton = isSingletonShard(path)
  let pulled = false
  let pushed = false

  for (let attempt = 0; attempt <= MAX_CONFLICT_RETRIES; attempt++) {
    const localRaw = await adapter.readShard(path)

    // 首次尝试时若远端目录树不含该分片，可直接省去一次 GET；冲突重试时必须强制 GET 最新远端版本
    const shouldFetchRemote = attempt > 0 || remoteTree.has(path)
    const remoteFile: RemoteFileResult = shouldFetchRemote
      ? await getRemoteFile(cfg, path, fetchFn)
      : { exists: false }

    if (singleton) {
      const localItem =
        localRaw && !Array.isArray(localRaw) ? (localRaw as Syncable) : null
      const remoteItem = remoteFile.exists ? parseRemoteSingleton(remoteFile.content) : null

      const { merged, localChanged, remoteChanged } = mergeSingleton(localItem, remoteItem)

      if (localChanged) {
        await adapter.writeShard(path, merged)
        pulled = true
      }

      if (remoteChanged && merged !== null) {
        try {
          const putRes = await putRemoteFile(
            cfg,
            path,
            JSON.stringify(merged, null, 2),
            `sync(keepfit): update ${path}`,
            remoteFile.sha,
            fetchFn,
          )
          if (putRes.sha) {
            shaCache[path] = putRes.sha
            remoteTree.set(path, putRes.sha)
          }
          pushed = true
        } catch (error) {
          if (error instanceof ConflictError && attempt < MAX_CONFLICT_RETRIES) {
            continue
          }
          throw error
        }
      } else if (remoteFile.sha) {
        shaCache[path] = remoteFile.sha
      }
      return { pulled, pushed }
    }

    // 集合分片合并 + 90 天墓碑清理
    const localItems = Array.isArray(localRaw) ? (localRaw as Syncable[]) : []
    const remoteItems = remoteFile.exists ? parseRemoteCollection(remoteFile.content) : []

    const { merged, localChanged, remoteChanged } = mergeRecords(localItems, remoteItems)
    const pruned = pruneTombstones(merged)
    const prunedChanged = pruned.length !== merged.length

    if (localChanged || prunedChanged) {
      await adapter.writeShard(path, pruned)
      if (localChanged) pulled = true
    }

    const shouldPush = (remoteChanged || prunedChanged) && (pruned.length > 0 || remoteFile.exists)
    if (shouldPush) {
      try {
        const putRes = await putRemoteFile(
          cfg,
          path,
          JSON.stringify(pruned, null, 2),
          `sync(keepfit): update ${path}`,
          remoteFile.sha,
          fetchFn,
        )
        if (putRes.sha) {
          shaCache[path] = putRes.sha
          remoteTree.set(path, putRes.sha)
        }
        pushed = true
      } catch (error) {
        if (error instanceof ConflictError && attempt < MAX_CONFLICT_RETRIES) {
          continue
        }
        throw error
      }
    } else if (remoteFile.sha) {
      shaCache[path] = remoteFile.sha
    }

    return { pulled, pushed }
  }

  throw new ConflictError(path, 409, `同步分片 ${path} 冲突重试超过 ${MAX_CONFLICT_RETRIES} 次`)
}

/**
 * 与 GitHub 私有仓库执行双向增量同步：
 * 1. 列举远端文件树并比对本地 SHA 缓存 + 本地脏分片
 * 2. 按需拉取变更分片，执行 LWW 合并（含墓碑）与 90 天墓碑清理
 * 3. 写回本地变更并推送远端变更（遇 409/422 自动重拉合并重试最多 3 次）
 * 4. 若私有仓库存在 foods.json 且本地为空或远端 SHA 更新，自动拉取并写入本地
 */
export async function syncWithGitHub(
  cfg: GitHubSyncConfig,
  adapter: SyncStorageAdapter,
  fetchFn?: FetchLike,
): Promise<SyncResult> {
  const normalized = assertBasicConfig(cfg)
  const shaCache = loadShaCache(normalized)
  const remoteTree = await listRemoteTree(normalized, fetchFn)

  const [rawDirtyShards, rawLocalShards] = await Promise.all([
    adapter.getDirtyShards(),
    adapter.listLocalShards(),
  ])

  const dirtyByPath = new Map<string, string[]>()
  for (const raw of rawDirtyShards) {
    const path = normalizeShardPath(raw)
    if (!path) continue
    const list = dirtyByPath.get(path) ?? []
    list.push(raw)
    dirtyByPath.set(path, list)
  }

  const localShardPaths = new Set<string>()
  for (const raw of rawLocalShards) {
    const path = normalizeShardPath(raw)
    if (path) localShardPaths.add(path)
  }

  const shardsToSync = new Set<string>()
  const unchangedShards: string[] = []

  // 1) 远端已有的数据分片：若本地脏或远端 SHA 发生变化则需要同步
  for (const [remotePath, remoteSha] of remoteTree.entries()) {
    if (!isSyncDataShard(remotePath)) continue
    if (dirtyByPath.has(remotePath) || shaCache[remotePath] !== remoteSha) {
      shardsToSync.add(remotePath)
    } else {
      unchangedShards.push(remotePath)
    }
  }

  // 2) 本地脏分片必同步
  for (const dirtyPath of dirtyByPath.keys()) {
    shardsToSync.add(dirtyPath)
  }

  // 3) 本地存在但远端尚未建立的分片（如首次同步空仓库或新建月份）
  for (const localPath of localShardPaths) {
    if (!remoteTree.has(localPath)) {
      shardsToSync.add(localPath)
    }
  }

  const pulledShards: string[] = []
  const pushedShards: string[] = []

  const orderedShards = Array.from(shardsToSync).sort((a, b) => a.localeCompare(b))
  for (const path of orderedShards) {
    const { pulled, pushed } = await syncSingleShard(
      normalized,
      path,
      adapter,
      remoteTree,
      shaCache,
      fetchFn,
    )
    if (pulled) pulledShards.push(path)
    if (pushed) pushedShards.push(path)

    const rawDirtyKeys = dirtyByPath.get(path)
    if (rawDirtyKeys && rawDirtyKeys.length > 0) {
      await adapter.clearDirtyShards(rawDirtyKeys)
    }
  }

  // 4) 自动拉取私有食物库 foods.json（优先根目录，回退 private-data/foods.json）
  let foodsUpdated = false
  let remoteFoodCount: number | undefined

  const remoteFoodPath = remoteTree.has('foods.json')
    ? 'foods.json'
    : remoteTree.has('private-data/foods.json')
      ? 'private-data/foods.json'
      : null

  if (remoteFoodPath && adapter.savePrivateFoods) {
    const remoteFoodSha = remoteTree.get(remoteFoodPath)
    const localCount = adapter.getLocalPrivateFoodCount
      ? await adapter.getLocalPrivateFoodCount()
      : 0
    const needPullFoods = localCount === 0 || (remoteFoodSha && shaCache[remoteFoodPath] !== remoteFoodSha)

    if (needPullFoods) {
      const foodRes = await pullPrivateFoods(normalized, fetchFn, {
        force: localCount === 0,
        knownSha: remoteFoodSha,
        preferredPath: remoteFoodPath,
      })
      if (!foodRes.unchanged || localCount === 0) {
        await adapter.savePrivateFoods(foodRes.foods)
        foodsUpdated = true
        remoteFoodCount = foodRes.foods.length
      }
      if (foodRes.sha) {
        shaCache[remoteFoodPath] = foodRes.sha
      }
    }
  }

  saveShaCache(normalized, shaCache)

  return {
    pulledShards,
    pushedShards,
    unchangedShards,
    remoteFoodCount,
    foodsUpdated,
    syncedAt: Date.now(),
  }
}

// ==================== 30 秒防抖同步调度器 ====================

export class DebouncedSyncScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null
  private inFlight: Promise<void> | null = null
  private rerunRequested = false
  private readonly delayMs: number
  private readonly onTrigger: () => Promise<void> | void

  constructor(onTrigger: () => Promise<void> | void, delayMs = 30_000) {
    this.onTrigger = onTrigger
    this.delayMs = Math.max(0, delayMs)
  }

  schedule(): void {
    if (this.inFlight) {
      this.rerunRequested = true
      return
    }
    this.clearTimer()
    this.timer = setTimeout(() => {
      this.timer = null
      void this.execute()
    }, this.delayMs)
  }

  async flushNow(): Promise<void> {
    this.clearTimer()
    this.rerunRequested = false
    if (this.inFlight) {
      await this.inFlight
      return
    }
    await this.execute()
  }

  cancel(): void {
    this.clearTimer()
    this.rerunRequested = false
  }

  hasPending(): boolean {
    return this.timer !== null || this.rerunRequested
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private async execute(): Promise<void> {
    const run = (async () => {
      try {
        await this.onTrigger()
      } finally {
        this.inFlight = null
        if (this.rerunRequested) {
          this.rerunRequested = false
          this.schedule()
        }
      }
    })()

    this.inFlight = run
    await run
  }
}
