import { uid, now, notify, clone } from './state.mjs'
import { structure, splitNotices, tidyReward } from './notice.mjs'
export const pad = (n) => String(n).padStart(2, '0')
export const ymd = (y, m, d) => y + '-' + pad(m) + '-' + pad(d)
export const today = (at = Date.now()) => new Date(+new Date(at) + 28800000).toISOString().slice(0, 10)
export const shift = (day, n) =>
  new Date(Date.parse(day.slice(0, 10)) + n * 86400000).toISOString().slice(0, 10)
export const day = (t) => t?.slice(0, 10) || ''
export const clock = (t) => t?.slice(11, 16) || ''
export const pretty = (t) => (t ? +t.slice(5, 7) + '月' + +t.slice(8, 10) + '日 ' + clock(t) : '')
const sessionEndDay = (start, end) => {
  const until = day(end || start)
  return end?.endsWith('T00:00') && until > day(start) && start ? shift(until, -1) : until
}
const dayCount = (a, b) => {
  if (!a || !b || a > b) return 0
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1
}
export const interval = (e) => {
  const sessions = sessionsFor(e)
  if (sessions.length > 1) {
    const starts = sessions
      .map((x) => day(x.start))
      .filter(Boolean)
      .sort()
    const ends = sessions
      .map((x) => sessionEndDay(x.start, x.end))
      .filter(Boolean)
      .sort()
    if (starts.length && ends.length) return [starts[0], ends.at(-1)]
  }
  const dates = normalizedDates(e)
  const until = day(dates.end || dates.start || dates.deadline)
  return [
    day(dates.start || e.published),
    dates.end?.endsWith('T00:00') && until > day(dates.start) && dates.start ? shift(until, -1) : until,
  ]
}
export const sortByTime = (a, b) =>
  (a.start || a.deadline || '').localeCompare(b.start || b.deadline || '')
