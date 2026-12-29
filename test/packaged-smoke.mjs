// Verify an installer built in this workspace without installing over an existing profile.
import { _electron as electron } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { Store } from '../src/store.mjs'
const version = JSON.parse(fs.readFileSync('package.json')).version
const name = process.argv[2]
assert.match(name, /^stage-[A-Za-z0-9]+$/)
const staging = path.resolve('release', name)
const root = path.resolve('runs')
fs.mkdirSync(root, { recursive: true })
const tmp = fs.mkdtempSync(path.join(root, 'packaged-'))
const data = path.join(tmp, 'isolated')
const out = path.join(tmp, 'package')
const zip = path.resolve('node_modules/electron-winstaller/vendor/7z.exe')
const exe = path.resolve('release/学分助手-Setup-x64.exe')
execFileSync(zip, ['x', '-o' + out, exe], { windowsHide: true, stdio: 'pipe' })
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
let count = 0
for (const f of fs.readdirSync(staging, { recursive: true })) {
  const src = path.join(staging, f)
  if (!fs.statSync(src).isFile()) continue
  assert.equal(hash(path.join(out, f)), hash(src), f)
  count++
}
const bundle = path.join(out, 'resources', 'app')
const pkg = JSON.parse(fs.readFileSync(path.join(bundle, 'package.json')))
assert.equal(pkg.version, version)
assert.equal(pkg.license, 'MIT')
for (const f of ['LICENSE', 'THIRD-PARTY.md']) assert.equal(hash(path.join(bundle, f)), hash(f))
assert.equal(hash(path.join(bundle, 'dist', 'PP-OCR-LICENSE.txt')), hash('models/LICENSE.txt'))
console.log('PASS installer payload file comparison', count, 'files', hash(exe))
assert.equal(fs.existsSync(data), false)
console.log('Isolated run', path.basename(tmp))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const launch = () =>
  electron.launch({
    executablePath: path.join(out, '学分助手.exe'),
    args: ['--background', '--disable-gpu', '--user-data-dir=' + data],
    env,
    timeout: 30000,
  })
let app = await launch()
const boot = async () => {
  const p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await p.waitForLoadState('domcontentloaded')
  p.setDefaultTimeout(30000)
  await p.clock.setFixedTime(new Date('2026-12-20T08:00:00Z'))
  await p.setViewportSize({ width: 1316, height: 844 })
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.locator('#root>div').waitFor()
  return p
}
try {
  const p = await boot()
  const store = new Store(path.join(data, '个人数据'))
  const click = (name) =>
    p
      .getByRole('button', { name, exact: true })
      .last()
      .evaluate((el) => el.click())
  const stats = await app.evaluate(({ app, BrowserWindow }) => [
    app.isPackaged,
    app.getPath('userData'),
    app.getVersion(),
    BrowserWindow.getAllWindows()[0].isVisible(),
  ])
  assert.deepEqual(stats, [true, data, version, false])
  p.setDefaultTimeout(20000)
  await p.locator('#root>div').waitFor()
  assert.equal(await p.locator('input:visible').count(), 1)
  assert.equal(store.load().schools[0].events.length, 0)
  assert.equal(store.load().groups.length, 0)
  await click('进入日历')
  await p.locator('.calendar').waitFor()
  assert.equal(store.load().setup, false)
  assert.equal((await p.evaluate(() => desktop.reader('list'))).length, 0)
  const c = createCanvas(540, 90),
    g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#222'
  g.font = '24px Microsoft YaHei'
  g.fillText('活动奖励：智育分1.5分', 32, 52)
  const result = await p.evaluate(
    (data) => desktop.ocr(new Uint8Array(data)),
    Array.from(c.toBuffer('image/png')),
  )
  assert.match(
    result
      .map((r) => r.text)
      .join('')
      .replace(/\s/g, ''),
    /智育分1.5分/,
  )
  assert.ok(result.some((r) => r.score > 0.8))
  console.log(
    'PASS packaged',
    version,
    'isolated hidden boot, no sources, local OCR model, quick setup, calendar',
  )
  const bulletin = [
    '2026.12.19活动一',
    '【活动名称】冬日书香分享会',
    '【报名时间】2026年12月18日08:00至2026年12月22日24:00',
    '【活动时间】2026年12月23日14:00至20:00',
    '【活动地点】图书馆一楼',
    '【活动奖励】素拓分-智育分1.5分：全程参与并签到',
    '2026.12.19活动二',
    '【活动名称】校园摄影征集',
    '【报名时间】2026年12月18日12:00至2026年12月21日24:00',
    '【活动时间】2026年12月22日00:00至24:00',
    '【活动奖励】素拓分-德育分3分[图片][图片][图片]',
  ].join('\n')
  await click('补录')
  await p.locator('dialog textarea').evaluate((node, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }, bulletin)
  await p.locator('.pastePreview').nth(1).waitFor()
  assert.equal(await p.locator('.pastePreview').count(), 2)
  await click('导入活动')
  const check = async (screen) => {
    await screen.locator('.calendar .event').first().waitFor()
    assert.equal(await screen.locator('[data-kind=activity]').count(), 2)
    assert.equal(await screen.locator('[data-kind=registration]').count(), 4)
    assert.equal(await screen.locator('.recent').count(), 2)
    assert.equal(await screen.locator('.fixOld').count(), 0)
    const s = store.load().schools[0]
    assert.deepEqual(
      s.events.map((e) => [e.title, e.status, e.start, e.end, e.reward]),
      [
        ['冬日书香分享会', '日程', '2026-12-23T14:00', '2026-12-23T20:00', '素拓分-智育分1.5分'],
        ['校园摄影征集', '日程', '2026-12-22T00:00', '2026-12-23T00:00', '素拓分-德育分3分'],
      ],
    )
    assert.equal(s.entries.length, 0)
  }
  await check(p)
  await click('2026-12-19')
  assert.equal(await p.locator('dialog .listrow').count(), 2)
  await click('关闭')
  await app.close()
  app = await launch()
  const reopened = await boot()
  await check(reopened)
  await reopened.waitForTimeout(650)
  console.log(
    'PASS empty profile, one pasted bulletin, two previews, single import, 2 registrations on Dec 19, events on Dec 22 and 23, 2 upcoming on restart, zero credits',
  )
} finally {
  await app.close()
}
