/**
 * 按力量训练总组数估算有效训练时长（分钟），最少 5 分钟
 */
export function estimateStrengthDurationMin(setsCount: number): number {
  const safeSets = Number.isFinite(setsCount) ? Math.max(0, setsCount) : 0
  return Math.max(5, Math.round(safeSets * 2.5))
}

/**
 * 基于 MET 计算运动毛消耗与净消耗（扣除 1 MET 静息消耗，避免与基础代谢重复计算）
 */
export function calcExerciseKcal(
  met: number,
  weightKg: number,
  durationMin: number,
): { kcalGross: number; kcalNet: number } {
  if (
    !Number.isFinite(met) ||
    !Number.isFinite(weightKg) ||
    !Number.isFinite(durationMin) ||
    met <= 0 ||
    weightKg <= 0 ||
    durationMin <= 0
  ) {
    return { kcalGross: 0, kcalNet: 0 }
  }

  const hours = durationMin / 60
  const kcalGross = Math.round(met * weightKg * hours)
  const kcalNet = Math.round(Math.max(0, met - 1) * weightKg * hours)

  return { kcalGross, kcalNet }
}
