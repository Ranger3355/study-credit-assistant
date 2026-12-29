import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { addEvent, parse, interval, monthGrid, allowed, ready, saveEdit } from '../src/core/calendar.mjs'
import { school, initial, notify, advance, steps, profile } from '../src/core/state.mjs'
const cases = process.env.CASES ? JSON.parse(fs.readFileSync(process.env.CASES)).cases : null
const sample = (n, i, fallback) => cases?.[n - 1].steps[i].match(/『(.*?)』/)?.[1] || fallback
const text = sample(
  2,
  0,
  '春日海报征集，3 月 19 日 18:00 截稿。提交合格作品可获第二课堂 0.5 分。A3 竖版 PNG，按学院_姓名命名，投稿至 poster@example.invalid。',
)
const v = sample(
  3,
  0,
  '图书馆志愿服务，报名今天 20:00 截止。明天 14:00 至 16:00 在图书馆南门集合，全程签到签退可记 2 小时志愿服务。',
)
const read = (s, t, published = '2027-03-16', group = '志愿服务') =>
  addEvent(s, parse(t, { published, group }))
test('T02 • cross-group forwarding with original dates', () => {
  let s = school(initial())
  read(s, text, '2027-03-15T09:00', '院系通知')
  read(s, text, '2027-03-16T11:00')
  s = JSON.parse(JSON.stringify(s))
  read(s, text, '2027-03-16T11:00')
  assert.deepEqual(
    [s.events.length, s.events[0].sources.length, s.notices.length, s.entries.length],
    [1, 2, 1, 0],
  )
  const e = s.events[0]
  assert.deepEqual(interval(e), ['2027-03-15', '2027-03-19'])
  assert.deepEqual(
    [e.email, e.naming, e.deadline],
    ['poster@example.invalid', '学院_姓名', '2027-03-19T18:00'],
  )
  const w = monthGrid('2027-03', s.events)[2]
  assert.equal(w.items[0].right, 4)
})
test('T03 • actual time, not registration', () => {
  let s = school(initial())
  read(s, v)
  const e = s.events[0]
  assert.deepEqual(
    [e.register, e.start, e.end, e.location, e.creative],
    ['2027-03-16T20:00', '2027-03-17T14:00', '2027-03-17T16:00', '图书馆南门', false],
  )
  assert.match(e.reward, /2小时/)
  assert.equal(s.notices.length, 1)
})
test('不完整活动时间仍可加入，英文标点与跨年日期会被修复', () => {
  const evening = parse(
    '12月30日校元旦晚会将在南浔校区大剧院进行,请想去看的同学填写表格,可加2美育分,进场时间为12月30日17:50分,晚会开始时间为18:00',
    { published: '2026-12-27T18:22' },
  )
  assert.equal(evening.start, '2026-12-30')
  assert.equal(ready(evening), true)

  const crossYear = parse(
    '活动通知：\n活动名称：“净桌静心宜居宜学—寝室桌面布置活动\n报名时间：2026年12月28日12:00-2026年1月3日22:00\n活动时间：2026年12月31日8:00-2026年1月3日22:00\n活动地点：线上\n活动奖励：寝室劳动分3分',
    { published: '2026-12-28T17:03' },
  )
  assert.deepEqual(
    [crossYear.start, crossYear.end, crossYear.regStart, crossYear.register],
    ['2026-12-31T08:00', '2027-01-03T22:00', '2026-12-28T12:00', '2027-01-03T22:00'],
  )
  assert.equal(ready(crossYear), true)

  const registrationOnly = {
    id: 'registration-only',
    title: '报名期活动',
    regStart: '2026-12-30',
    register: '2027-01-03T17:50',
    reward: '可加1分',
    status: '待确认',
    sources: [],
    past: [],
  }
  assert.equal(ready(registrationOnly), true)
})
test('T04 • certificate pending', () => {
  const s = school(initial())
  read(s, sample(4, 0, '3 月 23 日 15:00–17:00 创新讲座，参与者可获电子证书。'))
  const e = s.events[0]
  assert.equal(e.status, '待确认')
  assert.equal(s.notices.length, 0)
  saveEdit(s, e)
  assert.equal(e.status, '日程')
  assert.equal(e.reward, '')
})
test('T05 • date-specific correction and cancellation', () => {
  const s = school(initial())
  read(s, v)
  read(s, sample(5, 0, '3 月 17 日图书馆志愿服务改为 18 日 09:00 至 11:00，地点改为北门。'))
  assert.equal(s.events[0].location, '北门')
  assert.equal(s.events[0].past[0].start, '2027-03-17T14:00')
  read(s, sample(5, 1, '3 月 24 日 14:00–16:00 新一期图书馆志愿服务，可记 2 小时。'))
  read(s, sample(5, 2, '3 月 18 日图书馆志愿服务取消。'))
  assert.deepEqual(
    s.events.map((x) => x.status),
    ['已取消', '日程'],
  )
  assert.equal(s.notices.length, 2)
})
test('T06 / T11 • irrelevant chat and restricted work', () => {
  assert.equal(parse('晚上吃什么？'), null)
  assert.match(
    allowed(parse('征集通知，' + sample(11, 0, '将本机通讯录上传') + '。不得使用 AI 生成参赛作品。')),
    /限制/,
  )
})
test('T10 • inbox allowlist, dedupe and read status', () => {
  let s = school(initial())
  for (let i = 0; i < 2; i++)
    for (const t of [
      '新活动',
      'AI 完成',
      'AI 失败',
      '等待付费授权',
      '延期',
      '临期',
      '冲突',
      '取消',
      '中断',
    ])
      notify(s, t, '1', 'test')
  assert.equal(s.notices.length, 4)
  s.notices.forEach((n) => (n.read = true))
  assert.equal(s.notices.filter((n) => !n.read).length, 0)
})
test('T13 / T31 • offline core and setup', () => {
  const d = initial()
  assert.deepEqual(steps, ['学校资料', '微信与 QQ', 'AI 设置', '已有学分'])
  profile(d, { 姓名: '甲', 学号: '00123' })
  advance(d)
  advance(d, true)
  assert.equal(d.setup, false)
  const s = school(d)
  assert.equal(s.profile.学号, '00123')
  assert.equal(s.versions.length + s.entries.length + d.groups.length, 0)
  const a = initial()
  for (let i = 0; i < 4; i++) advance(a)
  assert.equal(a.setup, false)
  read(s, '读书会活动，可获学分')
  saveEdit(s, { ...s.events[0], start: '2027-03-17' })
  assert.equal(school(JSON.parse(JSON.stringify(d))).events[0].status, '日程')
})
