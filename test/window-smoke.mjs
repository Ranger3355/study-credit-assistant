// Synthetic replay drives the UI only. No process attaches to any chat.
import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import QR from 'qrcode'
import { parse } from '../src/core/calendar.mjs'
import { unzipSync } from 'fflate'
fs.mkdirSync('runs', { recursive: true })
const home = fs.mkdtempSync(path.resolve('runs', '合成来源-'))
const store = new Store(path.join(home, '个人数据'))
const d = store.load()
d.setup = false
const rule = { group: '示例 · 校园读书会', account: '模拟账号', selected: true }
d.groups = [rule]
d.models = { create: { offline: true, autoFix: true, model: '模拟接口', port: 43127 } }
for (const t of [
  '校园读书会作品征集，提交3页PPT',
  '书单整理作品征集，提交Excel工作簿',
  '阅读主题征文，提交至少500字的作品',
])
  d.schools[0].events.push(parse(t))
store.save(d)
const env = { ...process.env, CREDIT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
let app
try {
  app = await electron.launch({
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env,
    timeout: 25000,
  })
  const p = await app.firstWindow()
  const requests = []
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(true)
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(16000)
  await p.setViewportSize({ width: 1250, height: 846 })
  const href = 'https://example.invalid/signup'
  await app.evaluate(
    ({ ipcMain, BrowserWindow }, { rule, href }) => {
      ipcMain.removeHandler('reader')
      ipcMain.removeHandler('generate')
      ipcMain.handle('generate', (_, id, cfg, prompt) => {
        if (prompt.includes('演示文稿'))
          return '阅读与观察|从一页走向一座城\n记录|摘录引起注意的段落。\n回看|分享阅读体验。'
        if (prompt.includes('表格')) return '书名|阅读主题\n山中笔记|自然观察\n小镇新事|乡土生活'
        return '窗前的树\n秋天的影子越来越长。'
      })
      let state
      ipcMain.handle('reader', (_, action, i) => {
        if (action === 'list') return state ? [[0, state]] : []
        if (action === 'start') {
          state = {
            active: true,
            watch: true,
            seen: new Date().toISOString(),
            total: 4,
            filtered: 3,
            qr: 1,
            key: JSON.stringify(['', rule]),
            candidates: [
              {
                id: 'x',
                text: '活动名称：暮春读书会\n报名时间：2027年4月5日08:00至2027年4月7日18:00\n活动时间：2027年4月8日17:00至19:00\n活动地点：图书馆南厅\n报名方式：扫码报名。参加活动可获第二课堂0.5分。',
                links: [href],
                truncated: true,
              },
            ],
          }
        } else if (action === 'drop') state.candidates = []
        else if (action === 'stop') state = null
        BrowserWindow.getAllWindows()[0].webContents.send('readerChanged')
        return state
      })
    },
    { rule, href },
  )
  const button = (t) => p.getByRole('button', { name: t, exact: true }).last()
  const click = (t) => button(t).evaluate((x) => x.click())
  const shoot = async (name) => {
    await p.waitForTimeout(400)
    await p.screenshot({ path: path.join(home, name + '.png') })
  }
  await click('设置')
  await click('微信与 QQ')
  assert.equal(await button('本次持续读取').isDisabled(), true)
  await shoot('consent')
  await p.getByLabel(/我已核对微信账号/).evaluate((x) => x.click())
  await click('本次持续读取')
  await p.locator('.readMetrics').waitFor()
  assert.match(await p.locator('.readMetrics').innerText(), /候选待核对/)
  await shoot('reader')
  await click('待确认')
  await click('选择报名入口')
  await p.getByText('邻近二维码 · 请选择对应入口').waitFor()
  await p.getByLabel(href).evaluate((x) => x.click())
  await shoot('review')
  await click('加入日历')
  await p.waitForTimeout(280)
  const e = store.load().schools[0].events.find((x) => x.title === '暮春读书会')
  assert.equal(e.status, '日程')
  assert.equal(e.link, href)
  assert.equal(e.title, '暮春读书会')
  assert.equal(e.register, '2027-04-07T18:00')
  await click('设置')
  await click('微信与 QQ')
  await click('停止并清空候选')
  await button('检查一次').waitFor()
  console.log('PASS synthetic window UI approval, QR consent, review, persistence, stop')
  await click('补录单群聊天记录')
  await p
    .locator('dialog textarea')
    .fill(
      '测试成员甲 2027-04-06 16:20\n风筝比赛活动通知，明天14:30集合。参加活动可获第二课堂0.5分。\n测试成员乙 2027-04-06 17:00\n普通消息无需保留',
    )
  await click('在本机筛选')
  await p.locator('dialog input[type=checkbox]').evaluate((el) => el.click())
  await shoot('history')
  await click('加入日历，缺项暂存')
  const snapshot = store.load().schools[0]
  assert.equal(snapshot.events.find((e) => e.title.includes('风筝比赛')).start, '2027-04-07T14:30')
  assert.doesNotMatch(JSON.stringify(snapshot), /普通消息无需保留|测试成员[甲乙]/)
  console.log('PASS local transcript, sender filtering, date anchor, no unrelated text retained')
  const c = createCanvas(1000, 620),
    g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#13314f'
  g.font = '36px Microsoft YaHei'
  g.fillText('活动名称：图书馆志愿者招募', 60, 90)
  g.fillText('活动时间：2027年4月15日 14:30', 60, 160)
  g.fillText('扫码报名，全程可记志愿时长 2 小时。', 60, 230)
  g.drawImage(
    await loadImage(await QR.toBuffer(href, { width: 288, color: { dark: '#67b5eb' } })),
    55,
    264,
  )
  const png = c.toBuffer('image/png')
  const result = await p.evaluate((bytes) => desktop.ocr(new Uint8Array(bytes)), Array.from(png))
  assert.match(result.map((l) => l.text.replace(/\s/g, '')).join(''), /志愿/)
  await click('日历')
  await click('补录')
  await p
    .locator('dialog input[type=file]')
    .last()
    .setInputFiles({ name: '模拟活动.png', mimeType: 'image/png', buffer: png })
  await p.getByText('图片二维码 · 本机识别').waitFor()
  await p.getByLabel(href).evaluate((x) => x.click())
  await click('导入活动')
  await p.waitForTimeout(300)
  const imported = store.load().schools[0].events.find((x) => x.sources[0].name === '模拟活动.png')
  assert.ok(imported)
  assert.equal(imported.link, href)
  assert.equal(imported.status, '待确认')
  assert.equal(requests.length, 0)
  assert.equal(errors.length, 0)
  console.log('PASS Windows OCR + local QR on synthetic image, no outgoing webpage requests')
  for (const [title, format] of [
    ['校园读书会作品征集', 'pptx'],
    ['书单整理作品征集', 'xlsx'],
    ['阅读主题征文', 'docx'],
  ]) {
    await click('待确认')
    await p
      .locator('.pendingTitle')
      .filter({ hasText: title })
      .first()
      .evaluate((x) => x.click())
    await click('一键 AI 完成')
    for (let attempt = 0; attempt < 250; attempt++) {
      const tasks = store.load().schools[0].tasks
      if (tasks.some((x) => x.title === title && ['AI 完成', 'AI 失败'].includes(x.state))) break
      await p.waitForTimeout(100)
    }
    const db = store.load().schools[0],
      task = db.tasks.find((t) => t.title === title),
      files = db.files.filter((f) => f.eventId === task.eventId)
    console.log(format, task.state, task.error || '', files.length)
    assert.equal(files.length, format === 'docx' ? 3 : 1)
    assert.equal(task.state, format === 'docx' ? 'AI 失败' : 'AI 完成')
    assert.equal(files[0].meta.format, format)
    const bytes = store.read(files[0].items[0].hash)
    assert.ok(unzipSync(bytes)['[Content_Types].xml'])
    fs.writeFileSync(path.join(home, 'sample.' + format), bytes)
  }
  assert.equal(store.load().schools[0].entries.length, 0)
  assert.equal(errors.length, 0)
  assert.equal(requests.length, 0)
  console.log('PASS synthetic text service to editable PPTX, XLSX and 2 bounded repairs, 3 drafts kept')
  console.log(path.basename(home))
} finally {
  await app?.close()
}