export const active = (e) => e.status === '日程'
export function rollForward(value, anchor) {
  if (!value || !anchor || value >= anchor) return value || ''
  const year = +value.slice(0, 4),
    anchorYear = +anchor.slice(0, 4),
    month = +value.slice(5, 7),
    anchorMonth = +anchor.slice(5, 7)
  if (year === anchorYear && anchorMonth >= 10 && month <= 3) return String(year + 1) + value.slice(4)
  return value
}
function normalizedDates(e) {
  const start = e?.start || '',
    regStart = e?.regStart || ''
  return {
    start,
    end: rollForward(e?.end || '', start),
    deadline: rollForward(e?.deadline || '', start || regStart),
    regStart,
    register: rollForward(e?.register || '', regStart),
  }
}
function sourceSchedule(e) {
  for (const source of e?.sources || []) {
    if (!source?.text) continue
    const parsed = parse(source.text, { published: e.published || source.published, direct: true })
    if (parsed?.start || parsed?.regStart || parsed?.deadline) return parsed
  }
  return null
}
export function repairSchedule(record) {
  if (!record) return record
  const e = { ...record }
  const parsed = !e.start || !e.regStart || !e.register || !e.deadline ? sourceSchedule(e) : null
  for (const key of ['start', 'end', 'deadline', 'regStart', 'register'])
    if (!e[key] && parsed?.[key]) e[key] = parsed[key]
  if (!e.start && (e.regStart || e.register)) {
    e.start = e.regStart || e.register
    e.end = e.end || e.register || e.start
    e.approximateTime = true
  }
  Object.assign(e, normalizedDates(e))
  if (
    e.issue === '日期冲突或无效' &&
    (!e.regStart || !e.register || e.regStart <= e.register) &&
    (!e.start || !e.end || e.start <= e.end)
  )
    e.issue = ''
  return e
}
// A grouped notice may contain several explicitly dated sub-activities. Keep
// one parent event for registration and bookkeeping, while rendering each
// formal session on its own time span. Older records may predate the sessions
// field, so recover the labelled intervals from their saved source text too.
export function sessionsFor(e) {
  const stored = Array.isArray(e?.sessions) ? e.sessions : []
  const base = day(e?.published || e?.start || today()) || today()
  const texts = [
    ...(e?.sources || []).map((source) => source?.text),
    e?.content,
    e?.eligibility,
    e?.location,
    e?.reward,
    e?.requirements,
  ].filter(Boolean)
  let best = stored
  for (const text of texts) {
    const found = sessionRanges(String(text), base)
    if (
      found.length > best.length ||
      (found.length === best.length && found.length > 1 && found.some((x) => x.start === e.start))
    )
      best = found
  }
  // Older grouped records can contain only the later labelled sessions after
  // an earlier migration. If the source still has the complete notice, prefer
  // the richer reconstruction so the first sub-activity is restored too.
  if (
    best.length > 1 &&
    !best.some((x) => x.label === '活动一') &&
    /活动一\s*[：:、]/.test(texts.join('\n')) &&
    e?.start
  ) {
    best = [{ label: '活动一', start: e.start, end: e.end || e.start }, ...best]
  }
  return best.length > 1 ? best : []
}
export function sessionComplete(e, label) {
  const sessions = sessionsFor(e)
  if (sessions.length <= 1) return !!e?.completed
  if (e?.completed) return true
  return !!e?.sessionCompleted?.[label]
}
export function completedSessionCount(e) {
  const sessions = sessionsFor(e)
  return sessions.length > 1
    ? sessions.filter((x) => sessionComplete(e, x.label)).length
    : e?.completed
      ? 1
      : 0
}
export function allSessionsCompleted(e) {
  const sessions = sessionsFor(e)
  return sessions.length > 1 ? sessions.every((x) => sessionComplete(e, x.label)) : !!e?.completed
}
export function timelineParts(e, from = interval(e)[0], to = interval(e)[1]) {
  const sessions = (
    Array.isArray(e?.sessionSegments) && e.sessionSegments.length > 1
      ? e.sessionSegments
      : sessionsFor(e)
  )
    .slice()
    .sort((a, b) => (a.start || '').localeCompare(b.start || ''))
  if (sessions.length <= 1) {
    return [
      {
        kind: 'session',
        label: sessions[0]?.label || '',
        start: from,
        end: to,
        days: dayCount(from, to),
        completed: sessions[0] ? sessionComplete(e, sessions[0].label) : !!e?.completed,
      },
    ]
  }
  // A grouped notice keeps one parent bar across its full date range. Each
  // labelled sub-activity is rendered on its formal display day. When a
  // source gives a sub-activity a range such as 12/26–1/2, the end date is
  // the formal day for the timeline, while the original range remains
  // available in the detail and hover text.
  const displayDay = (session) => {
    const start = day(session.start)
    const end = sessionEndDay(session.start, session.end)
    return end && start && end > start ? end : start
  }
  const dates = []
  for (let cursor = from; cursor && cursor <= to; cursor = shift(cursor, 1)) dates.push(cursor)
  const parts = []
  for (const date of dates) {
    const matched = sessions.filter((session) => displayDay(session) === date)
    const labels = matched.map((x) => x.label || '').filter(Boolean)
    const kind = matched.length ? 'session' : 'gap'
    const label = labels.join('、')
    const completed = matched.length ? matched.every((x) => sessionComplete(e, x.label)) : undefined
    const previous = parts.at(-1)
    if (
      previous &&
      previous.kind === kind &&
      previous.label === label &&
      previous.completed === completed
    ) {
      previous.end = date
      previous.days++
    } else {
      parts.push({ kind, label, start: date, end: date, days: 1, completed })
    }
  }
  return parts.length
    ? parts
    : [{ kind: 'gap', label: '', start: from, end: to, days: dayCount(from, to) }]
}
export function timelineSpan(e) {
  const sessions = sessionsFor(e)
  if (sessions.length <= 1) return { ...e, sessionSegments: sessions }
  const starts = sessions
    .map((x) => x.start)
    .filter(Boolean)
    .sort()
  const ends = sessions
    .map((x) => x.end || x.start)
    .filter(Boolean)
    .sort()
  return { ...e, start: starts[0] || e.start, end: ends.at(-1) || e.end, sessionSegments: sessions }
}
export const eventSegments = (e) => {
  return [timelineSpan(e)]
}
export function registration(e) {
  const dates = normalizedDates(e),
    a = day(dates.regStart || dates.register),
    b = day(dates.register || dates.regStart)
  return [a, dates.register?.endsWith('T00:00') && a < b ? shift(b, -1) : b]
}
export function dateRange(a, b) {
  if (!a || !b) return pretty(a || b).trim()
  if (b.endsWith('T00:00') && day(b) > day(a)) {
    const end = shift(day(b), -1)
    if (clock(a) === '00:00' && end === day(a)) return pretty(day(a)).trim() + ' 全天'
    return pretty(a).trim() + ' – ' + (end === day(a) ? '' : pretty(end)) + '24:00'
  }
  return (
    pretty(a).trim() +
    (a === b ? '' : ' – ' + (day(a) === day(b) && clock(b) ? clock(b) : pretty(b).trim()))
  )
}
export function monthGrid(month, events, showRegistration = false, progress = null, focusId = '') {
  const first = month + '-01',
    n = new Date(first).getUTCDay(),
    begin = shift(first, -((n + 6) % 7))
  const weeks = []
  for (let i = 0; i < 6; i++) {
    const start = shift(begin, 7 * i)
    if (i >= 4 && start.slice(0, 7) !== month) break
    const dates = Array.from({ length: 7 }, (_, j) => shift(start, j)),
      slots = dates.map(() => []),
      items = []
    const inWeek = (e) => {
      const [a, b] = interval(e)
      return active(e) && a && b && a <= dates[6] && b >= start
    }
    const formal = events.flatMap((e) => eventSegments(e)).filter(inWeek)
    const registrationBars = showRegistration
      ? events
          .filter(
            (e) =>
              normalizedDates(e).regStart &&
              normalizedDates(e).register &&
              // Registration is still part of the timeline after the user
              // signs up. Its bar is dimmed by the UI, while the formal
              // activity remains vivid until it is actually completed. Once
              // a score or duration is recorded the registration phase is no
              // longer actionable, so it follows the same hidden state as an
              // explicitly completed activity.
              (!(e.completed || progress?.get(e.id)?.completed || progress?.get(e.id)?.hasEarned) ||
                e.id === focusId),
          )
          .map((e) => {
            const dates = normalizedDates(e)
            return { ...e, registrationBar: true, start: dates.regStart, end: dates.register }
          })
          .filter(inWeek)
      : []
    // Formal activity rows decide the visible three lanes. Registration rows
    // are placed afterwards so they cannot push a pending or registered
    // activity into overflow.
    const continuation = (e) => interval(e)[0] < start
    const rank = (e) => progress?.get(e.id)?.rank || 0
    formal.sort(
      (x, y) =>
        rank(x) - rank(y) ||
        Number(continuation(y)) - Number(continuation(x)) ||
        Number(!x.start) - Number(!y.start) ||
        sortByTime(x, y),
    )
    registrationBars.sort(
      (x, y) =>
        rank(x) - rank(y) || Number(continuation(y)) - Number(continuation(x)) || sortByTime(x, y),
    )
    const place = (e, mark = false, limit = Infinity) => {
      const [a, b] = interval(e)
      const left = dates.findIndex((d) => d >= a),
        right = dates.findLastIndex((d) => d <= b)
      let lane = 0
      while (lane < limit && slots.slice(left, right + 1).some((q) => q[lane])) lane++
      if (lane >= limit) return false
      for (let j = left; j <= right; j++) slots[j][lane] = e
      items.push({ left, right, lane, e, registrationBar: mark })
      return true
    }
    for (const e of formal) place(e, false)
    // Registration bars use a free lane only after formal activities have
    // been placed. This keeps them visible when there is room while avoiding
    // the old behavior where each registration bar hid a formal activity.
    for (const e of registrationBars) place(e, true, 3)
    weeks.push({ dates, items, slots })
  }
  return weeks
}
const stamp =
  /((?:(\d{4})[年./-])?(1[0-2]|0?[1-9])[月./-](\d{1,2})[日号]?(?!分|学分|小时|元)|(\d{1,2})[日号]|今天|明天|后天|今日|明日|后日)(?:\s*(上午|下午|晚上|中午)?\s*(\d{1,2})(?:[:：](\d\d)|点(?:(\d{1,2})分?)?))?/g
