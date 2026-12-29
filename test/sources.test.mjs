import test from 'node:test'
import assert from 'node:assert/strict'
import { ingest, status, filter } from '../src/core/sources.mjs'
const time = (d) => Date.parse('2027-03-' + d + ':00+08:00')
const rule = {
  account: 'test',
  group: 'A',
  selected: true,
  deny: '丙',
  allow: '甲、丙',
  exclude: '二手转卖',
}
const packet = (t, ...xs) => ({
  now: time(t),
  available: true,
  complete: true,
  account: 'test',
  messages: xs.map((d) => ({ at: time(d), account: 'test', group: 'A', member: '甲', text: d })),
})
test('T01 / T36 • synthetic source, 168h then persistent incremental cursor', () => {
  let list = [],
    add = (m) => list.push(m.text)
  const a = ingest(rule, packet('16T16:00', '09T15:59', '09T16:01', '16T15:00'), add)
  assert.deepEqual(list, ['09T16:01', '16T15:00'])
  const p = packet('26T16:00', '17T11:00', '20T15:00')
  assert.equal(ingest(a, { ...p, available: false }, add).cursor, a.cursor)
  const b = ingest(JSON.parse(JSON.stringify(a)), p, add)
  assert.equal(list.length, 4)
  assert.equal(ingest(b, { ...p, complete: false }, add).cursor, b.cursor)
  assert.equal(ingest(a, { ...p, account: 'other' }, add).cursor, a.cursor)
  assert.equal(list.length, 4)
})
test('T06 • local filters', () => {
  const m = packet('16T16:00', '16T15:00').messages[0]
  for (const diff of [{ group: 'B' }, { member: '丙' }, { member: '乙' }, { text: '二手转卖' }])
    assert.notEqual(filter(rule, { ...m, ...diff }), '符合筛选')
  assert.equal(filter(rule, m), '符合筛选')
})
test('T14 • capability gates', () => {
  assert.equal(status(['群文字'], true)['群文字'], '可用')
  assert.equal(status(['群文字'], true)['附件'], '未验证')
  assert.equal(status(['群文字'], false)['群文字'], '未验证')
})
