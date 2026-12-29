import { Store, safeName, writeAtomic } from '../src/store.mjs'
import { school } from '../src/core/state.mjs'
import { post } from '../src/core/ledger.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
test('T13 / T15 / T18 / T34 • local persistence and attachment restore', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '学分 助手-'))
  const a = new Store(path.join(dir, '用户 甲')),
    b = new Store(path.join(dir, '用户 乙'))
  const db = a.load(),
    s = school(db)
  db.models = { secret: 'TEST-PRIVATE' }
  db.groups = ['privateGroup']
  const hash = a.put(Buffer.from('word'))
  s.files.push({ id: 'a', items: [{ hash }] })
  post(s, { eventId: 'a', unit: '分', track: '积分', date: '2027-03-18', value: '0.5' })
  a.save(db)
  b.save(b.load())
  assert.equal(school(a.load()).entries.length, 1)
  s.tasks = [{ id: 'draft', title: '模拟生成', state: '生成中' }]
  a.save(db)
  assert.equal(school(a.load()).tasks[0].state, '生成中')
  assert.equal(school(a.load(true)).tasks[0].state, '中断待核对')
  const zip = a.pack(true)
  assert.equal(school(a.load()).tasks[0].state, '生成中')
  assert.ok(b.inspect(zip).length)
  b.restore()
  b.inspect(zip)
  b.restore()
  assert.equal(school(b.load()).entries.length, 1)
  assert.equal(b.read(hash).toString(), 'word')
  assert.deepEqual(b.load().models, {})
  assert.deepEqual(b.load().groups, [])
  assert.throws(() => b.inspect(Buffer.from('broken')))
  assert.throws(() => writeAtomic(path.join(dir, 'not-found', 'x'), 'a'))
  assert.throws(() => safeName('hi.exe'))
  const original = a.file
  a.file = path.join(dir, 'missing', 'x')
  assert.throws(() => a.save(db))
  a.file = original
  assert.equal(school(a.load()).entries[0].value, '0.5')
  for (const p of [dir])
    if (path.dirname(p) === os.tmpdir() && path.basename(p).startsWith('学分 助手-'))
      fs.rmSync(p, { recursive: true })
})
