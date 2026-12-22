<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { showImagePreview, showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import { buildBilibiliSearchUrl, buildTutorialSearchKeyword } from '@/core/tutorial'
import { getEquipmentName, getMuscleName } from '@/core/muscles'
import type { Exercise, ExerciseKind } from '@/types/models'
import BodyMap from './BodyMap.vue'

const props = withDefaults(
  defineProps<{
    show: boolean
    exercise: Exercise | null
    fallbackName?: string
  }>(),
  {
    fallbackName: '',
  }
)

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
}>()

const store = useAppStore()

const KIND_LABELS: Record<ExerciseKind, string> = {
  strength: '力量训练',
  cardio: '有氧运动',
  sport: '球类/专项',
}

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      void store.ensureTutorialsLoaded()
    }
  },
  { immediate: true }
)

const displayName = computed(() => props.exercise?.name || props.fallbackName || '动作教程')

const tutorial = computed(() =>
  props.exercise ? store.getExerciseTutorial(props.exercise.id) : undefined
)

function resolveAssetUrl(relativePath: string): string {
  if (/^https?:\/\//i.test(relativePath) || relativePath.startsWith('data:')) {
    return relativePath
  }
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
      ? import.meta.env.BASE_URL
      : '/'
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  const cleanRel = relativePath.replace(/^\/+/, '')
  return `${normalizedBase}${cleanRel}`
}

const tutorialImageUrl = computed(() =>
  tutorial.value?.image ? resolveAssetUrl(tutorial.value.image) : ''
)

const imageLoadFailed = ref(false)

watch([tutorialImageUrl, () => props.show], () => {
  imageLoadFailed.value = false
})

function openDiagramPreview() {
  if (!tutorialImageUrl.value || imageLoadFailed.value) return
  showImagePreview({
    images: [tutorialImageUrl.value],
    closeable: true,
    showIndex: false,
    className: 'kf-tutorial-image-preview',
    overlayClass: 'kf-tutorial-image-preview-overlay',
  })
}

const searchKeyword = computed(() =>
  buildTutorialSearchKeyword(
    displayName.value,
    props.exercise?.kind,
    tutorial.value?.videoKeyword
  )
)

const biliUrl = computed(() =>
  buildBilibiliSearchUrl(
    displayName.value,
    props.exercise?.kind,
    tutorial.value?.videoKeyword
  )
)

const hasMuscles = computed(
  () =>
    Boolean(props.exercise) &&
    ((props.exercise?.primary.length ?? 0) > 0 || (props.exercise?.secondary.length ?? 0) > 0)
)

async function copySearchKeyword() {
  const text = searchKeyword.value
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
    } else {
      throw new Error('clipboard unavailable')
    }
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
  }
  showToast(`已复制「${text}」`)
}

function close() {
  emit('update:show', false)
}
</script>

