import test from 'node:test'
import assert from 'node:assert/strict'
import { transcript, overlap } from '../src/core/chat.mjs'
import { WindowMonitor } from '../src/window-reader.mjs'
import { draftFromText } from '../src/core/recognition.mjs'
const rule = {
  account: '虚构账号',
  group: '演示群',
  selected: true,
  allow: '甲,丙',
  deny: '丙',
  exclude: '二手转卖',
}
const sample = '公益阅读活动，明天14:30集合。参与全程可获1学分。'
test('粘贴单群多条记录，先分开成员和时间，再过滤。昵称和闲聊不进入候选', () => {
  const { items, counts, total } = transcript(
    '甲 2027/04/06 16:20\n' +
      sample +
      '\n乙 2027-04-06 15:30\n' +
      sample +
      '\n丙 2027年4月7日 09:40\n' +
      sample +
      '\n甲 2027/04/07 9:41:00\n普通聊天\n甲 2027/04/07 10:30:00\n二手转卖' +
      sample,
    rule,
  )
  assert.equal(total, 5)
  assert.deepEqual(items, [{ text: sample, published: '2027-04-06T16:20' }])
  assert.equal(draftFromText(items[0].text, { published: items[0].published }).start, '2027-04-07T14:30')
  assert.deepEqual(counts, { 成员黑名单: 1, 不在成员白名单: 1, 无明确活动线索: 1, 命中排除词: 1 })
})
test('不接收其他群或日期不明的粘贴记录，不把活动时间当作发件人', () => {
  for (const raw of [
    '群聊名称：其他群\n甲 2027-04-06 16:20\n' + sample,
    '甲 2027-02-29 12:00\n' + sample,
    '甲 昨天 16:30\n' + sample,
  ])
    assert.throws(() => transcript(raw, rule))
  const r = transcript(
    '甲 2027-04-06 16:20\n活动名称：校园摄影作品征集\n活动时间： 2027-04-06 19:30\n活动奖励：合格作品可获得第二课堂学分。\n乙 昨天 16:30\n不能混入之前的信息',
    rule,
  )
  assert.equal(r.total, 1)
  assert.match(r.items[0].text, /19:30/)
  assert.doesNotMatch(r.items[0].text, /不能混入/)
})
const shared = '请参与同学提前到场，在东侧入口排队。\n集合后统一出发，注意听从现场工作人员指引。'
const a = { text: '活动名称：图书交换公益活动\n' + shared, truncated: true, links: [] }
const b = {
  text: shared + '\n报名时间：3月23日12:00截止',
  truncated: true,
  links: ['https://example.invalid/'],
}
test('只拼接连续、截断且存在唯一长重叠的活动，两次文字不会重复', () => {
  const r = overlap(a, b)
  assert.equal(r.joined, true)
  assert.equal(r.truncated, true)
  assert.deepEqual(r.links, b.links)
  assert.equal(r.text.split(shared).length, 2)
  assert.equal(overlap(a, { ...b, truncated: false }), undefined)
  assert.equal(overlap(a, { ...b, text: b.text + '\n活动名称：其他志愿活动' }), undefined)
  assert.equal(overlap({ ...a, published: '2027-04-02' }, { ...b, published: '2027-04-03' }), undefined)
})
test('窗口连续变化、拼接后丢弃、新群和停止行为，清空所有未保存正文', async () => {
  const schedule = [a, b, b]
  const monitor = new WindowMonitor(
    () => {},
    async (req) =>
      req.op === 'bind' ? { ok: true, lease: 'same' } : { ok: true, focusSame: true, digest: 'test' },
    async () => ({ ok: true, total: 1, filtered: 0, qr: 0, candidates: [schedule.shift()] }),
  )
  await monitor.start({ school: 'test', groups: [{ ...rule, allow: '', deny: '' }] }, 0, false)
  await monitor.scan(0)
  const out = monitor.current(0).candidates
  assert.equal(out.length, 2)
  assert.equal(out[0].joined, true)
  monitor.drop(0, out[0].id)
  await monitor.scan(0)
  assert.equal(monitor.current(0).candidates.length, 1)
  monitor.clear()
  assert.equal(monitor.sessions.size, 0)
})
test('最小化时停止取帧，同一窗口还原后再读，窗口关闭丢弃授权', async () => {
  const replies = [
    { ok: false, code: 'minimized' },
    { ok: true, focusSame: true },
    { ok: false, code: 'missing' },
  ]
  let reads = 0
  const m = new WindowMonitor(
    () => {},
    async (req) => (req.op === 'bind' ? { ok: true, lease: 'one' } : replies.shift()),
    async () => {
      reads++
      return { ok: true, total: 1, filtered: 0, qr: 0, candidates: [a] }
    },
  )
  await m.start({ school: 'test', groups: [{ ...rule, allow: '', deny: '' }] }, 0, false)
  assert.equal(reads, 0)
  assert.match(m.current(0).error, /最小化/)
  await m.scan(0)
  assert.equal(reads, 1)
  await m.scan(0)
  assert.equal(m.current(0).active, false)
  assert.equal(m.current(0).candidates.length, 0)
  await m.scan(0)
  assert.equal(reads, 1)
})
