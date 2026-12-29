// Isolated software UI test. No external window or network is used.
import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
fs.mkdirSync('runs', { recursive: true })
const home = fs.mkdtempSync(path.resolve('runs', 'sync-'))
const db = new Store(path.join(home, '个人数据'))
const first = db.load()
first.setup = false
db.save(first)
const env = { ...process.env, CREDIT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
let app
try {
  app = await electron.launch({
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env,
    timeout: 30000,
  })
  const p = await app.firstWindow()
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Unexpected network')
  })
  await p.setViewportSize({ width: 1250, height: 840 })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const click = async (name) => btn(name).evaluate((e) => e.click())
  const snap = async (name) => p.screenshot({ path: path.join(home, name + '.png'), scale: 'css' })
  const rule = { group: '示例班级 · 校园活动', selected: true, account: '本机微信' }
  await btn('同步微信 / QQ').waitFor()
  assert.deepEqual(await p.evaluate(() => desktop.reader('list')), [])
  assert.equal(await p.evaluate(() => desktop.reader('history', 0, { paging: true })), null)
  assert.equal(
    await p.evaluate(() =>
      desktop.reader('history', 0, { confirmed: true, paging: true, key: 'stale' }).then(
        () => false,
        () => true,
      ),
    ),
    true,
  )
  await app.evaluate(({ ipcMain, BrowserWindow }, rule) => {
    ipcMain.removeHandler('reader')
    let state, active
    globalThis.syncTest = []
    ipcMain.handle('reader', (_, action, i, value) => {
      if (action === 'list') return state ? [[0, state]] : []
      if (action === 'status') return {}
      if (action === 'history') {
        globalThis.syncTest.push({ i, ...value })
        state = {
          active: true,
          watch: false,
          candidates: [],
          busy: true,
          key: value.key,
          history: { phase: '向前查找通知', pages: 2, segments: 0, filtered: 0 },
        }
        clearTimeout(active)
        active = setTimeout(() => {
          state = {
            active: true,
            watch: false,
            busy: false,
            method: '本机中文识别',
            key: value.key,
            candidates: [
              {
                id: 'second',
                text: '【活动名称】校园摄影采风\n【报名时间】2026年12月18日12:00至12月21日24:00\n【活动时间】2026年12月22日00:00至2026年12月22日24:00\n【活动奖励】德育分3分[图片]',
                joined: true,
                history: true,
                links: ['https://example.invalid/booking'],
              },
              {
                id: 'notice',
                text: '【活动名称】冬日书画体验\n【报名时间】2026年12月18日08:00至12月22日24:00\n【活动时间】2026年12月23日14:00至16:00\n【活动奖励】全程参与可获智育分1.5分',
                joined: true,
                history: true,
                links: [],
              },
            ],
            history: {
              phase: '检查结束',
              pages: 12,
              segments: 8,
              filtered: 6,
              found: 2,
              reason: 'edge',
              route: 'window',
              returned: true,
              gaps: 0,
              existing: 0,
              qr: 1,
              joined: 2,
            },
          }
          BrowserWindow.getAllWindows()[0].webContents.send('readerChanged')
        }, 900)
      } else if (action === 'stop') {
        clearTimeout(active)
        state = null
      } else if (action === 'drop') {
        state.candidates = state.candidates.filter((c) => c.id !== value)
      } else throw Error('unexpected request')
      BrowserWindow.getAllWindows()[0].webContents.send('readerChanged')
      return state
    })
  }, rule)
  await click('同步微信 / QQ')
  await p.getByLabel('独立群窗口名称').fill(rule.group)
  const opt = p.getByRole('checkbox', { name: /本次自动翻页/ })
  assert.equal(await opt.isChecked(), false)
  await opt.check()
  await snap('sync')
  await click('开始自动同步')
  await click('停止同步')
  await btn('检查当前画面').waitFor()
  assert.equal(await opt.isChecked(), false)
  assert.deepEqual(db.load().groups, [rule])
  await opt.check()
  await click('开始自动同步')
  await click('后台继续')
  await click('同步微信 / QQ')
  await p.getByText('检查结束', { exact: true }).waitFor()
  await snap('sync-result')
  const log = await app.evaluate(() => globalThis.syncTest)
  assert.equal(log.length, 2)
  assert.ok(
    log.every(
      (x) => x.i === 0 && x.confirmed && x.paging && !x.deep && x.key === JSON.stringify(['', rule]),
    ),
  )
  await click('带码加入日历')
  await btn('带码加入日历').waitFor({ state: 'detached' })
  assert.equal(db.load().schools[0].events[0].link, 'https://example.invalid/booking')
  await click('加入日历')
  await p.locator('dialog').waitFor({ state: 'detached' })
  assert.deepEqual(
    db
      .load()
      .schools[0].events.map((e) => e.start)
      .sort(),
    ['2026-12-22T00:00', '2026-12-23T14:00'],
  )
  assert.equal(db.load().schools[0].entries.length, 0)
  await snap('sync-calendar')
  await click('同步微信 / QQ')
  assert.equal(await opt.isChecked(), false)
  await click('粘贴单群原文')
  await p
    .locator('dialog input[type="file"]')
    .last()
    .setInputFiles({
      name: '示例.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        '群聊名称：' +
          rule.group +
          '\n示例 2026/12/18 08:30\n活动名称：校园科普讲座\n活动时间：2026年12月22日10:00至12:00\n活动奖励：全程参与可获德育分1分\n乙 2026/12/18 09:30\n收到',
      ),
    })
  await p.getByText(/识别 2 条消息.*保留 1 条候选/).waitFor()
  await p.locator('dialog').last().getByRole('checkbox').check()
  await click('加入日历，缺项暂存')
  await btn('粘贴单群原文').waitFor()
  assert.equal(db.load().schools[0].events.length, 3)
  assert.equal(JSON.stringify(db.load()).includes('收到'), false)
  await click('关闭')
  for (const w of [1250, 1102, 960, 780, 690]) {
    await p.setViewportSize({ width: w, height: 792 })
    const area = await p.locator('header.month').evaluate((el) => [el.clientWidth, el.scrollWidth])
    assert.ok(area[1] <= area[0] + 1, w + ' px wide ' + area)
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS blank start, stale authorization denied, cancel, resume in background, overlap candidates, one QR opt-in, single-click calendar, TXT, no network, 5 widths',
    path.basename(home),
  )
} catch (e) {
  if (app) {
    const p = await app.firstWindow()
    console.log((await p.locator('body').innerText()).slice(-500))
  }
  throw e
} finally {
  if (app) await app.close()
}
