// Small offline text classifier. Only synthetic examples participate in training.
// Character pairs avoid a dictionary download. Its score never awards credit.
import { parse, today, shift, pad, addEvent, ready, confirmEvent } from './calendar.mjs'
import { cleanText, splitNotices } from './notice.mjs'
import { filter, words } from './sources.mjs'

// The native window reader uses a private marker when Windows UI Automation
// identifies a WeChat file card. Keeping the transport as a string preserves
// the existing incremental cursor and overlap logic used for text messages.
export const fileMessagePrefix = '\u0001FILE\u0001'
const fileExtensions =
  /\.(?:docx?|pdf|xlsx?|pptx?|zip|rar|7z|txt|csv|png|jpe?g|webp)(?=$|[\s\d(（【\[{，,。；;:：)\]】}])/i
const fileActivityCue =
  /活动|通知|志愿|大赛|竞赛|招募|服务|讲座|比赛|学分|素拓|征文|征集|征稿|实践|展览|公益|第二课堂|评优|论坛|工作坊|主题活动/
const fileSizeCue = /(?<![\d.])\d+(?:[.,]\d+)?\s*(?:B|[KMG]B?)(?=$|[\s)）】\]}，,。；;:：])/i

// WeChat renders a file card as a filename plus a small size line. OCR and
// UI Automation may return the two lines in either order, and the card title
// can contain an ellipsis. Keep this test independent of the activity words
// so a perfectly valid file notification is not discarded before cache lookup.
export function isFileCardText(raw) {
  const source = String(raw || '')
  return (
    fileExtensions.test(source) &&
    (fileSizeCue.test(source) ||
      (source.includes('\n') && fileActivityCue.test(source)) ||
      (source.startsWith(fileMessagePrefix) && fileActivityCue.test(source)))
  )
}

export function fileBody(raw) {
  return String(raw || '')
    .replace(fileMessagePrefix, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !/^(?:文件|附件)(?:消息)?\s*(?:大小|已|下载|打开|查看|$)/i.test(line) &&
        !/^(?:下载|打开|查看|已下载|传输中)\s*$/i.test(line) &&
        !/^\d+(?:\.\d+)?\s*(?:B|[KMG]B?)$/i.test(line),
    )
    .join('\n')
    .replace(/\s+\(?\d+(?:[.,]\d+)?\s*(?:B|[KMG]B?)\)?\s*$/i, '')
    .replace(/\(?\d+(?:[.,]\d+)?\s*(?:B|[KMG]B?)\)?\s*$/i, '')
    .replace(/\.(?:docx?|pdf|xlsx?|pptx?|zip|rar|7z|txt|csv|png|jpe?g|webp)\s*$/i, '')
    .trim()
}

export function fileNameOf(raw) {
  const source = String(raw || '').replace(fileMessagePrefix, '')
  const line = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => fileExtensions.test(line))
  if (line) {
    const cleaned = line
      .replace(/\s+\(?\d+(?:[.,]\d+)?\s*(?:B|[KMG]B?)\)?\s*$/i, '')
      .replace(/\(?\d+(?:[.,]\d+)?\s*(?:B|[KMG]B?)\)?\s*$/i, '')
      .trim()
    const match = cleaned.match(/.*\.(?:docx?|pdf|xlsx?|pptx?|zip|rar|7z|txt|csv|png|jpe?g|webp)/i)
    return match?.[0]?.trim() || cleaned
  }
  const match = source.match(/[^\r\n]+\.(?:docx?|pdf|xlsx?|pptx?|zip|rar|7z|txt|csv|png|jpe?g|webp)/i)
  return match?.[0]?.trim() || source.split(/\r?\n/)[0]?.trim() || ''
}

function fileNotice(raw) {
  const body = fileBody(raw)
  return body.length >= 8 && (fileActivityCue.test(body) || likelyNotice(body))
}

