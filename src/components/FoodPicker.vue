<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Food, FoodSource, FoodUnit, MealType } from '@/types/models'
import { searchFoods } from '@/core/foodSearch'
import { calcFoodNutrition, toGrams } from '@/core/units'
import { FOOD_SOURCE_LABELS, MEAL_LABELS, MEAL_OPTIONS } from '@/core/muscles'

export interface FoodPickResult {
  meal: MealType
  foodId: string
  foodName: string
  qty: number
  unit: string
  grams: number
  kcal: number
  protein: number
  carb: number
  fat: number
}

const props = defineProps<{
  show: boolean
  meal: MealType
  foods: Food[]
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'confirm', payload: FoodPickResult): void
}>()

const SOURCE_FILTERS: ReadonlyArray<{ id: 'all' | FoodSource; label: string }> = [
  { id: 'all', label: '全部来源' },
  { id: 'official', label: '官方' },
  { id: 'cfct', label: '成分表' },
  { id: 'estimate', label: '估算' },
  { id: 'custom', label: '自定义' },
]

const query = ref('')
const selectedCategory = ref('全部')
const selectedSource = ref<'all' | FoodSource>('all')
const activeFood = ref<Food | null>(null)
const selectedMeal = ref<MealType>(props.meal)
const selectedUnit = ref('克')
const qty = ref<number | string>(100)

const numericQty = computed(() => {
  const n = Number(qty.value)
  return Number.isFinite(n) ? n : 0
})

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      activeFood.value = null
      selectedMeal.value = props.meal
      query.value = ''
      selectedCategory.value = '全部'
      selectedSource.value = 'all'
    }
  }
)

watch(
  () => props.meal,
  (meal) => {
    selectedMeal.value = meal
  }
)

const categories = computed(() => {
  const counts = new Map<string, number>()
  for (const f of props.foods) {
    if (f.deleted) continue
    const cat = f.category?.trim()
    if (!cat) continue
    counts.set(cat, (counts.get(cat) ?? 0) + 1)
  }
  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat)
  return ['全部', ...sorted]
})

const filteredFoods = computed(() => {
  const baseList =
    selectedSource.value === 'all'
      ? props.foods
      : props.foods.filter((f) => f.source === selectedSource.value)
  return searchFoods(baseList, query.value, {
    category: selectedCategory.value,
    limit: 80,
  })
})

const unitOptions = computed<FoodUnit[]>(() => {
  if (!activeFood.value) return []
  const list = [...(activeFood.value.units ?? [])]
  const hasGram = list.some((u) => ['g', '克'].includes(u.name.trim().toLowerCase()))
  if (!hasGram) {
    list.push({ name: '克', grams: 1 })
  }
  return list
})

const isGramUnit = computed(() =>
  ['g', '克', 'ml', '毫升'].includes(selectedUnit.value.trim().toLowerCase())
)

const quickAmounts = computed(() => (isGramUnit.value ? [50, 100, 150, 200, 250] : [0.5, 1, 1.5, 2, 3]))

const computedGrams = computed(() => {
  if (!activeFood.value) return 0
  return toGrams(numericQty.value, selectedUnit.value, activeFood.value.units ?? [])
})

const computedNutrition = computed(() => {
  if (!activeFood.value) {
    return { kcal: 0, protein: 0, carb: 0, fat: 0 }
  }
  return calcFoodNutrition(activeFood.value.per100g, computedGrams.value)
})

function selectFood(food: Food) {
  activeFood.value = food
  const preferred = (food.units ?? []).find(
    (u) => !['g', '克'].includes(u.name.trim().toLowerCase()) && u.grams > 0
  )
  if (preferred) {
    selectedUnit.value = preferred.name
    qty.value = 1
  } else {
    selectedUnit.value = '克'
    qty.value = 100
  }
}

function chooseUnit(unitName: string) {
  const prevIsGram = isGramUnit.value
  selectedUnit.value = unitName
  const nextIsGram = ['g', '克', 'ml', '毫升'].includes(unitName.trim().toLowerCase())
  if (prevIsGram !== nextIsGram) {
    qty.value = nextIsGram ? 100 : 1
  }
}