function times(text, base) {
  let y = +base.slice(0, 4),
    m = +base.slice(5, 7),
    out = []
  for (const hit of text.matchAll(stamp)) {
    let [all, raw, year, mo, dt, d, period, h, min, mins] = hit
    if (!year && mo && raw.includes('.') && !h && !/[号日]/.test(raw)) {
      const left = text.slice(Math.max(0, hit.index - 8), hit.index)
      const right = text.slice(hit.index + all.length)
      if (
        !/(日期|报名|时间|开始|截止|活动|定于|将于|月历|截至|安排|至|到|[-~—])[:：]?$/.test(left) ||
        /^(?:分|元|MB|G|学分|小时|倍|厘米|%)/i.test(right)
      )
        continue
    }
    if (hit.index > 0 && /\d/.test(text[hit.index - 1])) continue
    if (!year && mo && m === 12 && +mo === 1) y++
    y = +year || y
    m = +mo || m
    const date = dt || d ? ymd(y, m, +(dt || d)) : shift(base, '今明后'.indexOf(raw[0]))
    const valid = (s) => !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
    if (!valid(date)) return [{ bad: true }]
    const hours = +h + (period && /下|晚|中/.test(period) && +h < 12 ? 12 : 0)
    const minute = +(min || mins || 0)
    if (h && (hours > 24 || minute > 59 || (hours === 24 && minute !== 0))) return [{ bad: true }]
    const at =
      (hours === 24 ? shift(date, 1) : date) + (h ? 'T' + pad(hours % 24) + ':' + pad(minute) : '')
    const after = text.slice(hit.index + all.length)
    const till = after.match(/^\s*(?:至|到|[-—~～–])\s*(\d{1,2})[:：](\d\d)/)
    const before = text
      .slice(0, hit.index)
      .split(/[，,。；;！!\n]/)
      .at(-1)
    const tail = after.split(/[，,。；;！!\n]/)[0]
    const label = before + tail
    const role = /报名|登记截止/.test(label)
      ? 'reg'
      : /截稿|投稿|征集截止|提交截止|收稿|截止/.test(label)
        ? 'due'
        : 'start'
    if (till && (+till[2] > 59 || +till[1] > 24 || (+till[1] === 24 && +till[2]))) return [{ bad: true }]
    const to = till
      ? (+till[1] === 24 ? shift(date, 1) : date) + 'T' + pad(+till[1] % 24) + ':' + till[2]
      : ''
    const span = !!after.match(/^\s*(至|到|[-—~～–])/)
    out.push({ at, to, role, span, raw: all })
  }
  return out
}
function sessionRanges(text, base) {
  const marker = /(?:活动|项目|环节)([一二三四五六七八九十\d]+)\s*[：:、]/g
  const marks = [...text.matchAll(marker)]
  return marks
    .map((m, i) => {
      const raw = text.slice(m.index + m[0].length, marks[i + 1]?.index)
      const lead = raw.split(/活动(?:时间|对象|地点|奖励|内容|要求)|报名(?:时间|方式|要求)/)[0]
      if (!/\d{4}年|\d{1,2}月|\d{1,2}日|今天|明天|后天/.test(lead)) return null
      const hits = times(raw, base).filter((x) => !x.bad && x.role === 'start')
      const first = hits[0]
      if (!first?.at) return null
      return {
        label: '活动' + m[1],
        start: first.at,
        end: first.to || (first.span ? hits[1]?.at : '') || first.at,
      }
    })
    .filter((x) => x?.start)
}
const change =
  /改为|改至|延期|推迟|调整为|取消(?![^，。；\n]{0,9}(?:资格|成绩|奖项|评奖|学分|奖励))|更正/
