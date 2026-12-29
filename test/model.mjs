import { noticePicture } from './notice-picture.mjs'
import { joinLines, draftFromText } from '../src/core/recognition.mjs'
import { split, registration, interval } from '../src/core/calendar.mjs'
import { createCanvas } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const rows = [
  '活动名称：春风读书分享会',
  '活动内容：静心阅读、书香留言墙',
  '活动奖励：素拓分-智育分1.5分',
  '报名时间：12月18日到12月22日',
  '活动时间：12月23日14:00至20:00',
]
for (const scale of [1, 1.5, 2]) {
  const ctx = createCanvas(470 * scale, 192 * scale).getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = '#eeeef0'
  ctx.fillRect(0, 0, 470, 192)
  ctx.font = '16px "Microsoft YaHei"'
  ctx.fillStyle = '#202021'
  rows.forEach((row, i) => ctx.fillText(row, 14, 31 + i * 32))
  const data = ctx.canvas.toBuffer('image/png').toString('base64')
  const read = JSON.parse(
    execFileSync('dist/GroupReader.exe', [], {
      encoding: 'utf8',
      input: JSON.stringify({ op: 'ocr', data }) + '\n',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 15000,
      windowsHide: true,
    }),
  )
  assert.ok(read.ok, read.code)
  console.log(
    scale,
    read.lines.map((l) => [l.text, l.score]),
  )
  const norm = (t) => t.normalize('NFKC').replace(/[\s\p{P}]/gu, '')
  const text = norm(read.lines.map((l) => l.text).join(''))
  assert.ok(read.lines.some((l) => l.score > 0.8))
  for (const row of rows) assert.ok(text.includes(norm(row)), row)
}
const data = noticePicture().toString('base64')
const r = JSON.parse(
  execFileSync('dist/GroupReader.exe', {
    input: JSON.stringify({ op: 'ocr', data }) + '\n',
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    timeout: 22000,
  }),
)
const events = split(joinLines(r.lines)).map((t) => draftFromText(t))
assert.deepEqual(
  events.map((e) => [e.title, registration(e), interval(e), e.reward]),
  [
    ['冬日书香分享会', ['2026-12-18', '2026-12-22'], ['2026-12-23', '2026-12-23'], '素拓分-智育分1.5分'],
    ['校园摄影征集', ['2026-12-18', '2026-12-21'], ['2026-12-22', '2026-12-22'], '素拓分-德育分3分'],
  ],
)
assert.equal(events[0].condition, '全程参与并签到')
console.log(
  'PASS 3 scale fixtures and 11-line image, two announcements, enrollment ranges, formal dates, condition and reward',
)
