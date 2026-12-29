import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { initial, school, profile, restorePlan } from '../src/core/state.mjs'
import { parse, addEvent, monthGrid } from '../src/core/calendar.mjs'
import {
  draft,
  review,
  activate,
  emptyRule,
  localExtract,
  locate,
  difference,
} from '../src/core/rules.mjs'
import { setBase, post, summarize, revoke, activeRules } from '../src/core/ledger.mjs'
// A public, fictional fixture exercises the same boundaries without a private handbook.
const handbook = () =>
  JSON.parse(
    fs.readFileSync(
      process.env.HANDBOOK || new URL('./fixtures/handbook.json', import.meta.url),
      'utf8',
    ),
  )
const fresh = () => school(initial())
const item = { track: '积分', unit: '分', date: '2027-03-24' }
const entry = (s, eventId, value, extra = {}) => post(s, { ...item, eventId, value, ...extra })
const base = (s, total, parts, opts = {}) =>
  setBase(s, { ...item, total, until: '2026-12-31', parts, ...opts })
const sum = (s, opts) => summarize(s, '积分', '分', opts)
const book = (target = '5', scope = '测试组') => {
  const quote = '积分毕业要求 ' + target + ' 分'
  const d = draft('新手册', '', [{ page: 8, text: quote }])
  d.rows = [{ ...emptyRule(8), ...item, scope, quote, target }]
  d.scope = scope
  return d
}
test('T12 • local citation, cross month and explicit activation', () => {
  const d = localExtract(
    draft('虚构手册', '', [
      { page: 8, text: '第2条校级春季征文仅获奖者可申请综测1分，同一作品不重复计分。' },
    ]),
  )
  d.scope = '校级'
  const s = fresh()
  addEvent(s, parse('校级春季征文，4 月 2 日 17:00 截稿。', { published: '2027-03-29T12:00' }))
  assert.equal(s.events[0].status, '待确认')
  activate(s, d)
  assert.equal(s.events[0].basis.page, 8)
  for (const m of ['03', '04'])
    assert.equal(monthGrid('2027-' + m, s.events).flatMap((w) => w.items)[0].e.id, s.events[0].id)
  assert.equal(s.entries.length, 0)
})
test('T15 • separate schools, idempotent restore', () => {
  const db = initial()
  profile(db, { 学校: '甲' })
  const s = school(db)
  activate(s, book())
  entry(s, 'a', 0.5)
  profile(db, { 学校: '乙' })
  const b = school(db)
  entry(b, 'a', 2, { unit: '小时' })
  assert.equal(sum(b).total, '0')
  const result = restorePlan(restorePlan(initial(), db).db, db).db
  assert.equal(sum(school(result, '甲')).total, '0.5')
  assert.equal(summarize(school(result, '乙'), '积分', '小时').total, '2')
})
test('T21 / T32 • select group, deferred draft, conflict', () => {
  const s = fresh(),
    d = book('5', '2025级'),
    other = book('6', '2026级')
  d.scope = ''
  d.pages[0].text += other.pages[0].text
  d.rows.push(other.rows[0])
  base(s, 20)
  s.draft = d
  assert.throws(() => activate(s, d))
  d.scope = '2025级'
  assert.equal(sum(JSON.parse(JSON.stringify(s))).whole.target, undefined)
  activate(s, d)
  assert.equal(sum(s).whole.target, '5')
  other.rows.push({ ...d.rows[0], scope: '2026级' })
  other.pages = d.pages
  assert.throws(() => activate(s, other))
  assert.equal(sum(s).total, '20')
  assert.equal(sum(s).whole.target, '5')
})
test('T22 • exact ledger, duplicate, restart, correct, revoke twice', () => {
  let s = fresh()
  activate(s, book())
  base(s, 2)
  entry(s, '阅读', 1)
  entry(s, '海报', 0.5)
  assert.equal(sum(s).whole.percent, '70')
  assert.equal(sum(s).whole.gap, '1.5')
  const r = entry(s, '讲座', 0.3)
  assert.throws(() => entry(s, '讲座', 0.3))
  s = JSON.parse(JSON.stringify(s))
  assert.equal(sum(s).total, '3.8')
  post(s, { ...r, value: 0.2 })
  assert.equal(sum(s).total, '3.7')
  revoke(s, r.id)
  revoke(s, r.id)
  assert.equal(sum(s).total, '3.5')
  assert.equal(s.history.length, 2)
})
test('T23 • coverage, cutoff and unit separation', () => {
  const s = fresh()
  base(s, 2)
  assert.throws(() => entry(s, 'a', 1, { date: '2026-11-03' }))
  entry(s, 'a', 1)
  entry(s, 'a', 3, { unit: '小时' })
  assert.equal(sum(s, { from: '2027-02-01' }).total, '1')
  assert.equal(sum(s).total, '3')
  assert.equal(summarize(s, '积分', '小时').total, '3')
  assert.throws(() => base(s, 3, {}, { until: '2027-04-01' }))
  assert.equal(sum(s).total, '3')
})
test('T24 • annual cap and reset', () => {
  const d = book('2')
  d.rows[0].cap = 2
  d.rows[0].target = ''
  const s = fresh()
  activate(s, d)
  entry(s, 'a', 1.2)
  entry(s, 'b', 1.3)
  assert.equal(sum(s).whole.credit, '2')
  assert.equal(sum(s).whole.target, undefined)
  assert.equal(sum(s).total, '2.5')
  entry(s, 'c', 1.3, { date: '2027-09-01' })
  assert.equal(sum(s).whole.credit, '3.3')
})
test('T25 / T26 • starting point, partial distributions', () => {
  const z = fresh()
  base(z, 0, {}, { until: item.date, zero: true })
  assert.equal(sum(z).total, '0')
  entry(z, 'x', 0.5)
  assert.equal(sum(z).total, '0.5')
  const s = fresh()
  base(s, 40)
  entry(s, 'y', 1, { module: '美育' })
  assert.equal(sum(s).details[0].unknown, true)
  base(s, 40, { 美育: 3, 甲: 20, 乙: 15, 丙: 2, 丁: 0 })
  assert.equal(sum(s).total, '41')
  assert.equal(sum(s).details[0].value, '4')
  assert.throws(() => base(s, 40, { 甲: 41 }))
  assert.equal(sum(s).balance, '0')
})
test('T27 / T28 / T33 • module targets, stage ratio and PDF locator', () => {
  const h = handbook()
  const names = h.quality.components.map((x) => x.name)
  for (const p of h.quality.profiles) {
    const page = h.activation.source_page_pair.pdf,
      printed = h.activation.source_page_pair.printed
    const d = draft('模拟', '', [
      { page, text: p.targets.map((n, i) => names[i] + n + '分').join('，') + ' 40%' },
    ])
    d.rows = p.targets.map((n, i) => ({
      ...emptyRule(page),
      ...item,
      printed,
      scope: p.id,
      target: n,
      module: names[i],
      quote: names[i] + n + '分',
      stages: '40',
    }))
    assert.equal(review(d).accepted.length, 0)
    d.scope = p.id
    for (const vals of [h.fictional_screen.points, [40, 35, 10, 5, 10]]) {
      const s = fresh()
      activate(s, d)
      activate(s, d)
      assert.equal(s.versions.length, 1)
      base(s, '', Object.fromEntries(vals.map((v, i) => [names[i], v])))
      const res = sum(s)
      assert.deepEqual(
        res.details.map((x) => +x.target),
        p.targets,
      )
      assert.equal(locate(d, d.rows[0]).page, 163)
      if (p.required_fraction === 1) {
        assert.deepEqual(
          sum(s, { factor: 0.4 }).details.map((x) => +x.target),
          [14, 14, 4, 4, 4],
        )
        if (vals[0] === 40) {
          assert.equal(res.total, '100')
          assert.equal(res.met, 4)
          assert.equal(res.details[3].gap, '5')
        } else {
          assert.equal(res.total, '47')
          assert.deepEqual(
            res.details.map((r) => +r.gap),
            h.fictional_screen.remaining,
          )
        }
      }
    }
  }
})
test('T29 / T30 • no implicit conversions', () => {
  const h = handbook()
  for (const t of h.labor.thresholds) {
    const s = fresh(),
      r = entry(s, '考核', t.min_inclusive - 1, { track: '劳动考核' })
    post(s, { ...r, value: t.min_inclusive })
    assert.equal(sum(s).total, '0')
    entry(s, '考核', t.eligible_award, { module: '劳育' })
    assert.throws(() => entry(s, '考核', t.eligible_award))
    entry(s, '服务', 3, { unit: '小时' })
    entry(s, '服务', 0.5, { track: '综合测评' })
    entry(s, '服务', 1, { module: '德育' })
    assert.equal(sum(s).total, String(1 + t.eligible_award))
  }
})
test('T34 • atomic draft switch, historical references', () => {
  const s = fresh(),
    a = book('5'),
    b = book('6')
  activate(s, a)
  entry(s, 'a', 2)
  assert.equal(difference(s, b.rows).修改.length, 1)
  const snap = structuredClone(s)
  activate(snap, b)
  assert.equal(sum(s).whole.target, '5')
  activate(s, b)
  assert.equal(sum(s).whole.target, '6')
  assert.equal(sum(s).total, '2')
  assert.equal(s.entries[0].version, a.id)
})
