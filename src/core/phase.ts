import dayjs from 'dayjs'
import type { Phase, PhaseStatus } from '@/types/models'

/**
 * 评估长期阶段规划的当前执行状态：
 * - 活跃阶段（进行中或最近刚到期）
 * - 当前第几周 / 总周数
 * - 剩余天数 / 是否已到期
 * - 下一个待接续阶段
 */
export function evaluatePhaseStatus(phases: Phase[], todayDate: string): PhaseStatus {
  const activeList = phases
    .filter((p) => !p.deleted)
    .sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order
      return a.startDate.localeCompare(b.startDate)
    })

  if (activeList.length === 0) {
    return {
      activePhase: null,
      currentWeek: 0,
      totalWeeks: 0,
      daysRemaining: 0,
      isExpired: false,
      nextPhase: null,
    }
  }

  const today = dayjs(todayDate).startOf('day')

  const ranges = activeList.map((phase) => {
    const totalWeeks = Math.max(1, Math.round(phase.weeks))
    const totalDays = totalWeeks * 7
    const start = dayjs(phase.startDate).startOf('day')
    const end = start.add(totalDays - 1, 'day')
    return { phase, totalWeeks, totalDays, start, end }
  })

  // 1. 优先匹配当前日期落在 [start, end] 内的进行中阶段
  const runningIdx = ranges.findIndex(
    (r) => !today.isBefore(r.start, 'day') && !today.isAfter(r.end, 'day'),
  )

  if (runningIdx !== -1) {
    const current = ranges[runningIdx]!
    const elapsedDays = today.diff(current.start, 'day')
    const currentWeek = Math.min(current.totalWeeks, Math.floor(elapsedDays / 7) + 1)
    const daysRemaining = Math.max(0, current.end.diff(today, 'day') + 1)
    const nextPhase = ranges[runningIdx + 1]?.phase ?? null

    return {
      activePhase: current.phase,
      currentWeek,
      totalWeeks: current.totalWeeks,
      daysRemaining,
      isExpired: false,
      nextPhase,
    }
  }

  // 2. 若没有正在进行的阶段，找最近一个已到期阶段（end < today）
  let lastExpiredIdx = -1
  for (let i = 0; i < ranges.length; i++) {
    if (today.isAfter(ranges[i]!.end, 'day')) {
      lastExpiredIdx = i
    }
  }

  if (lastExpiredIdx !== -1) {
    const expired = ranges[lastExpiredIdx]!
    const nextPhase = ranges[lastExpiredIdx + 1]?.phase ?? null
    return {
      activePhase: expired.phase,
      currentWeek: expired.totalWeeks,
      totalWeeks: expired.totalWeeks,
      daysRemaining: 0,
      isExpired: true,
      nextPhase,
    }
  }

  // 3. 所有阶段均尚未开始（start > today）
  const upcoming = ranges[0]!
  return {
    activePhase: null,
    currentWeek: 0,
    totalWeeks: upcoming.totalWeeks,
    daysRemaining: upcoming.start.diff(today, 'day'),
    isExpired: false,
    nextPhase: upcoming.phase,
  }
}
