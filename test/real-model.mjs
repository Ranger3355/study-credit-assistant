import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../src/store.mjs'
import { school } from '../src/core/state.mjs'
import { parse, addEvent } from '../src/core/calendar.mjs'
if (!process.env.AI_PORT) throw Error('仅在确认本机模型不转发且不收费后提供 AI_PORT')
fs.mkdirSync('runs', { recursive: true })
const home = fs.mkdtempSync(path.resolve('runs', '模型 复核-'))
const store = new Store(path.join(home, '个人数据')),
  db = store.load(),
  s = school(db)
db.setup = false
db.models.create = {
  port: +process.env.AI_PORT,
  offline: true,
  model: process.env.AI_MODEL || 'qwen2.5-0.5b',
}
const e = parse(
  '风中的银杏征文，3月29日17:00截稿，合格作品记1学分。作品要求：写一篇优美的校园写景散文，只描写雨后银杏的颜色、气味和声音，首行是风中的银杏，正文必须为纯文本自然段。禁止提纲、解说和井号。提交 Word 和 PDF 格式。',
  { group: '模拟群', published: '2027-03-16' },
)
addEvent(s, e)
store.save(db)
const env = { ...process.env, CREDIT_HOME: home }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({ args: ['.', '--disable-gpu'], env })
try {
  const p = await app.firstWindow()
  const click = (loc) => loc.last().evaluate((el) => el.click())
  await click(p.getByRole('button', { name: '搜索' }))
  await click(p.locator('dialog .listrow').filter({ hasText: '风中的银杏' }))
  await click(p.getByRole('button', { name: '一键 AI 完成' }))
  for (let n = 0; n < 160; n++) {
    const saved = JSON.parse(fs.readFileSync(store.file, 'utf8')).schools[0],
      task = saved.tasks[0]
    if (task && task.state !== '生成中') {
      const f = saved.files[0]
      console.log('Result', task.state, task.error, f?.meta)
      assert.equal(saved.entries.length, 0)
      assert.ok(f?.items.length === 3)
      console.log('has generated text', Boolean(f.body?.length))
      assert.equal(task.state, 'AI 完成')
      break
    }
    if (n === 159) throw Error('Timeout')
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
} finally {
  await app.close()
}