<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    teleport="body"
    :z-index="2500"
    :style="{ height: '84vh', maxWidth: '480px', left: '50%', transform: 'translateX(-50%)' }"
    @update:show="emit('update:show', $event)"
  >
    <div class="tut-sheet">
      <!-- 顶部固定标题栏 -->
      <div class="tut-sheet__header">
        <div class="tut-sheet__title-wrap">
          <h3 class="tut-sheet__title">{{ displayName }}</h3>
        </div>
        <button type="button" class="tut-sheet__close" @click="close">关闭</button>
      </div>

      <!-- 滚动内容区 -->
      <div class="tut-sheet__body">
        <!-- 动作属性徽章 -->
        <div v-if="exercise" class="meta-badges">
          <span class="badge" :class="`is-${exercise.kind}`">{{ KIND_LABELS[exercise.kind] }}</span>
          <span v-if="exercise.kind === 'strength'" class="badge is-neutral">
            {{ exercise.compound ? '复合动作' : '孤立动作' }}
          </span>
          <span
            v-if="exercise.kind === 'strength' && exercise.defaultReps"
            class="badge is-neutral"
          >
            推荐 {{ exercise.defaultReps[0] }}-{{ exercise.defaultReps[1] }} 次
          </span>
          <span class="badge is-neutral">MET {{ exercise.met.mid }}</span>
          <span v-for="eq in exercise.equipment" :key="eq" class="badge is-eq">
            {{ getEquipmentName(eq) }}
          </span>
        </div>

        <!-- 动作分解图解（首批核心动作带图时展示，支持点击全屏缩放） -->
        <section v-if="tutorialImageUrl && !imageLoadFailed" class="diagram-card">
          <div class="diagram-card__head">
            <h4 class="sec-title" style="margin: 0">动作分解图解</h4>
            <span class="diagram-card__hint">点击查看大图（支持双指缩放）</span>
          </div>
          <div
            class="diagram-frame"
            role="button"
            tabindex="0"
            :aria-label="`放大查看${displayName}动作分解图解`"
            @click="openDiagramPreview"
            @keydown.enter.prevent="openDiagramPreview"
          >
            <img
              :src="tutorialImageUrl"
              :alt="`${displayName} 动作分解图解`"
              loading="lazy"
              class="diagram-img"
              @error="imageLoadFailed = true"
            />
          </div>
        </section>

        <!-- 目标肌群示意区 -->
        <section v-if="exercise && hasMuscles" class="tut-section muscle-box">
          <div class="muscle-text-row">
            <div v-if="exercise.primary.length > 0" class="muscle-line">
              <span class="m-label is-primary">主练</span>
              <span class="m-names">{{ exercise.primary.map(getMuscleName).join('、') }}</span>
            </div>
            <div v-if="exercise.secondary.length > 0" class="muscle-line">
              <span class="m-label is-secondary">协同</span>
              <span class="m-names">{{ exercise.secondary.map(getMuscleName).join('、') }}</span>
            </div>
          </div>

          <BodyMap
            :model-value="exercise.primary"
            :secondary-muscles="exercise.secondary"
            readonly
            compact
          />
        </section>

        <!-- 加载中 -->
        <div v-if="store.tutorialsLoading && !tutorial" class="tut-loading">
          <van-loading size="22px" color="#10b981">正在加载动作教程...</van-loading>
        </div>

        <!-- 本地离线图文教程 -->
        <template v-else-if="tutorial">
          <!-- 动作步骤 -->
          <section class="tut-section">
            <h4 class="sec-title">动作步骤</h4>
            <ol class="step-list">
              <li v-for="(step, idx) in tutorial.steps" :key="idx" class="step-item">
                <span class="step-num">{{ idx + 1 }}</span>
                <span class="step-text">{{ step }}</span>
              </li>
            </ol>
          </section>

          <!-- 发力感受 -->
          <section class="callout is-cues">
            <div class="callout__title">发力感受与控制要点</div>
            <p class="callout__text">{{ tutorial.cues }}</p>
          </section>

          <!-- 呼吸节奏 -->
          <section class="callout is-breath">
            <div class="callout__title">呼吸节奏</div>
            <p class="callout__text">{{ tutorial.breathing }}</p>
          </section>

          <!-- 常见错误 -->
          <section class="callout is-mistakes">
            <div class="callout__title">常见错误避坑</div>
            <ul class="mistake-list">
              <li v-for="(err, idx) in tutorial.commonMistakes" :key="idx">{{ err }}</li>
            </ul>
          </section>

          <!-- 安全提示 -->
          <section class="callout is-safety">
            <div class="callout__title">安全提示</div>
            <p class="callout__text">{{ tutorial.safetyTips }}</p>
          </section>
        </template>

        <!-- 兜底提示（AI 冷门动作未匹配本地库） -->
        <section v-else class="tut-fallback">
          <div class="tut-fallback__title">暂未收录离线图文教程</div>
          <p class="tut-fallback__desc">
            暂未收录「{{ displayName }}」的离线图文教程，可直接点击下方按钮去 B 站观看视频教学，或复制关键词搜索。
          </p>
        </section>
      </div>

      <!-- 底部固定操作条 -->
      <div class="tut-sheet__footer">
        <a
          :href="biliUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="bili-link-btn"
        >
          去 B 站看教学视频
        </a>
        <button type="button" class="copy-kw-btn" @click="copySearchKeyword">
          复制搜索词
        </button>
      </div>
    </div>
  </van-popup>
