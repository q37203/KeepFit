<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import { exportAllData, importAllData } from '@/core/backup'
import { NEAT_LEVEL_OPTIONS } from '@/core/muscles'
import { AI_PROVIDER_PRESETS, type AiProviderPreset } from '@/ai/openai'
import type { AiConfig, GitHubSyncConfig } from '@/types/models'
import FoodBatchImport from '@/components/FoodBatchImport.vue'

const store = useAppStore()

// ==================== 1. 个人资料 ====================
const sex = ref<'male' | 'female'>(store.profile.sex)
const birthYear = ref<number>(store.profile.birthYear)
const heightCm = ref<number>(store.profile.heightCm)
const neatLevel = ref<1.2 | 1.375 | 1.55>(store.profile.neatLevel)
const kcalOverride = ref<string>(
  store.profile.kcalOverride !== undefined ? String(store.profile.kcalOverride) : ''
)
const proteinOverride = ref<string>(
  store.profile.proteinOverride !== undefined ? String(store.profile.proteinOverride) : ''
)

watch(
  () => store.profile,
  (p) => {
    sex.value = p.sex
    birthYear.value = p.birthYear
    heightCm.value = p.heightCm
    neatLevel.value = p.neatLevel
    kcalOverride.value = p.kcalOverride !== undefined ? String(p.kcalOverride) : ''
    proteinOverride.value = p.proteinOverride !== undefined ? String(p.proteinOverride) : ''
  },
  { deep: true }
)

const currentAge = computed(() =>
  Math.max(10, new Date().getFullYear() - (Number(birthYear.value) || 1995))
)

async function saveProfileForm() {
  const by = Math.round(Number(birthYear.value))
  const h = Math.round(Number(heightCm.value))
  if (!Number.isFinite(by) || by < 1920 || by > new Date().getFullYear() - 8) {
    showToast('请输入有效的出生年份')
    return
  }
  if (!Number.isFinite(h) || h < 100 || h > 240) {
    showToast('请输入有效身高 (100–240 cm)')
    return
  }
  const kcalRaw = String(kcalOverride.value ?? '').trim()
  const proRaw = String(proteinOverride.value ?? '').trim()
  const kcalNum = kcalRaw ? Math.round(Number(kcalRaw)) : undefined
  const proNum = proRaw ? Math.round(Number(proRaw)) : undefined

  await store.saveProfile({
    sex: sex.value,
    birthYear: by,
    heightCm: h,
    neatLevel: neatLevel.value,
    kcalOverride: kcalNum && Number.isFinite(kcalNum) && kcalNum >= 800 ? kcalNum : undefined,
    proteinOverride: proNum && Number.isFinite(proNum) && proNum >= 20 ? proNum : undefined,
  })
  showToast('个人资料已保存')
}

// ==================== 2. GitHub 私有仓库同步 ====================
const ghOwner = ref(store.syncConfig.owner)
const ghRepo = ref(store.syncConfig.repo || 'keepfit-data')
const ghBranch = ref(store.syncConfig.branch || 'main')
const ghToken = ref(store.syncConfig.token)
const ghEnabled = ref(store.syncConfig.enabled)
const showTokenPlain = ref(false)
const showTokenGuide = ref(false)

const testingConn = ref(false)
const testResult = ref<{ ok: boolean; message: string } | null>(null)
const pullingRemoteFoods = ref(false)
const uploadingRemoteFoods = ref(false)

watch(
  () => store.syncConfig,
  (cfg) => {
    ghOwner.value = cfg.owner
    ghRepo.value = cfg.repo || 'keepfit-data'
    ghBranch.value = cfg.branch || 'main'
    ghToken.value = cfg.token
    ghEnabled.value = cfg.enabled
  },
  { deep: true }
)

function buildFormSyncConfig(): GitHubSyncConfig {
  return {
    owner: String(ghOwner.value ?? '').trim(),
    repo: String(ghRepo.value ?? '').trim() || 'keepfit-data',
    branch: String(ghBranch.value ?? '').trim() || 'main',
    token: String(ghToken.value ?? '').trim(),
    enabled: ghEnabled.value,
  }
}

