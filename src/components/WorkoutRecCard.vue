<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import { recommendWorkout } from '@/core/recommend/workout'
import { generateAiWorkoutRecommendation } from '@/ai/openai'
import { calcExerciseKcal, estimateStrengthDurationMin } from '@/core/met'
import { EQUIPMENT_OPTIONS, getMuscleName, INTENSITY_LABELS } from '@/core/muscles'
import { resolveExerciseForAi } from '@/core/tutorial'
import type {
  AiWorkoutExercise,
  AiWorkoutResponse,
  Exercise,
  WorkoutRecExercise,
} from '@/types/models'
import ExerciseTutorialSheet from './ExerciseTutorialSheet.vue'

const store = useAppStore()
const router = useRouter()

const DURATION_OPTIONS = [30, 45, 60, 75, 90] as const

const selectedEquipment = ref<string[]>([...store.preferences.equipment])
const selectedDuration = ref<number>(store.preferences.sessionMin || 60)
const loggedIds = ref<Set<string>>(new Set())
const loggingAll = ref(false)

watch(
  () => store.preferences.equipment,
  (eq) => {
    selectedEquipment.value = [...eq]
  },
  { deep: true }
)

watch(
  () => store.preferences.sessionMin,
  (min) => {
    if (Number.isFinite(min) && min > 0) {
      selectedDuration.value = min
    }
  }
)

// AI 状态
const aiUserNote = ref('')
const aiLoading = ref(false)
const aiError = ref('')
const aiNotConfiguredHint = ref(false)
const aiResult = ref<AiWorkoutResponse | null>(null)

// 动作教程弹窗状态
const showTutorial = ref(false)
const tutorialExercise = ref<Exercise | null>(null)
const tutorialFallbackName = ref('')

function openExerciseTutorial(ex: Exercise) {
  tutorialExercise.value = ex
  tutorialFallbackName.value = ex.name
  showTutorial.value = true
}

function openAiExerciseTutorial(item: { exerciseId?: string; name: string }) {
  const matched = resolveExerciseForAi(store.exercises, item)
  tutorialExercise.value = matched ?? null
  tutorialFallbackName.value = item.name
  showTutorial.value = true
}

async function toggleEquipment(id: string) {
  const current = selectedEquipment.value
  let next: string[]
  if (current.includes(id)) {
    if (current.length <= 1) {
      showToast('请至少保留一项可用器械或训练环境')
      return
    }
    next = current.filter((item) => item !== id)
  } else {
    next = [...current, id]
  }
  selectedEquipment.value = next
  await store.savePreferences({ equipment: [...next] })
}

async function selectDuration(min: number) {
  selectedDuration.value = min
  await store.savePreferences({ sessionMin: min })
}

const recommendation = computed(() =>
  recommendWorkout({
    date: store.selectedDate,
    goal: store.goal,
    preferences: store.preferences,
    recentLogs7d: store.recentExerciseLogs,
    allExerciseLogs: store.allExerciseLogs,
    exercises: store.exercises,
    weightKg: store.latestWeightKg,
    overrideEquipment: selectedEquipment.value,
    overrideSessionMin: selectedDuration.value,
  })
)

function isAlreadyLoggedToday(exerciseId: string): boolean {
  return (
    loggedIds.value.has(exerciseId) ||
    store.todayExerciseLogs.some((log) => log.exerciseId === exerciseId)
  )
}

async function logStrengthItem(item: WorkoutRecExercise, silent = false) {
  const met = item.exercise.met?.mid ?? 5
  const { kcalGross, kcalNet } = calcExerciseKcal(
    met,
    store.latestWeightKg,
    item.estimatedMin
  )
  const weightKg = item.suggestedWeightKg ?? 0
  const reps = item.repsRange?.[0] ?? 10
  const sets = Array.from({ length: Math.max(1, item.sets) }, () => ({
    weightKg,
    reps,
  }))

  await store.addExerciseLog({
    date: store.selectedDate,
    exerciseId: item.exercise.id,
    exerciseName: item.exercise.name,
    kind: item.exercise.kind,
    durationMin: item.estimatedMin,
    intensity: 'mid',
    sets,
    primaryMuscles: [...item.exercise.primary],
    secondaryMuscles: [...item.exercise.secondary],
    kcalGross,
    kcalNet,
    note: '今日训练推荐',
  })
  loggedIds.value = new Set([...loggedIds.value, item.exercise.id])
  if (!silent) {
    showToast(`已记入「${item.exercise.name}」`)
  }
}

