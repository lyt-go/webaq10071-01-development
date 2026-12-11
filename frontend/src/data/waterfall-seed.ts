import type { EntryRow } from './types'

// 资源瀑布种子数据：
// 模拟在加载序列的生产浏览器里采集到的 200 笔真实资源请求时序。
// 数据在首次打开时由确定性伪随机过程一次性生成并落盘，之后只从 localStorage 读取，
// 再次打开同一份瀑布图不会对原资源发起任何新的网络请求。

export const WATERFALL_MODULE_KEY = 'waterfall'
export const WATERFALL_TOTAL = 200

// 慢资源证据通过这些字段与瀑布请求对账。
export const REQUEST_ID_FIELD = '请求编号'
export const REQUEST_PATH_FIELD = '资源路径'
export const EVIDENCE_STATUS_FIELD = '证据状态'
export const EVIDENCE_OWNER_FIELD = '关联登记'

export const EVIDENCE_FREE = '待引用'
export const EVIDENCE_USED = '已引用'

// 确定性伪随机：同一种子永远产出同一批 200 条时序，重置后编号与耗时完全一致。
function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state |= 0
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type ResourcePhaseInput = {
  id: number
  requestNo: string
  path: string
  method: string
  resourceType: string
  page: string
  start: number
  queue: number
  dns: number
  tcp: number
  tls: number
  wait: number
  download: number
  status: number
  priority: string
}

function buildRow(input: ResourcePhaseInput): EntryRow {
  const total = input.queue + input.dns + input.tcp + input.tls + input.wait + input.download
  return {
    id: input.id,
    status: '已采集',
    pending: false,
    abnormal: input.status >= 400,
    [REQUEST_ID_FIELD]: input.requestNo,
    [REQUEST_PATH_FIELD]: input.path,
    请求方法: input.method,
    资源类型: input.resourceType,
    发起页面: input.page,
    发起时刻: input.start,
    排队耗时: input.queue,
    DNS耗时: input.dns,
    TCP耗时: input.tcp,
    TLS耗时: input.tls,
    等待耗时: input.wait,
    下载耗时: input.download,
    总耗时: total,
    结束时刻: input.start + total,
    响应状态: input.status,
    请求优先级: input.priority,
    [EVIDENCE_STATUS_FIELD]: EVIDENCE_FREE,
    [EVIDENCE_OWNER_FIELD]: '',
  }
}

function requestNo(id: number): string {
  return `REQ-${String(id).padStart(4, '0')}`
}

// 与慢资源模块对账用的固定请求：编号稳定，测试与演示都依赖这些编号。
const FIXED_REQUESTS: ResourcePhaseInput[] = [
  { id: 1, requestNo: requestNo(1), path: '/assets/vendor-bundle.js', method: 'GET', resourceType: 'script', page: '/dashboard', start: 120, queue: 80, dns: 0, tcp: 0, tls: 0, wait: 1450, download: 3270, status: 200, priority: 'High' },
  { id: 2, requestNo: requestNo(2), path: 'https://cdn.example.com/hero-image.jpg', method: 'GET', resourceType: 'img', page: '/dashboard', start: 260, queue: 120, dns: 18, tcp: 22, tls: 30, wait: 980, download: 2330, status: 200, priority: 'High' },
  { id: 3, requestNo: requestNo(3), path: '/assets/styles.css', method: 'GET', resourceType: 'css', page: '/dashboard', start: 60, queue: 40, dns: 0, tcp: 0, tls: 0, wait: 320, download: 620, status: 200, priority: 'Highest' },
  { id: 4, requestNo: requestNo(4), path: 'https://analytics.example.com/sdk.js', method: 'GET', resourceType: 'script', page: '/profile', start: 420, queue: 210, dns: 26, tcp: 48, tls: 96, wait: 760, download: 1060, status: 200, priority: 'Low' },
  // 同一地址 /assets/lazy-chunk.js 的两次独立真实请求，编号不同、时序各自独立。
  { id: 5, requestNo: requestNo(5), path: '/assets/lazy-chunk.js', method: 'GET', resourceType: 'script', page: '/products', start: 880, queue: 95, dns: 0, tcp: 0, tls: 0, wait: 1180, download: 1725, status: 200, priority: 'High' },
  { id: 6, requestNo: requestNo(6), path: '/assets/lazy-chunk.js', method: 'GET', resourceType: 'script', page: '/checkout', start: 1040, queue: 60, dns: 0, tcp: 0, tls: 0, wait: 1320, download: 1980, status: 200, priority: 'High' },
]

