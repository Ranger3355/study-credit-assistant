import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { rawBatch } from '../src/raw-sync.mjs'
import { combine, scope, week, locateMark, marks } from '../src/progress.mjs'
import { WindowMonitor } from '../src/window-reader.mjs'
import { likelyNotice, timeAnchor } from '../src/core/recognition.mjs'
const now = Date.parse('2027-03-16T16:00:00+08:00')
const rule = { account: '本机示例', group: '校园示例', selected: true }
const db = { school: '甲', groups: [rule] }
const notice = (n) =>
  '活动名称：春日读书会第' + n + '场\n活动时间：2027年3月18日14:00\n活动奖励：全程签到可获1学分'
const msg = (timestamp, n, more = {}) => ({
  sender: 'first',
  accountName: '示例甲',
  type: 0,
  timestamp: timestamp / 1000,
  content: notice(n),
  ...more,
})
const header = {
  chatlab: { version: '0.0.2', exportedAt: now / 1000 },
  meta: { name: rule.group, groupId: 'club', type: 'group', platform: 'wechat' },
}
function file(messages, meta = header.meta) {
  return Buffer.from(JSON.stringify({ ...header, meta, messages }))
}
function lines(items) {
  return Buffer.from(
    [{ _type: 'header', ...header }, ...items.map((x) => ({ ...x, _type: 'message' }))]
      .map((x) => JSON.stringify(x))
      .join('\n') + '\n',
  )
}
test('首次包含恰好168小时前的原文，忽略更早与未来条目', () => {
  const x = rawBatch(
    file([msg(now - week - 1000, 1), msg(now - week, 2), msg(now, 3), msg(now + 1000, 4)]),
    '.json',
    rule,
    null,
    now,
  )
  assert.deepEqual(
    x.candidates.map((c) => c.text),
    [notice(2), notice(3)],
  )
  assert.ok(x.candidates.every((c) => c.direct && c.file))
  assert.equal(x.file.at, now)
  assert.equal(x.file.length, 0)
})
test('原文下一轮跨越十天，同秒新增、乱序和重放只取未见消息', () => {
  const a = msg(now, 1),
    b = msg(now, 2),
    c = msg(now + 5000, 3)
  const f = rawBatch(file([a]), '.json', rule, null, now).file
  const y = rawBatch(file([a, c, b, a]), '.json', rule, f, now + 10 * 86400000)
  assert.deepEqual(
    y.candidates.map((x) => x.text),
    [notice(3), notice(2)],
  )
  assert.equal(
    rawBatch(file([a, b, c]), '.json', rule, y.file, now + 10 * 86400000).candidates.length,
    0,
  )
  assert.throws(() => rawBatch(file([a]), '.json', rule, f, now - 1000), /clock/)
})
test('按行文件复用字节前缀，改写后重新核对，群和数据类型校验失败时中止', () => {
  const first = msg(now - 1000, 1),
    next = msg(now, 2)
  const x = rawBatch(lines([first]), '.jsonl', rule, null, now)
  const y = rawBatch(lines([first, next]), '.jsonl', rule, x.file, now)
  assert.equal(y.report.append, true)
  assert.equal(y.candidates.length, 1)
  assert.equal(rawBatch(lines([next]), '.jsonl', rule, x.file, now).report.append, false)
  for (const patch of [
    { name: '另一群' },
    { type: 'private' },
    { groupId: 'unknown' },
    { platform: 'other' },
  ])
    assert.throws(
      () => rawBatch(file([first], { ...header.meta, ...patch }), '.json', rule, x.file, now),
      /source/,
    )
  assert.throws(
    () => rawBatch(file([{ ...first, groupId: 'other' }]), '.json', rule, null, now),
    /source/,
  )
  assert.throws(
    () => rawBatch(Buffer.concat([lines([first]), Buffer.from('{')]), '.jsonl', rule, x.file, now),
    /format/,
  )
  assert.throws(
    () => rawBatch(lines([{ ...first, timestamp: 'abc' }]), '.jsonl', rule, null, now),
    /format/,
  )
})
test('不记录普通聊天，保留授权成员、按群过滤与同群 TXT 兼容', () => {
  const r = rawBatch(
    file([msg(now, 1), msg(now, 2, { accountName: '乙' }), msg(now, 3, { content: '收到' })]),
    '.json',
    { ...rule, allow: '示例甲' },
    null,
    now,
  )
  assert.equal(r.candidates.length, 1)
  assert.doesNotMatch(JSON.stringify(r), /收到|示例甲/)
  const txt = Buffer.from('群聊名称：校园示例\n成员 2027/03/16 13:20\n' + notice(4))
  const t = rawBatch(txt, '.txt', rule, null, now)
  assert.equal(t.candidates.length, 1)
  assert.equal(rawBatch(txt, '.txt', rule, t.file, now).candidates.length, 0)
})
test('用最后几行的不可逆摘要定位旧页，匹配不足时继续找时间边界', () => {
  const f = {
    h: 300,
    lines: ['示例通知的第一行', '示例通知的第二行', '示例通知的第三行'].map((text, i) => ({
      text,
      x: 59,
      y: 100 + i * 55,
      bottom: 120 + i * 55,
    })),
  }
  const mark = marks(f)
  assert.doesNotMatch(JSON.stringify(mark), /示例/)
  assert.equal(locateMark({ ...f, lines: f.lines.map((l) => ({ ...l, y: l.y - 57 })) }, mark), 243)
  assert.equal(locateMark({ ...f, lines: f.lines.slice(1) }, mark), undefined)
})
test('首次、重建读取器、无变化、延迟十天后再次收到通知，旧的候选和位置均可找回', async () => {
  let data = {},
    older = 0,
    processes = 0,
    latest = ['昨天 10:00', notice(1), notice(2)],
    tag = 'one',
    mode = 'boundary'
  const shelf = {
    load: async () => structuredClone(data),
    save: async (_, v) => {
      data = structuredClone(v)
    },
  }
  const fresh = () => {
    const m = new WindowMonitor(
      () => {},
      async (r) => {
        if (r.op === 'bind') return { ok: true, lease: 'lease' }
        const base = { ok: true, focusSame: true, route: 'access', method: 'text' }
        if (r.move === 'latest') return { ...base, atBottom: true }
        if (r.move === 'peek') return { ...base, digest: tag, messages: latest }
        older++
        if (mode === 'edge') return { ...base, same: true, digest: tag }
        return { ...base, digest: 'f0', messages: ['2001年1月1日12:00', ...latest] }
      },
      async (f) => {
        processes++
        const candidates = f.messages
          .filter((t) => t.startsWith('活动名称'))
          .map((text) => ({ text, links: [], direct: true }))
        return { candidates, filtered: 0, total: candidates.length, qr: 0, ok: true }
      },
    )
    m.shelf = shelf
    return m
  }
  const first = fresh()
  await first.history(db, 0, true)
  assert.equal(first.current(0).history.reason, 'boundary')
  assert.equal(first.current(0).history.committed, true)
  assert.equal(data.pending.length, 2)
  assert.ok(data.window.at)
  first.stop(0)
  const second = fresh()
  await second.history(db, 0, true)
  assert.equal(second.current(0).history.reason, 'current')
  assert.equal(older, 1)
  assert.equal(processes, 1)
  assert.equal(second.current(0).candidates.length, 2)
  data.window.at -= 10 * 86400000
  let saved = data.window.at
  tag = 'two'
  latest = [...latest, notice(3)]
  const third = fresh()
  await third.history(db, 0, true)
  assert.equal(third.current(0).history.since, saved)
  assert.equal(third.current(0).history.reason, 'checkpoint')
  assert.equal(third.current(0).history.added, 1)
  assert.equal(older, 1)
  assert.equal(data.pending.length, 3)
  const before = data.window.at
  mode = 'edge'
  tag = 'three'
  latest = [notice(4)]
  await fresh().history(db, 0, true)
  assert.equal(data.window.at, before)
  assert.equal(data.pending.length, 4)
})
test('写入失败时旧进度仍在，学校和授权范围单独隔离', async () => {
  const key = scope(db, rule)
  assert.notEqual(key, scope({ ...db, school: '乙' }, rule))
  assert.notEqual(key, scope(db, { ...rule, include: '讲座' }))
  const prior = { pending: [{ text: notice(1), id: '1', links: [] }] }
  assert.equal(combine(prior, [{ text: notice(1), links: [] }]).added, 0)
  const m = new WindowMonitor(
    () => {},
    async (r) =>
      r.op === 'bind'
        ? { ok: true, lease: 'l' }
        : {
            ok: true,
            focusSame: true,
            route: 'none',
            method: 'text',
            digest: 'one',
            messages: [notice(1)],
          },
    async () => ({ ok: true, total: 1, filtered: 0, qr: 0, candidates: [] }),
  )
  m.shelf = {
    load: async () => prior,
    save: async () => {
      throw Error('shelf')
    },
  }
  await m.history(db, 0, true)
  assert.ok(m.current(0).error.includes('进度'))
  assert.equal(prior.pending.length, 1)
  assert.equal(prior.window, undefined)
})
test('星期标签按最近的过去日期识别，不把当前周仍未到的日期当作将来消息', () => {
  assert.equal(timeAnchor('星期日 15:10', now), '2027-03-14T15:10')
  assert.equal(timeAnchor('周三08:20', now), '2027-03-10T08:20')
  assert.equal(timeAnchor('星期二11:00', now), 'old')
})
test('20 条合成活动与干扰样例，以及独立的反问式招募通知', () => {
  const corpus = fs
    .readFileSync(new URL('./synthetic-notices.txt', import.meta.url), 'utf8')
    .trim()
    .split(/\r?\n/)
  assert.equal(corpus.length, 20)
  for (const line of corpus) {
    const [tag, text] = line.split('|')
    assert.equal(likelyNotice(text), tag === '1', text)
  }
  assert.equal(
    likelyNotice('想知道比赛什么时候开场？欢迎报名！3月18日14:00校园绘画比赛，参加可获1学分'),
    true,
  )
  assert.equal(likelyNotice('请问活动报名是哪天截止？我不记得了。'), false)
})
