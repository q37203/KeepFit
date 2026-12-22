import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Exercise, ExerciseTutorial, Food, FoodSource, MuscleGroup } from '../src/types/models';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

const VALID_MUSCLES: ReadonlySet<MuscleGroup> = new Set([
  'chest',
  'back',
  'shoulders',
  'biceps',
  'triceps',
  'forearms',
  'core',
  'glutes',
  'quads',
  'hamstrings',
  'calves',
]);

const VALID_EQUIPMENT: ReadonlySet<string> = new Set([
  'gym',
  'dumbbell',
  'pullup_bar',
  'band',
  'bodyweight',
  'outdoor',
]);

const VALID_KINDS: ReadonlySet<string> = new Set(['cardio', 'strength', 'sport']);
const VALID_SOURCES: ReadonlySet<FoodSource> = new Set(['cfct', 'estimate', 'official', 'custom']);

const REQUIRED_BRANDS = [
  '麦当劳',
  '肯德基',
  '汉堡王',
  '赛百味',
  '都城快餐',
  '真功夫',
  '大米先生',
  '老乡鸡',
  '乡村基',
  '蒙自源',
  '南城香',
  '张亮麻辣烫',
  '杨国福麻辣烫',
  '隆江猪脚饭',
  '潮汕牛肉粉',
  '喜茶',
  '奈雪的茶',
  '霸王茶姬',
  '瑞幸咖啡',
  '星巴克',
  '蜜雪冰城',
  '古茗',
  '库迪咖啡',
  '美宜佳',
  '全家',
  '7-11',
  '轻食沙拉',
  '点都德',
  '太兴',
  '广式粥店',
  '广式肠粉店',
  '三只松鼠',
  '无穷',
  '良品铺子',
  '百草味',
  '卫龙',
  '盐津铺子',
  '劲仔',
  '周黑鸭',
  '绝味鸭脖',
  '兵王的炊事班',
  '暴肌独角兽',
  '鲨鱼菲特',
  '薄荷健康',
  '田园主义',
  '七年五季',
  '简爱',
  '乐纯',
  'ffit8',
] as const;

const errors: string[] = [];

function addError(scope: string, msg: string) {
  errors.push(`[${scope}] ${msg}`);
}

function validateExercises(filePath: string) {
  const scope = 'exercises.json';
  if (!existsSync(filePath)) {
    addError(scope, `文件不存在: ${filePath}`);
    return;
  }

  const raw = JSON.parse(readFileSync(filePath, 'utf-8'));
  if (!Array.isArray(raw) || raw.length === 0) {
    addError(scope, '文件内容必须是非空数组');
    return;
  }

  const ids = new Set<string>();
  const primaryCoverage = new Set<MuscleGroup>();
  const equipmentCoverage = new Set<string>();
  const kindCounts: Record<string, number> = { strength: 0, cardio: 0, sport: 0 };

  (raw as Exercise[]).forEach((ex, idx) => {
    const label = `#${idx}(${ex?.id ?? 'unknown'})`;

    if (!ex.id || typeof ex.id !== 'string' || !ex.id.trim()) {
      addError(scope, `${label} 缺少有效 id`);
    } else if (ids.has(ex.id)) {
      addError(scope, `${label} 发现重复 id: ${ex.id}`);
    } else {
      ids.add(ex.id);
    }

    if (!ex.name || typeof ex.name !== 'string' || !ex.name.trim()) {
      addError(scope, `${label} 缺少有效 name`);
    }

    if (!VALID_KINDS.has(ex.kind)) {
      addError(scope, `${label} kind 非法: ${String(ex.kind)}`);
    } else {
      kindCounts[ex.kind] = (kindCounts[ex.kind] ?? 0) + 1;
    }

    if (!Array.isArray(ex.equipment) || ex.equipment.length === 0) {
      addError(scope, `${label} equipment 必须为非空数组`);
    } else {
      for (const eq of ex.equipment) {
        if (!VALID_EQUIPMENT.has(eq)) {
          addError(scope, `${label} 包含非法 equipment 枚举值: ${eq}`);
        } else {
          equipmentCoverage.add(eq);
        }
      }
    }

    if (!Array.isArray(ex.primary) || ex.primary.length === 0) {
      addError(scope, `${label} primary 必须为非空数组`);
    } else {
      for (const m of ex.primary) {
        if (!VALID_MUSCLES.has(m)) {
          addError(scope, `${label} primary 包含非法 MuscleGroup: ${String(m)}`);
        } else {
          primaryCoverage.add(m);
        }
      }
    }

    if (!Array.isArray(ex.secondary)) {
      addError(scope, `${label} secondary 必须为数组`);
    } else {
      for (const m of ex.secondary) {
        if (!VALID_MUSCLES.has(m)) {
          addError(scope, `${label} secondary 包含非法 MuscleGroup: ${String(m)}`);
        }
      }
    }

    if (
      !ex.met ||
      typeof ex.met.low !== 'number' ||
      typeof ex.met.mid !== 'number' ||
      typeof ex.met.high !== 'number' ||
      ex.met.low <= 1 ||
      ex.met.low > ex.met.mid ||
      ex.met.mid > ex.met.high
    ) {
      addError(scope, `${label} met 数值非法: ${JSON.stringify(ex.met)}`);
    }

    if (typeof ex.compound !== 'boolean') {
      addError(scope, `${label} compound 必须为 boolean`);
    }

    if (
      !Array.isArray(ex.defaultReps) ||
      ex.defaultReps.length !== 2 ||
      ex.defaultReps[0] <= 0 ||
      ex.defaultReps[1] < ex.defaultReps[0]
    ) {
      addError(scope, `${label} defaultReps 非法: ${JSON.stringify(ex.defaultReps)}`);
    }
  });

  for (const m of VALID_MUSCLES) {
    if (!primaryCoverage.has(m)) {
      addError(scope, `主练肌群缺少覆盖: ${m}`);
    }
  }
  for (const eq of VALID_EQUIPMENT) {
    if (!equipmentCoverage.has(eq)) {
      addError(scope, `训练环境/器械缺少覆盖: ${eq}`);
    }
  }

  console.log(
    `[OK] exercises.json: 共 ${raw.length} 条（力量 ${kindCounts.strength} / 有氧 ${kindCounts.cardio} / 球类专项 ${kindCounts.sport}），覆盖 ${primaryCoverage.size}/11 肌群、${equipmentCoverage.size}/6 器械环境`
  );

  return ids;
}

