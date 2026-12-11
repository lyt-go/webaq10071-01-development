// 行为验证：在 Node 里用文件版 localStorage 跑通资源瀑布 + 慢资源证据消费全流程。
// PHASE=main 在第一个进程里完成全部单会话操作；
// PHASE=reopen 在第二个进程里重新加载模块，验证持久化与「重开不新增请求」。
// 全程只验证本地数据层，不发起任何真实网络请求。

import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'

// ---- 文件版 localStorage：跨子进程共享，模拟浏览器持久化 ----
const STORAGE_FILE = process.env.STORAGE_FILE!
class FileStorage {
  private load(): Record<string, string> {
    if (!existsSync(STORAGE_FILE)) return {}
    try {
      return JSON.parse(readFileSync(STORAGE_FILE, 'utf8')) as Record<string, string>
    } catch {
      return {}
    }
  }
  private persist(data: Record<string, string>): void {
    writeFileSync(STORAGE_FILE, JSON.stringify(data))
  }
  getItem(key: string): string | null {
    const data = this.load()
    return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null
  }
  setItem(key: string, value: string): void {
    const data = this.load()
    data[key] = value
    this.persist(data)
  }
  removeItem(key: string): void {
    const data = this.load()
    delete data[key]
    this.persist(data)
  }
  clear(): void {
    this.persist({})
  }
}

;(globalThis as Record<string, unknown>).window = { localStorage: new FileStorage() }

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(`断言失败：${message}`)
}

const store = await import('@/data/local-store')
const service = await import('@/api/local-service')
const seed = await import('@/data/waterfall-seed')

let passed = 0
async function check(name: string, fn: () => void | Promise<void>) {
  await Promise.resolve().then(fn)
  passed += 1
  console.log(`PASS  ${name}`)
}

const phase = process.env.PHASE