function sourceBadgeClass(source: FoodSource): string {
  switch (source) {
    case 'cfct':
      return 'is-cfct'
    case 'official':
      return 'is-official'
    case 'custom':
      return 'is-custom'
    default:
      return 'is-estimate'
  }
}

function close() {
  emit('update:show', false)
}

function confirmPick() {
  if (!activeFood.value || computedGrams.value <= 0) return
  emit('confirm', {
    meal: selectedMeal.value,
    foodId: activeFood.value.id,
    foodName: activeFood.value.name,
    qty: numericQty.value,
    unit: selectedUnit.value,
    grams: computedGrams.value,
    kcal: computedNutrition.value.kcal,
    protein: computedNutrition.value.protein,
    carb: computedNutrition.value.carb,
    fat: computedNutrition.value.fat,
  })
  close()
}
</script>

<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    :style="{ height: '86vh', maxWidth: '480px', left: '50%', transform: 'translateX(-50%)' }"
    @update:show="emit('update:show', $event)"
  >
    <div class="food-picker">
      <!-- 顶部栏 -->
      <div class="food-picker__header">
        <button
          v-if="activeFood"
          type="button"
          class="header-action"
          @click="activeFood = null"
        >
          ← 返回
        </button>
        <div v-else class="header-spacer"></div>

        <div class="food-picker__title">
          {{ activeFood ? activeFood.name : `添加${MEAL_LABELS[selectedMeal]}` }}
        </div>

        <button type="button" class="header-action" @click="close">关闭</button>
      </div>

      <!-- 一级：搜索与食物列表 -->
      <template v-if="!activeFood">
        <div class="food-picker__search">
          <van-search
            v-model="query"
            shape="round"
            placeholder="搜食物、品牌（如 麦当劳/霸王茶姬）或拼音首字母"
            clearable
          />
          <div class="source-scroll">
            <button
              v-for="sf in SOURCE_FILTERS"
              :key="sf.id"
              type="button"
              class="source-pill"
              :class="{ 'is-active': selectedSource === sf.id }"
              @click="selectedSource = sf.id"
            >
              {{ sf.label }}
            </button>
          </div>
          <div class="cat-scroll">
            <button
              v-for="cat in categories"
              :key="cat"
              type="button"
              class="cat-pill"
              :class="{ 'is-active': selectedCategory === cat }"
              @click="selectedCategory = cat"
            >
              {{ cat }}
            </button>
          </div>
        </div>

        <div class="food-picker__list">
          <div
            v-for="food in filteredFoods"
            :key="food.id"
            class="food-item"
            @click="selectFood(food)"
          >
            <div class="food-item__main">
              <div class="food-item__name-row">
                <span class="food-item__name">{{ food.name }}</span>
                <span v-if="food.brand" class="food-item__brand">{{ food.brand }}</span>
                <span class="source-badge" :class="sourceBadgeClass(food.source)">
                  {{ FOOD_SOURCE_LABELS[food.source] }}
                </span>
              </div>
              <div class="food-item__macros">
                蛋白 {{ food.per100g.protein }}g · 碳水 {{ food.per100g.carb }}g · 脂肪
                {{ food.per100g.fat }}g
              </div>
            </div>
            <div class="food-item__kcal">
              <strong>{{ Math.round(food.per100g.kcal) }}</strong>
              <span>kcal/100g</span>
            </div>
          </div>

          <van-empty
            v-if="filteredFoods.length === 0"
            image="search"
            description="未找到匹配食物，可换关键词或在「我的」页新建自定义食物"
          />
        </div>
      </template>

      <!-- 二级：份量选择面板 -->
      <div v-else class="portion-panel">
        <div class="portion-meta">
          <span class="source-badge" :class="sourceBadgeClass(activeFood.source)">
            {{ FOOD_SOURCE_LABELS[activeFood.source] }}
          </span>
          <span class="portion-meta__base">
            每 100g：{{ Math.round(activeFood.per100g.kcal) }} kcal（蛋
            {{ activeFood.per100g.protein }} / 碳 {{ activeFood.per100g.carb }} / 脂
            {{ activeFood.per100g.fat }}）
          </span>
        </div>

        <!-- 餐次选择 -->
        <div class="portion-section">
          <div class="portion-label">所属餐次</div>
          <div class="unit-grid">
            <button
              v-for="m in MEAL_OPTIONS"
              :key="m.id"
              type="button"
              class="unit-btn"
              :class="{ 'is-active': selectedMeal === m.id }"
              @click="selectedMeal = m.id"
            >
              <span class="unit-btn__name">{{ m.name }}</span>
            </button>
          </div>
        </div>

        <!-- 常用单位 -->
        <div class="portion-section">
          <div class="portion-label">选择单位</div>
          <div class="unit-grid">
            <button
              v-for="u in unitOptions"
              :key="u.name"
              type="button"
              class="unit-btn"
              :class="{ 'is-active': selectedUnit === u.name }"
              @click="chooseUnit(u.name)"
            >
              <span class="unit-btn__name">{{ u.name }}</span>
              <span v-if="u.grams !== 1 || u.name !== '克'" class="unit-btn__grams">
                {{ u.grams }}g
              </span>
            </button>
          </div>
        </div>

        <!-- 数量调整 -->
        <div class="portion-section">
          <div class="portion-label-row">
            <span class="portion-label">食用数量（{{ selectedUnit }}）</span>
            <span class="portion-grams">折合 {{ computedGrams }} g</span>
          </div>

          <div class="qty-control">
            <van-stepper
              v-model="qty"
              :min="isGramUnit ? 1 : 0.1"
              :max="isGramUnit ? 3000 : 50"
              :step="isGramUnit ? 10 : 0.5"
              :decimal-length="isGramUnit ? 0 : 1"
              input-width="88px"
              button-size="36px"
            />
          </div>

          <div class="quick-qty-row">
            <button
              v-for="preset in quickAmounts"
              :key="preset"
              type="button"
              class="quick-qty-btn"
              :class="{ 'is-active': numericQty === preset }"
              @click="qty = preset"
            >
              {{ preset }}{{ selectedUnit }}
            </button>
          </div>
        </div>

        <!-- 实时营养预览 -->
        <div class="nutrition-preview">
          <div class="nutrition-preview__kcal">
            <span class="label">本次摄入热量</span>
            <span class="value">{{ computedNutrition.kcal }} <small>kcal</small></span>
          </div>
          <div class="nutrition-preview__macros">
            <div class="macro-box">
              <span class="macro-box__dot is-protein"></span>
              <span class="macro-box__label">蛋白质</span>
              <strong class="macro-box__val">{{ computedNutrition.protein }}g</strong>
            </div>
            <div class="macro-box">
              <span class="macro-box__dot is-carb"></span>
              <span class="macro-box__label">碳水</span>
              <strong class="macro-box__val">{{ computedNutrition.carb }}g</strong>
            </div>
            <div class="macro-box">
              <span class="macro-box__dot is-fat"></span>
              <span class="macro-box__label">脂肪</span>
              <strong class="macro-box__val">{{ computedNutrition.fat }}g</strong>
            </div>
          </div>
        </div>

        <div class="portion-footer">
          <van-button
            type="primary"
            block
            round
            size="large"
            :disabled="computedGrams <= 0"
            @click="confirmPick"
          >
            添加到{{ MEAL_LABELS[selectedMeal] }}（{{ computedNutrition.kcal }} kcal）
          </van-button>
        </div>
      </div>
    </div>
  </van-popup>