const positive =
  /第二课堂|素拓|学分|综测|综合测评|评优|志愿时长|[德智体美劳]育分|(?:可记|获得|记录|可获|认定|加)[^，。]{0,10}\d+(?:\.\d+)?\s*(?:小时|分|h)|\d+(?:\.\d+)?\s*小时志愿/
const creative =
  /征文|征稿|海报|投稿|征集|诗歌|设计赛|作品|截稿|绘画|短视频|策划书|编程|网页|PPT|演示文稿|幻灯片|工作簿|Excel|xlsx|电子表格/i
export function allowed(e) {
  const t = [e.requirements, ...(e.sources || []).map((a) => a.text)].join(' ')
  if (
    /(?:不得|禁止|严禁|不允许|谢绝|不可|限制|不准).{0,18}(?:AI|人工智能|代写|代做|生成)|(?:AI|人工智能).{0,12}(?:禁止|不允许|禁用)|独立完成|纯手工/i.test(
      t,
    )
  )
    return '通知限制代生成，请自行创作'
  if (/亲身|真实经历|实测|调研数据|原创承诺|亲历|实践证明/.test(t)) return '需要本人真实材料，请自行创作'
  if (!e.creative) return '仅限材料制作，不能替代出席'
  return ''
}
function compact(t) {
  return t.replace(/\s+/g, '').replace(/[：]/g, ':')
}
export function parse(text, meta = {}) {
  const published = meta.published || '',
    base = day(published) || today()
  const raw = text.trim()
  const info = structure(raw, !!(meta.ocr || meta.window))
  const t = info.clean
    .replace(/[ \t]+/g, '')
    .replace(/[。!！；;\r\n]+/g, '。')
    .replace(
      /((?:报名|活动|比赛|服务)(?:时间|日期)[:：][^。]{0,30}?\d{1,2}[:：]\d\d)[^\d。]{0,3}((?:\d{4}年)?\d{1,2}月\d{1,2}日)/g,
      '$1至$2',
    )
  if (
    !t ||
    !/(活动|通知|分享会|比赛|报名|讲座|志愿|服务|环保行|征|截稿|投稿|会议|竞赛|证书|招募|评优|学分|素拓|获奖|展览|大赛|公益|时长|论坛|演出|申请|取消|可记|第二课堂|综测|工作坊|讲堂|[德智体美劳]育分)/.test(
      t,
    )
  )
    return null
  let ts = times(t, base)
  // Read each labelled interval independently. A date in the heading usually
  // identifies the bulletin, and a later description may repeat the event day.
  if (info.name && !info.times.length)
    ts = ts.filter((x) => x.role !== 'start' || !/^\d{1,4}[./-]/.test(x.raw))
  if (info.times.length) {
    const timed = info.times.flatMap(({ k, value }) => {
      const role = k.startsWith('报名') ? 'reg' : k.includes('截止') ? 'due' : 'start'
      return times(k + ':' + value, base).map((x) => ({ ...x, role, field: k }))
    })
    const explicit = new Set(timed.map((x) => x.role))
    if (timed.length) {
      const other = ts.filter(
        (x) => !x.bad && !explicit.has(x.role) && (x.role !== 'start' || !info.name),
      )
      ts = [...timed, ...other]
    }
  }
  const parts = t.split(/[，,。]/).filter(Boolean)
  const first = parts[0] || ''
  let title = first
    .replace(/^(?:[\d一二三四五]+[、)）]|【(?:群公告|通知|活动通知)】|(?:活动)?(?:名称|主题)[:：])/, '')
    .replace(stamp, '')
    .replace(/^(至|到|[-—~～–])\d+:\d\d/, '')
    .replace(/^(新一期|关于|第.场[:：])|(?:改为|改至|延期|推迟|调整为|取消|更正).*$/g, '')
    .replace(/^[【[(（]?活动[一二三四五六七八九十\d]+[】\])）]/, '')
    .replace(/[【】]/g, '')
    .trim()
  if (info.name) title = info.name
  else title = title.replace(/^(?:活动[一二三四五六七八九十\d]+[：:、.]+|活动通知[：:])/, '').trim()
  if (/^(?:活动内容|活动奖励|报名时间|活动时间|活动地点|报名方式)[：:]/.test(title))
    title = '活动片段 · 请补全名称'
  if (!title || /^活动[一二三四五六七八九十\d]+$/.test(title)) {
    const name = parts.slice(1).find((x) => !/^(活动|报名|通知|时间|地点|【|第|\d)/.test(x))
    title = name || '活动片段 · 请补全名称'
  }
  const changed = change.test(t),
    cancel = /取消(?![^，。；\n]{0,9}(?:资格|成绩|奖项|评奖|学分|奖励))/.test(t)
  const reg = ts.filter((x) => x.role === 'reg'),
    due = ts.filter((x) => x.role === 'due').at(-1)
  const normal = ts.filter((x) => x.role === 'start'),
    sessions = sessionRanges(t, base),
    a = changed ? normal.at(-1) : normal[0]
  const start = sessions[0]?.start || a?.at || '',
    end = sessions[0]?.end || a?.to || (!changed && a?.span ? normal[1]?.at : '') || ''
  const purpose = info.name
    ? [info.name, info.pick('活动内容'), info.pick('作品要求', '活动要求'), info.pick('报名方式')].join(
        '。',
      )
    : t
  const create =
    creative.test(purpose) &&
    !(
      info.name &&
      /现场|打卡区|线下/.test(purpose) &&
      !/投稿|截稿|提交(?:作品|材料)|征集|征文|征稿/.test(purpose)
    )
  const category = /志愿|公益服务/.test(purpose) ? 1 : create || /线上活动/.test(title) ? 2 : 0
  const find = (re) => parts.filter((p) => re.test(p)).join('，')
  const reward = info.reward || tidyReward(find(positive))
  const normalizedEnd = rollForward(end, start),
    normalizedDeadline = rollForward(due?.at || '', start || reg[0]?.at),
    normalizedRegister = rollForward(reg.at(-1)?.to || reg.at(-1)?.at || '', reg[0]?.at)
  const e = {
    id: uid(),
    title,
    published,
    category,
    creative: create,
    start,
    end: normalizedEnd,
    ...(sessions.length > 1 ? { sessions } : {}),
    deadline: normalizedDeadline,
    regStart: reg.length > 1 || reg[0]?.to ? reg[0]?.at : '',
    register: normalizedRegister,
    organizer:
      info.pick('活动主办方', '主办方', '主办单位', '活动承办方', '承办方') ||
      t.match(/(?:主办方?|承办)[:：]([^，。]+)/)?.[1] ||
      '',
    location:
      info.pick('集合地点', '活动地点', '服务地点') ||
      t.match(/(?:集合地点|地点|地址)(?:为|改为|[:：])([^，。]+)/)?.[1] ||
      t.match(/在([^，。]+?)(?:集合|举办|举行)/)?.[1] ||
      '',
    eligibility: info.pick('活动对象', '参与对象', '报名对象') || find(/对象|资格|年级|面向/),
    content: info.pick('活动内容'),
    reward,
    condition:
      info.condition ||
      parts
        .filter(
          (p) =>
            !/活动内容|活动背景|活动目的|活动意义|活动影响|签到打卡区|活动奖励|希望|旨在|引导|提升|增强|培养|营造/.test(
              p,
            ) &&
            /签到|签退|全程参与|完成(?:活动|任务)|达到.{0,8}要求|凭.{0,8}证明|通过(?:审核|考核)|获奖/.test(
              p,
            ),
        )
        .join('，'),
    requirements:
      info.pick('作品要求', '活动要求') ||
      find(
        /格式|\d字|字数|像素|尺寸|作品|纸张|A[0-5]|PNG|JPG|MB|匿名|署名|原创|生成|提交|主题|禁止|不得|报名表|附件|PPT|演示文稿|幻灯片|Excel|XLSX|工作簿|页|电子表格/i,
      ),
    naming: t.match(/按[“「]?([^，。]+?)[”」]?命名/)?.[1] || '',
    email: raw.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] || '',
    link: raw.match(/https?:\/\/[^\s，。；】）]+/)?.[0] || '',
    submission:
      info.pick('报名方式', '参与方式') ||
      parts
        .filter(
          (p) =>
            /报名|投稿|提交|发送|上传/.test(p) &&
            !/(?:报名|投稿|提交)(?:时间|日期|开始|结束|截止)|报名(?:今|明|后|\d)/.test(p),
        )
        .join('，'),
    status: '待确认',
    sources: [{ ...meta, text: raw, received: now() }],
    past: [],
    created: now(),
  }
  if (
    ts.some((x) => x.bad) ||
    reg.length > 2 ||
    (e.regStart && e.register < e.regStart) ||
    ts.filter((x) => x.role === 'due').length > 1 ||
    (!changed && normal.length > (end ? 2 : 1)) ||
    ((end || start) && end && end < start) ||
    (e.deadline && e.deadline < base)
  )
    e.issue = '日期冲突或无效'
  if (!published && (!start || /今[日天]|明[日天]|后[日天]/.test(t))) e.issue = '原发布日期待核实'
  if (/不计|不提供|不予|可能|预计|待定|待通知|另行通知|未明确|无学分|不加分|待认定|不保证|酌情/.test(t))
    e.issue = '收益依据待核对'
  if (info.reward && !positive.test(reward)) e.issue = e.issue || '收益依据待核对'
  if (title.includes('请补全')) e.issue = '请补全活动名称'
  if (changed) {
    e.change = cancel ? '取消' : '调整'
    e.was = normal[0]?.at
  }
  return e
}
export function classify(s, e) {
  if (e.manual || ['已取消', '已忽略'].includes(e.status)) return
  const rule = s.versions.find((v) => v.id === s.active)
  const matches =
    rule?.rows.filter(
      (r) =>
        r.keyword &&
        e.title.includes(r.keyword) &&
        (!r.from || r.from <= day(e.start || e.published)) &&
        (!r.to || r.to >= day(e.start || e.published)),
    ) || []
  e.basis = matches.length === 1 ? { ...matches[0], version: rule.id, file: rule.name } : null
  const [a, b] = interval(e)
  e.status = !e.issue && a && b && a <= b && (e.reward || e.basis) && !e.change ? '日程' : '待确认'
  if (active(e)) notify(s, '新活动', e.id, e.title)
}
export function addEvent(s, e) {
  if (!e) return '已过滤无关内容'
  const src = e.sources[0],
    same = s.events.find((x) =>
      x.sources.some(
        (a) =>
          (src.hash && a.hash === src.hash && a.part === src.part) ||
          (a.group === src.group &&
            (a.provider || 'wechat') === (src.provider || 'wechat') &&
            (a.account || '') === (src.account || '') &&
            a.published === src.published &&
            compact(a.text) === compact(src.text)),
      ),
    )
  if (same) return '已跳过重复内容'
  const candidates = s.events.filter(
    (x) =>
      x.title === e.title &&
      x.status !== '已取消' &&
      (!e.organizer || !x.organizer || x.organizer === e.organizer),
  )
  if (e.change) {
    const list = candidates.filter(
      (x) =>
        e.was &&
        day(x.start || x.deadline) === day(e.was) &&
        x.sources.some((a) => a.group === src.group),
    )
    if (list.length === 1) {
      const x = list[0]
      x.sources.push(src)
      if (e.change === '取消') {
        x.status = '已取消'
        return '已取消，保留原记录'
      }
      if (!x.manual && e.start && !e.issue && (!e.end || e.end >= e.start)) {
        x.past.push({ start: x.start, end: x.end, location: x.location })
        Object.assign(x, { start: e.start, end: e.end, location: e.location || x.location })
        return '已更新原活动'
      }
    }
    e.issue = '变更需核对原场次'
  } else {
    const old = candidates.find(
      (x) =>
        !x.change &&
        (x.start || x.deadline) &&
        x.start === e.start &&
        x.deadline === e.deadline &&
        x.end === e.end &&
        (!x.location || !e.location || x.location === e.location) &&
        (x.sources.some((a) => compact(a.text) === compact(src.text)) ||
          (x.organizer && x.organizer === e.organizer) ||
          (x.location && x.location === e.location)),
    )
    if (old) {
      old.sources.push(src)
      if (!old.link && src.qr && !old.manual) old.link = src.qr
      if (!old.manual && e.published && (!old.published || old.published > e.published))
        old.published = e.published
      return '已合并来源'
    }
  }
  classify(s, e)
  s.events.push(e)
  return e.status
}
export const split = splitNotices
export function ready(e) {
  e = repairSchedule(e)
  if (
    !e ||
    e.change ||
    !e.title?.trim() ||
    /请补全|待核对活动/.test(e.title) ||
    /冲突|无效|变更|原发布日期/.test(e.issue || '')
  )
    return false
  if (e.regStart && e.register && e.register < e.regStart) return false
  if (
    e.sources?.some((a) => a.truncated) &&
    !e.manual &&
    !e.deadline &&
    e.sources.every(
      (a) => !/(?:活动|服务|比赛|参赛)(?:时间|日期)|\d+[日号].*(?:开始|举行|举办)/.test(a.text),
    )
  )
    return false
  const [a, b] = interval(e)
  return !!a && !!b && a <= b && (!e.end || (!!e.start && e.start <= e.end))
}
export function confirmEvent(s, e) {
  const repaired = repairSchedule(e)
  if (!ready(repaired)) throw Error('请先补全名称和活动日期，或修正冲突时间')
  saveEdit(s, repaired)
  notify(s, '新活动', repaired.id, repaired.title)
  return '日程'
}
export function saveEdit(s, record, action = '日程') {
  const e = repairSchedule(clone(record))
  if (!e.title.trim()) throw Error('请填写活动名称')
  const [a, b] = interval(e)
  if (action === '日程' && e.regStart && e.register && e.regStart > e.register)
    throw Error('报名截止早于报名开始')
  if (action === '日程' && (!a || !b || a > b || (e.end && e.start && e.end < e.start)))
    throw Error('请核对活动时间，或补齐发布日期与截稿日期')
  Object.assign(e, { manual: true, status: action, issue: '' })
  const old = s.events.find((x) => x.id === e.id)
  if (old) Object.assign(old, e)
  else s.events.push(e)
  return e
}
export function combine(s, from, to) {
  if (from === to || !from || !to) throw Error('请先选择另一场活动')
  if (
    s.entries.some((x) => x.eventId === from) ||
    s.files.some((x) => x.eventId === from) ||
    s.tasks.some((x) => x.eventId === from)
  )
    throw Error('该活动有关联记录，请保留并核对')
  const a = s.events.find((x) => x.id === from),
    b = s.events.find((x) => x.id === to)
  b.sources.push(...a.sources)
  s.events = s.events.filter((x) => x.id !== from)
  s.notices = s.notices.filter((x) => x.eventId !== from)
}
