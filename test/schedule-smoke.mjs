import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { initial, school } from '../src/core/state.mjs'
import { parse } from '../src/core/calendar.mjs'
import { Store } from '../src/store.mjs'
const dir = path.resolve('runs')
fs.mkdirSync(dir, { recursive: true })
const home = fs.mkdtempSync(path.join(dir, 'calendar-'))
console.log(path.basename(home))
const store = new Store(path.join(home, '个人数据'))
const first =
  '2026.12.19活动一\n活动名称：冬日书香分享会\n活动囚容：现场设有阅读区和写联区。\n活动地点：图书馆一楼\n报名时间：2026年12月18日08:00一一2026年1222日24:00\n活动时间：2026年12月23日14:002026年12月23日20:00\n活动奖励：素拓分一智育分1.5分:全程参与并签到'
const second =
  '2026.12.19活动二\n【活动通知】\n【活动名称】校园摄影征集\n【报名时间】2026年12月18日12:00 — 2026年12月21日24:00\n【活动时间】2026年12月22日00:00 — 2026年12月22日24:00\n【活动奖励】素拓分-德育分3分[图片][图片][图片]'
const d = initial(),
  s = school(d)
const a = parse(first, { group: '校园通知', window: true }),
  b = parse(second, { group: '校园通知' })
Object.assign(a, {
  title: '冬日书香分享会',
  reward: '活动囚容：现场设有阅读区，活动奖励：素拓分一智育分1.5分:全程参与并签到',
  issue: '识别',
  status: '待确认',
})
Object.assign(b, { title: '活动二', start: '2026-12-19', end: '', manual: true, status: '日程' })
s.events.push(a, b)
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
  await shot('quickstart')
  await click('进入日历')
  await click('预览修复 2 项活动')
  await shot('fix')
  await click('取消')
  assert.equal(store.load().schools[0].events[1].title, '活动二')
  await click('预览修复 2 项活动')
  await click('修复并加入日历')
  let bars = p.locator('.calendar [data-kind=registration]'),
    activity = p.locator('.calendar [data-kind=activity]')
  assert.equal(await bars.count(), 4)
  assert.equal(await activity.count(), 2)
  await p.waitForTimeout(5400)
  await shot('timeline')
  assert.equal(await p.locator('.recent').count(), 2)
  await click('2026-12-19')
  assert.equal(await p.locator('dialog .listrow').count(), 2)
  await click('关闭')
  await p.locator('.event').filter({ hasText: '冬日书香分享会' }).first().click()
  const drawer = await p.locator('dialog[open]').innerText()
  assert.match(drawer, /12月22日 24:00/)
  assert.match(drawer, /12月23日 14:00/)
  assert.doesNotMatch(drawer, /活动囚容|\[图片\]|活动奖励/)
  await shot('timeline-detail')
  await click('编辑')
  assert.equal(
    await p.locator('dialog[open] form input:visible, dialog[open] form textarea:visible').count(),
    7,
  )
  await shot('compact')
  await click('关闭')
  await click('关闭')
  await p.getByLabel('显示报名期').click()
  assert.equal(await bars.count(), 0)
  await app.close()
  await launch()
  bars = p.locator('.calendar [data-kind=registration]')
  activity = p.locator('.calendar [data-kind=activity]')
  assert.equal(await bars.count(), 0)
  assert.equal(await activity.count(), 2)
  await p.getByLabel('显示报名期').click()
  await click('补录')
  const two =
    '活动一：冬日乐团演出\n报名时间：18日到22日\n活动时间：12月23日09:00至11:00\n活动奖励：美育分1分\n活动二：新年诗词讲座\n活动时间：12月23日18:00至19:00\n活动奖励：智育分1分'
  await p.locator('dialog textarea').fill(two)
  assert.equal(await p.locator('dialog .pastePreview').count(), 2)
  await shot('import')
  await click('导入活动')
  assert.equal(await activity.count(), 4)
  await click('2026-12-23')
  assert.equal(await p.locator('dialog .listrow').count(), 3)
  await click('关闭')
  await p.waitForTimeout(5400)
  await shot('same-day')
  const rects = await p
    .locator('.calendar .week')
    .nth(3)
    .locator('.event')
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()))
  for (let i = 0; i < rects.length; i++)
    for (let j = 0; j < i; j++) {
      const x = rects[i],
        y = rects[j]
      assert.ok(
        x.left >= y.right || x.right <= y.left || x.bottom <= y.top || x.top >= y.bottom,
        JSON.stringify([x, y]),
      )
    }
  await p.setViewportSize({ width: 860, height: 640 })
  await shot('calendar-small')
  assert.equal(store.load().schools[0].entries.length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS first launch, legacy repair cancel/accept, first 2 deadlines, 4 weekly bars, 2 upcoming, day list, optional fields, preference restart, 3 same day activities and no overlapping hit areas',
  )
} finally {
  await app?.close()
}
