<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import { recommendDiet } from '@/core/recommend/diet'
import { generateAiDietRecommendation } from '@/ai/openai'
import { MEAL_LABELS, MEAL_OPTIONS } from '@/core/muscles'
import type {
  AiDietMeal,
  AiDietResponse,
  DietMealPlan,
  DietScene,
  MealType,
} from '@/types/models'

const store = useAppStore()
const router = useRouter()

const mealScenes = reactive<Record<MealType, DietScene>>({
  breakfast: 'cook',
  lunch: 'takeout',
  dinner: 'cook',
  snack: 'takeout',
})

const planCursor = reactive<Record<MealType, number>>({
  breakfast: 0,
  lunch: 0,
  dinner: 0,
  snack: 0,
})

const seed = ref(0)
const loggingMeal = ref<MealType | null>(null)

// AI 状态
const aiUserNote = ref('')
const aiLoading = ref(false)
const aiError = ref('')
const aiNotConfiguredHint = ref(false)
const aiResult = ref<AiDietResponse | null>(null)

const eatenMeals = computed<MealType[]>(() =>
  MEAL_OPTIONS.filter((m) => (store.todayFoodByMeal[m.id]?.length ?? 0) > 0).map((m) => m.id)
)

const dietRec = computed(() =>
  recommendDiet({
    date: store.selectedDate,
    budget: store.dailyBudget,
    preferences: store.preferences,
    foods: store.foods,
    eatenMeals: eatenMeals.value,
    mealScenes: { ...mealScenes },
    seed: seed.value,
  })
)

function setMealScene(meal: MealType, scene: DietScene) {
  mealScenes[meal] = scene
  planCursor[meal] = 0
}

function nextPlan(meal: MealType) {
  const plans = dietRec.value.meals[meal] ?? []
  if (plans.length <= 1) {
    seed.value++
    return
  }
  const next = planCursor[meal] + 1
  if (next >= plans.length) {
    planCursor[meal] = 0
    seed.value++
  } else {
    planCursor[meal] = next
  }
}

function getCurrentPlan(meal: MealType): DietMealPlan | null {
  const plans = dietRec.value.meals[meal] ?? []
  if (plans.length === 0) return null
  return plans[planCursor[meal] % plans.length] ?? plans[0] ?? null
}

async function logMealPlan(meal: MealType, plan: DietMealPlan) {
  if (loggingMeal.value) return
  loggingMeal.value = meal
  try {
    for (const item of plan.items) {
      await store.addFoodLog({
        date: store.selectedDate,
        meal,
        foodId: item.food.id,
        foodName: item.food.name,
        qty: item.qty,
        unit: item.unit,
        grams: item.grams,
        kcal: item.kcal,
        protein: item.protein,
        carb: item.carb,
        fat: item.fat,
      })
    }
    showToast(`已将「${plan.title}」记入${MEAL_LABELS[meal]}`)
  } finally {
    loggingMeal.value = null
  }
}

// ==================== AI 食谱生成 ====================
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
    aiResult.value = await generateAiDietRecommendation(store.aiConfig, {
      date: store.selectedDate,
      goal: store.goal,
      budget: store.dailyBudget,
      preferences: store.preferences,
      eatenMeals: eatenMeals.value,
      mealScenes: { ...mealScenes },
      userNote: String(aiUserNote.value ?? '').trim() || undefined,
    })
    showToast('AI 食谱方案已生成')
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

async function logAiMeal(plan: AiDietMeal) {
  if (loggingMeal.value) return
  loggingMeal.value = plan.meal
  try {
    for (const item of plan.items) {
      const matched = store.foods.find((f) => f.name === item.name)
      await store.addFoodLog({
        date: store.selectedDate,
        meal: plan.meal,
        foodId: matched?.id ?? `ai_${item.name}`,
        foodName: item.name,
        qty: item.qty,
        unit: item.unit,
        grams: item.grams,
        kcal: item.kcal,
        protein: item.protein,
        carb: item.carb,
        fat: item.fat,
      })
    }
    showToast(`已将 AI 推荐「${plan.title}」记入${MEAL_LABELS[plan.meal]}`)
  } finally {
    loggingMeal.value = null
  }
}
</script>

