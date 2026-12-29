import { _electron as electron } from 'playwright-core'
import { zipSync, strToU8, unzipSync } from 'fflate'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { school, initial } from '../src/core/state.mjs'
import { Store } from '../src/store.mjs'
import { parse, addEvent } from '../src/core/calendar.mjs'
import { setBase } from '../src/core/ledger.mjs'
const root = path.resolve('runs')
fs.mkdirSync(root, { recursive: true })
const home = fs.mkdtempSync(path.join(root, '模拟 学生-'))
const screenshots = path.join(home, 'shots')
fs.mkdirSync(screenshots)
console.log('Run', home)
const cases = process.env.CASES && JSON.parse(fs.readFileSync(process.env.CASES)).cases
const sample = (n, text) => cases?.[n - 1].steps[0].match(/『(.*?)』/)?.[1] || text
const poster = sample(
  2,
  '春日海报征集，3 月 19 日 18:00 截稿。提交合格作品可获第二课堂 0.5 分。A3 竖版 PNG，按学院_姓名命名，投稿至 poster@example.invalid。',
)
const volunteer = sample(
  3,
  '图书馆志愿服务，报名今天 20:00 截止。明天 14:00 至 16:00 在图书馆南门集合，全程签到签退可记 2 小时志愿服务。',
)
const talk = sample(4, '3 月 23 日 15:00–17:00 创新讲座，参与者可获电子证书。')
let app, p
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const errors = []
const capture = async (name, ms = 320) => {
  await wait(ms)
  await p.evaluate(() =>
    document.getAnimations().forEach((a) => {
      try {
        a.finish()
      } catch {}
    }),
  )
  await p.screenshot({ path: path.join(screenshots, name + '.png') })
}
async function launch(scale = 1) {
  const env = { ...process.env, CREDIT_HOME: home }
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    args: ['.', '--force-device-scale-factor=' + scale, '--disable-gpu'],
    env,
    timeout: 23000,
  })
  app.process().stderr.on('data', (d) => console.log('stderr', String(d).slice(-450)))
  app.process().on('exit', (x) => console.log('exit', x))
  p = await app.firstWindow()
  await p.waitForLoadState('domcontentloaded')
  console.log('first', p.url())
  p.setDefaultTimeout(5200)
  p.on('pageerror', (e) => {
    console.log('JS ERROR', e.message)
    errors.push(e.message)
  })
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.type(), m.text().slice(0, 320))
  })
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('unexpected connection')
  })
  await p.clock.setFixedTime(new Date('2027-03-16T08:00:00Z'))
  await p.setViewportSize({ width: 1250, height: 782 })
  await p.reload({ waitUntil: 'domcontentloaded', timeout: 14000 })
  await p.locator('#root > div').waitFor()
}
const btn = (t, from = p) => from.getByRole('button', { name: t, exact: true }).last()
const click = (t, from) => btn(t, from).click()
const see = (t) => p.getByText(t, { exact: true }).last().waitFor()
const add = async (text, date, group = '院系通知') => {
  await click('补录')
  await p.getByText('来源和发布日期（选填）').click()
  await p.getByLabel('原发布日期', { exact: true }).fill(date)
  await p.getByPlaceholder('本地补录').fill(group)
  await p.locator('textarea').fill(text)
  await click('导入活动')
}
const detail = async (t) => {
  const bar = p.locator('.calendar .event').filter({ hasText: t }).first()
  if (await bar.count()) return bar.click()
  await click('搜索')
  await p.getByPlaceholder('输入活动名、群名或原文').fill(t)
  await p.locator('dialog[open] .activityRow').filter({ hasText: t }).first().click()
}
const close = async () => {
  await click('关闭')
  if (await p.getByPlaceholder('输入活动名、群名或原文').isVisible()) await click('关闭')
}
const stop = async () => {
  if (app) {
    await app.close()
    app = undefined
  }
}
const store = new Store(path.join(home, '个人数据'))
try {
  await launch()
  await see('跳过引导')
  await capture('setup')
  assert.equal(await p.locator('input:visible').count(), 1)
  await p.getByText('学院、专业与署名资料').click()
  await p.getByLabel('学号', { exact: true }).fill('00123')
  await p.getByLabel('姓名', { exact: true }).fill('示例')
  await p.getByLabel('学院', { exact: true }).fill('设计学院')
  await click('继续设置')
  await p.getByText('配置账号与群').click()
  await see('测试规则')
  await click('跳过本步')
  await p.getByText('配置可选模型').click()
  await see('作品生成')
  await click('跳过本步')
  await p.getByText('填写起始总计或从今天开始').click()
  await see('填写起始总计')
  await click('完成引导')
  await add(poster, '2027-03-15')
  await add(poster, '2027-03-16', '志愿服务')
  await add(volunteer, '2027-03-16', '志愿服务')
  await add(talk, '2027-03-16')
  await click('加入日历', p.locator('.listrow').filter({ hasText: '创新讲座' }).first())
  await p.locator('.calendar').waitFor()
  assert.equal(await p.locator('.calendar .event').count(), 3)
  await detail('图书馆志愿服务')
  await capture('volunteer')
  await close()
  await detail('春日海报征集')
  await click('登记实际得分或时长')
  await p.getByLabel('实际数值').fill('0.5')
  await click('核对入账影响')
  await click('确认计入')

  await p
    .locator('dialog[open] input[type=file]')
    .last()
    .setInputFiles({
      name: '自主作品.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('虚构的线下作品'),
    })
  await see('提交说明')
  await close()
  await capture('offline')
  await stop()
  let db = store.load(),
    s = school(db)
  assert.equal(s.profile.学号, '00123')
  assert.equal(s.entries.length, 1)
  assert.equal(s.files.length, 1)
  assert.equal(s.events[0].sources.length, 2)
  console.log('PASS offline setup T02 T03 T04 T13 T31, record and archive')
  for (const txt of [
    '3月3日14:00至16:00 读书分享会，参加可获1学分。',
    '校园摄影征集，3月12日18:00截稿，入选获得第二课堂1分。',
    '3月27日09:00至11:00 校园环保行，完成后获得2小时志愿时长。',
  ])
    addEvent(
      s,
      parse(txt, { published: txt.includes('摄影') ? '2027-03-09' : '2027-03-01', group: '学习社' }),
    )
  const names = ['德育', '智育', '体育', '美育', '劳育'],
    values = [11, 12, 8, 9, 7]
  db.models.create = process.env.AI_PORT
    ? { port: +process.env.AI_PORT, model: 'qwen2.5-0.5b', offline: true }
    : { demo: true, offline: true }
  store.save(db)
  await launch()
  await click('学分')
  await click('填写毕业要求')
  await p.getByLabel('培养方案名称（选填）').fill('示例学校培养方案')
  await p.getByLabel('适用范围（选填）').fill('全日制本科')
  await p.getByLabel('毕业所需素拓分总目标').fill('47')
  for (const [i, name] of names.entries()) {
    await click('添加素拓分类型')
    await p.getByLabel('类型名称').nth(i).fill(name)
    await p.getByLabel('类型目标（分）').nth(i).fill(String(values[i]))
  }
  await capture('rules')
  await click('保存毕业要求')
  await click('起始总计')
  await p.getByLabel('已有总计').fill('21')
  await p.getByLabel('截至日期').fill('2026-12-31')
  for (let i = 0; i < 5; i++)
    await p.getByLabel(names[i] + '（可留空）').fill(String([6, 7, 2, 4, 2][i]))
  await click('保存起始值')
  await capture('credits', 5600)
  await click('日历')
  await capture('home-before')
  await detail('春日海报征集')
  await capture('details')
  await click('预览作品 · 版本管理')
  await p.locator('dialog[open] textarea').fill('以春风为主题，强调校园的生机')
  await click(process.env.AI_PORT ? '继续修改' : '模拟修改')
  await p
    .locator('.listrow')
    .filter({ hasText: /AI 完成|AI 失败/ })
    .first()
    .waitFor({ timeout: 175000 })
  console.log('POSTER', await p.locator('.listrow').first().innerText())
  await click('日历')
  await add(
    '校园故事征文，4月5日17:00截稿。主题校园里的春天，征文提交 Word 和 PDF 格式。合格作品可获素拓1分。',
    '2027-03-29',
  )
  await detail('校园故事征文')
  await click(process.env.AI_PORT ? '一键 AI 完成' : '模拟制作 · 本机样例')
  await p
    .locator('.listrow')
    .filter({ hasText: /AI 完成|AI 失败/ })
    .nth(1)
    .waitFor({ timeout: 175000 })
  console.log('ESSAY', await p.locator('.listrow').first().innerText())
  await click('日历')
  await capture('home')
  await click('素材')
  await capture('materials')
  await click('日历')
  const end = store.load().schools[0]
  assert.equal(end.files.length, 3)
  const f = end.files.find((x) => x.meta.width),
    article = end.files.find((x) => x.meta.count)
  assert.ok(article.meta.pages >= 1)
  assert.equal(f.meta.width, 3508)
  assert.equal(f.meta.height, 4961)
  assert.ok(article.meta.count > 0)
  console.log('MEDIA', f.meta, article.meta)
  fs.writeFileSync(path.join(home, 'poster.png'), store.read(f.items[0].hash))
  fs.writeFileSync(
    path.join(home, 'essay.docx'),
    store.read(article.items.find((x) => x.name.endsWith('.docx')).hash),
  )
  fs.writeFileSync(
    path.join(home, 'essay.pdf'),
    store.read(article.items.find((x) => x.name.endsWith('.pdf')).hash),
  )
  await detail('校园故事征文')
  await click('预览作品 · 版本管理')
  await p.getByText('在本机修改正文', { exact: true }).click()
  await p
    .locator('dialog[open] details textarea')
    .last()
    .fill('春天的校园\n窗外，几只麻雀飞过刚抽芽的柳树。操场上，风把一枚蓝色的风筝送上了天空。')
  await click('保存修改版')
  await see('本人修订').catch(async () => {
    await p
      .getByText(/本人修订/)
      .first()
      .waitFor()
  })
  await capture('revision')
  const updated = store.load().schools[0]
  assert.equal(updated.files.length, 4)
  assert.equal(updated.files[0].version, 2)
  assert.equal(updated.entries.length, 1)
  assert.equal(updated.tasks.length, 2)
  const archivePath = path.join(home, 'chosen.zip')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, archivePath)
  await click('打包选中项')
  await p.getByText('已打包，提交状态未改变').first().waitFor()
  const files = unzipSync(fs.readFileSync(archivePath))
  assert.equal(Object.keys(files).length, 1)
  assert.equal(Buffer.from(Object.values(files)[0].slice(0, 4)).toString(), '%PDF')
  assert.equal(store.load().schools[0].entries.length, 1)
  await p.locator('dialog[open] .listrow').first().getByText('预览', { exact: true }).click()
  await p.locator('dialog canvas').last().waitFor()
  await p.waitForFunction(() => document.querySelector('dialog canvas')?.width > 350)
  await capture('pdf-preview')
  await close()
  console.log('PASS local revision V2, PDF page rendering and selected ZIP contents')
  await close()
  await click('补录')
  await p.locator('dialog input[type=file]').last().setInputFiles(path.join(home, 'essay.docx'))
  await p.getByText(/段可读/).waitFor()
  await close()
  const tmpPdf = path.join(home, '虚构通知.pdf')
  const pdf = await app.evaluate(async ({ BrowserWindow }) => {
    const win = new BrowserWindow({ show: false })
    await win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          '<html><body><p>Test Announcement</p><p style="break-before:page">Page 2</p></body></html>',
        ),
    )
    const data = await win.webContents.printToPDF({})
    win.destroy()
    return data.toString('base64')
  })
  fs.writeFileSync(tmpPdf, Buffer.from(pdf, 'base64'))
  const excel = path.join(home, '测试列表.xlsx')
  fs.writeFileSync(
    excel,
    zipSync({
      'xl/workbook.xml': strToU8('<sheets xmlns:r="urn:r"><sheet name="日程" r:id="1"/></sheets>'),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships><Relationship Id="1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><cols><col min="2" max="2" hidden="1"/></cols><row r="3"><c r="A3" t="inlineStr"><is><t>校园环保行，3月27日09:00至11:00，完成可获2小时志愿时长。</t></is></c><c r="B3" t="inlineStr"><is><t>TEST_PRIVATE</t></is></c></row></worksheet>',
      ),
      'xl/comments1.xml': strToU8('TEST_PRIVATE'),
    }),
  )
  const broken = path.join(home, '损坏.pdf')
  fs.writeFileSync(broken, 'bad-pdf')
  await click('补录')
  await p.locator('dialog input[type=file]').last().setInputFiles([tmpPdf, excel, broken])
  await p.getByText('2 段可读', { exact: true }).first().waitFor()
  await p.getByText('1 段可读', { exact: true }).first().waitFor()
  await p
    .getByText(/读取失败/)
    .first()
    .waitFor()
  await capture('attachments')
  await p.getByText('来源和发布日期（选填）').click()
  await p.getByLabel('原发布日期', { exact: true }).fill('2027-03-10')
  await click('导入活动')
  const after = store.load()
  assert.ok(!JSON.stringify(after).includes('TEST_PRIVATE'))
  assert.ok(JSON.stringify(after).includes('日程 · 第 3 行'))
  console.log('PASS test PDF 2 pages, DOCX, XLSX hidden cell and corrupt file')
  await click('设置')
  await p.getByLabel('关闭过渡动效').check()
  await p.getByLabel('使用不透明背景').check()
  await p.locator('input[type=color]').nth(2).fill('#fffba0')
  await p.locator('input[type=color]').first().fill('#232983')
  assert.equal(store.load().prefs.colors[2], '#fffba0')
  await click('日历')
  await p.setViewportSize({ width: 560, height: 495 })
  await detail('图书馆志愿服务')
  await capture('narrow')
  await close()
  assert.equal(errors.length, 0)
  console.log('PASS restarted, rules, works, DOCX, narrow layout')
  await stop()
  for (const scale of [1.5, 2]) {
    await launch(scale)
    await p.setViewportSize({ width: 730, height: 540 })
    await detail('图书馆志愿服务')
    if (scale === 1.5) await click('标记已报名')
    await see('已报名 · 撤销标记')
    await capture('scale-' + scale)
    await close()
    assert.equal(store.load().prefs.colors[2], '#fffba0')
    if (scale === 2) {
      await click('设置')
      await click('恢复默认')
      assert.equal(store.load().prefs.colors[2], initial().prefs.colors[2])
    }
    await stop()
  }
  console.log('PASS scale 150% and 200%')
} catch (err) {
  console.log('ROOT', err)
  if (p && !p.isClosed()) {
    console.log((await p.locator('body').innerText()).slice(-950))
    await capture('failed')
  }
  throw err
} finally {
  await stop()
}