if (phase === 'reopen') {
  // 第二个进程：模块缓存是全新的，只能从持久化文件恢复。
  await check('重开工作台后仍是 200 笔请求，没有新增任何资源网络请求', () => {
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    assert(wf.length === 200, `期望200笔，实际${wf.length}`)
    const expected = seed.WATERFALL_SEED_ROWS.map((r) => String(r[seed.REQUEST_ID_FIELD]))
    const actual = wf.map((r) => String(r[seed.REQUEST_ID_FIELD]))
    assert(JSON.stringify(actual) === JSON.stringify(expected), '重开后请求编号集合必须与采集副本完全一致')
  })

  await check('重开后跨入口的证据引用关系从 localStorage 原样恢复', () => {
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    const req5 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    const req6 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0006')!
    // 主阶段末尾 SLOW-0006 换用了撤回后释放的 REQ-0005，REQ-0006 随之释放。
    assert(req5[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0006', 'REQ-0005 的占用关系应持久化')
    assert(req6[seed.EVIDENCE_STATUS_FIELD] === seed.EVIDENCE_FREE, '被换出的 REQ-0006 应保持待引用')
    const slow = store.listRows('slow')
    const s6 = slow.find((r) => r['登记编号'] === 'SLOW-0006')!
    assert(s6['证据请求编号'] === 'REQ-0005', '慢资源侧换用后的证据编号也应恢复')
  })

  await check('重置瀑布模块恢复为初始采集副本（200 笔全部待引用，时序不变）', () => {
    service.resetModule(seed.WATERFALL_MODULE_KEY)
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    assert(wf.length === 200, '重置后仍为200笔')
    assert(wf.every((r) => r[seed.EVIDENCE_STATUS_FIELD] === seed.EVIDENCE_FREE), '重置后引用标记清空')
    const req5 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    const original = seed.WATERFALL_SEED_ROWS.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    assert(Number(req5['总耗时']) === Number(original['总耗时']), '确定性种子时序保持不变')
  })

  console.log(`\n[reopen] ${passed} 项验证通过`)
} else {
  if (existsSync(STORAGE_FILE)) rmSync(STORAGE_FILE)

  await check('瀑布播种恰好 200 笔请求，编号 REQ-0001..REQ-0200 且唯一', () => {
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    assert(wf.length === 200, `期望200笔，实际${wf.length}`)
    const nos = wf.map((r) => String(r[seed.REQUEST_ID_FIELD]))
    assert(new Set(nos).size === 200, '请求编号有重复')
    for (let i = 1; i <= 200; i++) {
      assert(nos[i - 1] === `REQ-${String(i).padStart(4, '0')}`, `第${i}笔编号不符`)
    }
    assert(wf.every((r) => r[seed.EVIDENCE_STATUS_FIELD] === seed.EVIDENCE_FREE), '初始证据状态应全部待引用')
    assert(wf.every((r) => String(r[seed.EVIDENCE_OWNER_FIELD]) === ''), '初始不应有关联登记')
  })

  await check('每条瀑布记录都有完整六段时序且总耗时等于各段之和', () => {
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    for (const row of wf) {
      const parts = ['排队耗时', 'DNS耗时', 'TCP耗时', 'TLS耗时', '等待耗时', '下载耗时'].map((f) => Number(row[f]))
      const sum = parts.reduce((a, b) => a + b, 0)
      assert(Number(row['总耗时']) === sum, `${row[seed.REQUEST_ID_FIELD]} 总耗时不等于分段之和`)
      assert(Number(row['结束时刻']) === Number(row['发起时刻']) + sum, '结束时刻计算错误')
    }
  })

  await check('同地址 /assets/lazy-chunk.js 存在两次互相独立的实际请求', () => {
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    const same = wf.filter((r) => String(r[seed.REQUEST_PATH_FIELD]) === '/assets/lazy-chunk.js')
    assert(same.length >= 2, '同地址应至少有两次请求')
    const nos = new Set(same.map((r) => String(r[seed.REQUEST_ID_FIELD])))
    assert(nos.has('REQ-0005') && nos.has('REQ-0006'), '固定场景 REQ-0005/REQ-0006 缺失')
  })

  await check('慢资源 SLOW-0005/0006 同地址、SLOW-0007 无采集证据', () => {
    const slow = store.listRows('slow')
    const s5 = slow.find((r) => r['登记编号'] === 'SLOW-0005')!
    const s6 = slow.find((r) => r['登记编号'] === 'SLOW-0006')!
    const s7 = slow.find((r) => r['登记编号'] === 'SLOW-0007')!
    assert(s5['资源路径'] === s6['资源路径'], '两条慢资源应同地址')
    const c5 = service.listEvidenceCandidates('slow', Number(s5.id))
    const c7 = service.listEvidenceCandidates('slow', Number(s7.id))
    assert(c5.candidates.length >= 2, '同地址应至少有两条候选请求')
    const candidateNos = c5.candidates.map((c) => String(c[seed.REQUEST_ID_FIELD]))
    assert(candidateNos.includes('REQ-0005') && candidateNos.includes('REQ-0006'), '两次同地址实际请求都应可作为候选')
    assert(c7.candidates.length === 0, '未采集资源应无候选证据')
  })

  await check('SLOW-0005 消费 REQ-0005 后，证据被唯一占用', () => {
    const s5 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0005')!
    const res = service.consumeEvidence('slow', Number(s5.id), 'REQ-0005')
    assert(res.ok, `消费应成功：${res.message}`)
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    const req5 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    const req6 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0006')!
    assert(req5[seed.EVIDENCE_STATUS_FIELD] === '已引用', 'REQ-0005 应标记已引用')
    assert(req5[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0005', '占用登记应为 SLOW-0005')
    assert(req6[seed.EVIDENCE_STATUS_FIELD] === seed.EVIDENCE_FREE, 'REQ-0006 不应被连带占用')
    const owner = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0005')!
    assert(owner['证据请求编号'] === 'REQ-0005', '慢资源应回写证据编号')
  })

  await check('SLOW-0006 能看到发起请求那一次，重复办理同一传输被拦截且不重复计数', () => {
    const s6 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0006')!
    const candidates = service.listEvidenceCandidates('slow', Number(s6.id))
    const req5 = candidates.candidates.find((c) => c[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    const req6 = candidates.candidates.find((c) => c[seed.REQUEST_ID_FIELD] === 'REQ-0006')!
    assert(req5.occupied === true && req5.occupiedBy === 'SLOW-0005', '应能看到 REQ-0005 已被 SLOW-0005 占用')
    assert(req6.occupied === false, 'REQ-0006 应仍可引用')

    const blocked = service.consumeEvidence('slow', Number(s6.id), 'REQ-0005')
    assert(blocked.ok === false, '重复消费同一传输必须被拦截')
    assert(blocked.blocked === true, '回执应标明受阻')
    assert(blocked.occupiedBy === 'SLOW-0005', '回执应给出占用方')
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    const stillReq5 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    assert(stillReq5[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0005', '受阻后占用方不能改变')
    const owner = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0006')!
    assert(owner['证据请求编号'] === '', '受阻方不得写入证据编号')
  })

  await check('同地址的第二次实际请求 REQ-0006 可被 SLOW-0006 分开消费', () => {
    const s6 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0006')!
    const res = service.consumeEvidence('slow', Number(s6.id), 'REQ-0006')
    assert(res.ok, `第二次请求消费应成功：${res.message}`)
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    const req5 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    const req6 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0006')!
    assert(req5[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0005', 'REQ-0005 应记在 SLOW-0005')
    assert(req6[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0006', 'REQ-0006 应记在 SLOW-0006，两次同地址请求分别记账')
  })

  await check('找不到证据的 SLOW-0007 可标记待核，且不占用任何瀑布请求', () => {
    const before = store.listRows(seed.WATERFALL_MODULE_KEY).filter((r) => r[seed.EVIDENCE_STATUS_FIELD] === '已引用').length
    const s7 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0007')!
    const res = service.markEvidencePending('slow', Number(s7.id))
    assert(res.ok, `标记待核应成功：${res.message}`)
    const refreshed = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0007')!
    assert(refreshed.status === '待核', '状态应为待核')
    const after = store.listRows(seed.WATERFALL_MODULE_KEY).filter((r) => r[seed.EVIDENCE_STATUS_FIELD] === '已引用').length
    assert(after === before, '标记待核不应占用任何证据')
  })

  await check('路径不一致的证据不能挪用', () => {
    const created = service.createEntry('slow', {
      资源路径: '/assets/other.js', 加载耗时: '1200', 阻塞影响: '另一个资源的阻塞影响描述',
      登记编号: 'SLOW-0008', 负责人: '测试', 生效版本: 'v2.4.0', 附注: '', 证据请求编号: '',
    })
    assert(created.ok, `登记应成功：${created.message}`)
    const s8 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0008')!
    const res = service.consumeEvidence('slow', Number(s8.id), 'REQ-0005')
    assert(res.ok === false, '跨路径证据必须拒绝')
  })

  await check('同一登记重复消费同一份证据是幂等的，不会二次占用', () => {
    const s6 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0006')!
    const again = service.consumeEvidence('slow', Number(s6.id), 'REQ-0006')
    assert(again.ok, '幂等消费应成功')
    const req6 = store.listRows(seed.WATERFALL_MODULE_KEY).find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0006')!
    assert(req6[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0006', '占用关系保持不变')
  })

  await check('撤回 SLOW-0005 释放 REQ-0005，且不影响 SLOW-0006 的 REQ-0006', () => {
    const s5 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0005')!
    const withdraw = service.runAction('slow', Number(s5.id), '撤回记录')
    assert(withdraw.ok, `撤回应成功：${withdraw.message}`)
    const wf = store.listRows(seed.WATERFALL_MODULE_KEY)
    const req5 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0005')!
    const req6 = wf.find((r) => r[seed.REQUEST_ID_FIELD] === 'REQ-0006')!
    assert(req5[seed.EVIDENCE_STATUS_FIELD] === seed.EVIDENCE_FREE && req5[seed.EVIDENCE_OWNER_FIELD] === '',
      '撤回后证据应释放')
    assert(req6[seed.EVIDENCE_OWNER_FIELD] === 'SLOW-0006', '另一条记录的证据不受影响')
    const owner = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0005')!
    assert(owner['证据请求编号'] === '', '撤回后应清空证据编号')
    // 释放后这条传输可以被同入口或另一个入口再次核查。
    const s6 = store.listRows('slow').find((r) => r['登记编号'] === 'SLOW-0006')!
    const reUse = service.consumeEvidence('slow', Number(s6.id), 'REQ-0005')
    assert(reUse.ok, '释放后的传输应可被再次核查')
  })

  await check('资源瀑布模块没有可写动作，批量确认会整模块跳过', () => {
    const batch = service.batchRunAction(seed.WATERFALL_MODULE_KEY, '提交确认')
    assert(batch.success === 0 && batch.failed === 0, '只读模块不应产生成功或失败计数')
  })

  console.log(`\n[main] ${passed} 项验证通过`)
}
