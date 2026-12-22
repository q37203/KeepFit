import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import type { Food, FoodSource } from '../src/types/models';
import type { RawBrandFoodTuple, RawDish, RawFoodTuple } from '../data-src/types';
import { CFCT_GRAINS } from '../data-src/cfct-grains';
import { CFCT_MEATS } from '../data-src/cfct-meats';
import { CFCT_SEAFOOD } from '../data-src/cfct-seafood';
import { CFCT_SOY_DAIRY } from '../data-src/cfct-soy-dairy';
import { CFCT_VEGGIES } from '../data-src/cfct-veggies';
import { CFCT_FRUITS } from '../data-src/cfct-fruits';
import { CFCT_NUTS_OILS } from '../data-src/cfct-nuts-oils';
import { CFCT_CONDIMENTS_SNACKS } from '../data-src/cfct-condiments-snacks';
import { STARTER_FOODS } from '../data-src/starter-foods';
import { BRAND_WESTERN_FASTFOOD } from '../data-src/brands/western-fastfood';
import { BRAND_CHINESE_FASTFOOD } from '../data-src/brands/chinese-fastfood';
import { BRAND_NOODLES_RICE } from '../data-src/brands/noodles-rice';
import { BRAND_TEA_COFFEE } from '../data-src/brands/tea-coffee';
import { BRAND_LIGHT_CONVENIENCE } from '../data-src/brands/light-convenience';
import { BRAND_CANTONESE_DIMSUM } from '../data-src/brands/cantonese-dimsum';
import { BRAND_SNACKS } from '../data-src/brands/snacks';
import { BRAND_FITNESS_BRANDS } from '../data-src/brands/fitness-brands';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

/**
 * 为食物名称生成小写拼音首字母（如「米饭」-> "mf"，「鸡胸肉（生）」-> "jxr"）
 */
