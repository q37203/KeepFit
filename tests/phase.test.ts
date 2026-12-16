import { describe, expect, it } from 'vitest'
import { evaluatePhaseStatus } from '@/core/phase'
import type { Phase } from '@/types/models'

const phase1: Phase = {
  id: 'ph1',
  order: 1,
  name: '12周减脂期',
  mode: 'cut',
  focus: ['chest', 'core'],
  startDate: '2026-01-01',
  weeks: 12,
  updatedAt: 1,
}

const phase2: Phase = {
  id: 'ph2',
  order: 2,
  name: '8周增肌期',
  mode: 'bulk',
  focus: ['back', 'shoulders', 'quads'],
  startDate: '2026-04-01',
  weeks: 8,
  updatedAt: 2,
}

describe('phase 长期阶段规划评估测试', () => {
  it('空阶段列表返回默认空状态', () => {
    const status = evaluatePhaseStatus([], '2026-04-16')
    expect(status.activePhase).toBeNull()
    expect(status.isExpired).toBe(false)
    expect(status.nextPhase).toBeNull()
  })

  it('进行中阶段正确计算当前第几周、剩余天数与下一阶段', () => {
    // 2026-01-01 开始，12周 = 84天（截止 2026-03-25）
    // 2026-01-15 是第 15 天（diff=14 -> 第 3 周第 1 天）
    const status = evaluatePhaseStatus([phase2, phase1], '2026-01-15')
    expect(status.activePhase?.id).toBe('ph1')
    expect(status.currentWeek).toBe(3)
    expect(status.totalWeeks).toBe(12)
    expect(status.daysRemaining).toBe(70)
    expect(status.isExpired).toBe(false)
    expect(status.nextPhase?.id).toBe('ph2')
  })

  it('已到期但下一阶段尚未开始时，标记 isExpired=true 并指向 nextPhase', () => {
    // phase1 截止 2026-03-25，phase2 开始 2026-04-01，今天 2026-03-28 处于到期空档
    const status = evaluatePhaseStatus([phase1, phase2], '2026-03-28')
    expect(status.activePhase?.id).toBe('ph1')
    expect(status.isExpired).toBe(true)
    expect(status.daysRemaining).toBe(0)
    expect(status.nextPhase?.id).toBe('ph2')
  })

  it('自动忽略软删除阶段，且全部到期时返回最近到期阶段', () => {
    const deletedPhase: Phase = { ...phase2, deleted: true }
    const status = evaluatePhaseStatus([phase1, deletedPhase], '2026-05-01')
    expect(status.activePhase?.id).toBe('ph1')
    expect(status.isExpired).toBe(true)
    expect(status.nextPhase).toBeNull()
  })
})