</template>

<style scoped>
.tut-sheet {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
}

.tut-sheet__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px 12px;
  border-bottom: 1px solid #f1f5f9;
  flex-shrink: 0;
}

.tut-sheet__title-wrap {
  min-width: 0;
  flex: 1;
}

.tut-sheet__title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  color: #0f172a;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tut-sheet__close {
  flex-shrink: 0;
  background: #f1f5f9;
  border: none;
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  cursor: pointer;
}

.tut-sheet__body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.meta-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

.badge.is-strength {
  background: #dbeafe;
  color: #1d4ed8;
}
.badge.is-cardio {
  background: #dcfce7;
  color: #15803d;
}
.badge.is-sport {
  background: #ffedd5;
  color: #c2410c;
}
.badge.is-neutral {
  background: #f1f5f9;
  color: #334155;
}
.badge.is-eq {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  color: #475569;
}

.diagram-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.diagram-card__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.diagram-card__hint {
  font-size: 11px;
  color: #64748b;
}

.diagram-frame {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  overflow: hidden;
  padding: 6px;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  cursor: zoom-in;
  transition: border-color 0.15s ease;
}

.diagram-frame:active {
  border-color: #10b981;
}

.diagram-img {
  width: 100%;
  height: auto;
  display: block;
  border-radius: 10px;
}

.muscle-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.muscle-text-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.muscle-line {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.m-label {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
}

.m-label.is-primary {
  background: #d1fae5;
  color: #047857;
}

.m-label.is-secondary {
  background: #e0e7ff;
  color: #4338ca;
}

.m-names {
  color: #0f172a;
  font-weight: 600;
}

.tut-loading {
  padding: 28px 0;
  display: flex;
  justify-content: center;
}

.sec-title {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 800;
  color: #0f172a;
}

.step-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.step-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  line-height: 1.55;
  color: #1e293b;
}

.step-num {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border-radius: 999px;
  background: #10b981;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}

.step-text {
  flex: 1;
}

.callout {
  border-radius: 12px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.callout__title {
  font-size: 12px;
  font-weight: 800;
}

.callout__text {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
}

.callout.is-cues {
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  color: #065f46;
}

.callout.is-breath {
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e40af;
}

.callout.is-mistakes {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
}

.callout.is-safety {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
}

.mistake-list {
  margin: 2px 0 0;
  padding-left: 16px;
  font-size: 12px;
  line-height: 1.6;
}

.tut-fallback {
  padding: 18px 14px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px dashed #cbd5e1;
  text-align: center;
}

.tut-fallback__title {
  font-size: 14px;
  font-weight: 700;
  color: #334155;
  margin-bottom: 6px;
}

.tut-fallback__desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: #64748b;
}

.tut-sheet__footer {
  flex-shrink: 0;
  padding: 10px 14px calc(14px + env(safe-area-inset-bottom));
  border-top: 1px solid #f1f5f9;
  background: #ffffff;
  display: grid;
  grid-template-columns: 1fr 104px;
  gap: 8px;
}

.bili-link-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 42px;
  border-radius: 999px;
  background: #10b981;
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;
}

.bili-link-btn:active {
  background: #059669;
}

.copy-kw-btn {
  height: 42px;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.copy-kw-btn:active {
  background: #e2e8f0;
}
</style>

<style>
/* 确保全屏图片预览稳稳叠在 z-index: 2500 的教程弹窗上方 */
.kf-tutorial-image-preview-overlay {
  z-index: 3000 !important;
}

.kf-tutorial-image-preview {
  z-index: 3001 !important;
}
</style>