async function logCardioItem(silent = false) {
  const cardio = recommendation.value.cardioItem
  if (!cardio) return
  const met = cardio.exercise.met?.[cardio.intensity] ?? cardio.exercise.met?.mid ?? 6
  const { kcalGross, kcalNet } = calcExerciseKcal(
    met,
    store.latestWeightKg,
    cardio.durationMin
  )
  await store.addExerciseLog({
    date: store.selectedDate,
    exerciseId: cardio.exercise.id,
    exerciseName: cardio.exercise.name,
    kind: cardio.exercise.kind,
    durationMin: cardio.durationMin,
    intensity: cardio.intensity,
    primaryMuscles: [...cardio.exercise.primary],
    secondaryMuscles: [...cardio.exercise.secondary],
    kcalGross,
    kcalNet,
    note: '今日有氧推荐',
  })
  loggedIds.value = new Set([...loggedIds.value, cardio.exercise.id])
  if (!silent) {
    showToast(`已记入「${cardio.exercise.name}」`)
  }
}

async function logEntireWorkout() {
  const rec = recommendation.value
  if (rec.isRestDay || loggingAll.value) return
  loggingAll.value = true
  try {
    let count = 0
    for (const item of rec.strengthItems) {
      if (!isAlreadyLoggedToday(item.exercise.id)) {
        await logStrengthItem(item, true)
        count++
      }
    }
    if (rec.cardioItem && !isAlreadyLoggedToday(rec.cardioItem.exercise.id)) {
      await logCardioItem(true)
      count++
    }
    if (count > 0) {
      showToast(`已一键记入 ${count} 项训练`)
    } else {
      showToast('本套推荐动作今天都已记录过啦')
    }
  } finally {
    loggingAll.value = false
  }
}

// ==================== AI 推荐 ====================
async function handleAiGenerate() {
  aiError.value = ''
  if (!store.aiConfigured) {
    aiNotConfiguredHint.value = true
    showToast('请先在「我的」页配置 AI 接口与 API Key')
    return
  }
  aiNotConfiguredHint.value = false
  aiLoading.value = true
  try {
    aiResult.value = await generateAiWorkoutRecommendation(store.aiConfig, {
      date: store.selectedDate,
      goal: store.goal,
      preferences: store.preferences,
      recentLogs7d: store.recentExerciseLogs,
      exercises: store.exercises,
      weightKg: store.latestWeightKg,
      overrideEquipment: selectedEquipment.value,
      overrideSessionMin: selectedDuration.value,
      userNote: String(aiUserNote.value ?? '').trim() || undefined,
    })
    showToast('AI 训练方案已生成')
  } catch (err) {
    aiError.value = err instanceof Error ? err.message : 'AI 生成失败，请稍后重试'
    showToast(aiError.value)
  } finally {
    aiLoading.value = false
  }
}

function switchBackToRule() {
  aiResult.value = null
  aiError.value = ''
}

function resolveAiExerciseKey(ex: AiWorkoutExercise): string {
  return ex.exerciseId || `ai_${ex.name}`
}

