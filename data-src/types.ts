export interface RawUnit {
  name: string;
  grams: number;
}

/**
 * Compact tuple for basic CFCT / starter food entries:
 * [id, name, alias, category, [kcal, protein, carb, fat], units, tags, allergens, brand?]
 */
export type RawFoodTuple = [
  id: string,
  name: string,
  alias: string[],
  category: string,
  macros: [kcal: number, protein: number, carb: number, fat: number],
  units: [name: string, grams: number][],
  tags: string[],
  allergens: string[],
  brand?: string
];

/**
 * Compact tuple for Guangdong/Shenzhen restaurant brand food entries:
 * [id, name, alias, category, brand, source, [kcal, protein, carb, fat], units, tags, allergens, sourceNote?]
 */
export type RawBrandFoodTuple = [
  id: string,
  name: string,
  alias: string[],
  category: string,
  brand: string,
  source: 'official' | 'estimate',
  macros: [kcal: number, protein: number, carb: number, fat: number],
  units: [name: string, grams: number][],
  tags: string[],
  allergens: string[],
  sourceNote?: string
];

export interface DishIngredient {
  foodId: string;
  grams: number;
}

export interface RawDish {
  id: string;
  name: string;
  alias: string[];
  category: string;
  brand?: string;
  /** Ratio of final cooked weight to sum of raw ingredient weights (e.g., 0.85 for stir-fry loss, 1.0 for mixed) */
  yieldFactor: number;
  ingredients: DishIngredient[];
  units: [name: string, grams: number][];
  tags: string[];
  allergens?: string[];
  sourceNote?: string;
}

export const U = {
  g: ['克', 1] as [string, number],
  ml: ['毫升', 1] as [string, number],
  bowlS: ['小碗', 150] as [string, number],
  bowlM: ['碗', 200] as [string, number],
  bowlL: ['大碗', 300] as [string, number],
  bowlPorridge: ['碗', 250] as [string, number],
  portion100: ['份(100g)', 100] as [string, number],
  portion150: ['份', 150] as [string, number],
  portion200: ['份', 200] as [string, number],
  portion250: ['份', 250] as [string, number],
  portion300: ['份', 300] as [string, number],
  spoon: ['勺', 15] as [string, number],
  tsp: ['茶匙', 5] as [string, number],
  tbsp: ['汤匙', 10] as [string, number],
  cup250: ['杯(250ml)', 250] as [string, number],
  can330: ['听(330ml)', 330] as [string, number],
  bottle500: ['瓶(500ml)', 500] as [string, number],
  handful: ['一把', 25] as [string, number],
  palm: ['巴掌大', 120] as [string, number],
  fist: ['拳头大', 150] as [string, number],
};