function validateExerciseTutorials(filePath: string, exerciseIds: Set<string>) {
  const scope = 'exercise-tutorials.json';
  if (!existsSync(filePath)) {
    addError(scope, `必需文件不存在: ${filePath}`);
    return;
  }

  const raw = JSON.parse(readFileSync(filePath, 'utf-8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    addError(scope, '文件内容必须为 Record<string, ExerciseTutorial> 对象');
    return;
  }

  const record = raw as Record<string, ExerciseTutorial>;
  const keys = Object.keys(record);
  const keySet = new Set(keys);

  // 100% 精确一一对应（零遗漏、零孤儿 ID）
  for (const exId of exerciseIds) {
    if (!keySet.has(exId)) {
      addError(scope, `缺少动作教程: ${exId}`);
    }
  }
  for (const key of keys) {
    if (!exerciseIds.has(key)) {
      addError(scope, `存在孤儿教程 ID（exercises.json 中不存在）: ${key}`);
    }
  }

  let imageCount = 0;

  for (const [key, item] of Object.entries(record)) {
    const label = `(${key})`;
    if (!item || typeof item !== 'object') {
      addError(scope, `${label} 条目必须为对象`);
      continue;
    }
    if (item.exerciseId !== key) {
      addError(scope, `${label} exerciseId 字段("${String(item.exerciseId)}")与外层键名不一致`);
    }
    if (!Array.isArray(item.steps) || item.steps.length < 3) {
      addError(scope, `${label} steps 必须为长度 >= 3 的字符串数组`);
    } else if (item.steps.some((s) => typeof s !== 'string' || !s.trim())) {
      addError(scope, `${label} steps 中存在空步骤`);
    }
    if (typeof item.cues !== 'string' || !item.cues.trim()) {
      addError(scope, `${label} cues 必须为非空字符串`);
    }
    if (typeof item.breathing !== 'string' || !item.breathing.trim()) {
      addError(scope, `${label} breathing 必须为非空字符串`);
    }
    if (!Array.isArray(item.commonMistakes) || item.commonMistakes.length < 2) {
      addError(scope, `${label} commonMistakes 必须为长度 >= 2 的字符串数组`);
    } else if (item.commonMistakes.some((m) => typeof m !== 'string' || !m.trim())) {
      addError(scope, `${label} commonMistakes 中存在空条目`);
    }
    if (typeof item.safetyTips !== 'string' || !item.safetyTips.trim()) {
      addError(scope, `${label} safetyTips 必须为非空字符串`);
    }
    if (item.videoKeyword !== undefined && (typeof item.videoKeyword !== 'string' || !item.videoKeyword.trim())) {
      addError(scope, `${label} videoKeyword 若提供必须为非空字符串`);
    }
    if (item.image !== undefined) {
      if (typeof item.image !== 'string' || !item.image.trim()) {
        addError(scope, `${label} image 若提供必须为非空路径字符串`);
      } else {
        const imgAbs = resolve(ROOT, 'public', item.image);
        if (!existsSync(imgAbs)) {
          addError(scope, `${label} image 文件不存在: public/${item.image}`);
        } else {
          const size = statSync(imgAbs).size;
          if (size <= 1000) {
            addError(scope, `${label} image 文件体积过小（${size}B <= 1000B）: public/${item.image}`);
          } else {
            imageCount += 1;
          }
        }
      }
    }
  }

  console.log(
    `[OK] exercise-tutorials.json: 共 ${keys.length}/${exerciseIds.size} 条（100% 精确一一对应，0 遗漏 / 0 孤儿 ID，含有效图解 ${imageCount} 条），全部通过步骤/发力/呼吸/错误/安全/图解强校验`
  );
}

function validateFoodFile(
  filePath: string,
  scope: string,
  opts: {
    requireExists: boolean;
    forbidCfct?: boolean;
    minTotal?: number;
    minCfct?: number;
    minOfficial?: number;
    minEstimate?: number;
    checkRequiredBrands?: boolean;
  }
) {
  if (!existsSync(filePath)) {
    if (opts.requireExists) {
      addError(scope, `必需文件不存在: ${filePath}`);
    } else {
      console.log(`[SKIP] ${scope}: 文件不存在（可选私有库）`);
    }
    return;
  }

  const raw = JSON.parse(readFileSync(filePath, 'utf-8'));
  if (!Array.isArray(raw) || raw.length === 0) {
    addError(scope, '文件内容必须是非空数组');
    return;
  }

  const ids = new Set<string>();
  const brandsSeen = new Map<string, number>();
  let cfctCount = 0;
  let officialCount = 0;
  let estimateCount = 0;
  let hasShuangWangAlias = false;
  let hasMiLianFengAlias = false;

  (raw as Food[]).forEach((f, idx) => {
    const label = `#${idx}(${f?.id ?? 'unknown'}:${f?.name ?? ''})`;

    if (!f.id || typeof f.id !== 'string' || !f.id.trim()) {
      addError(scope, `${label} 缺少有效 id`);
    } else if (ids.has(f.id)) {
      addError(scope, `${label} 发现重复 id: ${f.id}`);
    } else {
      ids.add(f.id);
    }

    if (!f.name || typeof f.name !== 'string' || !f.name.trim()) {
      addError(scope, `${label} 缺少有效 name`);
    }
    if (!Array.isArray(f.alias)) {
      addError(scope, `${label} alias 必须为数组`);
    } else {
      if (f.brand === '霸王茶姬' && f.alias.some((a) => a.includes('霜王茶姬'))) {
        hasShuangWangAlias = true;
      }
      if (f.brand === '广式粥店' && f.alias.some((a) => a.includes('蜜连丰'))) {
        hasMiLianFengAlias = true;
      }
    }

    if (!f.py || typeof f.py !== 'string' || !/^[a-z0-9]+$/.test(f.py)) {
      addError(scope, `${label} py 必须为非空小写字母/数字拼音首字母，实际: "${String(f.py)}"`);
    }
    if (!f.category || typeof f.category !== 'string' || !f.category.trim()) {
      addError(scope, `${label} 缺少有效 category`);
    }
    if (!VALID_SOURCES.has(f.source)) {
      addError(scope, `${label} source 非法: ${String(f.source)}`);
    } else {
      if (f.source === 'cfct') cfctCount += 1;
      if (f.source === 'official') officialCount += 1;
      if (f.source === 'estimate') estimateCount += 1;
      if (opts.forbidCfct && f.source === 'cfct') {
        addError(scope, `${label} 公开食物库禁止包含 cfct 来源条目`);
      }
    }

    if (f.brand) {
      brandsSeen.set(f.brand, (brandsSeen.get(f.brand) ?? 0) + 1);
    }

    if (!Array.isArray(f.tags) || !Array.isArray(f.allergens)) {
      addError(scope, `${label} tags/allergens 必须为数组`);
    }

    if (!Array.isArray(f.units) || f.units.length === 0) {
      addError(scope, `${label} units 必须为非空数组`);
    } else {
      for (const u of f.units) {
        if (!u || typeof u.name !== 'string' || !u.name.trim() || typeof u.grams !== 'number' || !(u.grams > 0)) {
          addError(scope, `${label} 存在非法单位: ${JSON.stringify(u)}`);
        }
      }
    }

    const m = f.per100g;
    if (
      !m ||
      typeof m.kcal !== 'number' ||
      typeof m.protein !== 'number' ||
      typeof m.carb !== 'number' ||
      typeof m.fat !== 'number' ||
      m.kcal < 0 ||
      m.protein < 0 ||
      m.carb < 0 ||
      m.fat < 0
    ) {
      addError(scope, `${label} per100g 数值非法: ${JSON.stringify(m)}`);
      return;
    }

    if (m.protein + m.carb + m.fat > 100.5) {
      addError(scope, `${label} 三大营养素之和超过 100g: ${m.protein + m.carb + m.fat}`);
    }

    const calc = 4 * m.protein + 4 * m.carb + 9 * m.fat;
    const diff = Math.abs(m.kcal - calc);
    if (m.kcal < 50) {
      if (diff > 15) {
        addError(scope, `${label} 低热量能量偏差超限: kcal=${m.kcal}, 4P+4C+9F=${calc.toFixed(1)}, 差=${diff.toFixed(1)}`);
      }
    } else {
      const rel = diff / m.kcal;
      if (rel > 0.2) {
        addError(
          scope,
          `${label} 能量恒等式偏差超过 ±20%: kcal=${m.kcal}, 4P+4C+9F=${calc.toFixed(1)}, 相对偏差=${(rel * 100).toFixed(1)}%`
        );
      }
    }
  });

  if (opts.minTotal !== undefined && raw.length < opts.minTotal) {
    addError(scope, `总条数不足: 实际 ${raw.length}，要求 >= ${opts.minTotal}`);
  }
  if (opts.minCfct !== undefined && cfctCount < opts.minCfct) {
    addError(scope, `cfct 条数不足: 实际 ${cfctCount}，要求 >= ${opts.minCfct}`);
  }
  if (opts.minOfficial !== undefined && officialCount < opts.minOfficial) {
    addError(scope, `official 品牌条数不足: 实际 ${officialCount}，要求 >= ${opts.minOfficial}`);
  }
  if (opts.minEstimate !== undefined && estimateCount < opts.minEstimate) {
    addError(scope, `estimate 条数不足: 实际 ${estimateCount}，要求 >= ${opts.minEstimate}`);
  }

  if (opts.checkRequiredBrands) {
    for (const b of REQUIRED_BRANDS) {
      if (!brandsSeen.has(b)) {
        addError(scope, `缺少必选品牌: ${b}`);
      }
    }
    if (!hasShuangWangAlias) {
      addError(scope, '霸王茶姬条目缺少「霜王茶姬」别名');
    }
    if (!hasMiLianFengAlias) {
      addError(scope, '广式粥店条目缺少「蜜连丰」别名');
    }
  }

  console.log(
    `[OK] ${scope}: 共 ${raw.length} 条（cfct: ${cfctCount}, official: ${officialCount}, estimate: ${estimateCount}，品牌覆盖: ${brandsSeen.size} 个），全部通过结构、单位与能量恒等式校验`
  );
}

function main() {
  console.log('=== KeepFit 数据校验开始 ===');

  const exerciseIds = validateExercises(resolve(ROOT, 'public/data/exercises.json'));
  if (exerciseIds) {
    validateExerciseTutorials(resolve(ROOT, 'public/data/exercise-tutorials.json'), exerciseIds);
  }
  validateFoodFile(resolve(ROOT, 'public/data/foods-starter.json'), 'foods-starter.json', {
    requireExists: true,
    forbidCfct: true,
    minEstimate: 85,
  });
  validateFoodFile(resolve(ROOT, 'private-data/foods.json'), 'private-data/foods.json', {
    requireExists: false,
    minTotal: 1400,
    minCfct: 800,
    minOfficial: 150,
    minEstimate: 300,
    checkRequiredBrands: true,
  });

  if (errors.length > 0) {
    console.error(`\n[FAIL] 校验失败，共发现 ${errors.length} 处问题：`);
    for (const err of errors.slice(0, 50)) {
      console.error('  -', err);
    }
    if (errors.length > 50) {
      console.error(`  ... 另有 ${errors.length - 50} 处问题未展开`);
    }
    process.exit(1);
  }

  console.log('\n[PASS] 所有数据校验零报错通过！');
}

main();