async function logAiStrengthItem(item: AiWorkoutExercise, silent = false) {
  const matched = item.exerciseId
    ? store.exercises.find((e) => e.id === item.exerciseId)
    : store.exercises.find((e) => e.name === item.name)
  const exId = matched?.id ?? resolveAiExerciseKey(item)
  const durationMin = estimateStrengthDurationMin(item.sets)
  const met = matched?.met?.mid ?? 5
  const { kcalGross, kcalNet } = calcExerciseKcal(met, store.latestWeightKg, durationMin)
  const reps = item.repsRange?.[0] ?? 10
  const weightMatch = /(\d+(?:\.\d+)?)\s*kg/i.exec(item.weightHint)
  const weightKg = weightMatch ? Number(weightMatch[1]) : 0
  const sets = Array.from({ length: Math.max(1, item.sets) }, () => ({
    weightKg: Number.isFinite(weightKg) ? weightKg : 0,
    reps,
  }))

  await store.addExerciseLog({
    date: store.selectedDate,
    exerciseId: exId,
    exerciseName: matched?.name ?? item.name,
    kind: matched?.kind ?? 'strength',
    durationMin,
    intensity: 'mid',
    sets,
    primaryMuscles: matched?.primary
      ? [...matched.primary]
      : [...(aiResult.value?.parsed?.targetMuscles ?? [])],
    secondaryMuscles: matched?.secondary ? [...matched.secondary] : [],
    kcalGross,
    kcalNet,
    note: 'AI 训练推荐',
  })
  loggedIds.value = new Set([...loggedIds.value, exId])
  if (!silent) {
    showToast(`已记入「${item.name}」`)
  }
}

async function logAiCardio(silent = false) {
  const cardio = aiResult.value?.parsed?.cardio
  if (!cardio) return
  const matched = store.exercises.find(
    (e) => e.kind !== 'strength' && (e.name === cardio.name || e.name.includes(cardio.name))
  )
  const exId = matched?.id ?? `ai_cardio_${cardio.name}`
  const met = matched?.met?.[cardio.intensity] ?? (cardio.intensity === 'high' ? 8.5 : cardio.intensity === 'low' ? 4 : 6.5)
  const { kcalGross, kcalNet } = calcExerciseKcal(met, store.latestWeightKg, cardio.durationMin)
  await store.addExerciseLog({
    date: store.selectedDate,
    exerciseId: exId,
    exerciseName: matched?.name ?? cardio.name,
    kind: matched?.kind ?? 'cardio',
    durationMin: cardio.durationMin,
    intensity: cardio.intensity,
    primaryMuscles: matched?.primary ? [...matched.primary] : ['quads', 'calves'],
    secondaryMuscles: matched?.secondary ? [...matched.secondary] : [],
    kcalGross,
    kcalNet,
    note: 'AI 有氧推荐',
  })
  loggedIds.value = new Set([...loggedIds.value, exId])
  if (!silent) {
    showToast(`已记入「${cardio.name}」`)
  }
}

async function logEntireAiWorkout() {
  const plan = aiResult.value?.parsed
  if (!plan || plan.isRestDay || loggingAll.value) return
  loggingAll.value = true
  try {
    let count = 0
    for (const item of plan.exercises) {
      const key = resolveAiExerciseKey(item)
      if (!isAlreadyLoggedToday(key)) {
        await logAiStrengthItem(item, true)
        count++
      }
    }
    if (plan.cardio) {
      const matched = store.exercises.find(
        (e) => e.kind !== 'strength' && (e.name === plan.cardio!.name || e.name.includes(plan.cardio!.name))
      )
      const cKey = matched?.id ?? `ai_cardio_${plan.cardio.name}`
      if (!isAlreadyLoggedToday(cKey)) {
        await logAiCardio(true)
        count++
      }
    }
    showToast(count > 0 ? `已一键记入 ${count} 项 AI 推荐训练` : '本套 AI 训练今天都已记录过啦')
  } finally {
    loggingAll.value = false
  }
}
</script>

