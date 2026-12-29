import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { initial, school } from '../src/core/state.mjs'
import { parse } from '../src/core/calendar.mjs'
import { Store } from '../src/store.mjs'
const dir = path.resolve('runs')
fs.mkdirSync(dir, { recursive: true })
const home = fs.mkdtempSync(path.join(dir, 'second-'))
console.log(path.basename(home))
const store = new Store(path.join(home, '个人数据'))
const d = initial(),
  s = school(d)
d.setup = false
const list = [
  '春日笔记评选',
  '博物馆讲解招募',
  '校园创意写作坊',
  '云端读书活动',
  '公共艺术讲堂',
  '周末摄影课',
]
for (const [i, title] of list.entries()) {
  const text =
    '【活动名称】' +
    title +
    '\n【活动时间】2026年12月23日' +
    (10 + i) +
    ':00—' +
    (11 + i) +
    ':00\n【活动奖励】' +
    (i
      ? '智育分1分'
      : '一等奖：智育分5分纪念杯一只\n二等奖：智育分4分雨伞一把\n三等奖：智育分3分台灯一盏\n参与者：智育分2分[图片]')
  const e = parse(text, { group: '合成校园公告', published: '2026-12-19T17:00' })
  Object.assign(e, { status: '日程', registered: i === 3, completed: i === 4 })
  if (i === 5)
    s.entries.push({
      id: 'test',
      eventId: e.id,
      title,
      track: '素拓分',
      unit: '分',
      value: '2',
      date: '2026-12-23',
      confirmed: '2026-12-23T22:15:00Z',
    })
  s.events.push(e)
}
store.save(d)
const env = { ...process.env, CREDIT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
const errors = []
let app, p
const launch = async () => {
  app = await electron.launch({
    args: ['.', '--force-device-scale-factor=1.5', '--disable-gpu'],
    env,
    timeout: 24000,
  })
  p = await app.firstWindow()
  await p.waitForLoadState('domcontentloaded')
  p.setDefaultTimeout(16000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('outgoing')
  })
  await p.clock.setFixedTime(new Date('2026-12-20T08:00:00Z'))
  await p.setViewportSize({ width: 1316, height: 844 })
  await p.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
  await p.locator('#root>div').waitFor()
}
const click = async (name) => p.getByRole('button', { name, exact: true }).last().click()
const shot = async (name) => {
  await p.waitForTimeout(420)
  await p.screenshot({ path: path.join(home, name + '.png'), scale: 'css' })
}
try {
  await launch()
  await p.locator('.calendar .event').first().waitFor()
  assert.equal(await p.locator('.calendar .event').count(), 3)
  assert.equal(await p.locator('.recent').count(), 6)
  const date = p.locator('[aria-label="2026-12-23"]')
  await date.locator('..').click({ position: { x: 70, y: 14 } })
  assert.equal(await date.getAttribute('class'), 'selected')
  assert.equal(await p.locator('[aria-label="2026-12-20"]').getAttribute('class'), 'today')
  await shot('priority')
  await click('另有 3 项')
  const rows = p.locator('.activityRow')
  assert.equal(await rows.count(), 6)
  assert.deepEqual(await rows.locator('.progressBadge').allTextContents(), [
    '待参与',
    '待参与',
    '待参与',
    '已报名',
    '已完成',
    '已得分',
  ])
  assert.equal(await p.locator('.activityRow.handled').count(), 3)
  await rows.first().hover()
  await p.waitForTimeout(220)
  assert.equal(await p.locator('.calendar .event').count(), 1)
  assert.equal(await p.locator('.activityRow.is-faded').count(), 5)
  await p.mouse.move(8, 8)
  await p.waitForTimeout(220)
  assert.equal(await p.locator('.calendar .event').count(), 3)
  await shot('day-progress')
  await click('关闭')
  await p.locator('.recent').first().hover()
  await p.waitForTimeout(220)
  assert.equal(await p.locator('.calendar .event').count(), 1)
  await p.mouse.move(8, 8)
  await p.waitForTimeout(220)
  assert.equal(await p.locator('.calendar .event').count(), 3)
  await p.locator('.event').filter({ hasText: list[0] }).first().click()
  for (const x of ['一等奖', '二等奖', '三等奖', '参与者'])
    assert.ok((await p.locator('dialog[open]').innerText()).includes(x))
  await shot('prizes')
  await click('标记已报名')
  await click('关闭')
  assert.equal(await p.locator('.calendar .event').count(), 3)
  await click('另有 3 项')
  assert.equal(await rows.locator('.progressBadge').filter({ hasText: '已报名' }).count(), 2)
  await click('关闭')
  await click('同步微信 / QQ')
  await click('QQ 群')
  await p.getByPlaceholder('输入完整群名，首次填写即可').fill('示例校园群')
  await p.getByText('本次自动翻页，补读之前的通知').click()
  assert.equal(await p.locator('dialog[open] input[type=checkbox]:checked').count(), 1)
  assert.match(await p.locator('dialog[open]').innerText(), /展开折叠/)
  await shot('qq')
  await click('微信群')
  assert.equal(await p.locator('dialog[open] input[type=checkbox]:checked').count(), 0)
  assert.equal(await p.getByPlaceholder('输入完整群名，首次填写即可').inputValue(), '')
  await click('关闭')
  await click('学分')
  await click('填写毕业要求')
  await p.getByLabel('培养方案名称（选填）').fill('虚构高校培养方案')
  await p.getByLabel('适用范围（选填）').fill('本科生')
  await p.getByLabel('毕业所需素拓分总目标').fill('8')
  await shot('training')
  await click('保存毕业要求')
  assert.match(await p.locator('.credits').innerText(), /目标 8 分/)
  assert.deepEqual(errors, [])
  console.log(
    'PASS prioritized month, badges and overflow, four award levels, reversible registration, QQ channel isolation and local plan activation',
  )
} finally {
  await app?.close()
}
