import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodePage, displacement, mergeMessages, Strip } from '../src/core/pages.mjs'
import { catchUp, lastRecords } from '../src/catchup.mjs'
import { textItems, readBubbles, reviewBubbles, draftFromText } from '../src/core/recognition.mjs'
import { registration, interval } from '../src/core/calendar.mjs'
import { readTranscriptFile } from '../src/core/chat.mjs'
import { WindowMonitor } from '../src/window-reader.mjs'
const now = Date.parse('2026-12-21T20:00+08:00')
const rule = { selected: true, account: '示例账号', group: '示例读书群' }
const news = [
  '【活动名称】校园冬日阅读节',
  '【报名时间】2026年12月18日08:00至12月22日24:00',
  '【活动时间】2026年12月23日14:00至16:00',
  '【活动奖励】全程参与可获智育分1.5分',
]
const raw = news.join('\n')
const processFrame = async (f) => {
  const items =
    f.method === 'text'
      ? textItems(f.messages, now, f.since)
      : readBubbles(f, Buffer.from(f.pixels, 'base64'))
  const r = reviewBubbles(items, rule)
  return {
    ...r,
    ok: true,
    total: items.length,
    qr: 0,
    candidates: r.candidates.map((c) => ({ ...c, links: [] })),
  }
}
function make(pages, { route = 'access', record = [], ...options } = {}) {
  let position = 0
  return {
    rule,
    lease: 'session',
    signal: new AbortController().signal,
    process: processFrame,
    now,
    allowPaging: true,
    progress() {},
    call: async (r) => {
      record.push(r.move)
      assert.equal(r.name, rule.group)
      assert.equal(r.lease, 'session')
      const base = { ok: true, route, focusSame: true }
      if (r.move === 'latest') {
        position = 0
        return { ...base, atBottom: true }
      }
      if (r.move === 'older') position = Math.min(position + 1, pages.length - 1)
      const f = pages[position]
      return {
        ...base,
        digest: 'id' + position,
        ...(Array.isArray(f) ? { method: 'text', messages: f } : f),
      }
    },
    ...options,
  }
}
test('单群原文只从最新按重叠向前读，到历史时间边界后回位', async () => {
  const record = []
  const pages = [
    ['昨天 15:00', raw, '收到'],
    ['12月12日 13:10', '昨天 15:00', raw],
  ]
  const { report, candidates } = await catchUp(make(pages, { record }))
  assert.equal(report.reason, 'boundary')
  assert.equal(report.returned, true)
  assert.equal(report.gaps, 0)
  assert.deepEqual(record, ['peek', 'latest', 'peek', 'older', 'latest'])
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].direct, true)
  assert.equal(candidates[0].published, '2026-12-20T15:00')
  assert.equal(candidates[0].text, raw)
  assert.equal(report.filtered, 1)
  assert.equal(mergeMessages(['收到', '回复'], ['提醒', '收到']), null)
})
test('默认无翻页授权，拒绝主动翻页通道；不可回溯时明确显示范围', async () => {
  const record = []
  const partial = await catchUp(make([[raw]], { record, route: 'none', allowPaging: false }))
  assert.deepEqual(record, ['peek'])
  assert.equal(partial.report.reason, 'visible')
  assert.equal((await catchUp(make([[raw]], { route: 'none' }))).report.reason, 'unsupported')
  await assert.rejects(catchUp(make([[raw]], { allowPaging: false })), /unsafe/)
  assert.equal((await catchUp(make([[raw]]))).report.reason, 'unchanged')
})
test('活动来源按学校、账号、群和时间去重，长时间关闭不强行截到七天', async () => {
  const earlier = now - 12 * 86400000
  const marker = {
    window: true,
    group: rule.group,
    account: rule.account,
    text: raw,
    published: '',
    received: new Date(earlier).toISOString(),
  }
  const db = { school: '本校', schools: [{ name: '本校', events: [{ sources: [marker] }] }] }
  const data = lastRecords(db, rule, now)
  assert.equal(data.since, earlier)
  assert.equal(lastRecords(db, { ...rule, account: '另一个' }, now).known.size, 0)
  assert.equal(lastRecords({ ...db, school: '新学校' }, rule, now).known.size, 0)
  assert.equal((await catchUp(make([[raw]], data))).report.existing, 1)
  assert.equal((await catchUp(make([['昨天 10:00', raw]], data))).candidates.length, 1)
  assert.equal((await catchUp(make([[raw.replace('1.5', '15')]], data))).candidates.length, 1)
  assert.equal(rule.cursor, undefined)
})
function fragment(offset, blank = false) {
  const w = 460,
    h = 340,
    pixels = Buffer.alloc(w * h * 4, 255)
  for (let y = 0; y < h && !blank; y++) {
    const v = offset + y
    if (v < 58 || v > 497) continue
    for (let x = 54; x < 411; x++) {
      const i = (y * w + x) * 4
      const ink = x > 75 && x < 395 && ((x + v * 17) % 61 < 12 || (v * x) % 213 < 34)
      pixels[i] = ink ? 23 : 240
      pixels[i + 1] = pixels[i + 2] = ink ? 17 : 238
    }
  }
  const lines = news
    .map((text, j) => ({
      text,
      x: 70,
      right: 389,
      y: 76 + j * 125 - offset,
      bottom: 100 + j * 125 - offset,
    }))
    .filter((l) => l.y >= 0 && l.bottom < h)
  if (!offset) lines.unshift({ text: '昨天 19:02', x: 181, right: 279, y: 15, bottom: 32 })
  return { w, h, dpi: 96, pixels: pixels.toString('base64'), lines: blank ? [] : lines }
}
test('跨两页的通知拼合一份，日期与报名分开，边缘文字不丢失', async () => {
  const a = fragment(207),
    b = fragment(0)
  const last = decodePage(a),
    old = decodePage(b)
  const strip = new Strip(last)
  assert.equal(displacement(last, old), 207)
  strip.prepend(old, 207)
  assert.deepEqual(
    strip
      .render()
      .lines.slice(1)
      .map((x) => x.text),
    news,
  )
  strip.clear()
  assert.ok(last.pixels.every((x) => !x))
  const { report, candidates } = await catchUp(make([a, b], { route: 'window' }))
  assert.equal(report.reason, 'edge')
  assert.equal(report.joined, 1)
  assert.equal(report.gaps, 0)
  assert.equal(candidates[0].truncated, false)
  assert.equal(candidates[0].published, '2026-12-20T19:02')
  const e = draftFromText(candidates[0].text, { published: candidates[0].published })
  assert.deepEqual(registration(e), ['2026-12-18', '2026-12-22'])
  assert.deepEqual(interval(e), ['2026-12-23', '2026-12-23'])
})
test('空白和断页不得拼接，给出缺口或页数上限，尺寸变化终止', async () => {
  const a = decodePage(fragment(0, true))
  assert.equal(displacement(a, decodePage(fragment(0, true))), null)
  assert.throws(() => displacement(a, { ...a, w: 510 }), /changed/)
  assert.throws(() => decodePage({ ...a, pixels: '' }), /layout/)
  const pages = [[raw], ['物流回复'], ['签到已结束']]
  const { report } = await catchUp(make(pages))
  assert.equal(report.reason, 'gap')
  assert.equal(report.gaps, 2)
  assert.equal(report.returned, true)
  assert.equal((await catchUp(make(pages, { maxPages: 1 }))).report.reason, 'limit')
  assert.equal(rule.cursor, undefined)
})
test('授权失效、焦点变化、客户端切换路由与人工中断均停止', async () => {
  const controller = new AbortController()
  for (const code of ['focus', 'changed', 'gone']) {
    const args = make([[raw]], { signal: controller.signal })
    const base = args.call
    args.call = async (req) => {
      const r = await base(req)
      if (req.move === 'older') {
        if (code === 'focus') r.focusSame = false
        if (code === 'changed') r.route = 'window'
        if (code === 'gone') controller.abort()
      }
      return r
    }
    await assert.rejects(catchUp(args), new RegExp(code))
  }
})
test('主动同步不在后台自动重开，待确认未清时不允许覆盖，锁屏清空', async () => {
  let count = 0
  const fake = make([[raw]], { route: 'none' })
  const monitor = new WindowMonitor(
    () => {},
    async (r) => {
      count++
      return r.op === 'bind' ? { ok: true, lease: 'session' } : fake.call(r)
    },
    processFrame,
  )
  const db = { groups: [rule], school: '示例学校' }
  for (const restricted of [{ deny: '成员' }, { allow: '成员' }, { selected: false }]) {
    await assert.rejects(monitor.history({ ...db, groups: [{ ...rule, ...restricted }] }, 0, true))
  }
  assert.equal(count, 0)
  await monitor.history(db, 0)
  assert.equal(monitor.current(0).history.pages, 1)
  assert.equal(monitor.current(0).candidates.length, 1)
  await assert.rejects(monitor.history(db, 0, true), /候选/)
  await monitor.scan(0)
  assert.equal(count, 2)
  monitor.clear('locked')
  assert.equal(monitor.current(0).active, false)
  assert.equal(monitor.current(0).candidates.length, 0)
})
test('TXT 接受显式单群的 UTF-8 与带 BOM 的 UTF-16，拒绝混群、无群头与超限文件', () => {
  const body =
    '群聊名称：' + rule.group + '\n示例 2026/12/18 08:30\n' + raw + '\n另一人 2026/12/18 08:31\n收到'
  for (const enc of ['utf8', 'utf16le']) {
    const r = readTranscriptFile(Buffer.from('\ufeff' + body, enc), rule)
    assert.equal(r.items.length, 1)
    assert.equal(r.total, 2)
    assert.ok(!JSON.stringify(r).includes('另一人'))
  }
  for (const bad of [
    body.replace(rule.group, '其他'),
    body.slice(body.indexOf('\n')),
    body + '\n群聊名称：其他',
  ]) {
    assert.throws(() => readTranscriptFile(Buffer.from(bad), rule), /群/)
  }
  assert.throws(() => readTranscriptFile(Buffer.alloc(1000001), rule), /1 MB/)
})
test('小数缩放导致相邻行差一个像素时，仍可用唯一组合定位', () => {
  const a = decodePage(fragment(207)),
    b = decodePage(fragment(0))
  a.lines = []
  b.lines = []
  for (let y = 0; y < a.h - 2; y++) {
    if (Math.floor(y / 22) % 2 === 0) continue
    b.pixels.copy(a.pixels, y * a.w * 4, (y + 208) * a.w * 4, (y + 209) * a.w * 4)
    if (y >= 128) break
  }
  assert.ok([207, 208].includes(displacement(a, b)))
})
test('同一页内正文居中的旧日期不能触发时间边界，滚动卡住后无移动复查一次', async () => {
  const body = fragment(0),
    record = []
  body.lines.push({ text: '12月10日 18:02', x: 182, right: 278, y: 155, bottom: 177 })
  const { report } = await catchUp(make([body], { route: 'window', record }))
  assert.equal(report.reason, 'unchanged')
  assert.deepEqual(record.slice(-3), ['older', 'peek', 'latest'])
})
test('滚动暂时未加载时只复查当前页，不跨过下一条消息', async () => {
  const f = make([[raw]], { route: 'access' })
  const base = f.call
  let loading = false
  f.call = async (req) => {
    const r = await base(req)
    if (req.move === 'older') loading = true
    if (req.move === 'peek' && loading)
      return { ...r, digest: 'loaded', messages: ['12月1日 17:00', raw] }
    return r
  }
  const result = await catchUp(f)
  assert.equal(result.report.reason, 'boundary')
  assert.equal(result.report.pages, 2)
})