<template>
  <section class="kf-card rec-card">
    <div class="rec-card__head">
      <div>
        <div class="badge-row">
          <span v-if="aiResult" class="rec-pill is-ai">AI 推荐 · {{ aiResult.model }}</span>
          <span v-else class="rec-pill">智能训练推荐</span>
          <button
            v-if="aiResult"
            type="button"
            class="back-rule-btn"
            @click="switchBackToRule"
          >
            切回规则推荐
          </button>
        </div>
        <h3 class="rec-card__title">今日训练方案</h3>
      </div>
      <div v-if="!aiResult && !recommendation.isRestDay" class="rec-meta-nums">
        <span>约 {{ recommendation.totalEstimatedMin }} 分钟</span>
        <span class="is-accent">+{{ recommendation.totalEstimatedNetKcal }} kcal</span>
      </div>
    </div>

    <!-- 可用器械多选与时长切换（自动持久化到训练偏好） -->
    <div class="filter-bar">
      <div class="filter-row is-top">
        <span class="filter-label">器械</span>
        <div class="pill-group">
          <button
            v-for="eq in EQUIPMENT_OPTIONS"
            :key="eq.id"
            type="button"
            class="opt-pill"
            :class="{ 'is-active': selectedEquipment.includes(eq.id) }"
            :title="eq.description"
            @click="toggleEquipment(eq.id)"
          >
            {{ eq.name }}
          </button>
        </div>
      </div>

      <div class="filter-row">
        <span class="filter-label">时长</span>
        <div class="pill-group">
          <button
            v-for="min in DURATION_OPTIONS"
            :key="min"
            type="button"
            class="opt-pill"
            :class="{ 'is-active': selectedDuration === min }"
            @click="selectDuration(min)"
          >
            {{ min }}分
          </button>
        </div>
      </div>

      <!-- AI 补充诉求与触发栏 -->
      <div class="ai-bar">
        <input
          v-model="aiUserNote"
          type="text"
          class="ai-note-input"
          placeholder="补充诉求（选填，如：今天有点累想练 40 分钟轻松背臂）"
        />
        <van-button
          size="small"
          type="primary"
          plain
          round
          :loading="aiLoading"
          class="ai-gen-btn"
          @click="handleAiGenerate"
        >
          AI 重新生成
        </van-button>
      </div>
    </div>

    <!-- 未配置 AI 引导条 -->
    <div v-if="aiNotConfiguredHint" class="ai-guide-banner">
      <span>尚未配置 AI 大模型接口，填写 DeepSeek / 通义千问 / OpenAI 等任意兼容 Key 即可使用。</span>
      <van-button size="mini" type="primary" round @click="router.push('/me')">
        去配置
      </van-button>
    </div>

    <!-- AI 报错提示 -->
    <div v-if="aiError" class="ai-error-banner">{{ aiError }}</div>

    <!-- ==================== AI 推荐结果视图 ==================== -->
    <template v-if="aiResult">
      <template v-if="aiResult.parsed">
        <div class="summary-reasons is-ai">
          <span>{{ aiResult.parsed.summary }}</span>
        </div>

        <div v-if="aiResult.parsed.isRestDay" class="rest-box">
          <div class="rest-box__badge">AI 建议今日休息恢复</div>
          <p class="rest-box__reason">{{ aiResult.parsed.restReason || aiResult.parsed.summary }}</p>
        </div>

        <template v-else>
          <div v-if="aiResult.parsed.targetMuscles.length > 0" class="target-muscles">
            <span class="target-muscles__label">目标肌群：</span>
            <span v-for="m in aiResult.parsed.targetMuscles" :key="m" class="muscle-chip is-ai">
              {{ getMuscleName(m) }}
            </span>
          </div>

          <div v-if="aiResult.parsed.exercises.length > 0" class="rec-list">
            <div
              v-for="(item, idx) in aiResult.parsed.exercises"
              :key="`${item.name}-${idx}`"
              class="rec-item"
            >
              <div class="rec-item__main">
                <div class="ex-title">
                  <span>{{ item.name }}</span>
                  <span class="set-tag">{{ item.sets }}组 × {{ item.repsRange[0] }}-{{ item.repsRange[1] }}次</span>
                </div>
                <div class="ex-hint">
                  <span class="weight-hint">{{ item.weightHint }}</span>
                </div>
                <div class="ex-reason">{{ item.reason }}</div>
              </div>

              <div class="item-actions">
                <button
                  type="button"
                  class="tut-mini-btn"
                  @click="openAiExerciseTutorial(item)"
                >
                  教程
                </button>
                <van-button
                  size="mini"
                  :type="isAlreadyLoggedToday(resolveAiExerciseKey(item)) ? 'success' : 'primary'"
                  plain
                  round
                  :disabled="isAlreadyLoggedToday(resolveAiExerciseKey(item))"
                  @click="logAiStrengthItem(item)"
                >
                  {{ isAlreadyLoggedToday(resolveAiExerciseKey(item)) ? '已记 ✓' : '记入今日' }}
                </van-button>
              </div>
            </div>
          </div>

          <div v-if="aiResult.parsed.cardio" class="cardio-row">
            <div class="cardio-row__main">
              <div class="ex-title">
                <span>{{ aiResult.parsed.cardio.name }}</span>
                <span class="sub-tag">AI 有氧</span>
              </div>
              <div class="ex-sub">
                {{ aiResult.parsed.cardio.durationMin }} 分钟 ·
                {{ INTENSITY_LABELS[aiResult.parsed.cardio.intensity] }}
              </div>
              <div class="ex-reason">{{ aiResult.parsed.cardio.reason }}</div>
            </div>
            <div class="item-actions">
              <button
                type="button"
                class="tut-mini-btn"
                @click="openAiExerciseTutorial({ name: aiResult.parsed.cardio.name })"
              >
                教程
              </button>
              <van-button size="mini" type="primary" plain round @click="logAiCardio()">
                记入今日
              </van-button>
            </div>
          </div>

          <div
            v-if="aiResult.parsed.exercises.length > 0 || aiResult.parsed.cardio"
            class="rec-footer"
          >
            <van-button
              type="primary"
              block
              round
              size="small"
              :loading="loggingAll"
              @click="logEntireAiWorkout"
            >
              一键记录整套 AI 训练
            </van-button>
          </div>
        </template>
      </template>

      <!-- AI 非 JSON 降级原文展示 -->
      <div v-else class="raw-fallback">
        <div class="raw-fallback__title">AI 返回了文本建议（未解析为结构化列表，可直接参考）：</div>
        <pre class="raw-fallback__text">{{ aiResult.rawText }}</pre>
      </div>
    </template>

    <!-- ==================== 规则推荐结果视图 ==================== -->
    <template v-else>
      <div v-if="recommendation.isRestDay" class="rest-box">
        <div class="rest-box__badge">今日建议主动恢复 / 休息日</div>
        <p class="rest-box__reason">
          {{ recommendation.restReason || '本周训练容量已达标或已连续训练多日，给肌群留出超量恢复时间。' }}
        </p>
        <ul v-if="recommendation.summaryReasons.length > 0" class="reason-list">
          <li v-for="(r, idx) in recommendation.summaryReasons" :key="idx">{{ r }}</li>
        </ul>
        <div v-if="recommendation.cardioItem" class="cardio-row">
          <div class="cardio-row__main">
            <div class="ex-title">
              {{ recommendation.cardioItem.exercise.name }}
              <span class="sub-tag">轻度活动</span>
            </div>
            <div class="ex-sub">
              {{ recommendation.cardioItem.durationMin }} 分钟 ·
              {{ INTENSITY_LABELS[recommendation.cardioItem.intensity] }} · 预计净消耗 +{{
                recommendation.cardioItem.estimatedNetKcal
              }} kcal
            </div>
            <div class="ex-reason">{{ recommendation.cardioItem.reason }}</div>
          </div>
          <div class="item-actions">
            <button
              type="button"
              class="tut-mini-btn"
              @click="openExerciseTutorial(recommendation.cardioItem.exercise)"
            >
              教程
            </button>
            <van-button
              size="mini"
              type="primary"
              plain
              round
              :disabled="isAlreadyLoggedToday(recommendation.cardioItem.exercise.id)"
              @click="logCardioItem()"
            >
              {{ isAlreadyLoggedToday(recommendation.cardioItem.exercise.id) ? '已记' : '记入今日' }}
            </van-button>
          </div>
        </div>
      </div>

      <template v-else>
        <div v-if="recommendation.targetMuscles.length > 0" class="target-muscles">
          <span class="target-muscles__label">目标肌群：</span>
          <span v-for="m in recommendation.targetMuscles" :key="m" class="muscle-chip">
            {{ getMuscleName(m) }}
          </span>
        </div>

        <div v-if="recommendation.summaryReasons.length > 0" class="summary-reasons">
          <span
            v-for="(r, idx) in recommendation.summaryReasons"
            :key="idx"
            class="summary-reason-line"
          >
            · {{ r }}
          </span>
        </div>

        <div v-if="recommendation.strengthItems.length > 0" class="rec-list">
          <div
            v-for="item in recommendation.strengthItems"
            :key="item.exercise.id"
            class="rec-item"
          >
            <div class="rec-item__main">
              <div class="ex-title">
                <span>{{ item.exercise.name }}</span>
                <span class="set-tag">{{ item.sets }}组 × {{ item.repsRange[0] }}-{{ item.repsRange[1] }}次</span>
              </div>
              <div class="ex-hint">
                <span class="weight-hint">{{ item.weightHint }}</span>
                <span class="kcal-hint">约 {{ item.estimatedMin }}分 · +{{ item.estimatedNetKcal }} kcal</span>
              </div>
              <div class="ex-reason">{{ item.reason }}</div>
            </div>

            <div class="item-actions">
              <button
                type="button"
                class="tut-mini-btn"
                @click="openExerciseTutorial(item.exercise)"
              >
                教程
              </button>
              <van-button
                size="mini"
                :type="isAlreadyLoggedToday(item.exercise.id) ? 'success' : 'primary'"
                plain
                round
                :disabled="isAlreadyLoggedToday(item.exercise.id)"
                @click="logStrengthItem(item)"
              >
                {{ isAlreadyLoggedToday(item.exercise.id) ? '已记 ✓' : '记入今日' }}
              </van-button>
            </div>
          </div>
        </div>

        <div v-if="recommendation.cardioItem" class="cardio-row">
          <div class="cardio-row__main">
            <div class="ex-title">
              <span>{{ recommendation.cardioItem.exercise.name }}</span>
              <span class="sub-tag">燃脂有氧</span>
            </div>
            <div class="ex-sub">
              {{ recommendation.cardioItem.durationMin }} 分钟 ·
              {{ INTENSITY_LABELS[recommendation.cardioItem.intensity] }} · +{{
                recommendation.cardioItem.estimatedNetKcal
              }} kcal
            </div>
            <div class="ex-reason">{{ recommendation.cardioItem.reason }}</div>
          </div>
          <div class="item-actions">
            <button
              type="button"
              class="tut-mini-btn"
              @click="openExerciseTutorial(recommendation.cardioItem.exercise)"
            >
              教程
            </button>
            <van-button
              size="mini"
              :type="isAlreadyLoggedToday(recommendation.cardioItem.exercise.id) ? 'success' : 'primary'"
              plain
              round
              :disabled="isAlreadyLoggedToday(recommendation.cardioItem.exercise.id)"
              @click="logCardioItem()"
            >
              {{ isAlreadyLoggedToday(recommendation.cardioItem.exercise.id) ? '已记 ✓' : '记入今日' }}
            </van-button>
          </div>
        </div>

        <van-empty
          v-if="recommendation.strengthItems.length === 0 && !recommendation.cardioItem"
          image="search"
          description="当前器械与时长下暂无匹配动作，可尝试切换训练场地"
        />

        <div
          v-if="recommendation.strengthItems.length > 0 || recommendation.cardioItem"
          class="rec-footer"
        >
          <van-button
            type="primary"
            block
            round
            size="small"
            :loading="loggingAll"
            @click="logEntireWorkout"
          >
            一键记录整套训练（约 +{{ recommendation.totalEstimatedNetKcal }} kcal）
          </van-button>
        </div>
      </template>
    </template>

    <ExerciseTutorialSheet
      v-model:show="showTutorial"
      :exercise="tutorialExercise"
      :fallback-name="tutorialFallbackName"
    />
  </section>
