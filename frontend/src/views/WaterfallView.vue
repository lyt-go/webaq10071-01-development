<template>
  <section class="page" data-module="waterfall">
    <header class="page-head">
      <div>
        <h2>资源瀑布</h2>
        <p class="page-desc">
          加载序列生产浏览器采集到的 {{ stats.totalRequests }} 笔资源请求时序，按发起时刻排列；
          全部来自本地采集副本，打开瀑布图不会对原资源发起新的网络请求。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" @click="resetWaterfall">重置采集副本</button>
      </div>
    </header>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">资源请求总数</span>
        <strong class="stat-value">{{ stats.totalRequests }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">待引用证据</span>
        <strong class="stat-value">{{ stats.freeEvidence }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已引用证据</span>
        <strong class="stat-value">{{ stats.usedEvidence }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">平均总耗时</span>
        <strong class="stat-value">{{ stats.avgTotalTime }}ms</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">失败请求</span>
        <strong class="stat-value">{{ stats.failedRequests }}</strong>
      </article>
    </div>

    <p class="waterfall-legend">
      <span class="phase-chip phase-queue">排队</span>
      <span class="phase-chip phase-dns">DNS</span>
      <span class="phase-chip phase-tcp">TCP</span>
      <span class="phase-chip phase-tls">TLS</span>
      <span class="phase-chip phase-wait">等待(TTFB)</span>
      <span class="phase-chip phase-download">下载</span>
      <span class="legend-item">已引用证据会在编号旁标记占用登记</span>
    </p>

    <form class="filter-bar" @submit.prevent="applyLocate">
      <label class="filter-item">
        <span>请求编号</span>
        <input v-model="filters.requestNo" data-testid="filter-请求编号" placeholder="如 REQ-0005，精确定位" />
      </label>
      <label class="filter-item">
        <span>资源路径</span>
        <input v-model="filters.path" data-testid="filter-资源路径" placeholder="按地址检索，含同地址多次请求" />
      </label>
      <label class="filter-item">
        <span>发起页面</span>
        <input v-model="filters.page" data-testid="filter-发起页面" placeholder="如 /products" />
      </label>
      <label class="filter-item">
        <span>资源类型</span>
        <select v-model="filters.type" data-testid="filter-资源类型">
          <option value="">全部类型</option>
          <option v-for="type in resourceTypes" :key="type" :value="type">{{ type }}</option>
        </select>
      </label>
      <button class="btn primary" data-testid="waterfall-query" type="submit">查询定位</button>
      <button class="btn ghost" type="button" @click="resetFilters">重置条件</button>
    </form>

    <p v-if="locateMessage" class="error-text" data-testid="locate-message">{{ locateMessage }}</p>

    <div class="table-scroll waterfall-scroll" data-testid="waterfall-chart">
      <table class="data-table waterfall-table">
        <thead>
          <tr>
            <th class="wf-col-id">请求编号</th>
            <th class="wf-col-path">资源路径</th>
            <th>类型</th>
            <th>发起页面</th>
            <th class="wf-col-bar">瀑布时序（ms）</th>
            <th>总耗时</th>
            <th>状态</th>
            <th>证据</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in visibleRows"
            :key="String(row.id)"
            :ref="(el) => bindRowEl(el as HTMLElement | null, String(row[REQUEST_ID_FIELD]))"
            class="waterfall-row"
            :class="{ selected: selectedNo === row[REQUEST_ID_FIELD] }"
            :data-testid="`waterfall-row-${row[REQUEST_ID_FIELD]}`"
            @click="selectRow(row)"
          >
            <td class="wf-col-id">
              {{ row[REQUEST_ID_FIELD] }}
              <span v-if="row[EVIDENCE_STATUS_FIELD] === '已引用'" class="used-tag" :data-testid="`used-${row[REQUEST_ID_FIELD]}`">
                已被 {{ row[EVIDENCE_OWNER_FIELD] }} 引用
              </span>
            </td>
            <td class="wf-col-path">{{ row[REQUEST_PATH_FIELD] }}</td>
            <td>{{ row['资源类型'] }}</td>
            <td>{{ row['发起页面'] }}</td>
            <td class="wf-col-bar">
              <div class="wf-track" :title="trackTitle(row)">
                <span class="wf-seg phase-queue" :style="segmentStyle(row, '排队耗时')"></span>
                <span class="wf-seg phase-dns" :style="segmentStyle(row, 'DNS耗时')"></span>
                <span class="wf-seg phase-tcp" :style="segmentStyle(row, 'TCP耗时')"></span>
                <span class="wf-seg phase-tls" :style="segmentStyle(row, 'TLS耗时')"></span>
                <span class="wf-seg phase-wait" :style="segmentStyle(row, '等待耗时')"></span>
                <span class="wf-seg phase-download" :style="segmentStyle(row, '下载耗时')"></span>
              </div>
            </td>
            <td>{{ row['总耗时'] }}ms</td>
            <td>
              <span :class="Number(row['响应状态']) >= 400 ? 'fail-tag' : 'pass-tag'">{{ row['响应状态'] }}</span>
            </td>
            <td>{{ row[EVIDENCE_STATUS_FIELD] === '已引用' ? `已引用·${row[EVIDENCE_OWNER_FIELD]}` : '待引用' }}</td>
          </tr>
          <tr v-if="!visibleRows.length">
            <td colspan="8" class="empty-state">没有匹配的资源请求时序</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="selected" class="wf-detail" data-testid="waterfall-detail">
      <header class="wf-detail-head">
        <h3>{{ selected[REQUEST_ID_FIELD] }} · 时序证据明细</h3>
        <button class="btn ghost" type="button" @click="selected = null">关闭明细</button>
      </header>
      <dl class="wf-detail-grid">
        <dt>资源路径</dt><dd>{{ selected[REQUEST_PATH_FIELD] }}</dd>
        <dt>请求方法</dt><dd>{{ selected['请求方法'] }}</dd>
        <dt>资源类型</dt><dd>{{ selected['资源类型'] }}</dd>
        <dt>发起页面</dt><dd>{{ selected['发起页面'] }}</dd>
        <dt>发起时刻</dt><dd>{{ selected['发起时刻'] }}ms</dd>
        <dt>结束时刻</dt><dd>{{ selected['结束时刻'] }}ms</dd>
        <dt>排队耗时</dt><dd>{{ selected['排队耗时'] }}ms</dd>
        <dt>DNS解析</dt><dd>{{ selected['DNS耗时'] }}ms</dd>
        <dt>TCP连接</dt><dd>{{ selected['TCP耗时'] }}ms</dd>
        <dt>TLS握手</dt><dd>{{ selected['TLS耗时'] }}ms</dd>
        <dt>等待(TTFB)</dt><dd>{{ selected['等待耗时'] }}ms</dd>
        <dt>下载耗时</dt><dd>{{ selected['下载耗时'] }}ms</dd>
        <dt>总耗时</dt><dd>{{ selected['总耗时'] }}ms</dd>
        <dt>响应状态</dt><dd>{{ selected['响应状态'] }}</dd>
        <dt>请求优先级</dt><dd>{{ selected['请求优先级'] }}</dd>
        <dt>证据状态</dt>
        <dd>
          {{ selected[EVIDENCE_STATUS_FIELD] === '已引用' ? `已引用，占用登记：${selected[EVIDENCE_OWNER_FIELD]}` : '待引用' }}
        </dd>
      </dl>
    </div>

    <footer class="page-foot">
      <span>共 {{ visibleRows.length }} / {{ rows.length }} 笔请求；时序证据以唯一请求编号定份，同地址多次请求互不混淆。</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'

import { listEntries, resetModule } from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import {
  EVIDENCE_OWNER_FIELD,
  EVIDENCE_STATUS_FIELD,
  REQUEST_ID_FIELD,
  REQUEST_PATH_FIELD,
  WATERFALL_MODULE_KEY,
} from '@/data/waterfall-seed'
import { calculateStats } from '@/domain/waterfall'

const rows = ref<EntryRow[]>([])
const selected = ref<EntryRow | null>(null)
const selectedNo = computed(() => (selected.value ? String(selected.value[REQUEST_ID_FIELD]) : ''))
const locateMessage = ref('')
const rowEls = new Map<string, HTMLElement>()

const filters = reactive({ requestNo: '', path: '', page: '', type: '' })
const applied = reactive({ requestNo: '', path: '', page: '', type: '' })

const stats = computed(() => calculateStats(rows.value))
const resourceTypes = computed(() => [...new Set(rows.value.map((row) => String(row['资源类型'] ?? '')))].sort())

const timelineMax = computed(() =>
  rows.value.reduce((max, row) => Math.max(max, Number(row['结束时刻']) || 0), 1),
)

const visibleRows = computed(() =>
  rows.value.filter((row) => {
    const no = String(row[REQUEST_ID_FIELD] ?? '').toLowerCase()
    const path = String(row[REQUEST_PATH_FIELD] ?? '').toLowerCase()
    const page = String(row['发起页面'] ?? '').toLowerCase()
    if (applied.requestNo && !no.includes(applied.requestNo.toLowerCase())) return false
    if (applied.path && !path.includes(applied.path.toLowerCase())) return false
    if (applied.page && !page.includes(applied.page.toLowerCase())) return false
    if (applied.type && String(row['资源类型']) !== applied.type) return false
    return true
  }),
)

function bindRowEl(el: HTMLElement | null, no: string) {
  if (el) rowEls.set(no, el)
  else rowEls.delete(no)
}

function segmentStyle(row: EntryRow, phaseField: string): Record<string, string> {
  const duration = Number(row[phaseField]) || 0
  const start =
    Number(row['发起时刻']) +
    (phaseField === '排队耗时' ? 0
      : phaseField === 'DNS耗时' ? Number(row['排队耗时']) || 0
      : phaseField === 'TCP耗时' ? (Number(row['排队耗时']) || 0) + (Number(row['DNS耗时']) || 0)
      : phaseField === 'TLS耗时'
        ? (Number(row['排队耗时']) || 0) + (Number(row['DNS耗时']) || 0) + (Number(row['TCP耗时']) || 0)
      : phaseField === '等待耗时'
        ? (Number(row['排队耗时']) || 0) + (Number(row['DNS耗时']) || 0) + (Number(row['TCP耗时']) || 0) + (Number(row['TLS耗时']) || 0)
      : (Number(row['排队耗时']) || 0) + (Number(row['DNS耗时']) || 0) + (Number(row['TCP耗时']) || 0) + (Number(row['TLS耗时']) || 0) + (Number(row['等待耗时']) || 0))
  return {
    left: `${(start / timelineMax.value) * 100}%`,
    width: `${Math.max((duration / timelineMax.value) * 100, duration > 0 ? 0.4 : 0)}%`,
  }
}

function trackTitle(row: EntryRow): string {
  return [
    `发起 ${row['发起时刻']}ms`,
    `排队 ${row['排队耗时']}ms`,
    `DNS ${row['DNS耗时']}ms`,
    `TCP ${row['TCP耗时']}ms`,
    `TLS ${row['TLS耗时']}ms`,
    `等待 ${row['等待耗时']}ms`,
    `下载 ${row['下载耗时']}ms`,
  ].join('｜')
}

function selectRow(row: EntryRow) {
  selected.value = row
}

function applyLocate() {
  applied.requestNo = filters.requestNo.trim()
  applied.path = filters.path.trim()
  applied.page = filters.page.trim()
  applied.type = filters.type
  locateMessage.value = ''
  if (applied.requestNo) {
    const exact = rows.value.find((row) => String(row[REQUEST_ID_FIELD]).toLowerCase() === applied.requestNo.toLowerCase())
    if (!exact) {
      locateMessage.value = `瀑布图中找不到请求编号 ${applied.requestNo}`
      return
    }
    selected.value = exact
    requestAnimationFrame(() => rowEls.get(String(exact[REQUEST_ID_FIELD]))?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  }
}

function resetFilters() {
  filters.requestNo = ''
  filters.path = ''
  filters.page = ''
  filters.type = ''
  applyLocate()
}

function resetWaterfall() {
  if (confirm('确定要把资源瀑布重置为初始采集副本吗？证据引用标记会一并清空。')) {
    resetModule(WATERFALL_MODULE_KEY)
    reload()
  }
}

function reload() {
  const payload = listEntries(WATERFALL_MODULE_KEY)
  rows.value = payload.items
  const stillSelected = selected.value
    ? payload.items.find((row) => String(row[REQUEST_ID_FIELD]) === String(selected.value![REQUEST_ID_FIELD]))
    : null
  selected.value = stillSelected ?? null
}

onMounted(reload)
</script>
