import type { DailyBudget, GoalMode, Profile } from '@/types/models'

export const GOAL_MODE_DELTA: Record<GoalMode, number> = {
  cut: -400,
  bulk: 250,
  maintain: 0,
}

export const PROTEIN_PER_KG_BY_MODE: Record<GoalMode, number> = {
  cut: 2.0,
  bulk: 1.8,
  maintain: 1.6,
}

export const MIN_TARGET_KCAL = 1200

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * Mifflin-St Jeor 基础代谢率 (BMR) 计算公式：
 * 男：10W + 6.25H - 5A + 5
 * 女：10W + 6.25H - 5A - 161
 */
export function calcBmr(
  profile: Pick<Profile, 'sex' | 'birthYear' | 'heightCm'>,
  weightKg: number,
  currentYear: number = new Date().getFullYear(),
): number {
  const age = Math.max(10, Math.min(120, currentYear - profile.birthYear))
  const sexOffset = profile.sex === 'male' ? 5 : -161
  const bmr = 10 * weightKg + 6.25 * profile.heightCm - 5 * age + sexOffset
  return Math.round(bmr)
}

export interface CalcDailyBudgetParams {
  profile: Profile
  weightKg: number
  mode: GoalMode
  exerciseNetKcal: number
  exerciseGrossKcal: number
  consumed: {
    kcal: number
    protein: number
    carb: number
    fat: number
  }
  currentYear?: number
}

export function calcDailyBudget(params: CalcDailyBudgetParams): DailyBudget {
  const {
    profile,
    weightKg,
    mode,
    exerciseNetKcal,
    exerciseGrossKcal,
    consumed,
    currentYear,
  } = params

  const bmr = calcBmr(profile, weightKg, currentYear)
  const baseTdee = Math.round(bmr * profile.neatLevel)
  const modeDelta = GOAL_MODE_DELTA[mode]

  const targetKcal =
    profile.kcalOverride !== undefined && Number.isFinite(profile.kcalOverride)
      ? Math.round(profile.kcalOverride)
      : Math.max(MIN_TARGET_KCAL, Math.round(baseTdee + exerciseNetKcal + modeDelta))

  const proteinG =
    profile.proteinOverride !== undefined && Number.isFinite(profile.proteinOverride)
      ? Math.round(profile.proteinOverride)
      : Math.round(weightKg * PROTEIN_PER_KG_BY_MODE[mode])

  const fatG = Math.max(Math.round(weightKg * 0.8), Math.round((targetKcal * 0.25) / 9))
  const carbG = Math.max(0, Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4))

  const consumedKcal = Math.round(consumed.kcal)
  const remainingKcal = Math.round(targetKcal - consumed.kcal)

  return {
    bmr,
    baseTdee,
    exerciseNetKcal: Math.round(exerciseNetKcal),
    exerciseGrossKcal: Math.round(exerciseGrossKcal),
    targetKcal,
    proteinG,
    carbG,
    fatG,
    consumedKcal,
    consumedProteinG: round1(consumed.protein),
    consumedCarbG: round1(consumed.carb),
    consumedFatG: round1(consumed.fat),
    remainingKcal,
  }
}