</template>

<style scoped>
.rec-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rec-card__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.badge-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}

.rec-pill {
  display: inline-block;
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #047857;
}

.rec-pill.is-ai {
  background: #ede9fe;
  color: #6d28d9;
}

.back-rule-btn {
  border: none;
  background: #f1f5f9;
  color: #475569;
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  cursor: pointer;
}

.rec-card__title {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  color: #0f172a;
}

.rec-meta-nums {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  font-size: 12px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.rec-meta-nums .is-accent {
  font-weight: 700;
  color: #10b981;
}

.filter-bar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
  background: #f8fafc;
  border-radius: 12px;
}

.filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.filter-row.is-top {
  align-items: flex-start;
}

.filter-row.is-top .filter-label {
  padding-top: 4px;
}

.filter-label {
  flex-shrink: 0;
  width: 38px;
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
}

.pill-group {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  flex: 1;
}

.opt-pill {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #475569;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.opt-pill.is-active {
  border-color: #10b981;
  background: #10b981;
  color: #ffffff;
  font-weight: 600;
}

.ai-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px dashed #e2e8f0;
}

.ai-note-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 9px;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  background: #ffffff;
  font-size: 11px;
  color: #0f172a;
  outline: none;
}

.ai-note-input:focus {
  border-color: #6d28d9;
}

