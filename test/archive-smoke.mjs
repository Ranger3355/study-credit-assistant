// No account or real chat is involved. Only the OS file picker is stubbed.
import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
fs.mkdirSync('runs', { recursive: true })
const home = fs.mkdtempSync(path.resolve('runs', 'single-source-'))
const folder = path.join(home, '个人数据'),
  store = new Store(folder),
  d = store.load()
const qq = process.argv.includes('--qq')
const group = '示例读书社',
  file = path.join(home, 'example.jsonl')
d.setup = false
d.groups = [{ selected: true, account: '示例账号', group, ...(qq ? { provider: 'qq' } : {}) }]
store.save(d)
const now = Math.floor(Date.now() / 1000) - 15
const msg = (content, stamp) => ({
  _type: 'message',
  timestamp: stamp,
  sender: 'fiction',
  type: 0,
  content,
  accountName: '虚构成员',
})
const notice = (n) =>
  '活动名称：春季书展第' +
  n +
  '场\n活动时间：2027年3月' +
  (20 + n) +
  '日14:00\n活动奖励：参加可获智育分1分'
const head = {
  _type: 'header',
  chatlab: { version: '0.0.2', exportedAt: now },
  meta: { name: group, platform: qq ? 'QQ' : 'wechat', type: 'group', groupId: 'example' },
}
const seed = [
  head,
  msg(notice(5), now - 8 * 86400),
  msg(notice(1), now - 72),
  msg('无关内容不应保留', now - 22),
]
fs.writeFileSync(file, seed.map((v) => JSON.stringify(v)).join('\n') + '\n')
const env = { ...process.env, CREDIT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
let app, p
const click = (name) => p.getByRole('button', { name, exact: true }).evaluate((e) => e.click())
const boot = async () => {
  app = await electron.launch({
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env,
    timeout: 30000,
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(13000)
  await p.setViewportSize({ width: 1250, height: 850 })
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, file)
  await click('同步微信 / QQ')
  if (qq) await click('QQ 群')
  await click('原文文件')
}
const finish = async (n) => {
  await p.getByText('原文同步结束', { exact: true }).waitFor()
  await p.waitForFunction(async (count) => (await desktop.load()).schools[0].events.length === count, n)
  await p.waitForFunction(async () => !(await desktop.reader('status', 0))?.pending)
}
try {
  await boot()
  await click('选择单群文件')
  await finish(1)
  const files = fs.readdirSync(path.join(folder, '同步进度'))
  assert.equal(files.length, 1)
  const sealed = fs.readFileSync(path.join(folder, '同步进度', files[0]))
  for (const t of [file, notice(1), '无关内容不应保留']) assert.equal(sealed.includes(t), false)
  assert.equal(JSON.stringify(store.load()).includes('无关内容不应保留'), false)
  await app.close()
  app = null
  fs.appendFileSync(file, JSON.stringify(msg(notice(2), now)) + '\n')
  await boot()
  await click('同步新增原文')
  await finish(2)
  const state = await p.evaluate(async () => (await desktop.reader('list'))[0][1])
  assert.equal(state.history.added, 1)
  assert.equal(state.history.segments, 1)
  assert.equal(state.history.append, true)
  await p.screenshot({ path: path.join(home, qq ? 'qq-archive.png' : 'archive.png'), scale: 'css' })
  await click('同步新增原文')
  await p.waitForFunction(async () => {
    const list = await desktop.reader('list')
    return list[0]?.[1].history?.committed && list[0]?.[1].history?.added === 0
  })
  assert.equal(store.load().schools[0].events.length, 2)
  if (qq) assert.equal(store.load().schools[0].events[0].sources[0].provider, 'qq')
  assert.equal(store.load().schools[0].entries.length, 0)
  const orig = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, orig.replace(group, '其他示例'))
  await click('同步新增原文')
  await p.getByRole('alert').waitFor()
  assert.ok((await p.getByRole('alert').innerText()).includes('群名'))
  fs.writeFileSync(file, orig)
  await p.getByText('管理本群同步').evaluate((e) => e.click())
  await click('清除本群同步记录')
  await click('确认清除')
  await p.getByRole('button', { name: '选择单群文件' }).waitFor()
  assert.equal(fs.readdirSync(path.join(folder, '同步进度')).length, 0)
  assert.equal(store.load().schools[0].events.length, 2)
  console.log(
    'PASS no-window JSONL, seven-day boundary, encrypted checkpoint, restart + one new item, no-change replay, wrong group rejected, clear state',
    path.basename(home),
  )
} catch (e) {
  if (p && !p.isClosed()) console.log((await p.locator('body').innerText()).slice(-540))
  throw e
} finally {
  await app?.close()
}