const examples = [
  [
    '收到谢谢',
    '作业什么时候交',
    '今天上什么课',
    '这个活动有人去吗',
    '能不能帮我报名',
    '我已报名成功',
    '活动取消了吗',
    '请假找谁',
    '请同学们填表核对个人信息',
    '考试安排通知',
    '上课时间变更',
    '请完成教学评价',
    '二手书转卖',
    '有人知道怎么加学分吗',
    '今天作业提交截止',
    '已报名谢谢提醒',
    '快递在楼下',
    '拼车回家',
    '上周志愿时长到账了吗',
    '会议通知班会时间地点',
    '实习招聘报名',
    '活动结束照片分享',
    '有人参加过这个讲座吗',
    '宿舍检查通知',
    '请查收课程表',
    '填写问卷调查',
    '投票帮忙点赞',
    '群聊二维码',
    '报名链接打不开',
    '这个比赛怎么样',
    '可以扫码吗',
    '学分查询系统开放',
    '下周放假安排',
    '报名成功截图',
    '会议时间另行通知',
  ],
  [
    '活动通知活动名称活动内容活动对象',
    '校园讲座时间地点报名参加',
    '志愿服务招募报名截止时间',
    '创新大赛参赛要求报名方式',
    '参加活动可获第二课堂学分',
    '活动奖励德育分可加综测',
    '征文征集投稿截止提交作品要求',
    '主办单位报名入口扫码参加',
    '比赛时间参赛对象报名时间',
    '讲座主题活动时间参与方式',
    '志愿者招募服务时长签到签退',
    '征集海报作品截稿时间',
    '组织开展校园文化节活动',
    '公益活动参加者颁发证书',
    '服务时间可记志愿时长',
    '同学们欢迎积极报名参加',
    '体育竞赛通知活动地点',
    '学术报告讲座现场签到',
    '获奖同学可获得综合测评分',
    '报名方式扫码加入活动群',
    '活动延期地点调整至',
    '参加打卡活动奖励',
    '报名时间活动时间活动奖励',
    '报名对象全体在校学生',
    '活动通知报名要求截止日期',
    '知识竞赛报名表提交时间',
    '征稿启事截止时间获奖证书',
    '活动主题志愿者报名链接',
    '参加实践活动可获德育分',
    '讲座报名时间参与同学获得证书',
    '参加比赛有加分',
    '讲座时间地点通知',
    '招募人数集合地点活动要求',
    '工作坊招募参加活动证明',
    '报名截止时间竞赛规则',
  ],
]
const features = (t) =>
  new Set(
    (t.match(/[\u3400-\u9fff]+/g) || []).flatMap((s) =>
      Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)),
    ),
  )
