import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parse,
  split,
  addEvent,
  monthGrid,
  interval,
  dateRange,
  registration,
  ready,
} from '../src/core/calendar.mjs'
import { draftFromText, textItems, reviewBubbles, receive } from '../src/core/recognition.mjs'
import { cleanText } from '../src/core/notice.mjs'
import { repairs, applyRepairs } from '../src/core/repair.mjs'
import { school, initial } from '../src/core/state.mjs'
const meta = { published: '2026-12-19' }
const first =
  '2026.12.19活动一\n【活动通知】\n【活动名称】“冬日，墨香”——校园书画体验\n【活动内容】现场有签到区、展示区和书法区。\n【报名时间】2026年12月18日8:00一一2026年1222日24:00\n【活动时间】2026年12月23日14:002026年12月23日20:00\n【活动奖励】素拓分一智育分1.5分:全程参与并签到'
const second =
  '2026.12.19活动二\n【活动通知】\n【活动名称】冬日摄影创作\n【报名时间】2026年12月18日12:00 — 2026年12月21日24:00\n【活动时间】2026年12月22日00:00 — 2026年12月22日24:00\n**【活动奖励】素拓分-德育分3分[图片][图片][图片]**'
const mock = first + '\n' + second
const rule = { account: '测试', group: '测试群', selected: true }
test('两份结构化通知保留完整名称，独立区分署期、报名、正式日期、奖励和条件', () => {
  const [a, b] = split(mock).map((t) => draftFromText(t, meta))
  assert.equal(a.title, '“冬日，墨香”——校园书画体验')
  assert.equal(b.title, '冬日摄影创作')
  assert.deepEqual(
    [a.regStart, a.register, a.start, a.end],
    ['2026-12-18T08:00', '2026-12-23T00:00', '2026-12-23T14:00', '2026-12-23T20:00'],
  )
  assert.deepEqual(registration(a), ['2026-12-18', '2026-12-22'])
  assert.equal(dateRange(a.regStart, a.register), '12月18日 08:00 – 12月22日 24:00')
  assert.equal(dateRange(b.start, b.end), '12月22日 全天')
  assert.deepEqual(registration(b), ['2026-12-18', '2026-12-21'])
  assert.deepEqual(interval(b), ['2026-12-22', '2026-12-22'])
  assert.deepEqual(
    [a.reward, a.condition, b.reward],
    ['素拓分-智育分1.5分', '全程参与并签到', '素拓分-德育分3分'],
  )
  assert.equal(b.sources[0].text, second)
})
test('两项活动报名跨周并排，22 日全天和 23 日分离，关闭报名层恢复正式日程', () => {
  const s = school(initial())
  for (const text of split(mock)) addEvent(s, parse(text, { ocr: true, ...meta }))
  const weeks = monthGrid('2026-12', s.events, true)
  const byDate = (w, d) =>
    w.flatMap((x) => (x.dates.includes(d) ? x.slots[x.dates.indexOf(d)].filter(Boolean) : []))
  const bars = (n) => byDate(weeks, '2026-12-' + n)
  assert.equal(weeks.flatMap((w) => w.items).length, 6)
  for (const n of [18, 19, 20, 21]) assert.equal(bars(n).filter((e) => e.registrationBar).length, 2)
  assert.equal(bars(22).length, 2)
  assert.equal(bars(23).length, 1)
  assert.equal(bars(24).length, 0)
  assert.equal(byDate(monthGrid('2026-12', s.events), '2026-12-19').length, 0)
  assert.equal(s.entries.length, 0)
})
test('同一天两场同类活动不互相覆盖，中文短日期和序号标题', () => {
  const s = school(initial())
  const t =
    '活动一：诗词讲座\n报名时间：18日到22日，活动时间：23日，参加可获1学分。\n【活动二】摄影讲座\n报名时间：12月18-22日，活动时间：12月23日，可获2学分。'
  for (const text of split(t)) addEvent(s, parse(text, meta))
  assert.deepEqual(
    s.events.map((x) => x.title),
    ['诗词讲座', '摄影讲座'],
  )
  assert.deepEqual(
    monthGrid('2026-12', s.events)[3].items.map((x) => x.lane),
    [0, 1],
  )
  assert.ok(
    s.events.every(
      (x) => x.regStart === '2026-12-18' && x.register === '2026-12-22' && x.start === '2026-12-23',
    ),
  )
})
test('无日期片段、乱码和图片标记不进入可用字段，通知原件保留', () => {
  const raw =
    '2026.12.17活动二\n活动名称：春季画展\n活动囚容：参观画作。\n彐乙+=卜匕一/卜ll二/日1̄1门凵乙.卜口台门口匕\n[图片]'
  const v = draftFromText(raw, { truncated: true })
  assert.equal(cleanText(raw, true).endsWith('活动内容：参观画作。'), true)
  assert.equal(v.start, '')
  assert.equal(ready(v), false)
  assert.equal(v.sources[0].text, raw)
})
test('已授权的单群文字列表按活动分拆，保留一键加入，不传递前一条时间', () => {
  const messages = textItems(
    ['昨天 19:00', mock, '收到', '[图片]'],
    Date.parse('2026-12-20T10:00:00+08:00'),
  )
  assert.equal(messages[1].published, '')
  const result = reviewBubbles(messages, rule)
  assert.equal(result.candidates.length, 2)
  assert.equal(result.filtered, 1)
  const s = school(initial())
  const c = { text: second, links: [], direct: true }
  assert.equal(receive(s, rule, c, true), '日程')
  assert.equal(receive(s, rule, c, true), '已跳过重复内容')
  assert.equal(s.events.length, 1)
  assert.equal(s.entries.length, 0)
})
test('修复旧记录先预览，保留 id、报名状态、附件、手填备注、旧值和学分', () => {
  const s = school(initial())
  const old = parse(second, meta)
  Object.assign(old, {
    title: '活动二',
    manual: true,
    registered: true,
    status: '日程',
    start: '2026-12-19',
    end: '',
    location: '本人修改',
    link: 'https://example.invalid/',
  })
  s.events.push(old)
  s.entries.push({ eventId: old.id, value: '2' })
  s.files.push({ eventId: old.id })
  const prior = JSON.stringify(s)
  const p = repairs(s)
  assert.equal(JSON.stringify(s), prior)
  assert.equal(p.length, 1)
  applyRepairs(s, p)
  assert.equal(repairs(s).length, 0)
  assert.equal(old.title, '冬日摄影创作')
  assert.equal(old.location, '本人修改')
  assert.equal(old.registered, true)
  assert.equal(old.past[0].start, '2026-12-19')
  assert.equal(s.files[0].eventId, old.id)
  assert.deepEqual(s.entries, [{ eventId: old.id, value: '2' }])
  assert.throws(() => applyRepairs(s, p))
})