const syncStatusText = computed(() => {
  if (store.syncState.status === 'syncing') return '正在同步...'
  if (store.syncState.status === 'error') return `同步失败：${store.syncState.lastError || '未知错误'}`
  if (store.syncState.lastSyncAt) {
    return `上次同步：${dayjs(store.syncState.lastSyncAt).format('MM-DD HH:mm:ss')}`
  }
  return store.syncConfigured ? '已配置，等待首次同步' : '尚未启用同步'
})

function handleSaveSyncConfig() {
  const cfg = buildFormSyncConfig()
  store.saveSyncConfig(cfg)
  testResult.value = null
  showToast('同步配置已保存到本机')
}

function handleClearToken() {
  store.clearSyncToken()
  ghToken.value = ''
  ghEnabled.value = false
  testResult.value = null
  showToast('已清除本机 GitHub 令牌')
}

async function handleTestConnection() {
  const cfg = buildFormSyncConfig()
  store.saveSyncConfig(cfg)
  testingConn.value = true
  testResult.value = null
  try {
    const res = await store.testSyncConnection(cfg)
    testResult.value = res
    showToast(res.message)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '连接测试失败'
    testResult.value = { ok: false, message: msg }
    showToast(msg)
  } finally {
    testingConn.value = false
  }
}

async function handleSyncNow() {
  const cfg = buildFormSyncConfig()
  store.saveSyncConfig({ ...cfg, enabled: cfg.enabled || Boolean(cfg.token && cfg.owner) })
  try {
    const res = await store.syncNow()
    showToast(`同步成功：拉取 ${res.pulledShards.length} 项，推送 ${res.pushedShards.length} 项`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '同步失败')
  }
}

async function handlePullRemoteFoods() {
  store.saveSyncConfig(buildFormSyncConfig())
  pullingRemoteFoods.value = true
  try {
    const count = await store.pullPrivateFoodsFromRemote()
    showToast(`已从私有库拉取 ${count} 条食物`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '拉取私有食物库失败')
  } finally {
    pullingRemoteFoods.value = false
  }
}

async function handleUploadRemoteFoods() {
  store.saveSyncConfig(buildFormSyncConfig())
  uploadingRemoteFoods.value = true
  try {
    const res = await store.uploadPrivateFoodsToRemote()
    showToast(`已上传 ${res.count} 条食物到私有仓库`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '上传食物库失败')
  } finally {
    uploadingRemoteFoods.value = false
  }
}

// ==================== 2.5 AI 大模型配置 ====================
const aiEnabled = ref(store.aiConfig.enabled)
const aiBaseUrl = ref(store.aiConfig.baseUrl)
const aiModel = ref(store.aiConfig.model)
const aiApiKey = ref(store.aiConfig.apiKey)
const showAiKeyPlain = ref(false)
const testingAi = ref(false)
const aiTestResult = ref<{ ok: boolean; message: string } | null>(null)
const selectedPresetNote = ref('')

watch(
  () => store.aiConfig,
  (cfg) => {
    aiEnabled.value = cfg.enabled
    aiBaseUrl.value = cfg.baseUrl
    aiModel.value = cfg.model
    aiApiKey.value = cfg.apiKey
  },
  { deep: true }
)

function buildFormAiConfig(): AiConfig {
  const key = String(aiApiKey.value ?? '').trim()
  return {
    enabled: aiEnabled.value || Boolean(key),
    baseUrl: String(aiBaseUrl.value ?? '').trim(),
    model: String(aiModel.value ?? '').trim(),
    apiKey: key,
  }
}

function applyAiPreset(preset: AiProviderPreset) {
  aiBaseUrl.value = preset.baseUrl
  aiModel.value = preset.model
  selectedPresetNote.value = `${preset.name}：${preset.corsNote}`
  aiTestResult.value = null
}

function handleSaveAiConfig() {
  const cfg = buildFormAiConfig()
  store.saveAiConfig(cfg)
  aiEnabled.value = store.aiConfig.enabled
  aiTestResult.value = null
  showToast('AI 配置已保存到本机')
}

function handleToggleAiEnabled() {
  store.saveAiConfig({
    enabled: aiEnabled.value,
    baseUrl: String(aiBaseUrl.value ?? '').trim(),
    model: String(aiModel.value ?? '').trim(),
    apiKey: String(aiApiKey.value ?? '').trim(),
  })
}

function handleClearAiKey() {
  store.clearAiApiKey()
  aiApiKey.value = ''
  aiEnabled.value = false
  aiTestResult.value = null
  showToast('已清除本机 AI API Key')
}

