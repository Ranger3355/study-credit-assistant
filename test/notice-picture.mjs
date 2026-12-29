import { createCanvas } from '@napi-rs/canvas'
export function noticePicture() {
  const bulletin = [
    '2026.12.19活动一',
    '【活动名称】冬日书香分享会',
    '【活动内容】现场设签到打卡区、阅读区和书法区',
    '【报名时间】2026年12月18日08:00至2026年12月22日24:00',
    '【活动时间】2026年12月23日14:00至20:00',
    '【活动奖励】素拓分-智育分1.5分：全程参与并签到',
    '2026.12.19活动二',
    '【活动名称】校园摄影征集',
    '【报名时间】2026年12月18日12:00至2026年12月21日24:00',
    '【活动时间】2026年12月22日00:00至24:00',
    '【活动奖励】素拓分-德育分3分[图片][图片][图片]',
  ]
  const g = createCanvas(950, 570).getContext('2d')
  g.fillStyle = '#eeeef0'
  g.fillRect(0, 0, 950, 570)
  g.fillStyle = '#262626'
  g.font = '24px Microsoft YaHei'
  bulletin.forEach((v, i) => g.fillText(v, 28, 47 + 46 * i))

  return g.canvas.toBuffer('image/png')
}