.ai-gen-btn {
  flex-shrink: 0;
}

.ai-guide-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #f5f3ff;
  border: 1px solid #ddd6fe;
  font-size: 11px;
  line-height: 1.45;
  color: #5b21b6;
}

.ai-error-banner {
  padding: 8px 10px;
  border-radius: 10px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  font-size: 11px;
  line-height: 1.45;
  color: #dc2626;
}

.raw-fallback {
  padding: 10px 12px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
}

.raw-fallback__title {
  font-size: 12px;
  font-weight: 700;
  color: #334155;
  margin-bottom: 6px;
}

.raw-fallback__text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.55;
  color: #0f172a;
  font-family: inherit;
}

.rest-box {
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rest-box__badge {
  font-size: 13px;
  font-weight: 700;
  color: #15803d;
}

.rest-box__reason {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: #334155;
}

.reason-list {
  margin: 0;
  padding-left: 16px;
  font-size: 12px;
  color: #475569;
  line-height: 1.55;
}

.target-muscles {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.target-muscles__label {
  font-size: 12px;
  color: #64748b;
}

.muscle-chip {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: #d1fae5;
  color: #065f46;
}

.muscle-chip.is-ai {
  background: #ede9fe;
  color: #5b21b6;
}

.summary-reasons {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  background: #f8fafc;
  border-left: 3px solid #10b981;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.5;
  color: #475569;
}

.summary-reasons.is-ai {
  border-left-color: #7c3aed;
  background: #faf5ff;
}

.rec-list {
  display: flex;
  flex-direction: column;
}

.rec-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid #f1f5f9;
}

.rec-item:first-child {
  border-top: none;
  padding-top: 2px;
}

.rec-item__main {
  min-width: 0;
  flex: 1;
}

.ex-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
}

.set-tag {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 6px;
  background: #eff6ff;
  color: #1d4ed8;
  font-variant-numeric: tabular-nums;
}

.sub-tag {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: #ffedd5;
  color: #c2410c;
}

.ex-hint {
  margin-top: 3px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.weight-hint {
  color: #059669;
  font-weight: 600;
}

.kcal-hint {
  color: #64748b;
}

.ex-sub {
  margin-top: 3px;
  font-size: 11px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.ex-reason {
  margin-top: 3px;
  font-size: 11px;
  color: #64748b;
  line-height: 1.4;
}

.cardio-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-radius: 12px;
}

.cardio-row__main {
  min-width: 0;
  flex: 1;
}

.rec-footer {
  padding-top: 4px;
}

.item-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.tut-mini-btn {
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #334155;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.tut-mini-btn:active {
  background: #f1f5f9;
}
</style>
