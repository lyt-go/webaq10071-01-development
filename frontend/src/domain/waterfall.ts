import type { EntryRow } from '@/data/types'
import {
  EVIDENCE_FREE,
  EVIDENCE_OWNER_FIELD,
  EVIDENCE_STATUS_FIELD,
  REQUEST_ID_FIELD,
  REQUEST_PATH_FIELD,
} from '@/data/waterfall-seed'

export const MODULE = 'waterfall'
export const ENTITY = '资源请求'
export const NAME = '资源瀑布'
export const FIELDS = [
  REQUEST_ID_FIELD, REQUEST_PATH_FIELD, '请求方法', '资源类型', '发起页面', '发起时刻',
  '排队耗时', 'DNS耗时', 'TCP耗时', 'TLS耗时', '等待耗时', '下载耗时', '总耗时', '结束时刻',
  '响应状态', '请求优先级', EVIDENCE_STATUS_FIELD, EVIDENCE_OWNER_FIELD,
]
export const STATUS_ORDER = ['已采集']
export const ACTION_RULES: Record<string, string> = {}

// 瀑布数据是生产浏览器采集的只读时序，工作台不允许手工登记或改状态。
export function validate(_values: Record<string, string>): string[] {
  return ['资源瀑布为采集数据，不支持手工登记']
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}时序瀑布`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

export interface WaterfallStats {
  totalRequests: number
  freeEvidence: number
  usedEvidence: number
  avgTotalTime: number
  slowRequests: number
  failedRequests: number
}

export function calculateStats(rows: EntryRow[]): WaterfallStats {
  const times = rows.map((row) => Number(row['总耗时'])).filter((t) => !isNaN(t) && t >= 0)
  return {
    totalRequests: rows.length,
    freeEvidence: rows.filter((row) => row[EVIDENCE_STATUS_FIELD] === EVIDENCE_FREE).length,
    usedEvidence: rows.filter((row) => row[EVIDENCE_STATUS_FIELD] === '已引用').length,
    avgTotalTime: times.length ? Math.round(times.reduce((s, v) => s + v, 0) / times.length) : 0,
    slowRequests: rows.filter((row) => Number(row['总耗时']) > 2000).length,
    failedRequests: rows.filter((row) => Number(row['响应状态']) >= 400).length,
  }
}

// 证据匹配只按资源路径（地址）筛候选，真正消费时以唯一请求编号定份，
// 因此同一地址的两次实际请求始终是两条互相独立的证据。
export function findEvidenceCandidates(rows: EntryRow[], resourcePath: string): EntryRow[] {
  const path = resourcePath.trim()
  if (!path) return []
  return rows.filter((row) => String(row[REQUEST_PATH_FIELD] ?? '') === path)
}

export function isEvidenceUsed(row: EntryRow): boolean {
  return row[EVIDENCE_STATUS_FIELD] !== EVIDENCE_FREE
}
