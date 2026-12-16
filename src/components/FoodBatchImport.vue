<script setup lang="ts">
import { ref, watch } from 'vue'
import { showToast } from 'vant'
import { useAppStore } from '@/stores/app'
import {
  generateFoodCsvTemplate,
  generateFoodJsonTemplate,
  parseFoodImportText,
} from '@/core/foodImport'
import type { FoodImportPreview } from '@/types/models'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'imported', count: number): void
}>()

const store = useAppStore()

const fileInputRef = ref<HTMLInputElement | null>(null)
const rawText = ref('')
const parsing = ref(false)
const importing = ref(false)
const preview = ref<FoodImportPreview | null>(null)

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      preview.value = null
      rawText.value = ''
    }
  }
)

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function handleDownloadCsvTemplate() {
  downloadFile(
    generateFoodCsvTemplate(),
    'keepfit-foods-template.csv',
    'text/csv;charset=utf-8'
  )
  showToast('CSV 模板已下载')
}

function handleDownloadJsonTemplate() {
  downloadFile(
    generateFoodJsonTemplate(),
    'keepfit-foods-template.json',
    'application/json;charset=utf-8'
  )
  showToast('JSON 模板已下载')
}

function triggerFileSelect() {
  fileInputRef.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    rawText.value = await file.text()
    const format = file.name.toLowerCase().endsWith('.json')
      ? 'json'
      : file.name.toLowerCase().endsWith('.csv')
        ? 'csv'
        : 'auto'
    await runParse(format)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '读取文件失败')
  } finally {
    input.value = ''
  }
}

async function runParse(format: 'auto' | 'csv' | 'json' = 'auto') {
  const content = String(rawText.value ?? '').trim()
  if (!content) {
    showToast('请先选择文件或粘贴 CSV / JSON 文本')
    return
  }
  parsing.value = true
  try {
    const existingNames = store.foods.map((f) => f.name)
    preview.value = await parseFoodImportText(content, format, existingNames)
    if (preview.value.rows.length === 0) {
      showToast('未解析到任何食物条目，请检查格式')
    }
  } catch (err) {
    preview.value = null
    showToast(err instanceof Error ? err.message : '解析失败，请检查 CSV/JSON 格式')
  } finally {
    parsing.value = false
  }
}

function clearAll() {
  rawText.value = ''
  preview.value = null
}

async function confirmImport() {
  if (!preview.value || preview.value.validFoods.length === 0 || importing.value) return
  importing.value = true
  try {
    const count = await store.importCustomFoodsBatch(preview.value.validFoods)
    showToast(`成功导入 ${count} 条自定义食物`)
    emit('imported', count)
    emit('update:show', false)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '导入失败')
  } finally {
    importing.value = false
  }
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
    :style="{ height: '88vh', maxWidth: '480px', left: '50%', transform: 'translateX(-50%)' }"
    @update:show="emit('update:show', $event)"
  >
    <div class="batch-import">
      <div class="batch-import__header">
        <div class="header-spacer"></div>
        <div class="batch-import__title">批量导入食物（CSV / JSON）</div>
        <button type="button" class="header-close" @click="close">关闭</button>
      </div>

      <div class="batch-import__body">
        <!-- 模板下载 -->
        <div class="tpl-bar">
          <span class="tpl-bar__label">下载模板参考格式：</span>
          <div class="tpl-bar__btns">
            <van-button size="mini" plain type="primary" round @click="handleDownloadCsvTemplate">
              下载 CSV 模板
            </van-button>
            <van-button size="mini" plain type="primary" round @click="handleDownloadJsonTemplate">
              下载 JSON 模板
            </van-button>
          </div>
        </div>

        <!-- 文件上传或文本粘贴 -->
        <div class="input-panel">
          <div class="input-panel__top">
            <span class="panel-label">选择文件或直接粘贴内容</span>
            <input
              ref="fileInputRef"
              type="file"
              accept=".csv,.json,text/csv,application/json"
              class="hidden-file"
              @change="onFileChange"
            />
            <button type="button" class="upload-link" @click="triggerFileSelect">
              选择本地文件
            </button>
          </div>

          <textarea
            v-model="rawText"
            class="paste-area"
            rows="6"
            placeholder="粘贴 CSV（名称,分类,品牌,来源,每100g热量,每100g蛋白质,每100g碳水,每100g脂肪,常用单位,别名,标签,过敏原）或 Food JSON 数组"
          ></textarea>

          <div class="parse-actions">
            <van-button size="small" plain round @click="clearAll">清空</van-button>
            <van-button
              size="small"
              type="primary"
              round
              :loading="parsing"
              @click="runParse('auto')"
            >
              解析预览
            </van-button>
          </div>
        </div>

        <!-- 预览区 -->
        <div v-if="preview" class="preview-panel">
          <div class="preview-summary">
            <div class="sum-chip">
              <span>总条数</span>
              <strong>{{ preview.rows.length }}</strong>
            </div>
            <div class="sum-chip is-ok">
              <span>有效</span>
              <strong>{{ preview.validFoods.length }}</strong>
            </div>
            <div class="sum-chip is-warn">
              <span>告警</span>
              <strong>{{ preview.warningCount }}</strong>
            </div>
            <div class="sum-chip is-err">
              <span>错误</span>
              <strong>{{ preview.errorCount }}</strong>
            </div>
          </div>

          <div class="preview-list">
            <div
              v-for="row in preview.rows"
              :key="`${row.index}-${row.rawName}`"
              class="preview-row"
              :class="{
                'is-err': !row.valid,
                'is-warn': row.valid && row.warnings.length > 0,
              }"
            >
              <div class="preview-row__top">
                <div class="preview-row__name">
                  <span class="row-idx">#{{ row.index }}</span>
                  <strong>{{ row.rawName || '(未命名)' }}</strong>
                  <span v-if="row.food?.brand" class="row-brand">{{ row.food.brand }}</span>
                </div>
                <span
                  class="row-badge"
                  :class="
                    !row.valid
                      ? 'is-err'
                      : row.warnings.length > 0
                        ? 'is-warn'
                        : 'is-ok'
                  "
                >
                  {{ !row.valid ? '错误' : row.warnings.length > 0 ? '告警' : '有效' }}
                </span>
              </div>

              <div v-if="row.food" class="preview-row__meta">
                {{ Math.round(row.food.per100g.kcal) }} kcal/100g · 蛋{{
                  row.food.per100g.protein
                }}
                碳{{ row.food.per100g.carb }} 脂{{ row.food.per100g.fat }}
                <template v-if="row.food.py"> · py:{{ row.food.py }}</template>
              </div>

              <div v-for="(err, i) in row.errors" :key="`e-${i}`" class="row-msg is-err">
                ✕ {{ err }}
              </div>
              <div v-for="(warn, i) in row.warnings" :key="`w-${i}`" class="row-msg is-warn">
                ⚠ {{ warn }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="batch-import__footer">
        <van-button
          type="primary"
          block
          round
          size="large"
          :loading="importing"
          :disabled="!preview || preview.validFoods.length === 0"
          @click="confirmImport"
        >
          {{
            preview
              ? `确认导入 ${preview.validFoods.length} 条有效食物`
              : '请先解析预览'
          }}
        </van-button>
      </div>
    </div>
  </van-popup>
</template>

<style scoped>
.batch-import {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #ffffff;
}

.batch-import__header {
  display: grid;
  grid-template-columns: 52px 1fr 52px;
  align-items: center;
  padding: 14px 14px 10px;
  border-bottom: 1px solid #f1f5f9;
  flex-shrink: 0;
}

.batch-import__title {
  text-align: center;
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
}

.header-close {
  background: none;
  border: none;
  text-align: right;
  font-size: 14px;
  color: #64748b;
  cursor: pointer;
}

.batch-import__body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.tpl-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 9px 10px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}

