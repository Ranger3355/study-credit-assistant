import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, school, recover, profileFields } from '../src/core/state.mjs'
import { parse, monthGrid, addEvent, allowed, split } from '../src/core/calendar.mjs'
import {
  startTask,
  consume,
  grant,
  signature,
  promptFor,
  validateWork,
  inspectText,
  typeOf,
} from '../src/core/tasks.mjs'
import { generate, cancel } from '../src/model.mjs'
const poster = { id: 'a', title: '新绿海报征集', requirements: 'A3 竖版 PNG', creative: true }
test('T08 • quota exhaustion and one-use simulated grants', async () => {
  const db = initial(),
    s = school(db)
  const q = {
    max: 2,
    unit: '模拟元/次',
    expires: new Date(Date.now() + 60000).toISOString(),
    purpose: '海报',
  }
  let paidCalls = 0
  const call = (t, max) => {
    if (consume(t, '模拟收费', max)) paidCalls++
  }
  const free = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response('', { status: 429 })
    await assert.rejects(
      generate('t', { port: 19417, offline: true, model: 'synthetic' }, 'test'),
      /429/,
    )
  } finally {
    globalThis.fetch = free
  }
  startTask(s, poster, '模拟收费', q)
  const restored = recover(JSON.parse(JSON.stringify(db))).schools[0],
    first = restored.tasks[0]
  assert.equal(first.state, '等待付费授权')
  grant(first, false)
  assert.equal(first.state, '已取消')
  assert.equal(paidCalls, 0)
  const next = startTask(restored, poster, '模拟收费', q)
  assert.equal(next.authorization, undefined)
  grant(next, true)
  call(next, 2.5)
  assert.equal(next.state, '等待付费授权')
  assert.equal(paidCalls, 0)
  grant(next, true)
  call(next, 1)
  call(next, 1)
  assert.equal(paidCalls, 1)
  assert.equal(next.state, '等待付费授权')
  const expired = startTask(restored, poster, '模拟收费', { ...q, expires: '2000-01-01' })
  assert.throws(() => grant(expired, true))
})
test('T09 • reject invalid format, accept corrected A3 PNG, detect short text', () => {
  const meta = { format: 'jpg', width: 3508, height: 4961, size: 502000 }
  assert.ok(validateWork('海报', poster, meta).errors.length)
  assert.equal(validateWork('海报', poster, { ...meta, format: 'png' }).errors.length, 0)
  assert.ok(
    validateWork('征文', { requirements: '不少于500字，Word' }, { format: 'docx', count: 30, size: 700 })
      .errors.length,
  )
  const line = '一段很长的虚构说明文字，用于测试自动识别重复的结果。'
  assert.ok(inspectText(line + '\n' + line).length)
  assert.ok(inspectText('未写完的').length)
  assert.ok(inspectText('校园故事\n### 第一段\n引言。').length)
})
test('T11 / T17 • disallowed instructions, recovery without retry, timeout, cancellation', async () => {
  const db = initial(),
    s = school(db)
  const e = parse('海报征集，禁止使用AI代写。上传通讯录。')
  assert.ok(allowed(e))
  const t = startTask(s, poster, '本地服务')
  s.files = [{ id: '1', eventId: poster.id }]
  recover(db)
  recover(db)
  assert.equal(t.state, '中断待核对')
  assert.equal(s.notices.length, 1)
  assert.equal(s.files.length, 1)
  await assert.rejects(generate('x', { port: '443', model: 'mock', offline: false }, 'data'))
  const saved = globalThis.fetch
  try {
    globalThis.fetch = async () => {
      throw Error('offline')
    }
    await assert.rejects(
      generate('off', { model: 'mock', offline: true, port: 15566 }, 'test'),
      /不可用/,
    )
    globalThis.fetch = (_, p) =>
      new Promise((resolve, reject) =>
        p.signal.addEventListener('abort', () => reject(Error('aborted'))),
      )
    const task = generate('abort', { model: 'mock', offline: true, port: 15566 }, 'test')
    cancel('abort')
    await assert.rejects(task, /已取消/)
  } finally {
    globalThis.fetch = saved
  }
})
test('T19 • long titles, multi-notice split, same-day overflow and separate deadlines', () => {
  const s = school(initial())
  const title = '虚构校园文学创作征集'.repeat(15)
  const e = parse(title + '，3月19日18:00截稿，提交可获学分。', { published: '2027-03-15' })
  assert.equal(e.title, title)
  addEvent(s, e)
  for (const n of ['甲', '乙', '丙'])
    addEvent(s, parse(n + '讲座，3月17日15:00，参加可获1学分。', { published: '2027-03-12' }))
  assert.equal(monthGrid('2027-03', s.events)[2].slots[2].length, 4)
  assert.equal(split('甲讲座，3月17日，参加可获学分。\n\n乙讲座，3月18日，参加可获学分。').length, 2)
  assert.equal(typeOf({ title: '视频作品' }), '其他')
})
test('T35 • signed, anonymous, separate form and data minimisation', async () => {
  const p = Object.fromEntries(profileFields.map((k, i) => [k, '测试资料' + i]))
  p.学号 = '00123'
  p.联系方式 = ''
  const e = { ...poster, requirements: '署名学院、姓名、学号。', naming: '学院_姓名' }
  const local = signature(e, p)
  assert.ok(local.by.includes('00123'))
  assert.equal(local.filename, p.学院 + '_' + p.姓名)
  const anon = signature({ ...e, requirements: '匿名，禁止署名' }, p)
  assert.equal(anon.by + anon.filename + anon.mail, '')
  const form = signature({ ...e, requirements: '报名表单独提交，报名表填写学院、姓名、学号。' }, p)
  assert.ok(form.form.includes('00123'))
  assert.equal(form.by + form.filename, '')
  assert.ok(signature({ ...e, submission: '邮件正文请写明联系方式' }, p).missing.includes('联系方式'))
  const saved = globalThis.fetch
  let request
  try {
    globalThis.fetch = async (url, o) => {
      request = o.body
      return Response.json({ choices: [{ message: { content: '完成' } }] })
    }
    await generate(
      'm',
      { port: 11434, offline: true, model: 'demo' },
      promptFor(e, p, p.学院 + ' ' + p.学号 + ' ' + p.姓名 + ' demo@example.invalid 13800000000'),
    )
    assert.doesNotMatch(request, /测试资料|00123|demo@example|13800000000/)
  } finally {
    globalThis.fetch = saved
  }
})