async function handleTestAiConnection() {
  const cfg = buildFormAiConfig()
  store.saveAiConfig(cfg)
  testingAi.value = true
  aiTestResult.value = null
  try {
    const res = await store.testAiConnection(cfg)
    aiTestResult.value = res
    showToast(res.message)
  } catch (err) {
    const msg = err instanceof Error ? err.message : '连接测试失败'
    aiTestResult.value = { ok: false, message: msg }
    showToast(msg)
  } finally {
    testingAi.value = false
  }
}

// ==================== 3. 饮食偏好 ====================
const ALLERGEN_PRESETS = ['牛奶/乳糖', '鸡蛋', '花生', '坚果', '海鲜/甲壳类', '大豆', '麸质']
const LIKED_TAG_PRESETS = ['高蛋白', '低脂', '粤菜', '清淡', '快手餐', '杂粮主食', '外食友好']

const avoidFoodsText = ref(store.preferences.avoidFoods.join('、'))
const selectedAllergens = ref<string[]>([...store.preferences.allergens])
const selectedLikedTags = ref<string[]>([...store.preferences.likedTags])

watch(
  () => store.preferences,
  (prefs) => {
    avoidFoodsText.value = prefs.avoidFoods.join('、')
    selectedAllergens.value = [...prefs.allergens]
    selectedLikedTags.value = [...prefs.likedTags]
  },
  { deep: true }
)

function toggleAllergen(tag: string) {
  if (selectedAllergens.value.includes(tag)) {
    selectedAllergens.value = selectedAllergens.value.filter((item) => item !== tag)
  } else {
    selectedAllergens.value = [...selectedAllergens.value, tag]
  }
}

function toggleLikedTag(tag: string) {
  if (selectedLikedTags.value.includes(tag)) {
    selectedLikedTags.value = selectedLikedTags.value.filter((item) => item !== tag)
  } else {
    selectedLikedTags.value = [...selectedLikedTags.value, tag]
  }
}