</template>

<style scoped>
.food-picker {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
}

.food-picker__header {
  display: grid;
  grid-template-columns: 64px 1fr 64px;
  align-items: center;
  padding: 14px 14px 10px;
  border-bottom: 1px solid #f1f5f9;
  flex-shrink: 0;
}

.food-picker__title {
  text-align: center;
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-action {
  background: none;
  border: none;
  padding: 4px 0;
  font-size: 14px;
  color: #10b981;
  font-weight: 600;
  cursor: pointer;
}

.header-action:last-child {
  text-align: right;
  color: #64748b;
  font-weight: 500;
}

.food-picker__search {
  flex-shrink: 0;
  border-bottom: 1px solid #f1f5f9;
  padding-bottom: 8px;
}

.food-picker__search :deep(.van-search) {
  padding: 8px 12px 6px;
}

.source-scroll {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 12px 6px;
  scrollbar-width: none;
}

.source-scroll::-webkit-scrollbar {
  display: none;
}

.source-pill {
  flex-shrink: 0;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #475569;
  font-size: 11px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
}

.source-pill.is-active {
  background: #0f172a;
  border-color: #0f172a;
  color: #ffffff;
}

.cat-scroll {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 12px 2px;
  scrollbar-width: none;
}

.cat-scroll::-webkit-scrollbar {
  display: none;
}

.cat-pill {
  flex-shrink: 0;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  padding: 5px 11px;
  border-radius: 999px;
  cursor: pointer;
}

.cat-pill.is-active {
  background: #10b981;
  border-color: #10b981;
  color: #ffffff;
  font-weight: 600;
}

.food-picker__list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 12px 20px;
}

