import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  readBubbles,
  reviewBubbles,
  likelyNotice,
  draftFromText,
  receive,
  timeAnchor,
} from '../src/core/recognition.mjs'
import { webAddress, scanCodes } from '../src/core/qr.mjs'
import { interval } from '../src/core/calendar.mjs'
import { school, initial } from '../src/core/state.mjs'
import { WindowMonitor } from '../src/window-reader.mjs'
import QR from 'qrcode'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const rule = { account: '演示账号', group: '合成读书群', selected: true }
const mockDB = () => ({ school: '测试', groups: [rule] })
const sample =
  '活动名称：溪流摄影征集\n文件不超过3.5MB。\n报名时间：2027年5月03日12:00至2027年0506日24:00\n活动时间：2027年5月07日00:00至2027年0507日24:00\n活动地点：图书馆二楼\n活动奖励：参加活动可获德育分1分。'
test('窗口绑定不再按微信或 QQ 的固定版本号拦截', () => {
  const groupWindow = fs.readFileSync(new URL('../src/windows/GroupWindow.cs', import.meta.url), 'utf8')
  const folded = fs.readFileSync(new URL('../src/windows/Folded.cs', import.meta.url), 'utf8')
  assert.match(groupWindow, /EnumWindows/)
  assert.match(groupWindow, /Weixin/)
  assert.match(groupWindow, /WeChat/)
  assert.match(groupWindow, /QQNT/)
  assert.doesNotMatch(groupWindow, /ProductVersion\s*!=/)
  assert.equal(groupWindow.includes('^9\\.9\\.31\\.'), false)
  assert.equal(groupWindow.includes('4.1.13.65'), false)
  assert.match(folded, /EnumWindows/)
  assert.doesNotMatch(folded, /Qt51514QWindowIcon/)
})
test('明示的时间优先于小数、遗漏月字和跨日午夜', () => {
  const e = draftFromText(sample)
  assert.deepEqual(
    [e.regStart, e.register, e.start, e.end],
    ['2027-05-03T12:00', '2027-05-07T00:00', '2027-05-07T00:00', '2027-05-08T00:00'],
  )
  assert.deepEqual(interval(e), ['2027-05-07', '2027-05-07'])
  assert.equal(e.title, '溪流摄影征集')
  assert.match(e.reward, /德育分1分/)
  assert.equal(e.location, '图书馆二楼')
  assert.equal(e.status, '待确认')
})
test('免费分类器 • 真实数据不参与训练，课务、询问及闲聊不建活动', () => {
  for (const t of [
    '下课去吃饭吧',
    '这个活动有人一起去吗？',
    '讲座报名链接打不开',
    '通知今天上课地点改到西楼',
    '签到成功',
    '本周课程表请查收',
    '上周的学分到了吗',
    '考试安排通知：后天上午八点开始',
    '有没有人参加比赛？',
    '请核对个人信息',
    '今天活动取消了吗',
    '我已报名成功',
  ])
    assert.equal(likelyNotice(t), false, t)
  for (const t of [
    sample,
    '图书馆志愿者招募，参加服务可记2小时',
    '学术讲座明天开讲，现场签到可获证书',
    '校园设计大赛报名时间截止周六',
    '春日讲座延期到下周',
    '活动时间：本周五，全体学生可报名',
  ])
    assert.equal(likelyNotice(t), true, t)
  assert.equal(reviewBubbles([{ text: sample }], { ...rule, deny: '小明' }).candidates.length, 0)
  assert.equal(reviewBubbles([{ text: sample }], { ...rule, exclude: '摄影' }).candidates.length, 0)
})
test('消息区气泡与独立日期标记，忽略昵称和输入区外文字', () => {
  const w = 640,
    h = 220,
    frame = {
      w,
      h,
      dpi: 96,
      lines: [
        { x: 280, y: 12, right: 360, bottom: 24, text: '昨天 10:10' },
        { x: 63, y: 34, right: 94, bottom: 42, text: '测试昵称' },
        { x: 67, y: 62, right: 108, bottom: 78, text: '报名时间' },
        { x: 130, y: 61, right: 298, bottom: 78, text: '5月6日14:30' },
        { x: 66, y: 85, right: 360, bottom: 101, text: '活动奖励：德育分1分' },
        { x: 65, y: 154, right: 150, bottom: 170, text: '收到，谢谢' },
      ],
    }
  const pix = Buffer.alloc(w * h * 4, 250)
  for (const [a, b] of [
    [50, 110],
    [140, 180],
  ])
    for (let y = a; y < b; y++) for (let x = 52; x < 381; x++) pix.set([240, 238, 238], (y * w + x) * 4)
  const spans = readBubbles(frame, pix)
  assert.equal(spans.length, 2)
  assert.match(spans[0].published, /T10:10$/)
  assert.doesNotMatch(spans[0].text, /昵称/)
  assert.match(spans[0].text, /报名时间5月6日14:30/)
  const r = reviewBubbles(spans, rule)
  assert.equal(r.filtered, 1)
  assert.equal(r.candidates.length, 1)
})
test('不把无日期、过期消息、截断片段、二维码当作自动排期依据', () => {
  const now = Date.parse('2027-05-08T12:00:00+08:00')
  assert.equal(timeAnchor('5月1日12:00', now), '2027-05-01T12:00')
  assert.equal(timeAnchor('5月1日11:59', now), 'old')
  assert.equal(timeAnchor('上午十点', now), '')
  assert.equal(timeAnchor('2027年02月30日09:00', now), '')
  const s = school(initial()),
    c = { text: sample, published: '2027-05-03T09:30' }
  for (const k of [{ published: '' }, { truncated: true }, { links: ['https://example.invalid/'] }])
    assert.equal(receive(s, rule, { ...c, ...k }), '核对')
  assert.equal(receive(s, rule, { ...c, published: 'old' }), '跳过')
  assert.equal(s.events.length, 0)
  assert.equal(receive(s, rule, c), '日程')
  assert.equal(receive(s, rule, c), '已跳过重复内容')
  assert.equal(s.events.length, 1)
  assert.equal(s.entries.length, 0)
  assert.equal(s.notices.length, 1)
})
test('浅色二维码离线解码；链接不执行并拒绝非网页、凭据、控制符和 IP', async () => {
  const href = 'https://example.invalid/r?event=1'
  const b = await QR.toBuffer(href, { width: 220, color: { dark: '#69bef4', light: '#ffffff' } })
  const g = createCanvas(360, 245).getContext('2d')
  g.fillStyle = '#fafafa'
  g.fillRect(0, 0, 360, 245)
  g.drawImage(await loadImage(b), 45, 10)
  assert.equal(scanCodes(g.getImageData(0, 0, 360, 245).data, 360, 245)[0].link, href)
  for (const raw of [
    'javascript:alert(1)',
    'data:text/html,test',
    'file:///C:/a',
    'https://a@example.invalid',
    'http://127.0.0.1',
    'http://[::1]',
    'https://example.invalid/\nabc',
    'weixin://dl/test',
  ])
    assert.equal(webAddress(raw), '')
})
test('无选中群、成员过滤、换档、改名和停止均阻止后续访问', async () => {
  const calls = []
  const monitor = new WindowMonitor(
    () => {},
    async (v) => {
      calls.push(v)
      return v.op === 'bind' ? { ok: true, lease: 'a' } : { ok: true, digest: '1', focusSame: true }
    },
    async () => ({ ok: true, candidates: [{ text: sample, links: [] }], total: 1, filtered: 0, qr: 0 }),
  )
  for (const r of [
    { ...rule, selected: false },
    { ...rule, allow: '甲' },
    { ...rule, deny: '乙' },
  ])
    await assert.rejects(monitor.start({ groups: [r] }, 0, true))
  assert.equal(calls.length, 0)
  await monitor.start(mockDB(), 0, true)
  assert.equal(monitor.current(0).candidates.length, 1)
  await monitor.scan(0)
  assert.equal(calls[2].lease, 'a')
  assert.equal(calls[2].last, '1')
  assert.equal(monitor.current(0).candidates.length, 1)
  monitor.validate({ school: '转校', groups: [rule] })
  assert.equal(monitor.current(0), null)
  await monitor.start(mockDB(), 0, true)
  monitor.validate({ school: '测试', groups: [{ ...rule, group: '另一个群' }] })
  assert.equal(monitor.current(0), null)
  await monitor.start(mockDB(), 0, false)
  monitor.clear('locked')
  assert.equal(monitor.current(0).active, false)
  assert.equal(monitor.current(0).candidates.length, 0)
})
test('主动停用时丢弃在途结果，焦点变化不处理内容', async () => {
  let done,
    processed = 0
  const m = new WindowMonitor(
    () => {},
    async (r) =>
      r.op === 'bind' ? { ok: true, lease: 'x' } : new Promise((resolve) => (done = resolve)),
    async () => {
      processed++
    },
  )
  const once = m.start(mockDB(), 0, false)
  await new Promise((resolve) => setImmediate(resolve))
  m.stop(0)
  done({ ok: true, focusSame: true })
  await once
  assert.equal(m.current(0), null)
  const again = m.start(mockDB(), 0, false)
  await new Promise((resolve) => setImmediate(resolve))
  done({ ok: true, focusSame: false })
  await again
  assert.equal(processed, 0)
  assert.match(m.current(0).error, /前台/)
})