const URL_POOL: { path: string; type: string; priority: string }[] = [
  { path: '/assets/main.js', type: 'script', priority: 'High' },
  { path: '/assets/runtime.js', type: 'script', priority: 'High' },
  { path: '/assets/polyfill.js', type: 'script', priority: 'High' },
  { path: '/assets/chunk-vendors.js', type: 'script', priority: 'High' },
  { path: '/assets/lazy-chunk.js', type: 'script', priority: 'High' },
  { path: '/assets/page-home.js', type: 'script', priority: 'Auto' },
  { path: '/assets/page-list.js', type: 'script', priority: 'Auto' },
  { path: '/assets/page-detail.js', type: 'script', priority: 'Auto' },
  { path: '/assets/app.css', type: 'css', priority: 'Highest' },
  { path: '/assets/theme.css', type: 'css', priority: 'Highest' },
  { path: '/assets/font.woff2', type: 'font', priority: 'Low' },
  { path: '/assets/icon-sprite.svg', type: 'svg', priority: 'Low' },
  { path: 'https://cdn.example.com/logo.png', type: 'img', priority: 'Low' },
  { path: 'https://cdn.example.com/banner-1.jpg', type: 'img', priority: 'Auto' },
  { path: 'https://cdn.example.com/banner-2.jpg', type: 'img', priority: 'Auto' },
  { path: 'https://cdn.example.com/product-1.png', type: 'img', priority: 'Auto' },
  { path: 'https://cdn.example.com/product-2.png', type: 'img', priority: 'Auto' },
  { path: '/api/dashboard', type: 'fetch', priority: 'High' },
  { path: '/api/products', type: 'fetch', priority: 'High' },
  { path: '/api/search', type: 'fetch', priority: 'Auto' },
  { path: '/api/profile', type: 'xhr', priority: 'Auto' },
  { path: '/api/recommend', type: 'xhr', priority: 'Low' },
  { path: 'https://analytics.example.com/collect', type: 'ping', priority: 'Lowest' },
  { path: '/assets/avatar-default.png', type: 'img', priority: 'Low' },
]

const PAGES = ['/dashboard', '/products', '/checkout', '/profile', '/search']

function generateWaterfallRows(): EntryRow[] {
  const random = mulberry32(20261211)
  const rows = FIXED_REQUESTS.map(buildRow)

  let cursor = 60
  for (let id = FIXED_REQUESTS.length + 1; id <= WATERFALL_TOTAL; id++) {
    const spec = URL_POOL[Math.floor(random() * URL_POOL.length)]
    const page = PAGES[Math.floor(random() * PAGES.length)]
    // 时间轴上顺序发起，留 5~95ms 间隔。
    cursor += 5 + Math.floor(random() * 90)
    const reused = random() > 0.35
    const dns = reused ? 0 : 8 + Math.floor(random() * 90)
    const tcp = reused ? 0 : 10 + Math.floor(random() * 80)
    const tls = reused || spec.type === 'fetch' || spec.type === 'xhr' ? 0 : reused ? 0 : 12 + Math.floor(random() * 110)
    const queue = 2 + Math.floor(random() * 160)
    const wait = 20 + Math.floor(random() * 900)
    const download = 4 + Math.floor(random() * 1400)
    const failed = random() < 0.03
    const status = failed ? (random() > 0.5 ? 404 : 500) : random() < 0.12 ? 304 : 200
    rows.push(
      buildRow({
        id,
        requestNo: requestNo(id),
        path: spec.path,
        method: 'GET',
        resourceType: spec.type,
        page,
        start: cursor,
        queue,
        dns,
        tcp,
        tls,
        wait,
        download,
        status,
        priority: spec.priority,
      }),
    )
    cursor += queue + dns + tcp + tls + wait + download
  }
  return rows
}

// 模块加载时生成一次；local-store 只在首次播种时取用它，之后持久化副本优先。
export const WATERFALL_SEED_ROWS: EntryRow[] = generateWaterfallRows()
