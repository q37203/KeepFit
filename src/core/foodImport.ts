import { nanoid } from 'nanoid'
import type { Food, FoodImportPreview, FoodImportRow, FoodSource, FoodUnit } from '@/types/models'

export const FOOD_CSV_HEADERS = [
  '名称',
  '分类',
  '品牌',
  '来源',
  '每100g热量',
  '每100g蛋白质',
  '每100g碳水',
  '每100g脂肪',
  '常用单位',
  '别名',
  '标签',
  '过敏原',
] as const

const SOURCE_MAP: Record<string, FoodSource> = {
  cfct: 'cfct',
  成分表: 'cfct',
  estimate: 'estimate',
  估算: 'estimate',
  official: 'official',
  官方: 'official',
  custom: 'custom',
  自定义: 'custom',
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * 生成带 UTF-8 BOM 的 CSV 导入模板（含 2 条可直接导入的示例行）
 */
export function generateFoodCsvTemplate(): string {
  const headerLine = FOOD_CSV_HEADERS.join(',')
  const sampleRows = [
    '自制鸡胸肉能量碗,轻食沙拉,,custom,135,16.5,11.2,2.8,份:350|小份:250,鸡胸肉沙拉|减脂碗,高蛋白|减脂友好|自制,',
    '广式瘦肉蛋肠粉,粤菜茶点,街坊肠粉店,estimate,142,7.2,21.5,3.0,份:280|碟:250,拉肠|鸡蛋瘦肉肠,粤式|外卖|早餐,蛋|麸质',
  ]
  return `\uFEFF${headerLine}\n${sampleRows.join('\n')}\n`
}

/**
 * 生成标准 JSON 导入模板（2 条示例 Food 数组）
 */
export function generateFoodJsonTemplate(): string {
  const samples: Food[] = [
    {
      id: 'sample_import_1',
      name: '自制鸡胸肉能量碗',
      alias: ['鸡胸肉沙拉', '减脂碗'],
      py: 'zzjxrnlw',
      category: '轻食沙拉',
      source: 'custom',
      per100g: { kcal: 135, protein: 16.5, carb: 11.2, fat: 2.8 },
      units: [
        { name: '份', grams: 350 },
        { name: '小份', grams: 250 },
      ],
      tags: ['高蛋白', '减脂友好', '自制'],
      allergens: [],
    },
    {
      id: 'sample_import_2',
      name: '广式瘦肉蛋肠粉',
      alias: ['拉肠', '鸡蛋瘦肉肠'],
      py: 'gssrdcf',
      category: '粤菜茶点',
      brand: '街坊肠粉店',
      source: 'estimate',
      per100g: { kcal: 142, protein: 7.2, carb: 21.5, fat: 3.0 },
      units: [
        { name: '份', grams: 280 },
        { name: '碟', grams: 250 },
      ],
      tags: ['粤式', '外卖', '早餐'],
      allergens: ['蛋', '麸质'],
    },
  ]
  return JSON.stringify(samples, null, 2)
}

/**
 * 解析 RFC 4180 兼容 CSV（支持双引号字段、转义 ""、字段内逗号、CRLF/LF）
 */
function parseCsvLines(raw: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!
    const next = raw[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) {
        rows.push(row)
      }
      row = []
      field = ''
      i++
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) {
        rows.push(row)
      }
      row = []
      field = ''
    } else {
      field += ch
    }
  }

  row.push(field.trim())
  if (row.some((cell) => cell !== '')) {
    rows.push(row)
  }

  return rows
}

