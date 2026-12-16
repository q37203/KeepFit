import type { FoodSource, GoalMode, Intensity, MealType, MuscleGroup } from '@/types/models'

export type MuscleRegionGroup = 'upper' | 'core' | 'lower'
export type BodyViewSide = 'front' | 'back' | 'both'

export interface MuscleMeta {
  id: MuscleGroup
  name: string
  shortName: string
  group: MuscleRegionGroup
  groupName: string
  view: BodyViewSide
  order: number
}

export const MUSCLES: readonly MuscleMeta[] = [
  { id: 'chest', name: '胸部', shortName: '胸', group: 'upper', groupName: '上肢', view: 'front', order: 1 },
  { id: 'back', name: '背部', shortName: '背', group: 'upper', groupName: '上肢', view: 'back', order: 2 },
  { id: 'shoulders', name: '肩部', shortName: '肩', group: 'upper', groupName: '上肢', view: 'both', order: 3 },
  { id: 'biceps', name: '肱二头肌', shortName: '二头', group: 'upper', groupName: '上肢', view: 'front', order: 4 },
  { id: 'triceps', name: '肱三头肌', shortName: '三头', group: 'upper', groupName: '上肢', view: 'back', order: 5 },
  { id: 'forearms', name: '前臂', shortName: '前臂', group: 'upper', groupName: '上肢', view: 'front', order: 6 },
  { id: 'core', name: '核心 / 腹部', shortName: '核心', group: 'core', groupName: '核心', view: 'front', order: 7 },
  { id: 'glutes', name: '臀部', shortName: '臀', group: 'lower', groupName: '下肢', view: 'back', order: 8 },
  { id: 'quads', name: '股四头肌', shortName: '大腿前', group: 'lower', groupName: '下肢', view: 'front', order: 9 },
  { id: 'hamstrings', name: '腘绳肌 / 腿后侧', shortName: '大腿后', group: 'lower', groupName: '下肢', view: 'back', order: 10 },
  { id: 'calves', name: '小腿', shortName: '小腿', group: 'lower', groupName: '下肢', view: 'back', order: 11 },
] as const

export const MUSCLE_ORDER: readonly MuscleGroup[] = MUSCLES.map((m) => m.id)

export const MUSCLE_MAP: Record<MuscleGroup, MuscleMeta> = MUSCLES.reduce(
  (acc, item) => {
    acc[item.id] = item
    return acc
  },
  {} as Record<MuscleGroup, MuscleMeta>,
)

export const MUSCLE_LABELS: Record<MuscleGroup, string> = MUSCLES.reduce(
  (acc, item) => {
    acc[item.id] = item.name
    return acc
  },
  {} as Record<MuscleGroup, string>,
)

export const MUSCLE_GROUPS: ReadonlyArray<{
  key: MuscleRegionGroup
  name: string
  muscles: MuscleGroup[]
}> = [
  {
    key: 'upper',
    name: '上肢',
    muscles: ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms'],
  },
  {
    key: 'core',
    name: '核心',
    muscles: ['core'],
  },
  {
    key: 'lower',
    name: '下肢',
    muscles: ['glutes', 'quads', 'hamstrings', 'calves'],
  },
]

export function getMuscleName(muscle: MuscleGroup): string {
  return MUSCLE_MAP[muscle]?.name ?? muscle
}

export type EquipmentId = 'gym' | 'dumbbell' | 'pullup_bar' | 'band' | 'bodyweight' | 'outdoor'

export interface EquipmentOption {
  id: EquipmentId
  name: string
  description: string
}

export const EQUIPMENT_OPTIONS: readonly EquipmentOption[] = [
  { id: 'gym', name: '健身房器械', description: '杠铃、龙门架、固定器械、跑步机等' },
  { id: 'dumbbell', name: '哑铃', description: '居家或健身房可调/固定哑铃' },
  { id: 'pullup_bar', name: '单杠 / 引体架', description: '门框单杠、龙门单杠或公园双杠' },
  { id: 'band', name: '弹力带', description: '阻力带、弹力圈等轻便器械' },
  { id: 'bodyweight', name: '徒手 / 瑜伽垫', description: '无需器械，居家随时可练' },
  { id: 'outdoor', name: '户外 / 场地', description: '操场、公园跑道、泳池、球场等' },
] as const

export const EQUIPMENT_LABELS: Record<string, string> = EQUIPMENT_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item.name
    return acc
  },
  {} as Record<string, string>,
)

export function getEquipmentName(equipmentId: string): string {
  return EQUIPMENT_LABELS[equipmentId] ?? equipmentId
}

export const MEAL_OPTIONS: ReadonlyArray<{ id: MealType; name: string }> = [
  { id: 'breakfast', name: '早餐' },
  { id: 'lunch', name: '午餐' },
  { id: 'dinner', name: '晚餐' },
  { id: 'snack', name: '加餐' },
]

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐',
}

export const GOAL_MODE_OPTIONS: ReadonlyArray<{
  id: GoalMode
  name: string
  deltaText: string
  description: string
}> = [
  { id: 'cut', name: '减脂', deltaText: '-400 kcal', description: '温和热量缺口，高蛋白保肌' },
  { id: 'maintain', name: '维持', deltaText: '±0 kcal', description: '保持体重与当前体能状态' },
  { id: 'bulk', name: '增肌', deltaText: '+250 kcal', description: '小幅热量盈余，控制脂肪增长' },
]

export const INTENSITY_LABELS: Record<Intensity, string> = {
  low: '低强度',
  mid: '中等强度',
  high: '高强度',
}

export const FOOD_SOURCE_LABELS: Record<FoodSource, string> = {
  cfct: '成分表',
  estimate: '估算',
  official: '官方',
  custom: '自定义',
}

export const NEAT_LEVEL_OPTIONS: ReadonlyArray<{
  value: 1.2 | 1.375 | 1.55
  label: string
  description: string
}> = [
  { value: 1.2, label: '久坐办公 (×1.2)', description: '日常以坐姿为主，步数 < 5000' },
  { value: 1.375, label: '轻度活动 (×1.375)', description: '通勤步行、日常家务，步数 5000–8000' },
  { value: 1.55, label: '中度活动 (×1.55)', description: '经常站立走动或体力工作，步数 > 8000' },
]