const model = examples.map((group) => {
  const counts = new Map()
  for (const line of group) for (const f of features(line)) counts.set(f, (counts.get(f) || 0) + 1)
  return counts
})
export function score(text) {
  let n = 0
  for (const key of features(text)) {
    const [a, b] = model.map((m) => 1 + (m.get(key) || 0))
    n += Math.log(b / a)
  }
  return n
}
export function likelyNotice(raw) {
  const t = raw.replace(/\s+/g, '')
  if (
    /^(?:【?活动地点[】：:]|【?活动对象[】：:]|【?报名方式[】：:])/.test(t) &&
    t.length < 55 &&
    !/时间|日期|截止|活动名称|取消|延期|改为|调整|变更|更正/.test(t)
  )
    return false
  const heading = /活动名称|活动主题|比赛名称|讲座主题|【活动通知】|关于.{1,55}的通知/.test(t)
  const specific =
    /(?:活动|报名|参赛|服务|提交|比赛|投稿)(?:时间|日期|截止|地点|方式)|(?:截止|报名|提交|地点|时间)[:：]|\d{1,2}月\d{1,2}日|\d{1,2}[:：]\d{2}|取消|延期|更正|调整为|可获|可记/.test(
      t,
    )
  if (!heading && !specific) {
    if (
      /^(?:请|希望|要求|麻烦|请各|烦请|再次提醒|温馨提醒|望|各班|各位|欢迎|大家|同学们|鼓励|积极|请大家)/.test(
        t,
      ) &&
      /动员|宣传|转达|积极|落实|踊跃|鼓励|号召|广泛|转发|组织.{0,8}参与|组织.{0,8}参加/.test(t)
    )
      return false
    if (
      /^(?:【?(?:活动奖励|奖励标准|活动对象|参赛对象|面向人群)[】：:]?|活动[一二三四五六七八九十\d]+[：:、])?(?:素拓分|[德智体美劳]育分|[一二三四五]等奖|参与奖|参与者|参加者|全体在校学生)/.test(
        t,
      ) &&
      t.length < 140
    )
      return false
    if (
      /\.(?:docx?|pdf|xlsx?|pptx?|zip|rar)(?:\d.*|[来自].*)?$/i.test(t) ||
      /^(附件|文件)[一二三四五\d]*[：:、]/.test(t)
    )
      return false
  }
  if (
    t.length < 5 ||
    !/活动|志愿|大赛|竞赛|招募|征集|征文|比赛|服务时长|[德智体美劳]育分|讲座|讲堂|征稿|论坛|投稿|截稿|学分|分享会|公益|综测|第二课堂|工作坊|实践|展览/.test(
      t,
    )
  )
    return false
  if (
    t.length < 92 &&
    /[？?]/.test(t) &&
    /什么时候|哪天|昨天.*今天|今天.*明天|能不能|有人|谁知道|请问|搞不清|记不清|是.*还是/.test(t) &&
    !/【活动|报名方式|活动奖励|欢迎报名|扫码报名|参加可获/.test(t)
  )
    return false
  if (
    t.length < 64 &&
    /吗[呀啊呢？?。！!]*$|[？?]$|有没有|谁知道|有人.{0,10}(去|报|参加)|求助|已报名|报名成功|打不开|求转发|二手|代报|可以帮/.test(
      t,
    )
  )
    return false
  if (
    /买卖学分|代刷|有偿代|缴费通知|宿舍检查|上课通知|考试安排|教学评[教价]|课程表/.test(t) &&
    !/可[记获]|奖励/.test(t)
  )
    return false
  const strong =
    /活动[名主内时奖对方地]|服务时长|志愿者招募|[加获记得奖].{0,8}[\d.]+(?:小时|分|学分)|征稿启事|报名时间|投稿截止|报名方式|第二课堂.{0,6}分|[德智体美劳]育分.{0,4}\d/.test(
      t,
    )
  const cue =
    /\d+[月日号发点]|今天|明天|截止|报名|扫码|通知|招募|主办|征集|奖励|可获|取消|延期|改为|调整至/.test(
      t,
    )
  return strong || (cue && score(t) >= 0.6) || /(?:讲座|比赛|活动|服务).{0,12}(取消|延期|改至)/.test(t)
}

// QQ UI Automation and WeChat UI Automation expose the same logical message
// in slightly different object shapes. Normalize those shapes before applying
// the classifier so a file card or an expanded body follows the same path on
// both providers.
export function messageText(raw) {
  if (typeof raw === 'string') return raw
  if (!raw || typeof raw !== 'object') return ''
  const file = raw.file && typeof raw.file === 'object' ? raw.file : {}
  const values = [
    raw.expandedText,
    typeof raw.expanded === 'string' ? raw.expanded : '',
    raw.text,
    raw.content,
    raw.body,
    file.text,
    file.content,
    file.body,
    raw.fileName,
    raw.filename,
    raw.name,
    raw.title,
    file.fileName,
    file.filename,
    file.name,
  ]
  const parts = []
  for (const value of values) {
    if (typeof value !== 'string' || !value.trim()) continue
    const text = value.trim()
    if (!parts.includes(text)) parts.push(text)
  }
  return parts.join('\n')
}

export function isFileMessage(raw, text = messageText(raw)) {
  if (typeof raw === 'string') return raw.startsWith(fileMessagePrefix) || isFileCardText(raw)
  if (!raw || typeof raw !== 'object') return isFileCardText(text)
  const kind = String(raw.type || raw.kind || raw.messageType || '').toLowerCase()
  return (
    !!raw.file ||
    !!raw.fileName ||
    !!raw.filename ||
    !!raw.attachment ||
    /file|attachment|document/.test(kind) ||
    text.startsWith(fileMessagePrefix) ||
    isFileCardText(text)
  )
}

