<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
        <button class="btn" type="button" @click="batchConfirm">
          批量提交确认
        </button>
        <button class="btn" type="button" @click="resetCurrentModule">
          重置本模块
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
      <article v-if="domainStats" class="stat-card">
        <span class="stat-label">性能等级</span>
        <strong class="stat-value" :class="perfClass">{{ perfLabel }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <div v-if="domainStatsText" class="tr-summary" style="padding: 12px 16px; border-radius: 8px; margin-bottom: 12px;">
      <p style="margin: 0; font-size: 13px;">{{ domainStatsText }}</p>
    </div>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="showEvidence" class="modal-backdrop" data-testid="evidence-modal">
      <div class="modal modal-wide">
        <h3>核对时序证据 · {{ evidenceRow?.['登记编号'] }}</h3>
        <p class="page-desc">
          资源路径「{{ evidencePath }}」。以下是同地址的真实请求时序，按唯一请求编号定份；
          同地址的两次实际请求互相独立，已被其他登记引用的传输不能在本页重复计入等待。
        </p>
        <p v-if="evidenceError" class="error-text" data-testid="evidence-blocked">{{ evidenceError }}</p>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>请求编号</th>
                <th>发起页面</th>
                <th>发起时刻</th>
                <th>总耗时</th>
                <th>响应状态</th>
                <th>证据状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="candidate in evidenceCandidates" :key="String(candidate.id)" :data-testid="`evidence-candidate-${candidate[REQUEST_ID_FIELD]}`">
                <td>{{ candidate[REQUEST_ID_FIELD] }}</td>
                <td>{{ candidate['发起页面'] }}</td>
                <td>{{ candidate['发起时刻'] }}ms</td>
                <td>{{ candidate['总耗时'] }}ms</td>
                <td>{{ candidate['响应状态'] }}</td>
                <td>
                  <span v-if="candidate.occupied" class="fail-tag">已被 {{ candidate.occupiedBy }} 引用</span>
                  <span v-else class="pass-tag">待引用</span>
                </td>
                <td>
                  <button
                    class="link"
                    type="button"
                    :data-testid="`consume-${candidate[REQUEST_ID_FIELD]}`"
                    @click="consume(candidate)"
                  >
                    消费该次时序
                  </button>
                </td>
              </tr>
              <tr v-if="!evidenceCandidates.length">
                <td colspan="7" class="empty-state">
                  本次采集没有捕获该资源的请求时序，无法提供同次证据，可先标记待核。
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" @click="markPending" data-testid="evidence-mark-pending">标记待核</button>
          <button class="btn ghost" type="button" @click="showEvidence = false">关闭</button>
        </div>
      </div>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  batchRunAction,
  resetModule,
  generateCrossModuleReport,
  listEvidenceCandidates,
  consumeEvidence,
  markEvidencePending,
  type EvidenceCandidate,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import { domainFor } from '@/domain'
import { REQUEST_ID_FIELD } from '@/data/waterfall-seed'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

// 时序证据核对弹窗：仅配置了 evidence 的模块（慢资源）会用到。
const showEvidence = ref(false)
const evidenceRow = ref<EntryRow | null>(null)
const evidenceCandidates = ref<EvidenceCandidate[]>([])
const evidencePath = ref('')
const evidenceError = ref('')

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])

const domainStats = computed(() => {
  try {
    const domain = domainFor(meta.key)
    if (typeof domain.calculateStats === 'function') {
      return domain.calculateStats(rows.value)
    }
    return null
  } catch {
    return null
  }
})

const domainStatsText = computed(() => {
  const ds = domainStats.value
  if (!ds) return ''
  const lines: string[] = []
  for (const [key, value] of Object.entries(ds)) {
    if (typeof value === 'number') {
      const label = key.replace(/([A-Z])/g, ' $1').trim()
        .replace(/^./, (s: string) => s.toUpperCase())
      lines.push(`${label}: ${Math.round(value)}`)
    } else if (typeof value === 'string' && value) {
      lines.push(`${key}: ${value}`)
    }
  }
  return lines.slice(0, 5).join(' ｜ ')
})

const perfLabel = computed(() => {
  const ds = domainStats.value as Record<string, unknown> | null
  if (!ds) return '—'
  try {
    const domain = domainFor(meta.key) as Record<string, unknown>
    if (typeof domain.classifyPerformance === 'function' && ds.avgLoadTime !== undefined) {
      const level = (domain.classifyPerformance as (v: number) => string)(ds.avgLoadTime as number)
      const labels: Record<string, string> = { excellent: '优秀', good: '良好', needs_improvement: '需改进', poor: '差' }
      return labels[level] ?? level
    }
    if (typeof domain.classifyLcpPerformance === 'function' && ds.avgLcpTime !== undefined) {
      return (domain.classifyLcpPerformance as (v: number) => string)(ds.avgLcpTime as number)
    }
    if (typeof domain.classifyFcpPerformance === 'function' && ds.avgFcpTime !== undefined) {
      return (domain.classifyFcpPerformance as (v: number) => string)(ds.avgFcpTime as number)
    }
  } catch { /* noop */ }
  return '—'
})

const perfClass = computed(() => {
  const label = perfLabel.value
  if (label === '优秀' || label === 'good') return 'pass-tag'
  if (label === '良好' || label === 'normal' || label === 'needs_improvement') return 'warn-tag'
  if (label === '差' || label === 'poor') return 'fail-tag'
  return ''
})

const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  // 证据核对动作打开证据选择器，由经办人挑选同一次真实请求，不直接走状态机。
  if (meta.evidence && action === meta.evidence.action) {
    openEvidence(row)
    return
  }
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

function openEvidence(row: EntryRow) {
  evidenceError.value = ''
  const payload = listEvidenceCandidates(meta.key, Number(row.id))
  if (!payload.ok) {
    errorMessage.value = payload.message
    return
  }
  evidenceRow.value = row
  evidenceCandidates.value = payload.candidates
  evidencePath.value = payload.resourcePath
  showEvidence.value = true
}

async function consume(candidate: EvidenceCandidate) {
  if (!evidenceRow.value) return
  evidenceError.value = ''
  const result = consumeEvidence(meta.key, Number(evidenceRow.value.id), String(candidate[REQUEST_ID_FIELD]))
  if (!result.ok) {
    // 受阻时保留弹窗：让经办人同时看到发起请求的那一次和受阻的操作结果。
    evidenceError.value = result.message
    return
  }
  showEvidence.value = false
  errorMessage.value = result.message
  await reload()
}

async function markPending() {
  if (!evidenceRow.value) return
  const result = markEvidencePending(meta.key, Number(evidenceRow.value.id))
  if (!result.ok) {
    evidenceError.value = result.message
    return
  }
  showEvidence.value = false
  errorMessage.value = result.message
  await reload()
}

async function batchConfirm() {
  errorMessage.value = ''
  try {
    const result = await batchRunAction(meta.key, '提交确认')
    errorMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '批量确认失败'
  }
}

async function resetCurrentModule() {
  if (confirm(`确定要重置${meta.name}模块为初始示例数据吗？`)) {
    resetModule(meta.key)
    await reload()
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>