async function saveDietPrefs() {
  const avoidList = avoidFoodsText.value
    .split(/[,，、;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  await store.savePreferences({
    avoidFoods: avoidList,
    allergens: [...selectedAllergens.value],
    likedTags: [...selectedLikedTags.value],
  })
  showToast('饮食偏好已保存')
}

// ==================== 4. 自定义食物管理 ====================
const showCustomFoodPopup = ref(false)
const showBatchImport = ref(false)
const cfName = ref('')
const cfCategory = ref('自定义')
const cfKcal = ref('')
const cfProtein = ref('')
const cfCarb = ref('')
const cfFat = ref('')
const cfUnitName = ref('份')
const cfUnitGrams = ref('100')

function openCustomFoodPopup() {
  cfName.value = ''
  cfCategory.value = '自定义'
  cfKcal.value = ''
  cfProtein.value = ''
  cfCarb.value = ''
  cfFat.value = ''
  cfUnitName.value = '份'
  cfUnitGrams.value = '100'
  showCustomFoodPopup.value = true
}

async function submitCustomFood() {
  const name = cfName.value.trim()
  const kcalRaw = String(cfKcal.value ?? '').trim()
  const kcal = Number(kcalRaw)
  const protein = Number(cfProtein.value || 0)
  const carb = Number(cfCarb.value || 0)
  const fat = Number(cfFat.value || 0)
  const unitName = String(cfUnitName.value ?? '').trim()
  const unitGrams = Number(cfUnitGrams.value)

  if (!name) {
    showToast('请输入食物名称')
    return
  }
  if (!kcalRaw || !Number.isFinite(kcal) || kcal < 0) {
    showToast('请输入有效的每 100g 热量')
    return
  }

  const units =
    unitName && Number.isFinite(unitGrams) && unitGrams > 0
      ? [
          { name: unitName, grams: Math.round(unitGrams) },
          { name: '克', grams: 1 },
        ]
      : [{ name: '克', grams: 1 }]

  await store.saveCustomFood({
    name,
    alias: [],
    py: '',
    category: cfCategory.value.trim() || '自定义',
    source: 'custom',
    per100g: {
      kcal: Math.round(kcal),
      protein: Math.round(Math.max(0, protein) * 10) / 10,
      carb: Math.round(Math.max(0, carb) * 10) / 10,
      fat: Math.round(Math.max(0, fat) * 10) / 10,
    },
    units,
    tags: [],
    allergens: [],
  })

  showCustomFoodPopup.value = false
  showToast(`已创建自定义食物「${name}」`)
}

async function removeCustomFood(id: string) {
  await store.deleteCustomFood(id)
  showToast('已删除自定义食物')
}

// ==================== 5. 食物库导入 ====================
const foodLibInputRef = ref<HTMLInputElement | null>(null)
const importingLib = ref(false)

function triggerFoodLibUpload() {
  foodLibInputRef.value?.click()
}

async function onFoodLibFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  importingLib.value = true
  try {
    const text = await file.text()
    const count = await store.importFoodLibraryJson(text)
    showToast(`导入成功，共加载 ${count} 条食物`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '导入失败，请检查 JSON 文件')
  } finally {
    importingLib.value = false
    input.value = ''
  }
}

// ==================== 6. 数据备份与恢复 ====================
const backupInputRef = ref<HTMLInputElement | null>(null)
const importingBackup = ref(false)

async function handleExportBackup() {
  try {
    const json = await exportAllData()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `keepfit-backup-${dayjs().format('YYYYMMDD-HHmm')}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    showToast('备份文件已开始下载')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '导出失败')
  }
}

function triggerBackupUpload() {
  backupInputRef.value?.click()
}

async function onBackupFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  importingBackup.value = true
  try {
    const text = await file.text()
    const res = await importAllData(text)
    await store.reloadFromDb()
    const total =
      res.counts.foodLogs + res.counts.exerciseLogs + res.counts.bodyLogs + res.counts.customFoods
    showToast(`恢复成功，已合并 ${total} 条记录`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '备份恢复失败')
  } finally {
    importingBackup.value = false
    input.value = ''
  }
}
</script>

<template>
  <div class="kf-page me-page">
    <header class="page-header">
      <h1 class="page-title">我的与设置</h1>
      <p class="page-sub">个人代谢参数、GitHub 私有同步、饮食偏好与本地备份</p>
    </header>

    <!-- 1. 个人资料 -->
    <section class="kf-card form-card">
      <div class="section-head">
        <h2 class="kf-section-title" style="margin: 0">个人资料</h2>
        <span class="kf-muted">BMR {{ Math.round(store.dailyBudget.bmr) }} kcal</span>
      </div>

      <div class="sex-toggle">
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-active': sex === 'male' }"
          @click="sex = 'male'"
        >
          男性
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-active': sex === 'female' }"
          @click="sex = 'female'"
        >
          女性
        </button>
      </div>

      <div class="grid-2">
        <div class="input-group">
          <label>出生年份（约 {{ currentAge }} 岁）</label>
          <input v-model.number="birthYear" type="number" inputmode="numeric" />
        </div>
        <div class="input-group">
          <label>身高 (cm)</label>
          <input v-model.number="heightCm" type="number" inputmode="numeric" />
        </div>
      </div>

      <div class="input-group">
        <label>日常活动水平（不含刻意运动）</label>
        <div class="neat-list">
          <button
            v-for="opt in NEAT_LEVEL_OPTIONS"
            :key="opt.value"
            type="button"
            class="neat-btn"
            :class="{ 'is-active': neatLevel === opt.value }"
            @click="neatLevel = opt.value"
          >
            <span class="neat-btn__title">{{ opt.label }}</span>
            <span class="neat-btn__desc">{{ opt.description }}</span>
          </button>
        </div>
      </div>

      <div class="grid-2">
        <div class="input-group">
          <label>手动覆盖热量 (选填)</label>
          <input
            v-model="kcalOverride"
            type="number"
            inputmode="numeric"
            :placeholder="`自动 ${Math.round(store.dailyBudget.targetKcal)}`"
          />
        </div>
        <div class="input-group">
          <label>手动覆盖蛋白 g (选填)</label>
          <input
            v-model="proteinOverride"
            type="number"
            inputmode="numeric"
            :placeholder="`自动 ${store.dailyBudget.proteinG}`"
          />
        </div>
      </div>

      <van-button type="primary" block round @click="saveProfileForm">保存个人资料</van-button>
    </section>

    <!-- 2. GitHub 私有仓库同步 -->
    <section class="kf-card form-card sync-card">
      <div class="section-head">
        <div>
          <h2 class="kf-section-title" style="margin: 0">GitHub 私有仓库同步</h2>
          <div class="sync-status-line" :class="`is-${store.syncState.status}`">
            {{ syncStatusText }}
            <template v-if="store.syncState.pendingShards > 0">
              · 待推送 {{ store.syncState.pendingShards }} 项
            </template>
          </div>
        </div>
        <van-switch v-model="ghEnabled" size="22px" @change="handleSaveSyncConfig" />
      </div>

      <div class="grid-2">
        <div class="input-group">
          <label>GitHub 用户名</label>
          <input v-model="ghOwner" type="text" autocomplete="off" placeholder="如：your-name" />
        </div>
        <div class="input-group">
          <label>私有仓库名</label>
          <input v-model="ghRepo" type="text" autocomplete="off" placeholder="keepfit-data" />
        </div>
      </div>

      <div class="grid-2">
        <div class="input-group">
          <label>分支</label>
          <input v-model="ghBranch" type="text" autocomplete="off" placeholder="main" />
        </div>
        <div class="input-group">
          <label>细粒度令牌（PAT）</label>
          <div class="token-box">
            <input
              v-model="ghToken"
              :type="showTokenPlain ? 'text' : 'password'"
              autocomplete="new-password"
              placeholder="github_pat_..."
            />
            <button
              type="button"
              class="token-eye-btn"
              @click="showTokenPlain = !showTokenPlain"
            >
              {{ showTokenPlain ? '隐藏' : '显示' }}
            </button>
          </div>
        </div>
      </div>

      <div class="token-security-note">
        <span>无需 App 密码，填一次即可；令牌仅存本机浏览器，绝不上传或写入导出 JSON。</span>
        <button type="button" class="clear-token-btn" @click="handleClearToken">清除令牌</button>
      </div>

      <!-- 3 步创建指引（可折叠） -->
      <div class="guide-box">
        <button
          type="button"
          class="guide-toggle"
          @click="showTokenGuide = !showTokenGuide"
        >
          <span>3 步创建 GitHub 细粒度令牌指引</span>
          <span>{{ showTokenGuide ? '收起 ▲' : '展开 ▼' }}</span>
        </button>
        <ol v-if="showTokenGuide" class="guide-steps">
          <li>在 GitHub 创建一个私有仓库（建议命名 <code>keepfit-data</code>，勾选添加 README 初始化 <code>main</code> 分支）。</li>
          <li>进入 GitHub Settings → Developer settings → Personal access tokens → <strong>Fine-grained tokens</strong> → Generate new token。</li>
          <li>Repository access 选「Only select repositories」仅勾选 <code>keepfit-data</code>；Permissions → Repository permissions 将 <strong>Contents</strong> 设为 <strong>Read and write</strong>，生成后粘贴到上方即可。</li>
        </ol>
      </div>

      <div v-if="testResult" class="test-banner" :class="testResult.ok ? 'is-ok' : 'is-fail'">
        {{ testResult.message }}
      </div>

      <div class="grid-2">
        <van-button plain type="primary" round block size="small" @click="handleSaveSyncConfig">
          保存同步配置
        </van-button>
        <van-button
          plain
          type="primary"
          round
          block
          size="small"
          :loading="testingConn"
          @click="handleTestConnection"
        >
          测试连接
        </van-button>
      </div>

      <van-button
        type="primary"
        round
        block
        :loading="store.syncState.status === 'syncing'"
        @click="handleSyncNow"
      >
        立即同步全部数据
      </van-button>

      <div class="grid-2">
        <van-button
          plain
          round
          block
          size="small"
          :loading="pullingRemoteFoods"
          @click="handlePullRemoteFoods"
        >
          从私有库拉取食物库
        </van-button>
        <van-button
          plain
          round
          block
          size="small"
          :loading="uploadingRemoteFoods"
          @click="handleUploadRemoteFoods"
        >
          上传本地食物库到私有库
        </van-button>
      </div>
    </section>

    <!-- 2.5 AI 大模型配置（OpenAI 兼容接口） -->
    <section class="kf-card form-card ai-card">
      <div class="section-head">
        <div>
          <h2 class="kf-section-title" style="margin: 0">AI 大模型配置（OpenAI 兼容）</h2>
          <div class="sync-status-line" :class="store.aiConfigured ? 'is-success' : ''">
            {{ store.aiConfigured ? `已启用 · ${store.aiConfig.model}` : '未启用（规则推荐仍完全离线可用）' }}
          </div>
        </div>
        <van-switch v-model="aiEnabled" size="22px" @change="handleToggleAiEnabled" />
      </div>

      <div class="input-group">
        <label>一键厂商预设</label>
        <div class="chip-wrap">
          <button
            v-for="preset in AI_PROVIDER_PRESETS"
            :key="preset.id"
            type="button"
            class="tag-chip"
            :class="{ 'is-active': aiBaseUrl === preset.baseUrl }"
            @click="applyAiPreset(preset)"
          >
            {{ preset.name }}
          </button>
        </div>
        <span v-if="selectedPresetNote" class="kf-muted">{{ selectedPresetNote }}</span>
      </div>

      <div class="input-group">
        <label>接口 Base URL</label>
        <input
          v-model="aiBaseUrl"
          type="text"
          autocomplete="off"
          placeholder="https://api.deepseek.com/v1"
        />
      </div>

      <div class="grid-2">
        <div class="input-group">
          <label>模型名称</label>
          <input
            v-model="aiModel"
            type="text"
            autocomplete="off"
            placeholder="deepseek-chat"
          />
        </div>
        <div class="input-group">
          <label>API Key</label>
          <div class="token-box">
            <input
              v-model="aiApiKey"
              :type="showAiKeyPlain ? 'text' : 'password'"
              autocomplete="new-password"
              placeholder="sk-..."
            />
            <button
              type="button"
              class="token-eye-btn"
              @click="showAiKeyPlain = !showAiKeyPlain"
            >
              {{ showAiKeyPlain ? '隐藏' : '显示' }}
            </button>
          </div>
        </div>
      </div>

      <div class="token-security-note">
        <span>Key 仅存本机浏览器，绝不同步到 GitHub 或写入导出 JSON；浏览器直连需接口支持 CORS 跨域。</span>
        <button type="button" class="clear-token-btn" @click="handleClearAiKey">清除 Key</button>
      </div>

      <div v-if="aiTestResult" class="test-banner" :class="aiTestResult.ok ? 'is-ok' : 'is-fail'">
        {{ aiTestResult.message }}
      </div>

      <div class="grid-2">
        <van-button plain type="primary" round block size="small" @click="handleSaveAiConfig">
          保存配置
        </van-button>
        <van-button
          type="primary"
          round
          block
          size="small"
          :loading="testingAi"
          @click="handleTestAiConnection"
        >
          测试连接
        </van-button>
      </div>
    </section>

    <!-- 3. 饮食偏好 -->
    <section class="kf-card form-card">
      <h2 class="kf-section-title" style="margin: 0">饮食偏好与忌口</h2>

      <div class="input-group">
        <label>忌口食物（顿号或空格分隔）</label>
        <input
          v-model="avoidFoodsText"
          type="text"
          placeholder="例如：香菜、内脏、油炸食品"
        />
      </div>

      <div class="input-group">
        <label>过敏原</label>
        <div class="chip-wrap">
          <button
            v-for="item in ALLERGEN_PRESETS"
            :key="item"
            type="button"
            class="tag-chip"
            :class="{ 'is-active-warn': selectedAllergens.includes(item) }"
            @click="toggleAllergen(item)"
          >
            {{ item }}
          </button>
        </div>
      </div>

      <div class="input-group">
        <label>偏好标签</label>
        <div class="chip-wrap">
          <button
            v-for="item in LIKED_TAG_PRESETS"
            :key="item"
            type="button"
            class="tag-chip"
            :class="{ 'is-active': selectedLikedTags.includes(item) }"
            @click="toggleLikedTag(item)"
          >
            {{ item }}
          </button>
        </div>
      </div>

      <van-button plain type="primary" block round @click="saveDietPrefs">保存饮食偏好</van-button>
    </section>

    <!-- 4. 自定义食物管理 -->
    <section class="kf-card form-card">
      <div class="section-head">
        <h2 class="kf-section-title" style="margin: 0">
          自定义食物（{{ store.customFoods.length }}）
        </h2>
        <div class="head-actions">
          <van-button size="mini" plain type="primary" round @click="showBatchImport = true">
            批量导入 (CSV/JSON)
          </van-button>
          <van-button size="mini" type="primary" round icon="plus" @click="openCustomFoodPopup">
            新建
          </van-button>
        </div>
      </div>

      <div v-if="store.customFoods.length > 0" class="custom-food-list">
        <div v-for="food in store.customFoods" :key="food.id" class="custom-food-row">
          <div class="custom-food-row__main">
            <div class="custom-food-row__name">{{ food.name }}</div>
            <div class="custom-food-row__sub">
              {{ Math.round(food.per100g.kcal) }} kcal/100g · 蛋{{ food.per100g.protein }} 碳{{
                food.per100g.carb
              }}
              脂{{ food.per100g.fat }}
            </div>
          </div>
          <button
            type="button"
            class="del-btn"
            aria-label="删除自定义食物"
            @click="removeCustomFood(food.id)"
          >
            删除
          </button>
        </div>
      </div>
      <div v-else class="kf-muted">暂无自定义食物，常吃的食堂菜或蛋白粉可以点右上角新建</div>
    </section>

    <!-- 5. 食物库管理 -->
    <section class="kf-card form-card">
      <h2 class="kf-section-title" style="margin: 0">食物库管理</h2>
      <div class="lib-stat">
        <div>
          <div class="lib-stat__count">当前可用食物 <strong>{{ store.foods.length }}</strong> 条</div>
          <div class="kf-muted">
            {{ store.foodLibraryStatus.label }} · 自定义 {{ store.customFoods.length }} 条
          </div>
        </div>
      </div>

      <input
        ref="foodLibInputRef"
        type="file"
        accept=".json,application/json"
        class="hidden-file"
        @change="onFoodLibFileChange"
      />
      <van-button
        type="primary"
        plain
        block
        round
        :loading="importingLib"
        @click="triggerFoodLibUpload"
      >
        导入完整食物库 JSON（离线存至本机）
      </van-button>
    </section>

    <!-- 6. 数据备份 -->
    <section class="kf-card form-card">
      <h2 class="kf-section-title" style="margin: 0">数据备份与恢复</h2>
      <p class="kf-muted" style="margin: 0">
        所有数据默认离线保存在本机 IndexedDB；导出的备份 JSON 含全部记录与阶段计划，绝不含 GitHub 令牌。
      </p>

      <input
        ref="backupInputRef"
        type="file"
        accept=".json,application/json"
        class="hidden-file"
        @change="onBackupFileChange"
      />

      <div class="grid-2">
        <van-button type="primary" round block @click="handleExportBackup">
          导出 JSON 备份
        </van-button>
        <van-button
          plain
          type="primary"
          round
          block
          :loading="importingBackup"
          @click="triggerBackupUpload"
        >
          导入 JSON 恢复
        </van-button>
      </div>
    </section>

    <!-- 批量导入食物弹窗 -->
    <FoodBatchImport v-model:show="showBatchImport" />

    <!-- 新建自定义食物弹窗 -->
    <van-popup
      v-model:show="showCustomFoodPopup"
      position="bottom"
      round
      :style="{
        maxWidth: '480px',
        left: '50%',
        transform: 'translateX(-50%)',
        padding: '18px 16px 24px',
      }"
    >
      <div class="cf-sheet">
        <div class="cf-sheet__title">新建自定义食物</div>

        <div class="grid-2">
          <div class="input-group">
            <label>食物名称 *</label>
            <input v-model="cfName" type="text" placeholder="如：乳清蛋白粉" />
          </div>
          <div class="input-group">
            <label>分类</label>
            <input v-model="cfCategory" type="text" placeholder="如：补剂 / 菜式" />
          </div>
        </div>

        <div class="grid-2">
          <div class="input-group">
            <label>热量 (kcal/100g) *</label>
            <input v-model="cfKcal" type="number" inputmode="decimal" placeholder="如 380" />
          </div>
          <div class="input-group">
            <label>蛋白质 (g/100g)</label>
            <input v-model="cfProtein" type="number" inputmode="decimal" placeholder="如 78" />
          </div>
          <div class="input-group">
            <label>碳水 (g/100g)</label>
            <input v-model="cfCarb" type="number" inputmode="decimal" placeholder="如 8" />
          </div>
          <div class="input-group">
            <label>脂肪 (g/100g)</label>
            <input v-model="cfFat" type="number" inputmode="decimal" placeholder="如 4" />
          </div>
        </div>

        <div class="grid-2">
          <div class="input-group">
            <label>常用单位名</label>
            <input v-model="cfUnitName" type="text" placeholder="如：勺 / 份 / 瓶" />
          </div>
          <div class="input-group">
            <label>每单位克数 (g)</label>
            <input v-model="cfUnitGrams" type="number" inputmode="numeric" placeholder="如 30" />
          </div>
        </div>

        <div class="grid-2" style="margin-top: 4px">
          <van-button plain round block @click="showCustomFoodPopup = false">取消</van-button>
          <van-button type="primary" round block @click="submitCustomFood">保存食物</van-button>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<style scoped>
.me-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.page-header {
  padding: 2px 2px 0;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
  color: #0f172a;
}

.page-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: #64748b;
}

.form-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sync-status-line {
  margin-top: 3px;
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.sync-status-line.is-success {
  color: #059669;
}

.sync-status-line.is-error {
  color: #dc2626;
}

.token-box {
  display: flex;
  align-items: center;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  overflow: hidden;
  background: #ffffff;
}

.token-box input {
  border: none !important;
  flex: 1;
  min-width: 0;
}

.token-eye-btn {
  flex-shrink: 0;
  height: 38px;
  padding: 0 8px;
  border: none;
  background: #f8fafc;
  color: #475569;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.token-security-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: #64748b;
  line-height: 1.45;
}

.clear-token-btn {
  flex-shrink: 0;
  border: none;
  background: #fee2e2;
  color: #dc2626;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  cursor: pointer;
}

.guide-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 8px 10px;
}

.guide-toggle {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  font-weight: 600;
  color: #0f172a;
  cursor: pointer;
}

.guide-steps {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 11px;
  line-height: 1.65;
  color: #475569;
}

.guide-steps code {
  background: #e2e8f0;
  padding: 0 4px;
  border-radius: 4px;
  font-size: 10px;
}

.test-banner {
  padding: 8px 10px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
}

.test-banner.is-ok {
  background: #ecfdf5;
  color: #047857;
  border: 1px solid #a7f3d0;
}

.test-banner.is-fail {
  background: #fef2f2;
  color: #dc2626;
  border: 1px solid #fecaca;
}

.sex-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  background: #f1f5f9;
  padding: 4px;
  border-radius: 12px;
}

.seg-btn {
  height: 36px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: #475569;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.seg-btn.is-active {
  background: #ffffff;
  color: #059669;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.input-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.input-group label {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}

.input-group input {
  width: 100%;
  height: 38px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  font-size: 14px;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.input-group input:focus {
  border-color: #10b981;
}

.neat-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.neat-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  gap: 2px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1.5px solid #e2e8f0;
  background: #ffffff;
  cursor: pointer;
}

.neat-btn.is-active {
  border-color: #10b981;
  background: #ecfdf5;
}

.neat-btn__title {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
}

.neat-btn__desc {
  font-size: 11px;
  color: #64748b;
}

.chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tag-chip {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
}

.tag-chip.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #065f46;
  font-weight: 600;
}

.tag-chip.is-active-warn {
  border-color: #f97316;
  background: #fff7ed;
  color: #c2410c;
  font-weight: 600;
}

.custom-food-list {
  display: flex;
  flex-direction: column;
}

.custom-food-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 0;
  border-top: 1px solid #f1f5f9;
}

.custom-food-row:first-child {
  border-top: none;
  padding-top: 0;
}

.custom-food-row__name {
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
}

.custom-food-row__sub {
  margin-top: 2px;
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.del-btn {
  border: none;
  background: #fee2e2;
  color: #dc2626;
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  flex-shrink: 0;
}

.lib-stat {
  background: #f8fafc;
  border-radius: 10px;
  padding: 10px 12px;
}

.lib-stat__count {
  font-size: 14px;
  color: #0f172a;
  margin-bottom: 3px;
  font-variant-numeric: tabular-nums;
}

.lib-stat__count strong {
  font-size: 18px;
  color: #10b981;
}

.hidden-file {
  display: none;
}

.cf-sheet {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cf-sheet__title {
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
  text-align: center;
}
</style>