export function noticeParts(raw, { file = false } = {}) {
  const source = String(raw || '').trim()
  const parts = splitNotices(source)
  // A document normally contains one announcement with many numbered
  // sections. OCR line breaks can make splitNotices see those sections as
  // separate messages. Keep the document intact unless it has two explicit
  // publication headings, which is the reliable sign of multiple notices.
  if (
    file &&
    parts.length > 1 &&
    [...source.matchAll(/(?:^|\n)\s*(?:【?活动名称|活动主题|比赛名称|讲座主题|关于.{2,}的通知)/g)]
      .length < 2 &&
    likelyNotice(source)
  )
    return [source]
  return parts
    .map((text) => text.trim())
    .filter(Boolean)
    .filter((text) => likelyNotice(text) || (file && fileNotice(text)))
}

export function cleanLine(s) {
  return s
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(
      /[（(〔【\[]((?:活动|报名|比赛|投稿|参与|参赛|主办|服务|奖励)[\u4e00-\u9fff]{0,4})[〕)）】\]]\s*[:：]?/g,
      '$1：',
    )
    .replace(/^(活动(?:名称|主题|内容|时间|地点|奖励|对象)|报名(?:时间|方式|要求))[,，:]/, '$1：')
}
export function joinLines(lines) {
  let rows = []
  for (const l of lines.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const t = cleanLine(l.text)
    if (!t) continue
    const prev = rows.at(-1)
    if (prev && l.y < prev.bottom - 0.45 * (l.bottom - l.y)) {
      prev.text = (l.x < prev.x ? t + prev.text : prev.text + t).replace(/[:：]{2,}/g, '：')
      prev.x = Math.min(l.x, prev.x)
      prev.bottom = Math.max(l.bottom, prev.bottom)
    } else rows.push({ ...l, text: t })
  }
  return rows
    .map((l) => l.text)
    .join('\n')
    .replace(/([年月日号])\n(?=\d{1,2}[:：])/g, '$1')
}