function makePinyinInitials(name: string): string {
  const primary = name
    .split(/[（(]/)[0]
    .split('/')[0]
    .trim();

  const source = primary || name;
  const initials = pinyin(source, {
    pattern: 'first',
    toneType: 'none',
    type: 'array',
    v: true,
  })
    .join('')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  return initials || 'food';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function tupleToFood(
  tuple: RawFoodTuple,
  source: FoodSource,
  sourceNote: string
): Food {
  const [id, name, alias, category, macros, units, tags, allergens, brand] = tuple;
  const [kcal, protein, carb, fat] = macros;

  const food: Food = {
    id,
    name,
    alias,
    py: makePinyinInitials(name),
    category,
    source,
    sourceNote,
    per100g: {
      kcal: Math.round(kcal),
      protein: round1(protein),
      carb: round1(carb),
      fat: round1(fat),
    },
    units: units.map(([uName, grams]) => ({ name: uName, grams })),
    tags,
    allergens,
  };

  if (brand) {
    food.brand = brand;
  }

  return food;
}

function brandTupleToFood(tuple: RawBrandFoodTuple): Food {
  const [id, name, alias, category, brand, source, macros, units, tags, allergens, sourceNote] = tuple;
  const [kcal, protein, carb, fat] = macros;

  const defaultNote =
    source === 'official'
      ? `参考 ${brand} 官方公开营养成分表折算`
      : `基于 ${brand} 广深标准份量与配料估算`;

  return {
    id,
    name,
    alias,
    py: makePinyinInitials(name),
    category,
    brand,
    source,
    sourceNote: sourceNote ?? defaultNote,
    per100g: {
      kcal: Math.round(kcal),
      protein: round1(protein),
      carb: round1(carb),
      fat: round1(fat),
    },
    units: units.map(([uName, grams]) => ({ name: uName, grams })),
    tags,
    allergens,
  };
}

function buildDishFood(dish: RawDish, baseMap: Map<string, Food>): Food {
  let rawWeight = 0;
  let totalKcal = 0;
  let totalProtein = 0;
  let totalCarb = 0;
  let totalFat = 0;
  const allergenSet = new Set<string>(dish.allergens ?? []);
  const mainNames: string[] = [];

  for (const ing of dish.ingredients) {
    const base = baseMap.get(ing.foodId);
    if (!base) {
      throw new Error(`菜式 ${dish.id} (${dish.name}) 引用了不存在的基础食材 ID: ${ing.foodId}`);
    }
    rawWeight += ing.grams;
    const factor = ing.grams / 100;
    totalKcal += base.per100g.kcal * factor;
    totalProtein += base.per100g.protein * factor;
    totalCarb += base.per100g.carb * factor;
    totalFat += base.per100g.fat * factor;
    for (const a of base.allergens) {
      allergenSet.add(a);
    }
    if (mainNames.length < 4) {
      mainNames.push(base.name.split(/[（(/]/)[0].trim());
    }
  }

  const cookedWeight = rawWeight * dish.yieldFactor;
  if (cookedWeight <= 0) {
    throw new Error(`菜式 ${dish.id} 成品克数无效: ${cookedWeight}`);
  }

  const scale = 100 / cookedWeight;
  const per100g = {
    kcal: Math.round(totalKcal * scale),
    protein: round1(totalProtein * scale),
    carb: round1(totalCarb * scale),
    fat: round1(totalFat * scale),
  };

  const note =
    dish.sourceNote ??
    `基于配料表估算（主要配料：${mainNames.join('、')}，出品率 ${Math.round(dish.yieldFactor * 100)}%）`;

  const food: Food = {
    id: dish.id,
    name: dish.name,
    alias: dish.alias,
    py: makePinyinInitials(dish.name),
    category: dish.category,
    source: 'estimate',
    sourceNote: note,
    per100g,
    units: dish.units.map(([uName, grams]) => ({ name: uName, grams })),
    tags: dish.tags,
    allergens: Array.from(allergenSet),
  };

  if (dish.brand) {
    food.brand = dish.brand;
  }

  return food;
}

function main() {
  const rawCfct: RawFoodTuple[] = [
    ...CFCT_GRAINS,
    ...CFCT_MEATS,
    ...CFCT_SEAFOOD,
    ...CFCT_SOY_DAIRY,
    ...CFCT_VEGGIES,
    ...CFCT_FRUITS,
    ...CFCT_NUTS_OILS,
    ...CFCT_CONDIMENTS_SNACKS,
  ];

  const cfctSourceNote = '参考《中国食物成分表》标准版及通用营养学数据校准，已通过能量恒等式校验';
  const cfctFoods = rawCfct.map((t) => tupleToFood(t, 'cfct', cfctSourceNote));

  const baseMap = new Map<string, Food>();
  for (const f of cfctFoods) {
    if (baseMap.has(f.id)) {
      throw new Error(`发现重复的基础食材 ID: ${f.id}`);
    }
    baseMap.set(f.id, f);
  }

  const dishesPath = resolve(ROOT, 'data-src/dishes.json');
  const rawDishes: RawDish[] = JSON.parse(readFileSync(dishesPath, 'utf-8'));
  const dishFoods = rawDishes.map((d) => buildDishFood(d, baseMap));

  const rawBrands: RawBrandFoodTuple[] = [
    ...BRAND_WESTERN_FASTFOOD,
    ...BRAND_CHINESE_FASTFOOD,
    ...BRAND_NOODLES_RICE,
    ...BRAND_TEA_COFFEE,
    ...BRAND_LIGHT_CONVENIENCE,
    ...BRAND_CANTONESE_DIMSUM,
    ...BRAND_SNACKS,
    ...BRAND_FITNESS_BRANDS,
  ];
  const brandFoods = rawBrands.map(brandTupleToFood);

  const fullFoods: Food[] = [...cfctFoods, ...dishFoods, ...brandFoods];

  const starterNote = 'KeepFit 开箱精简估算库（未配置私有完整食物库时的默认示例数据）';
  const starterFoods: Food[] = STARTER_FOODS.map((t) => tupleToFood(t, 'estimate', starterNote));

  const privateOut = resolve(ROOT, 'private-data/foods.json');
  const starterOut = resolve(ROOT, 'public/data/foods-starter.json');

  mkdirSync(dirname(privateOut), { recursive: true });
  mkdirSync(dirname(starterOut), { recursive: true });

  writeFileSync(privateOut, JSON.stringify(fullFoods, null, 2) + '\n', 'utf-8');
  writeFileSync(starterOut, JSON.stringify(starterFoods, null, 2) + '\n', 'utf-8');

  const officialCount = brandFoods.filter((f) => f.source === 'official').length;
  const brandEstCount = brandFoods.filter((f) => f.source === 'estimate').length;

  const brandStats = new Map<string, number>();
  for (const f of brandFoods) {
    if (f.brand) {
      brandStats.set(f.brand, (brandStats.get(f.brand) ?? 0) + 1);
    }
  }

  console.log('=== KeepFit 食物库构建完成 ===');
  console.log(
    `私有完整库 private-data/foods.json: 共 ${fullFoods.length} 条（cfct 基础食物 ${cfctFoods.length} 条 + 配方菜式 ${dishFoods.length} 条 + 广深品牌菜品 ${brandFoods.length} 条 [official ${officialCount} / estimate ${brandEstCount}]）`
  );
  console.log(`公开精简库 public/data/foods-starter.json: 共 ${starterFoods.length} 条（全部为 estimate）`);
  console.log(`品牌覆盖分布（共 ${brandStats.size} 个品牌/品类）：`);
  for (const [b, count] of brandStats.entries()) {
    console.log(`  - ${b}: ${count} 条`);
  }
}

main();
