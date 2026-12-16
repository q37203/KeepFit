import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  decodeUtf8Base64,
  encodeUtf8Base64,
  mergeRecords,
  mergeSingleton,
  pruneTombstones,
} from '@/sync/merge'
import {
  clearShaCache,
  clearSyncToken,
  ConflictError,
  DebouncedSyncScheduler,
  getRemoteFile,
  loadSyncConfig,
  normalizeShardPath,
  pullPrivateFoods,
  saveSyncConfig,
  syncWithGitHub,
  testConnection,
  uploadPrivateFoods,
  type FetchLike,
  type SyncStorageAdapter,
} from '@/sync/github'
import type { Food, GitHubSyncConfig, Syncable } from '@/types/models'

interface DemoRecord extends Syncable {
  title: string
  value?: number
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const TEST_CFG: GitHubSyncConfig = {
  owner: 'tester',
  repo: 'keepfit-data',
  branch: 'main',
  token: 'github_pat_fake_test_token',
  enabled: true,
}

describe('merge.ts：LWW 合并、墓碑清理与 UTF-8 Base64', () => {
  it('双设备并发修改不同记录与同一记录时按 updatedAt LWW 合并', () => {
    const local: DemoRecord[] = [
      { id: 'r1', title: '设备A新增', updatedAt: 1000 },
      { id: 'r2', title: '设备A较旧修改', updatedAt: 2000 },
      { id: 'r3', title: '设备A较新修改', updatedAt: 3500 },
      { id: 'r4', title: '双方一致', updatedAt: 1500 },
    ]
    const remote: DemoRecord[] = [
      { id: 'r2', title: '设备B较新修改', updatedAt: 3000 },
      { id: 'r3', title: '设备B较旧修改', updatedAt: 2500 },
      { id: 'r4', title: '双方一致', updatedAt: 1500 },
      { id: 'r5', title: '设备B新增', updatedAt: 1800 },
    ]

    const res = mergeRecords(local, remote)
    expect(res.localChanged).toBe(true)
    expect(res.remoteChanged).toBe(true)
    expect(res.merged.map((r) => `${r.id}:${r.title}`)).toEqual([
      'r1:设备A新增',
      'r2:设备B较新修改',
      'r3:设备A较新修改',
      'r4:双方一致',
      'r5:设备B新增',
    ])

    // 幂等性：再次合并相同集合时不再标记变更
    const again = mergeRecords(res.merged, res.merged)
    expect(again.localChanged).toBe(false)
    expect(again.remoteChanged).toBe(false)
  })

  it('正确处理修改与删除（墓碑）冲突及时间戳相等时的确定性比较', () => {
    // 1) 删除更新于修改 -> 墓碑胜出
    const delWins = mergeRecords<DemoRecord>(
      [{ id: 'a', title: '修改版', updatedAt: 1000, deleted: false }],
      [{ id: 'a', title: '旧版', updatedAt: 2000, deleted: true }],
    )
    expect(delWins.merged[0]?.deleted).toBe(true)
    expect(delWins.localChanged).toBe(true)
    expect(delWins.remoteChanged).toBe(false)

    // 2) 修改更新于删除 -> 复活胜出
    const editWins = mergeRecords<DemoRecord>(
      [{ id: 'b', title: '重新编辑', updatedAt: 3000, deleted: false }],
      [{ id: 'b', title: '已删', updatedAt: 2000, deleted: true }],
    )
    expect(editWins.merged[0]?.deleted).toBe(false)
    expect(editWins.merged[0]?.title).toBe('重新编辑')
    expect(editWins.localChanged).toBe(false)
    expect(editWins.remoteChanged).toBe(true)

    // 3) updatedAt 相等时墓碑优先
    const tieDelete = mergeRecords<DemoRecord>(
      [{ id: 'c', title: '未删', updatedAt: 5000, deleted: false }],
      [{ id: 'c', title: '已删', updatedAt: 5000, deleted: true }],
    )
    expect(tieDelete.merged[0]?.deleted).toBe(true)

    // 4) updatedAt 相等且均未删除时满足交换律
    const x: DemoRecord = { id: 'd', title: '甲', updatedAt: 5000 }
    const y: DemoRecord = { id: 'd', title: '乙', updatedAt: 5000 }
    const ab = mergeRecords([x], [y])
    const ba = mergeRecords([y], [x])
    expect(ab.merged).toEqual(ba.merged)
  })

  it('mergeSingleton 支持空值、单边存在与较新覆盖', () => {
    expect(mergeSingleton(null, null)).toEqual({
      merged: null,
      localChanged: false,
      remoteChanged: false,
    })

    const local: DemoRecord = { id: 'profile', title: '旧配置', updatedAt: 100 }
    const remote: DemoRecord = { id: 'profile', title: '新配置', updatedAt: 200 }

    expect(mergeSingleton(local, null)).toEqual({
      merged: local,
      localChanged: false,
      remoteChanged: true,
    })
    expect(mergeSingleton(null, remote)).toEqual({
      merged: remote,
      localChanged: true,
      remoteChanged: false,
    })
    expect(mergeSingleton(local, remote)).toEqual({
      merged: remote,
      localChanged: true,
      remoteChanged: false,
    })
    expect(mergeSingleton(remote, { ...remote })).toEqual({
      merged: remote,
      localChanged: false,
      remoteChanged: false,
    })
  })

  it('pruneTombstones 仅清理超过 90 天的墓碑记录，保留近期墓碑与历史正常记录', () => {
    const dayMs = 24 * 60 * 60 * 1000
    const now = 1_800_000_000_000

    const items: DemoRecord[] = [
      { id: 'old-active', title: '200天前的正常记录', updatedAt: now - 200 * dayMs, deleted: false },
      { id: 'old-tombstone', title: '91天前的墓碑', updatedAt: now - 91 * dayMs, deleted: true },
      { id: 'edge-tombstone', title: '恰好90天的墓碑', updatedAt: now - 90 * dayMs, deleted: true },
      { id: 'recent-tombstone', title: '10天前的墓碑', updatedAt: now - 10 * dayMs, deleted: true },
    ]

    const pruned = pruneTombstones(items, now, 90)
    expect(pruned.map((i) => i.id)).toEqual(['old-active', 'edge-tombstone', 'recent-tombstone'])
  })

  it('encodeUtf8Base64 / decodeUtf8Base64 完美支持中文、Emoji、换行与大文件', () => {
    const sample = JSON.stringify({
      name: '香煎鸡胸肉🍗 + 杂粮米饭（减脂版）',
      note: '热量 420kcal / 蛋白 42.5g',
    })
    const encoded = encodeUtf8Base64(sample)
    // 模拟 GitHub API 每 60 字符插入换行符
    const wrapped = encoded.replace(/(.{60})/g, '$1\n')
    expect(decodeUtf8Base64(wrapped)).toBe(sample)

    // 构造 >150KB 中文大文本，验证分块编码不会触发栈溢出
    const bigText = JSON.stringify(
      Array.from({ length: 2000 }, (_, i) => ({
        id: `food_${i}`,
        name: `中式健康减脂餐第${i}号`,
        tags: ['高蛋白', '低碳水', '家常菜'],
      })),
    )
    expect(bigText.length).toBeGreaterThan(100_000)
    expect(decodeUtf8Base64(encodeUtf8Base64(bigText))).toBe(bigText)
  })
})

describe('github.ts：配置管理、连通性测试、409 重试、大文件 Blob 回退与防抖调度', () => {
  beforeEach(() => {
    clearShaCache()
    clearSyncToken()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('配置读写与 clearSyncToken 仅清除令牌并关闭启用状态', () => {
    saveSyncConfig({
      owner: ' alice ',
      repo: ' my-keepfit ',
      branch: ' main ',
      token: ' ghp_secret_123 ',
      enabled: true,
    })

    const loaded = loadSyncConfig()
    expect(loaded).toEqual({
      owner: 'alice',
      repo: 'my-keepfit',
      branch: 'main',
      token: 'ghp_secret_123',
      enabled: true,
    })

    clearSyncToken()
    const afterClear = loadSyncConfig()
    expect(afterClear.token).toBe('')
    expect(afterClear.enabled).toBe(false)
    expect(afterClear.owner).toBe('alice')
    expect(afterClear.repo).toBe('my-keepfit')
  })

  it('normalizeShardPath 兼容 repo.ts 脏分片格式与标准远端路径', () => {
    expect(normalizeShardPath('profile')).toBe('profile.json')
    expect(normalizeShardPath('goal')).toBe('goal.json')
    expect(normalizeShardPath('preferences')).toBe('preferences.json')
    expect(normalizeShardPath('phases')).toBe('phases.json')
    expect(normalizeShardPath('customFoods')).toBe('customFoods.json')
    expect(normalizeShardPath('body:2026-04')).toBe('body/2026.json')
    expect(normalizeShardPath('body:2026')).toBe('body/2026.json')
    expect(normalizeShardPath('food:2026-04')).toBe('food/2026-04.json')
    expect(normalizeShardPath('exercise:2026-04')).toBe('exercise/2026-04.json')
    expect(normalizeShardPath('exercise/2026-04.json')).toBe('exercise/2026-04.json')
    expect(normalizeShardPath('README.md')).toBeNull()
  })

  it('testConnection 对缺失配置与 401/403/404/200 返回清晰中文提示', async () => {
    const missingToken = await testConnection({ ...TEST_CFG, token: '' })
    expect(missingToken.ok).toBe(false)
    expect(missingToken.message).toContain('令牌')

    const fetch401: FetchLike = async () => makeJsonResponse({ message: 'Bad credentials' }, 401)
    const r401 = await testConnection(TEST_CFG, fetch401)
    expect(r401.ok).toBe(false)
    expect(r401.message).toContain('401')

    const fetch403: FetchLike = async () => makeJsonResponse({ message: 'Forbidden' }, 403)
    const r403 = await testConnection(TEST_CFG, fetch403)
    expect(r403.ok).toBe(false)
    expect(r403.message).toContain('403')

    const fetch404: FetchLike = async () => makeJsonResponse({ message: 'Not Found' }, 404)
    const r404 = await testConnection(TEST_CFG, fetch404)
    expect(r404.ok).toBe(false)
    expect(r404.message).toContain('404')

    const fetchReadOnly: FetchLike = async () =>
      makeJsonResponse({ private: true, permissions: { pull: true, push: false } }, 200)
    const rReadOnly = await testConnection(TEST_CFG, fetchReadOnly)
    expect(rReadOnly.ok).toBe(false)
    expect(rReadOnly.message).toContain('写入权限')

    const fetchOk: FetchLike = async () =>
      makeJsonResponse({ private: true, permissions: { pull: true, push: true } }, 200)
    const rOk = await testConnection(TEST_CFG, fetchOk)
    expect(rOk.ok).toBe(true)
    expect(rOk.message).toContain('连接成功')
  })

  it('mock fetch 下遇 409 冲突自动重拉合并并重试推送，双设备记录全部保留', async () => {
    // 远端虚拟文件系统
    const remoteFiles = new Map<string, { content: string; sha: string }>([
      [
        'food/2026-04.json',
        {
          content: JSON.stringify([{ id: 'f_init', title: '早餐燕麦', updatedAt: 1000 }]),
          sha: 'sha_v1',
        },
      ],
    ])

    let putAttempts = 0

    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()

      if (url.includes('/git/trees/')) {
        const tree = Array.from(remoteFiles.entries()).map(([path, file]) => ({
          path,
          type: 'blob',
          sha: file.sha,
        }))
        return makeJsonResponse({ tree }, 200)
      }

      const contentMatch = /\/contents\/(.+?)(\?|$)/.exec(url)
      if (contentMatch) {
        const path = decodeURIComponent(contentMatch[1])
        if (method === 'GET') {
          const file = remoteFiles.get(path)
          if (!file) return makeJsonResponse({ message: 'Not Found' }, 404)
          return makeJsonResponse(
            {
              sha: file.sha,
              encoding: 'base64',
              content: encodeUtf8Base64(file.content),
            },
            200,
          )
        }

        if (method === 'PUT') {
          putAttempts += 1
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            content: string
            sha?: string
          }

          // 模拟首次 PUT 前另一台设备已更新远端文件导致 409 冲突
          if (putAttempts === 1) {
            remoteFiles.set(path, {
              content: JSON.stringify([
                { id: 'f_init', title: '早餐燕麦', updatedAt: 1000 },
                { id: 'f_device_b', title: '设备B并发写入的午餐', updatedAt: 2500 },
              ]),
              sha: 'sha_v2_from_device_b',
            })
            return makeJsonResponse({ message: 'sha does not match' }, 409)
          }

          const current = remoteFiles.get(path)
          if (current && payload.sha !== current.sha) {
            return makeJsonResponse({ message: 'sha mismatch' }, 409)
          }
          const newSha = `sha_v${putAttempts + 2}`
          remoteFiles.set(path, {
            content: decodeUtf8Base64(payload.content),
            sha: newSha,
          })
          return makeJsonResponse({ content: { sha: newSha } }, 200)
        }
      }

      return makeJsonResponse({ message: 'Unhandled' }, 404)
    }

    // 本地适配器状态
    const localStore = new Map<string, Syncable | Syncable[] | null>([
      [
        'food/2026-04.json',
        [
          { id: 'f_init', title: '早餐燕麦', updatedAt: 1000 },
          { id: 'f_device_a', title: '设备A新增晚餐', updatedAt: 2000 },
        ] as DemoRecord[],
      ],
    ])
    let dirty = ['food:2026-04']

    const adapter: SyncStorageAdapter = {
      async readShard(path) {
        return localStore.get(path) ?? []
      },
      async writeShard(path, data) {
        localStore.set(path, data)
      },
      async listLocalShards() {
        return ['food:2026-04']
      },
      async getDirtyShards() {
        return [...dirty]
      },
      async clearDirtyShards(rawShards) {
        dirty = dirty.filter((s) => !rawShards.includes(s))
      },
    }

    const result = await syncWithGitHub(TEST_CFG, adapter, mockFetch)
    expect(putAttempts).toBe(2)
    expect(result.pushedShards).toEqual(['food/2026-04.json'])
    expect(result.pulledShards).toEqual(['food/2026-04.json'])
    expect(dirty).toEqual([])

    const localFinal = localStore.get('food/2026-04.json') as DemoRecord[]
    const remoteFinal = JSON.parse(remoteFiles.get('food/2026-04.json')!.content) as DemoRecord[]

    expect(localFinal.map((r) => r.id)).toEqual(['f_device_a', 'f_device_b', 'f_init'])
    expect(remoteFinal.map((r) => r.id)).toEqual(['f_device_a', 'f_device_b', 'f_init'])

    // 第二次同步时本地无脏且远端 SHA 未变，直接命中 SHA 缓存跳过网络拉取
    const result2 = await syncWithGitHub(TEST_CFG, adapter, mockFetch)
    expect(result2.unchangedShards).toEqual(['food/2026-04.json'])
    expect(result2.pushedShards).toEqual([])
    expect(result2.pulledShards).toEqual([])
  })

  it('超过 3 次持续 409 冲突时抛出 ConflictError', async () => {
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/git/trees/')) {
        return makeJsonResponse({ tree: [{ path: 'profile.json', type: 'blob', sha: 'sha1' }] }, 200)
      }
      if (method === 'GET') {
        return makeJsonResponse(
          {
            sha: 'sha1',
            encoding: 'base64',
            content: encodeUtf8Base64(JSON.stringify({ id: 'profile', updatedAt: 100 })),
          },
          200,
        )
      }
      return makeJsonResponse({ message: 'conflict' }, 409)
    }

    const adapter: SyncStorageAdapter = {
      async readShard() {
        return { id: 'profile', updatedAt: 999 }
      },
      async writeShard() {},
      async listLocalShards() {
        return ['profile']
      },
      async getDirtyShards() {
        return ['profile']
      },
      async clearDirtyShards() {},
    }

    await expect(syncWithGitHub(TEST_CFG, adapter, mockFetch)).rejects.toBeInstanceOf(ConflictError)
  })

