import type { Syncable } from '@/types/models'

export interface MergeResult<T extends Syncable> {
  merged: T[]
  localChanged: boolean
  remoteChanged: boolean
}

export interface MergeSingletonResult<T extends Syncable> {
  merged: T | null
  localChanged: boolean
  remoteChanged: boolean
}

const MS_PER_DAY = 24 * 60 * 60 * 1000
const BASE64_CHUNK_SIZE = 0x8000

/**
 * 确定性 JSON 序列化（按对象键名排序），用于深度相等判断与时间戳相同时的确定性比较
 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort()
  const entries = keys.map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`)
  return `{${entries.join(',')}}`
}

/**
 * 按 LWW（Last-Write-Wins）规则比较两条同 id 记录：
 * 1. updatedAt 更大者胜出
 * 2. updatedAt 相等时，墓碑（deleted: true）优先，避免删除丢失
 * 3. 若仍相同，按确定性序列化字符串字典序大者胜出（保证双端合并交换律与幂等性）
 */
function pickWinner<T extends Syncable>(
  local: T,
  remote: T,
): { winner: T; source: 'equal' | 'local' | 'remote' } {
  const localSig = stableStringify(local)
  const remoteSig = stableStringify(remote)
  if (localSig === remoteSig) {
    return { winner: local, source: 'equal' }
  }

  const localTs = Number.isFinite(local.updatedAt) ? local.updatedAt : 0
  const remoteTs = Number.isFinite(remote.updatedAt) ? remote.updatedAt : 0

  if (localTs !== remoteTs) {
    return localTs > remoteTs
      ? { winner: local, source: 'local' }
      : { winner: remote, source: 'remote' }
  }

  const localDeleted = Boolean(local.deleted)
  const remoteDeleted = Boolean(remote.deleted)
  if (localDeleted !== remoteDeleted) {
    return localDeleted
      ? { winner: local, source: 'local' }
      : { winner: remote, source: 'remote' }
  }

  return localSig > remoteSig
    ? { winner: local, source: 'local' }
    : { winner: remote, source: 'remote' }
}

function indexById<T extends Syncable>(items: T[]): { map: Map<string, T>; hadDuplicates: boolean } {
  const map = new Map<string, T>()
  let hadDuplicates = false
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id) continue
    const existing = map.get(item.id)
    if (!existing) {
      map.set(item.id, item)
    } else {
      hadDuplicates = true
      map.set(item.id, pickWinner(existing, item).winner)
    }
  }
  return { map, hadDuplicates }
}

/**
 * 集合级 LWW 合并（含墓碑记录 deleted: true）
 */
export function mergeRecords<T extends Syncable>(local: T[], remote: T[]): MergeResult<T> {
  const { map: localMap, hadDuplicates: localHadDuplicates } = indexById(local)
  const { map: remoteMap, hadDuplicates: remoteHadDuplicates } = indexById(remote)

  const allIds = Array.from(new Set([...localMap.keys(), ...remoteMap.keys()])).sort((a, b) =>
    a.localeCompare(b),
  )

  const merged: T[] = []
  let localChanged = localHadDuplicates
  let remoteChanged = remoteHadDuplicates

  for (const id of allIds) {
    const localItem = localMap.get(id)
    const remoteItem = remoteMap.get(id)

    if (localItem && !remoteItem) {
      merged.push(localItem)
      remoteChanged = true
    } else if (!localItem && remoteItem) {
      merged.push(remoteItem)
      localChanged = true
    } else if (localItem && remoteItem) {
      const { winner, source } = pickWinner(localItem, remoteItem)
      merged.push(winner)
      if (source === 'local') {
        remoteChanged = true
      } else if (source === 'remote') {
        localChanged = true
      }
    }
  }

  return { merged, localChanged, remoteChanged }
}

/**
 * 单例级 LWW 合并（用于 profile / goal / preferences）
 */
export function mergeSingleton<T extends Syncable>(
  local: T | null,
  remote: T | null,
): MergeSingletonResult<T> {
  if (!local && !remote) {
    return { merged: null, localChanged: false, remoteChanged: false }
  }
  if (local && !remote) {
    return { merged: local, localChanged: false, remoteChanged: true }
  }
  if (!local && remote) {
    return { merged: remote, localChanged: true, remoteChanged: false }
  }

  const { winner, source } = pickWinner(local as T, remote as T)
  return {
    merged: winner,
    localChanged: source === 'remote',
    remoteChanged: source === 'local',
  }
}

/**
 * 清理超过 maxAgeDays 天（默认 90 天）的墓碑记录
 */
export function pruneTombstones<T extends Syncable>(
  items: T[],
  nowMs = Date.now(),
  maxAgeDays = 90,
): T[] {
  const safeDays = Math.max(0, maxAgeDays)
  const cutoff = nowMs - safeDays * MS_PER_DAY
  return items.filter((item) => {
    if (!item.deleted) return true
    const ts = Number.isFinite(item.updatedAt) ? item.updatedAt : 0
    return ts >= cutoff
  })
}

/**
 * 纯浏览器标准 UTF-8 -> Base64 编码（分块避免大文件调用栈溢出，不依赖 Node Buffer）
 */
export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  if (bytes.length === 0) return ''

  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
    const slice = bytes.subarray(offset, Math.min(offset + BASE64_CHUNK_SIZE, bytes.length))
    chunks.push(String.fromCharCode(...slice))
  }
  return btoa(chunks.join(''))
}

/**
 * 纯浏览器标准 Base64 -> UTF-8 解码（自动忽略 GitHub API 返回的换行与空白字符，不依赖 Node Buffer）
 */
export function decodeUtf8Base64(b64: string): string {
  const cleaned = b64.replace(/\s+/g, '')
  if (!cleaned) return ''

  const binary = atob(cleaned)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder('utf-8').decode(bytes)
}