.food-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 4px;
  border-bottom: 1px solid #f1f5f9;
  cursor: pointer;
}

.food-item:active {
  background: #f8fafc;
}

.food-item__main {
  min-width: 0;
  flex: 1;
}

.food-item__name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.food-item__name {
  font-size: 15px;
  font-weight: 600;
  color: #0f172a;
}

.food-item__brand {
  display: inline-block;
  font-size: 10px;
  line-height: 1.4;
  padding: 1px 6px;
  border-radius: 999px;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  color: #c2410c;
  font-weight: 700;
}

.food-item__macros {
  margin-top: 4px;
  font-size: 12px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.food-item__kcal {
  text-align: right;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.food-item__kcal strong {
  display: block;
  font-size: 17px;
  color: #0f172a;
}

.food-item__kcal span {
  font-size: 11px;
  color: #94a3b8;
}

.source-badge {
  display: inline-block;
  font-size: 10px;
  line-height: 1.4;
  padding: 1px 6px;
  border-radius: 999px;
  font-weight: 600;
}

.source-badge.is-cfct {
  background: #dbeafe;
  color: #1d4ed8;
}

.source-badge.is-estimate {
  background: #fef3c7;
  color: #b45309;
}

.source-badge.is-official {
  background: #dcfce7;
  color: #15803d;
}

.source-badge.is-custom {
  background: #f3e8ff;
  color: #7e22ce;
}

.portion-panel {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.portion-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 10px 12px;
  background: #f8fafc;
  border-radius: 12px;
  font-size: 12px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.portion-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.portion-label-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.portion-label {
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
}

.portion-grams {
  font-size: 13px;
  font-weight: 600;
  color: #10b981;
  font-variant-numeric: tabular-nums;
}

.unit-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.unit-btn {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
  color: #334155;
  cursor: pointer;
}

.unit-btn.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #065f46;
}

.unit-btn__name {
  font-size: 14px;
  font-weight: 600;
}

.unit-btn__grams {
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.qty-control {
  display: flex;
  justify-content: center;
  padding: 4px 0;
}

.quick-qty-row {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.quick-qty-btn {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}

.quick-qty-btn.is-active {
  border-color: #10b981;
  background: #ecfdf5;
  color: #059669;
  font-weight: 600;
}

.nutrition-preview {
  background: linear-gradient(135deg, #ecfdf5 0%, #f8fafc 100%);
  border: 1px solid #d1fae5;
  border-radius: 14px;
  padding: 14px;
}

.nutrition-preview__kcal {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(16, 185, 129, 0.15);
}

.nutrition-preview__kcal .label {
  font-size: 13px;
  color: #475569;
  font-weight: 500;
}

.nutrition-preview__kcal .value {
  font-size: 26px;
  font-weight: 800;
  color: #059669;
  font-variant-numeric: tabular-nums;
}

.nutrition-preview__kcal small {
  font-size: 13px;
  font-weight: 600;
}

.nutrition-preview__macros {
  margin-top: 10px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.macro-box {
  background: #ffffff;
  border-radius: 10px;
  padding: 8px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.macro-box__dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  margin-right: 4px;
}

.macro-box__dot.is-protein {
  background: var(--kf-protein, #3b82f6);
}
.macro-box__dot.is-carb {
  background: var(--kf-carb, #f59e0b);
}
.macro-box__dot.is-fat {
  background: var(--kf-fat, #ec4899);
}

.macro-box__label {
  font-size: 11px;
  color: #64748b;
}

.macro-box__val {
  display: block;
  margin-top: 2px;
  font-size: 15px;
  color: #0f172a;
}

.portion-footer {
  margin-top: auto;
  padding-top: 8px;
}
</style>