function splitListField(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return []
  return raw
    .split(/[|;；、/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseUnitsField(raw: string | undefined): { units: FoodUnit[]; errors: string[] } {
  if (!raw || !raw.trim()) {
    return {
      units: [
        { name: '份', grams: 100 },
        { name: '克', grams: 1 },
      ],
      errors: [],
    }
  }

  const units: FoodUnit[] = []
  const errors: string[] = []
  const parts = raw
    .split(/[|;；]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  for (const part of parts) {
    const segs = part.split(/[:：]/)
    if (segs.length !== 2) {
      errors.push(`常用单位格式无效「${part}」（应为 名称:克数，如 份:300）`)
      continue
    }
    const unitName = segs[0]!.trim()
    const grams = Number(segs[1]!.trim())
    if (!unitName) {
      errors.push(`常用单位缺少名称「${part}」`)
      continue
    }
    if (!Number.isFinite(grams) || grams <= 0) {
      errors.push(`常用单位「${unitName}」克数必须大于 0`)
      continue
    }
    units.push({ name: unitName, grams: round1(grams) })
  }

  if (units.length > 0 && !units.some((u) => u.name === '克' || u.name.toLowerCase() === 'g')) {
    units.push({ name: '克', grams: 1 })
  }

  return { units, errors }
}

function parseNumberStrict(raw: unknown): number | null {
  if (raw === '' || raw === null || raw === undefined) return null
  const num = Number(raw)
  return Number.isFinite(num) ? num : null
}

function normalizeSource(raw: unknown): FoodSource {
  if (typeof raw !== 'string') return 'custom'
  const key = raw.trim().toLowerCase()
  return SOURCE_MAP[key] ?? 'custom'
}

type PinyinGenerator = (text: string) => string

async function loadPinyinGenerator(): Promise<PinyinGenerator> {
  try {
    const mod = await import('pinyin-pro')
    return (text: string) =>
      mod
        .pinyin(text, { pattern: 'first', toneType: 'none' })
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
  } catch {
    return (text: string) => text.replace(/[^a-z0-9]/gi, '').toLowerCase()
  }
}

interface RawCandidateFood {
  index: number
  id?: string
  name: string
  category: string
  brand?: string
  source: FoodSource
  sourceNote?: string
  kcal: number | null
  protein: number | null
  carb: number | null
  fat: number | null
  units: FoodUnit[]
  unitErrors: string[]
  alias: string[]
  tags: string[]
  allergens: string[]
  py?: string
}

function validateCandidate(
  candidate: RawCandidateFood,
  toPinyin: PinyinGenerator,
  seenNames: Set<string>,
): FoodImportRow {
  const errors: string[] = [...candidate.unitErrors]
  const warnings: string[] = []
  const name = candidate.name.trim()

  if (!name) {
    errors.push('缺少食物名称')
  }

  if (candidate.kcal === null || candidate.kcal < 0) {
    errors.push('每100g热量必须为非负数字')
  }
  if (candidate.protein === null || candidate.protein < 0) {
    errors.push('每100g蛋白质必须为非负数字')
  }
  if (candidate.carb === null || candidate.carb < 0) {
    errors.push('每100g碳水必须为非负数字')
  }
  if (candidate.fat === null || candidate.fat < 0) {
    errors.push('每100g脂肪必须为非负数字')
  }

  if (
    candidate.protein !== null &&
    candidate.carb !== null &&
    candidate.fat !== null &&
    candidate.protein + candidate.carb + candidate.fat > 105
  ) {
    errors.push('每100g三大营养素总和不能超过 105g')
  }

  if (candidate.units.length === 0) {
    errors.push('至少需要 1 个有效常用单位（克数 > 0）')
  }

  if (errors.length > 0) {
    return {
      index: candidate.index,
      rawName: name || `第 ${candidate.index} 行`,
      valid: false,
      errors,
      warnings,
    }
  }

  const kcal = Math.round(candidate.kcal!)
  const protein = round1(candidate.protein!)
  const carb = round1(candidate.carb!)
  const fat = round1(candidate.fat!)

  // 能量恒等式检查（kcal >= 50 时偏差超过 20% 记告警，不阻断导入）
  if (kcal >= 50) {
    const expected = 4 * protein + 4 * carb + 9 * fat
    const diffRatio = Math.abs(kcal - expected) / Math.max(1, kcal)
    if (diffRatio > 0.2) {
      const pct = Math.round(diffRatio * 100)
      warnings.push(
        `热量与三大营养素估算值（约 ${Math.round(expected)} kcal）偏差 ${pct}%，建议核对`,
      )
    }
  }

  const lowerName = name.toLowerCase()
  if (seenNames.has(lowerName)) {
    warnings.push(`存在重名食物「${name}」，导入后将作为自定义条目并存或覆盖同 ID 条目`)
  }
  seenNames.add(lowerName)

  const py =
    candidate.py && candidate.py.trim()
      ? candidate.py.trim().toLowerCase()
      : toPinyin(name)

  const food: Food = {
    id: candidate.id && candidate.id.trim() ? candidate.id.trim() : `custom_${nanoid()}`,
    name,
    alias: candidate.alias,
    py,
    category: candidate.category.trim() || '自定义',
    ...(candidate.brand && candidate.brand.trim() ? { brand: candidate.brand.trim() } : {}),
    source: candidate.source,
    ...(candidate.sourceNote ? { sourceNote: candidate.sourceNote } : {}),
    per100g: { kcal, protein, carb, fat },
    units: candidate.units,
    tags: candidate.tags,
    allergens: candidate.allergens,
    updatedAt: Date.now(),
    deleted: false,
  }

  return {
    index: candidate.index,
    rawName: name,
    valid: true,
    errors: [],
    warnings,
    food,
  }
}

/**
 * 解析并校验批量导入的 CSV 或 JSON 食物文本，输出预览结果（含有效条数、告警与错误明细）
 */
export async function parseFoodImportText(
  text: string,
  format: 'auto' | 'csv' | 'json' = 'auto',
  existingNames: string[] = [],
): Promise<FoodImportPreview> {
  const cleaned = text.replace(/^\uFEFF/, '').trim()
  const detectedFormat: 'csv' | 'json' =
    format === 'auto'
      ? cleaned.startsWith('[') || cleaned.startsWith('{')
        ? 'json'
        : 'csv'
      : format

  if (!cleaned) {
    return {
      format: detectedFormat,
      rows: [],
      validFoods: [],
      errorCount: 0,
      warningCount: 0,
    }
  }

  const toPinyin = await loadPinyinGenerator()
  const seenNames = new Set(existingNames.map((n) => n.trim().toLowerCase()).filter(Boolean))
  const candidates: RawCandidateFood[] = []

  if (detectedFormat === 'json') {
    let parsed: unknown
    try {
      parsed = JSON.parse(cleaned)
    } catch {
      return {
        format: 'json',
        rows: [
          {
            index: 1,
            rawName: 'JSON 解析失败',
            valid: false,
            errors: ['JSON 格式语法错误，请检查括号、引号和逗号'],
            warnings: [],
          },
        ],
        validFoods: [],
        errorCount: 1,
        warningCount: 0,
      }
    }

    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { foods?: unknown }).foods)
        ? (parsed as { foods: unknown[] }).foods
        : null

    if (!list) {
      return {
        format: 'json',
        rows: [
          {
            index: 1,
            rawName: 'JSON 结构错误',
            valid: false,
            errors: ['JSON 根节点必须为食物数组，或包含 foods 数组的对象'],
            warnings: [],
          },
        ],
        validFoods: [],
        errorCount: 1,
        warningCount: 0,
      }
    }

    list.forEach((rawItem, idx) => {
      const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>
      const per100g = (item.per100g && typeof item.per100g === 'object'
        ? item.per100g
        : item) as Record<string, unknown>

      const unitErrors: string[] = []
      let units: FoodUnit[] = []
      if (Array.isArray(item.units)) {
        for (const u of item.units) {
          if (!u || typeof u !== 'object') {
            unitErrors.push('units 中包含无效条目')
            continue
          }
          const uo = u as Record<string, unknown>
          const uName = typeof uo.name === 'string' ? uo.name.trim() : ''
          const uGrams = parseNumberStrict(uo.grams)
          if (!uName || uGrams === null || uGrams <= 0) {
            unitErrors.push(`单位「${uName || '未命名'}」克数必须大于 0`)
            continue
          }
          units.push({ name: uName, grams: round1(uGrams) })
        }
        if (units.length === 0 && unitErrors.length === 0) {
          units = [
            { name: '份', grams: 100 },
            { name: '克', grams: 1 },
          ]
        }
      } else if (typeof item.units === 'string') {
        const res = parseUnitsField(item.units)
        units = res.units
        unitErrors.push(...res.errors)
      } else {
        units = [
          { name: '份', grams: 100 },
          { name: '克', grams: 1 },
        ]
      }

      candidates.push({
        index: idx + 1,
        id: typeof item.id === 'string' ? item.id : undefined,
        name: typeof item.name === 'string' ? item.name : '',
        category: typeof item.category === 'string' ? item.category : '自定义',
        brand: typeof item.brand === 'string' ? item.brand : undefined,
        source: normalizeSource(item.source),
        sourceNote: typeof item.sourceNote === 'string' ? item.sourceNote : undefined,
        kcal: parseNumberStrict(per100g.kcal),
        protein: parseNumberStrict(per100g.protein),
        carb: parseNumberStrict(per100g.carb),
        fat: parseNumberStrict(per100g.fat),
        units,
        unitErrors,
        alias: Array.isArray(item.alias)
          ? item.alias.map(String).filter(Boolean)
          : splitListField(typeof item.alias === 'string' ? item.alias : ''),
        tags: Array.isArray(item.tags)
          ? item.tags.map(String).filter(Boolean)
          : splitListField(typeof item.tags === 'string' ? item.tags : ''),
        allergens: Array.isArray(item.allergens)
          ? item.allergens.map(String).filter(Boolean)
          : splitListField(typeof item.allergens === 'string' ? item.allergens : ''),
        py: typeof item.py === 'string' ? item.py : undefined,
      })
    })
  } else {
    const csvRows = parseCsvLines(cleaned)
    if (csvRows.length === 0) {
      return {
        format: 'csv',
        rows: [],
        validFoods: [],
        errorCount: 0,
        warningCount: 0,
      }
    }

    const firstRow = csvRows[0]!
    const hasHeader =
      firstRow[0]?.includes('名称') ||
      firstRow[0]?.toLowerCase() === 'name' ||
      firstRow.some((h) => h.includes('热量') || h.toLowerCase() === 'kcal')

    const headerMap = new Map<string, number>()
    if (hasHeader) {
      firstRow.forEach((h, idx) => {
        headerMap.set(h.trim().toLowerCase(), idx)
      })
    }

    const col = (row: string[], names: string[], fallbackIdx: number): string => {
      if (hasHeader) {
        for (const n of names) {
          const idx = headerMap.get(n.toLowerCase())
          if (idx !== undefined) return row[idx] ?? ''
        }
      }
      return row[fallbackIdx] ?? ''
    }

    const dataRows = hasHeader ? csvRows.slice(1) : csvRows
    dataRows.forEach((row, idx) => {
      const unitsParsed = parseUnitsField(col(row, ['常用单位', 'units', '单位'], 8))
      candidates.push({
        index: idx + 1,
        name: col(row, ['名称', 'name', '食物名称'], 0),
        category: col(row, ['分类', 'category'], 1) || '自定义',
        brand: col(row, ['品牌', 'brand'], 2) || undefined,
        source: normalizeSource(col(row, ['来源', 'source'], 3)),
        kcal: parseNumberStrict(col(row, ['每100g热量', '热量', 'kcal'], 4)),
        protein: parseNumberStrict(col(row, ['每100g蛋白质', '蛋白质', 'protein'], 5)),
        carb: parseNumberStrict(col(row, ['每100g碳水', '碳水', '碳水化合物', 'carb'], 6)),
        fat: parseNumberStrict(col(row, ['每100g脂肪', '脂肪', 'fat'], 7)),
        units: unitsParsed.units,
        unitErrors: unitsParsed.errors,
        alias: splitListField(col(row, ['别名', 'alias'], 9)),
        tags: splitListField(col(row, ['标签', 'tags'], 10)),
        allergens: splitListField(col(row, ['过敏原', 'allergens'], 11)),
      })
    })
  }

  const rows = candidates.map((c) => validateCandidate(c, toPinyin, seenNames))
  const validFoods = rows.filter((r) => r.valid && r.food).map((r) => r.food!)
  const errorCount = rows.filter((r) => !r.valid).length
  const warningCount = rows.filter((r) => r.valid && r.warnings.length > 0).length

  return {
    format: detectedFormat,
    rows,
    validFoods,
    errorCount,
    warningCount,
  }
}