  it('>1MB 大食物库通过 Git Blobs API 回退拉取（兼容空 content 与 403 too_large，并支持 private-data/foods.json 回退）', async () => {
    const sampleFoods: Food[] = [
      {
        id: 'cfct_1001',
        name: '红烧牛肉面（大份）',
        alias: ['牛肉面'],
        py: 'hsnrm',
        category: '主食',
        source: 'cfct',
        per100g: { kcal: 155, protein: 7.2, carb: 21.5, fat: 4.3 },
        units: [{ name: '碗', grams: 400 }],
        tags: ['外卖'],
        allergens: ['麸质'],
      },
    ]
    const encodedFoods = encodeUtf8Base64(JSON.stringify(sampleFoods))

    // 场景 1：Contents API 返回 200 但 content 为空、encoding 为 none（>1MB 典型表现），自动调用 /git/blobs/{sha}
    let blobFetchedCount = 0
    const mockFetchEmptyContent: FetchLike = async (input) => {
      const url = String(input)
      if (url.includes('/contents/foods.json')) {
        return makeJsonResponse({ sha: 'blob_sha_big_1', encoding: 'none', content: '', size: 2_400_000 }, 200)
      }
      if (url.includes('/git/blobs/blob_sha_big_1')) {
        blobFetchedCount += 1
        return makeJsonResponse({ sha: 'blob_sha_big_1', encoding: 'base64', content: encodedFoods }, 200)
      }
      return makeJsonResponse({ message: 'Not Found' }, 404)
    }

    const pulled1 = await pullPrivateFoods(TEST_CFG, mockFetchEmptyContent, { force: true })
    expect(blobFetchedCount).toBe(1)
    expect(pulled1.sha).toBe('blob_sha_big_1')
    expect(pulled1.foods).toHaveLength(1)
    expect(pulled1.foods[0]?.name).toBe('红烧牛肉面（大份）')

    // 场景 2：根目录 foods.json 404，回退 private-data/foods.json 且触发 403 too_large -> Tree + Blob API
    const mockFetchTooLargeFallback: FetchLike = async (input) => {
      const url = String(input)
      if (url.includes('/contents/foods.json')) {
        return makeJsonResponse({ message: 'Not Found' }, 404)
      }
      if (url.includes('/contents/private-data/foods.json')) {
        return makeJsonResponse(
          {
            message: 'This API returns blobs up to 1 MB in size.',
            errors: [{ code: 'too_large' }],
          },
          403,
        )
      }
      if (url.includes('/git/trees/')) {
        return makeJsonResponse(
          { tree: [{ path: 'private-data/foods.json', type: 'blob', sha: 'blob_sha_big_2' }] },
          200,
        )
      }
      if (url.includes('/git/blobs/blob_sha_big_2')) {
        return makeJsonResponse({ sha: 'blob_sha_big_2', encoding: 'base64', content: encodedFoods }, 200)
      }
      return makeJsonResponse({ message: 'Not Found' }, 404)
    }

    const file2 = await getRemoteFile(TEST_CFG, 'private-data/foods.json', mockFetchTooLargeFallback)
    expect(file2.exists).toBe(true)
    expect(file2.sha).toBe('blob_sha_big_2')

    const pulled2 = await pullPrivateFoods(TEST_CFG, mockFetchTooLargeFallback, { force: true })
    expect(pulled2.path).toBe('private-data/foods.json')
    expect(pulled2.foods[0]?.id).toBe('cfct_1001')

    // 场景 3：syncWithGitHub 在本地食物库为空时自动拉取远端 foods.json，且支持 uploadPrivateFoods 上传
    let savedPrivateFoods: Food[] = []
    let uploadedPayload = ''
    const mockSyncAndUpload: FetchLike = async (input, init) => {
      const url = String(input)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.includes('/git/trees/')) {
        return makeJsonResponse(
          { tree: [{ path: 'foods.json', type: 'blob', sha: 'blob_sha_big_1' }] },
          200,
        )
      }
      if (method === 'GET' && url.includes('/contents/foods.json')) {
        return makeJsonResponse({ sha: 'blob_sha_big_1', encoding: 'none', content: '' }, 200)
      }
      if (method === 'GET' && url.includes('/git/blobs/blob_sha_big_1')) {
        return makeJsonResponse({ sha: 'blob_sha_big_1', encoding: 'base64', content: encodedFoods }, 200)
      }
      if (method === 'PUT' && url.includes('/contents/foods.json')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { content: string }
        uploadedPayload = decodeUtf8Base64(body.content)
        return makeJsonResponse({ content: { sha: 'blob_sha_uploaded' } }, 200)
      }
      return makeJsonResponse({ message: 'Not Found' }, 404)
    }

    clearShaCache(TEST_CFG)
    const syncRes = await syncWithGitHub(
      TEST_CFG,
      {
        async readShard() {
          return null
        },
        async writeShard() {},
        async listLocalShards() {
          return []
        },
        async getDirtyShards() {
          return []
        },
        async clearDirtyShards() {},
        async getLocalPrivateFoodCount() {
          return savedPrivateFoods.length
        },
        async savePrivateFoods(foods) {
          savedPrivateFoods = foods
          return foods.length
        },
      },
      mockSyncAndUpload,
    )

    expect(syncRes.foodsUpdated).toBe(true)
    expect(syncRes.remoteFoodCount).toBe(1)
    expect(savedPrivateFoods[0]?.name).toBe('红烧牛肉面（大份）')

    const upRes = await uploadPrivateFoods(TEST_CFG, sampleFoods, mockSyncAndUpload)
    expect(upRes.sha).toBe('blob_sha_uploaded')
    expect(upRes.count).toBe(1)
    expect(JSON.parse(uploadedPayload)[0].name).toBe('红烧牛肉面（大份）')
  })

  it('DebouncedSyncScheduler 合并多次调度并支持 flushNow 与 cancel', async () => {
    vi.useFakeTimers()
    const fn = vi.fn().mockResolvedValue(undefined)
    const scheduler = new DebouncedSyncScheduler(fn, 30_000)

    scheduler.schedule()
    vi.advanceTimersByTime(15_000)
    scheduler.schedule()
    vi.advanceTimersByTime(15_000)
    expect(fn).not.toHaveBeenCalled()

    vi.advanceTimersByTime(15_000)
    await vi.runAllTimersAsync()
    expect(fn).toHaveBeenCalledTimes(1)

    // flushNow 立即执行并取消原定时
    scheduler.schedule()
    expect(scheduler.hasPending()).toBe(true)
    await scheduler.flushNow()
    expect(fn).toHaveBeenCalledTimes(2)
    expect(scheduler.hasPending()).toBe(false)

    // cancel 取消尚未触发的调度
    scheduler.schedule()
    scheduler.cancel()
    vi.advanceTimersByTime(60_000)
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