<template>
  <section class="kf-card diet-rec">
    <div class="diet-rec__head">
      <div>
        <div class="badge-row">
          <span v-if="aiResult" class="rec-pill is-ai">AI 推荐 · {{ aiResult.model }}</span>
          <span v-else class="rec-pill">智能食谱推荐</span>
          <button
            v-if="aiResult"
            type="button"
            class="back-rule-btn"
            @click="switchBackToRule"
          >
            切回规则推荐
          </button>
        </div>
        <h3 class="diet-rec__title">剩余餐次搭配建议</h3>
      </div>
      <div class="diet-rec__rem">
        <span>余 {{ Math.max(0, Math.round(dietRec.remainingKcal)) }} kcal</span>
        <span>蛋白差 {{ Math.max(0, Math.round(dietRec.remainingProteinG)) }}g</span>
      </div>
    </div>

    <!-- AI 补充诉求与触发栏 -->
    <div class="ai-bar">
      <input
        v-model="aiUserNote"
        type="text"
        class="ai-note-input"
        placeholder="补充诉求（选填，如：中午想吃点都德或麦当劳）"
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

    <!-- 未配置 AI 引导条 -->
    <div v-if="aiNotConfiguredHint" class="ai-guide-banner">
      <span>尚未配置 AI 大模型接口，前往「我的」填入任意 OpenAI 兼容 Key 即可使用。</span>
      <van-button size="mini" type="primary" round @click="router.push('/me')">
        去配置
      </van-button>
    </div>

    <!-- AI 错误提示 -->
    <div v-if="aiError" class="ai-error-banner">{{ aiError }}</div>

    <!-- ==================== AI 食谱视图 ==================== -->
    <template v-if="aiResult">
      <template v-if="aiResult.parsed">
        <div class="ai-summary">{{ aiResult.parsed.summary }}</div>

        <div class="meal-blocks">
          <article
            v-for="(plan, pIdx) in aiResult.parsed.meals"
            :key="`${plan.meal}-${pIdx}`"
            class="meal-plan-card is-ai"
          >
            <div class="meal-plan-card__top">
              <div class="meal-left-tags">
                <span class="meal-name">{{ MEAL_LABELS[plan.meal] }}</span>
                <span class="scene-tag">{{ plan.scene === 'takeout' ? '外卖堂食' : '自己做' }}</span>
              </div>
              <span class="plan-kcal">{{ Math.round(plan.totalKcal) }} kcal</span>
            </div>

            <div class="plan-title-row">
              <strong class="plan-title">{{ plan.title }}</strong>
            </div>

            <p class="plan-reason">{{ plan.reason }}</p>

            <div class="plan-items">
              <div
                v-for="(item, idx) in plan.items"
                :key="`${item.name}-${idx}`"
                class="plan-item-row"
              >
                <div class="plan-item-row__left">
                  <span class="item-name">{{ item.name }}</span>
                  <span class="item-qty">{{ item.qty }}{{ item.unit }}（{{ item.grams }}g）</span>
                </div>
                <span class="item-kcal">{{ Math.round(item.kcal) }} kcal</span>
              </div>
            </div>

            <div class="plan-footer">
              <div class="plan-macros">
                <span>蛋 {{ plan.totalProtein }}g</span>
                <span>碳 {{ plan.totalCarb }}g</span>
                <span>脂 {{ plan.totalFat }}g</span>
              </div>
              <van-button
                size="mini"
                type="primary"
                round
                :loading="loggingMeal === plan.meal"
                @click="logAiMeal(plan)"
              >
                一键记入本餐
              </van-button>
            </div>
          </article>
        </div>
      </template>

      <!-- AI 非 JSON 降级原文展示 -->
      <div v-else class="raw-fallback">
        <div class="raw-fallback__title">AI 返回了文本建议（未解析为结构化餐单，可直接参考）：</div>
        <pre class="raw-fallback__text">{{ aiResult.rawText }}</pre>
      </div>
    </template>

    <!-- ==================== 规则推荐视图 ==================== -->
    <template v-else>
      <div v-if="dietRec.remainingMeals.length === 0" class="done-box">
        今日早/午/晚/加餐均已记录！剩余热量 {{ Math.round(dietRec.remainingKcal) }} kcal，可在「记录」页随时微调。
      </div>

      <div v-else class="meal-blocks">
        <article v-for="meal in dietRec.remainingMeals" :key="meal" class="meal-plan-card">
          <div class="meal-plan-card__top">
            <span class="meal-name">{{ MEAL_LABELS[meal] }}</span>

            <div class="meal-controls">
              <div class="scene-switch">
                <button
                  type="button"
                  class="scene-btn"
                  :class="{ 'is-active': mealScenes[meal] === 'cook' }"
                  @click="setMealScene(meal, 'cook')"
                >
                  自己做
                </button>
                <button
                  type="button"
                  class="scene-btn"
                  :class="{ 'is-active': mealScenes[meal] === 'takeout' }"
                  @click="setMealScene(meal, 'takeout')"
                >
                  外卖堂食
                </button>
              </div>
              <button type="button" class="shuffle-btn" @click="nextPlan(meal)">
                换一批
              </button>
            </div>
          </div>

          <template v-if="getCurrentPlan(meal)">
            <div class="plan-title-row">
              <strong class="plan-title">{{ getCurrentPlan(meal)!.title }}</strong>
              <span class="plan-kcal">{{ Math.round(getCurrentPlan(meal)!.totalKcal) }} kcal</span>
            </div>

            <p class="plan-reason">{{ getCurrentPlan(meal)!.reason }}</p>

            <div class="plan-items">
              <div
                v-for="(item, idx) in getCurrentPlan(meal)!.items"
                :key="`${item.food.id}-${idx}`"
                class="plan-item-row"
              >
                <div class="plan-item-row__left">
                  <span class="item-name">{{ item.food.name }}</span>
                  <span class="item-qty">{{ item.qty }}{{ item.unit }}（{{ item.grams }}g）</span>
                </div>
                <span class="item-kcal">{{ Math.round(item.kcal) }} kcal</span>
              </div>
            </div>

            <div class="plan-footer">
              <div class="plan-macros">
                <span>蛋 {{ getCurrentPlan(meal)!.totalProtein }}g</span>
                <span>碳 {{ getCurrentPlan(meal)!.totalCarb }}g</span>
                <span>脂 {{ getCurrentPlan(meal)!.totalFat }}g</span>
              </div>
              <van-button
                size="mini"
                type="primary"
                round
                :loading="loggingMeal === meal"
                @click="logMealPlan(meal, getCurrentPlan(meal)!)"
              >
                一键记入本餐
              </van-button>
            </div>
          </template>

          <div v-else class="plan-empty">
            当前食物库暂无匹配方案，可切换「自己做 / 外卖堂食」或在「我的」页导入完整食物库
          </div>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.diet-rec {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.diet-rec__head {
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
  background: #fff7ed;
  color: #c2410c;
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

.diet-rec__title {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  color: #0f172a;
}

.diet-rec__rem {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.ai-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  background: #f8fafc;
  border-radius: 12px;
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

.ai-summary {
  padding: 8px 10px;
  border-left: 3px solid #7c3aed;
  background: #faf5ff;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.5;
  color: #475569;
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

.done-box {
  padding: 12px;
  border-radius: 12px;
  background: #ecfdf5;
  color: #065f46;
  font-size: 12px;
  line-height: 1.5;
}

.meal-blocks {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.meal-plan-card {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.meal-plan-card.is-ai {
  border-color: #ddd6fe;
  background: #faf5ff;
}

.meal-plan-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.meal-left-tags {
  display: flex;
  align-items: center;
  gap: 6px;
}

.scene-tag {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: #ede9fe;
  color: #6d28d9;
}

.meal-name {
  font-size: 14px;
  font-weight: 800;
  color: #0f172a;
}

.meal-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.scene-switch {
  display: inline-flex;
  background: #e2e8f0;
  padding: 2px;
  border-radius: 999px;
}

.scene-btn {
  border: none;
  background: transparent;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  color: #475569;
  cursor: pointer;
}

.scene-btn.is-active {
  background: #ffffff;
  color: #059669;
  font-weight: 700;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.shuffle-btn {
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #334155;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  cursor: pointer;
}

.plan-title-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}

.plan-title {
  font-size: 13px;
  color: #0f172a;
}

.plan-kcal {
  flex-shrink: 0;
  font-size: 14px;
  font-weight: 800;
  color: #f97316;
  font-variant-numeric: tabular-nums;
}

.plan-reason {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: #475569;
}

.plan-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 9px;
  background: #ffffff;
  border-radius: 8px;
}

.plan-item-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.plan-item-row__left {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.item-name {
  color: #0f172a;
  font-weight: 600;
}

.item-qty {
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.item-kcal {
  flex-shrink: 0;
  font-size: 11px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.plan-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}

.plan-macros {
  display: flex;
  gap: 8px;
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.plan-empty {
  font-size: 12px;
  color: #94a3b8;
  padding: 6px 0;
}
</style>