.tpl-bar__label {
  font-size: 12px;
  color: #475569;
  font-weight: 600;
}

.tpl-bar__btns {
  display: flex;
  gap: 6px;
}

.input-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.input-panel__top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.panel-label {
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
}

.hidden-file {
  display: none;
}

.upload-link {
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  font-weight: 700;
  color: #10b981;
  cursor: pointer;
}

.paste-area {
  width: 100%;
  padding: 10px;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  font-size: 12px;
  line-height: 1.5;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: #0f172a;
  resize: vertical;
  outline: none;
}

.paste-area:focus {
  border-color: #10b981;
}

.parse-actions {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 8px;
}

.preview-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.preview-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.sum-chip {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 7px 4px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.sum-chip span {
  display: block;
  font-size: 10px;
  color: #64748b;
}

.sum-chip strong {
  font-size: 16px;
  color: #0f172a;
}

.sum-chip.is-ok {
  background: #ecfdf5;
  border-color: #a7f3d0;
}
.sum-chip.is-ok strong {
  color: #047857;
}

.sum-chip.is-warn {
  background: #fffbeb;
  border-color: #fde68a;
}
.sum-chip.is-warn strong {
  color: #b45309;
}

.sum-chip.is-err {
  background: #fef2f2;
  border-color: #fecaca;
}
.sum-chip.is-err strong {
  color: #dc2626;
}

.preview-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-row {
  padding: 9px 10px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.preview-row.is-warn {
  border-color: #fcd34d;
  background: #fffbeb;
}

.preview-row.is-err {
  border-color: #fca5a5;
  background: #fef2f2;
}

.preview-row__top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.preview-row__name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: #0f172a;
  flex-wrap: wrap;
}

.row-idx {
  font-size: 11px;
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.row-brand {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 999px;
  background: #fff7ed;
  color: #c2410c;
  font-weight: 700;
}

.row-badge {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
}

.row-badge.is-ok {
  background: #d1fae5;
  color: #047857;
}

.row-badge.is-warn {
  background: #fef3c7;
  color: #b45309;
}

.row-badge.is-err {
  background: #fee2e2;
  color: #dc2626;
}

.preview-row__meta {
  font-size: 11px;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.row-msg {
  font-size: 11px;
  line-height: 1.4;
}

.row-msg.is-err {
  color: #dc2626;
}

.row-msg.is-warn {
  color: #b45309;
}

.batch-import__footer {
  padding: 10px 14px 18px;
  border-top: 1px solid #f1f5f9;
  flex-shrink: 0;
}
</style>