export function draftFromText(raw, meta = {}) {
  const originalChange =
    /延期|取消(?![^，。；\n]{0,9}(?:资格|成绩|奖项|评奖|学分|奖励))|改为|改至|推迟|更正/.test(raw)
  const text = cleanText(raw, !meta.direct)
  const event = parse(text, { ...meta, ...(!meta.direct ? { ocr: true } : {}) })
  if (!event) return null
  event.sources[0].text = raw.trim()
  if (
    !meta.direct &&
    /^(?:活动时间|报名时间|活动地点|活动奖励|报名方式|活动通知)[:：]?/.test(event.title)
  )
    event.title = '活动片段 · 请补全名称'
  const certain =
    meta.window &&
    meta.published &&
    !meta.truncated &&
    !originalChange &&
    !event.issue &&
    event.start &&
    event.reward &&
    !/请补全/.test(event.title) &&
    /可记|签到|可获|认定|参加.{0,10}(?:得|加|分)|全程/.test(text) &&
    !/评选|部分|抽取|获奖|名额|可能|待定/.test(text)
  if (originalChange) event.issue = '变更需核对原场次'
  if (!certain && !event.issue) event.issue = '请核对活动时间和奖励'
  event.status = '待确认'
  event.change = undefined
  if (meta.qr && !event.link) event.link = meta.qr
  return event
}
export function timeAnchor(value, now = Date.now(), since = now - 168 * 3600000) {
  const fullDate = value
    .trim()
    .replace(
      /^(?:(\d{4})[-/.])?(\d{1,2})[-/.](\d{1,2})\s+(\d{1,2}[:：]\d\d)(?:[:：]\d\d)?$/,
      (_, y, m, d, clock) => (y ? y + '年' : '') + m + '月' + d + '日' + clock,
    )
  const cleaned = cleanLine(fullDate)
  const weekday = cleaned.match(/^(?:星期|周)([一二三四五六日天])(\d{1,2}):(\d\d)$/)
  if (weekday) {
    const date = today(now)
    const n = '日一二三四五六'.indexOf(weekday[1].replace('天', '日'))
    const delta = (new Date(date + 'T00:00Z').getUTCDay() - n + 7) % 7
    const ymd = shift(date, -(delta || 7))
    return timeAnchor(
      ymd.slice(0, 4) +
        '年' +
        ymd.slice(5, 7) +
        '月' +
        ymd.slice(8) +
        '日' +
        weekday[2] +
        ':' +
        weekday[3],
      now,
      since,
    )
  }
  const m = cleaned.match(/^(今天|昨天|前天|(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日)(\d{1,2}):(\d\d)$/)
  if (!m || +m[5] > 23 || +m[6] > 59) return ''
  const day = today(now)
  let base = m[3]
    ? [m[2] || day.slice(0, 4), pad(+m[3]), pad(+m[4])].join('-')
    : shift(day, -['今天', '昨天', '前天'].indexOf(m[1]))
  if (!m[2] && m[3] && base > day) base = +day.slice(0, 4) - 1 + base.slice(4)
  const t = base + 'T' + pad(+m[5]) + ':' + m[6]
  const stamp = Date.parse(t + ':00+08:00')
  if (!Number.isFinite(stamp) || today(stamp) !== base) return ''
  return stamp > now ? '' : stamp >= since ? t : 'old'
}
const originalChangeIn = (text) =>
  /延期|取消(?![^，。；\n]{0,9}(?:资格|成绩|奖项|评奖|学分|奖励))|改为|改至|推迟|更正/.test(text)
export function receive(s, rule, c, checked = false, link = '') {
  const meta = {
    window: true,
    direct: !!c.direct,
    expanded: !!c.expanded,
    published: c.published || '',
    group: rule.group,
    account: rule.account,
    provider: rule.provider || 'wechat',
    truncated: c.truncated,
    label:
      (rule.provider === 'qq' ? 'QQ ' : '') +
      (c.file
        ? '单群文件 · 消息原文'
        : c.direct
          ? (rule.provider === 'qq' ? '' : '微信') + '独立窗口 · 消息原文'
          : (rule.provider === 'qq' ? '' : '微信') + '独立窗口 · 本机识别') +
      (c.history ? ' · 按需同步' : '') +
      (c.truncated ? ' · 片段' : ''),
    qr: link,
  }
  if (c.published === 'old' || !rule.selected || !c.text) return '跳过'
  if (!checked && (!meta.published || c.truncated || c.links?.length)) return '核对'
  const event = draftFromText(c.text, meta)
  if (!event) return '跳过'
  const prior = s.events.find((e) =>
    e.sources.some(
      (m) =>
        m.window &&
        (m.provider || 'wechat') === meta.provider &&
        m.account === meta.account &&
        m.group === meta.group &&
        m.text === event.sources[0].text &&
        m.published === meta.published,
    ),
  )
  if (prior) {
    if (checked && link && !prior.link) {
      prior.link = link
      const m = prior.sources.find(
        (src) =>
          (src.provider || 'wechat') === meta.provider &&
          src.account === meta.account &&
          src.group === meta.group &&
          src.text === event.sources[0].text,
      )
      if (m) m.qr = link
    }
    if (checked && prior.status === '待确认' && ready(prior) && !originalChangeIn(c.text))
      return confirmEvent(s, prior)
    return '已跳过重复内容'
  }
  const result = addEvent(s, event)
  if (checked && result === '待确认' && ready(event) && !originalChangeIn(c.text))
    return confirmEvent(s, event)
  return result
}

// Use only light-theme incoming text bubbles. Names and free-floating UI text
// are excluded. A restriction on authors cannot be satisfied by OCR.
export function readBubbles({ lines, w, h, dpi, now, since, seams = [], folds = [] }, pixels) {
  const scale = dpi / 96
  const x0 = Math.floor(57 * scale),
    x1 = Math.ceil(62 * scale)
  const bands = []
  for (let y = 0; y < h; y++) {
    let k = 0
    for (let x = x0; x < x1; x++) {
      const j = (y * w + x) * 4
      if (
        Math.abs(pixels[j] - 240) <= 2 &&
        Math.abs(pixels[j + 1] - 238) <= 2 &&
        Math.abs(pixels[j + 2] - 238) <= 2
      )
        k++
    }
    if (k < (x1 - x0) * 0.55) continue
    let band = bands.at(-1)
    if (!band || y - band.end > 6 * scale) {
      band = { start: y, end: y }
      bands.push(band)
    }
    band.end = y
  }
  return bands
    .filter((b) => b.end - b.start > 12 * scale)
    .map((b) => {
      const inside = lines.filter(
        (l) =>
          l.x >= x0 - 2 * scale &&
          l.right < w - 36 * scale &&
          (l.y + l.bottom) / 2 >= b.start &&
          (l.y + l.bottom) / 2 <= b.end,
      )
      const marker = lines
        .filter(
          (l) =>
            l.bottom < b.start &&
            b.start - l.bottom < 85 * scale &&
            Math.abs((l.x + l.right - w) / 2) < 14 * scale &&
            !bands.some((other) => other.start <= l.bottom && other.end >= l.y),
        )
        .sort((a, b) => b.y - a.y)[0]
      const expanded = folds.find(
        (m) => m.text && m.y >= b.start - 14 * scale && m.y <= b.end + 14 * scale,
      )
      const original = joinLines(inside)
      const raw = expanded?.text || original
      const file = isFileCardText(original) || isFileCardText(raw)
      const fileName = fileNameOf(file ? original || raw : raw)
      return {
        text: file ? fileBody(raw) : raw,
        file,
        ...(file ? { fileName } : {}),
        expanded: !!expanded,
        truncated: b.start < 2 * scale || b.end > h - 2 * scale,
        top: b.start,
        end: b.end,
        published: marker ? timeAnchor(marker.text, now, since) : '',
        joined: seams.some((y) => b.start < y && b.end > y),
      }
    })
    .filter((b) => b.text)
}
// A timestamp applies only to the immediately following item. No anchor
// is inferred for other messages, even from the same Windows list.
export function textItems(messages, now = Date.now(), since, qqHistory = false) {
  const bubbles = []
  let anchor = '',
    oldBlock = false
  for (const raw of messages) {
    const source = messageText(raw)
    const file = isFileMessage(raw, source)
    const text = file ? fileBody(source) : source
    const time = timeAnchor(text, now, since)
    if (time) {
      oldBlock = qqHistory && time === 'old'
      anchor = time
      continue
    }
    if (!/^\s*\[图片\]\s*$/.test(text))
      bubbles.push({
        text,
        direct: true,
        file,
        ...(file ? { fileName: raw?.fileName || raw?.filename || fileNameOf(source) } : {}),
        published: oldBlock ? 'old' : anchor,
        expanded: !!raw?.expandedText || typeof raw?.expanded === 'string',
        truncated: !!raw?.truncated,
      })
    anchor = ''
  }
  return bubbles
}
export function reviewBubbles(bubbles, rule) {
  const candidates = [],
    fileCards = []
  if (
    !rule.selected ||
    !rule.account ||
    !rule.group ||
    words(rule.allow).length ||
    words(rule.deny).length
  )
    return { candidates, filtered: bubbles.length }
  for (const b of bubbles) {
    if (b.published === 'old') continue
    const source = b.file ? fileBody(b.text) : b.text
    const m = { account: rule.account, group: rule.group, member: '', text: source }
    const parts = splitNotices(m.text)
    for (const text of parts) {
      const notice = b.file ? fileNotice(text) : likelyNotice(text)
      // A file card often contains only its filename until the cache lookup
      // runs. Queue it as soon as it looks like an activity notification so
      // processFrame can extract the cached PDF/DOCX before the normal draft
      // validation. Ordinary message bubbles still need a draft immediately.
      const queueable = b.file || !!draftFromText(text)
      if (filter(rule, { ...m, text }) === '符合筛选' && notice && queueable)
        candidates.push({
          ...b,
          text,
          file: !!b.file,
          ...(b.file ? { fileName: b.fileName || fileNameOf(b.text) } : {}),
          multiple: parts.length > 1,
        })
    }
    if (b.file && b.fileName) {
      fileCards.push({
        ...b,
        text: source,
        file: true,
        fileName: b.fileName || fileNameOf(b.text),
        pendingFile: true,
      })
    }
  }
  return {
    candidates,
    fileCards,
    filtered: bubbles.filter((b) => !candidates.some((c) => b.text.includes(c.text))).length,
  }
}
