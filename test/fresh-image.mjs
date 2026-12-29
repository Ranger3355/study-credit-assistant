import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { noticePicture } from './notice-picture.mjs'
import { Store } from '../src/store.mjs'
const root = path.resolve('runs')
fs.mkdirSync(root, { recursive: true })
const home = fs.mkdtempSync(path.join(root, 'first-image-'))
console.log(path.basename(home))
const env = { ...process.env, CREDIT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({
  args: ['.', '--force-device-scale-factor=1.5', '--disable-gpu'],
  env,
  timeout: 25000,
})
try {
  const p = await app.firstWindow()
  await p.waitForLoadState('domcontentloaded')
  p.setDefaultTimeout(23000)
  await p.clock.setFixedTime(new Date('2026-12-20T08:00:00Z'))
  await p.setViewportSize({ width: 1316, height: 844 })
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.locator('#root>div').waitFor()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('network')
  })
  const click = (name, from = p) => from.getByRole('button', { name, exact: true }).last().click()
  const shot = async (n) => {
    await p.waitForTimeout(5500)
    await p.screenshot({ path: path.join(home, n + '.png'), scale: 'css' })
  }
  const store = new Store(path.join(home, '个人数据'))
  assert.equal(store.load().schools[0].events.length, 0)
  await click('进入日历')
  await click('补录')
  const buffer = noticePicture()
  fs.writeFileSync(path.join(home, 'input.png'), buffer)
  await p
    .locator('dialog input[type=file]')
    .last()
    .setInputFiles({ name: '两项校园活动.png', mimeType: 'image/png', buffer })
  await p.getByText('两项校园活动.png', { exact: false }).waitFor()
  await click('导入活动')
  await p.locator('.pendingTitle').nth(1).waitFor()
  await shot('queue')
  for (const title of ['冬日书香分享会', '校园摄影征集']) {
    const row = p.locator('.listrow').filter({ hasText: title })
    await click('加入日历', row)
    await p.locator('.calendar').waitFor()
    assert.equal(await p.locator('dialog[open]').count(), 0)
    if (title === '冬日书香分享会') await click('待确认')
  }
  await shot('calendar')
  assert.equal(await p.locator('.recent').count(), 2)
  assert.equal(await p.locator('.event.regBar').count(), 4)
  assert.equal(await p.locator('.fixOld').count(), 0)
  await click('2026-12-19')
  assert.equal(await p.locator('dialog .listrow').count(), 2)
  await click('关闭')
  await p.locator('.recent').filter({ hasText: '冬日书香分享会' }).click()
  const view = await p.locator('dialog').innerText()
  assert.match(view, /12月22日 24:00/)
  assert.match(view, /12月23日 14:00/)
  assert.match(view, /智育分1.5分/)
  assert.doesNotMatch(view, /活动囚容|活动奖励|\[图片\]|报名说明/)
  await shot('first-detail')
  const s = store.load().schools[0]
  assert.equal(s.entries.length, 0)
  assert.deepEqual(
    s.events.map((e) => e.reward),
    ['素拓分-智育分1.5分', '素拓分-德育分3分'],
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS empty profile to 11-line PNG, 2 candidates, one click each, 2 registrations on Dec 19, explicit times, clean rewards, no credit entry, no web request',
  )
} finally {
  await app.close()
}
