// Keep the source intact. Everything below produces a view for extraction or display.
const fields = [
  '活动名称',
  '活动主题',
  '比赛名称',
  '讲座主题',
  '活动通知',
  '活动时间',
  '活动日期',
  '正式活动时间',
  '活动地点',
  '活动奖励',
  '奖项设置',
  '奖励设置',
  '奖励标准',
  '活动说明',
  '报名入口',
  '咨询方式',
  '活动流程',
  '活动安排',
  '活动须知',
  '其他说明',
  '活动内容',
  '活动对象',
  '活动人数',
  '活动背景',
  '活动目的',
  '活动主办方',
  '活动承办方',
  '活动要求',
  '主办单位',
  '承办单位',
  '主办方',
  '承办方',
  '报名时间',
  '报名日期',
  '报名截止时间',
  '报名截止',
  '报名开始',
  '报名结束',
  '报名方式',
  '报名要求',
  '报名条件',
  '报名链接',
  '报名对象',
  '报名须知',
  '比赛时间',
  '服务时间',
  '参赛时间',
  '集合地点',
  '服务地点',
  '投稿截止',
  '提交截止',
  '作品要求',
  '认定条件',
  '获得条件',
  '奖励条件',
  '注意事项',
  '联系方式',
  '参与方式',
  '参与对象',
  '活动形式',
  '参与条件',
].sort((a, b) => b.length - a.length)
const keys = fields.join('|')
const tags = new RegExp(
  '(?:[【〔（(\\[](' +
    keys +
    ')[】〕）)\\]]\\s*[:：]?|(' +
    keys +
    ')\\s*[:：]|(?:^|[，,；;。\\n])(' +
    keys +
    ')(?=\\d|今|明|后))',
  'gu',
)
export function noiseLine(s) {
  const t = s.normalize('NFKC').replace(/\s/g, '')
  if (
    t.length < 8 ||
    /[年月]\d|https?:|报名|活动|主办|条件|对象|通知|志愿|讲座|学分|服务|素拓|\d[:：]\d\d|[\da-z]{7,}/i.test(
      t,
    )
  )
    return false
  const signals = t.match(/[=+/_|\\~^̄¯]|[ilⅠ1]{2,}|[匕凵卜谄曰丿彐屮乂冂厶亻]/gi) || []
  return (
    signals.length >= 4 &&
    signals.join('').length * 5 >= t.length &&
    /[匕凵谄丿彐屮乂冂厶亻]|[iIl1]{2,}/.test(t)
  )
}
export function cleanText(raw, ocr = false) {
  let s = raw
    .replace(/\r/g, '')
    .replace(/(?:\*{2}|[【[［]\s*图片\s*[】\]］])/g, '')
    .replace(/[\u200b\ufeff]/g, '')
  s = s.replace(/活动[囚內]容/g, '活动内容')
  if (ocr)
    s = s
      .split('\n')
      .filter((l) => !noiseLine(l))
      .join('\n')
      .replace(/活动对[須像]/g, '活动对象')
      .replace(/机[t十]戒工程/g, '机械工程')
      .replace(/写对朕/g, '写对联')
      .replace(/["“]([^"“”\n]{2,42})(?:''|["”])/g, '“$1”')
      .replace(/(?<=”|元旦)一一(?=[\u4e00-\u9fff])/g, '——')
      .replace(/((?:19|20)\d{2}年)(0[1-9]|1[012])([0-3]\d)日/g, '$1$2月$3日')
  return s.replace(/素拓分[一—–-]+(?=[德智体美劳]育)/g, '素拓分-').trim()
}
// A prize table belongs to its notice. Preserve rows so different awards are
// never mistaken for a single amount or summed as if already earned.
const tier =
  /^(?:[（(]?[0-9一二三四五六七八九十]+[)）.、])?(?:(?:第?[一二三四五六七八九十1-9]+等|特等|优秀|优胜|参与|参加|入围|鼓励|纪念|组织|人气|最佳[\u4e00-\u9fff]{0,5}|金|银|铜)奖|(?:参与|参加|参赛|完成|合格)(?:者|人员|同学)|第[一二三四五六七八九十\d]+名|[冠亚季]军|(?:子?活动|项目|环节|任务)[一二三四五六七八九十\d]+[:：、])/u
const benefit = /(?:学分|素拓|综测|[育动]分|小时|证书|奖品|奖状|纪念品|积分|奖金|\d+(?:\.\d+)?分)/
function rewardRows(raw) {
  const rows = []
  for (const part of cleanText(raw, true)
    .replace(
      /([；;，,。]|(?<=分))(?=(?:[一二三四五六七八九十1-9]等奖|特等奖|优秀奖|参与奖|参与者|参加者|活动[一二三四五六七八九十\d]+)[:：])/gu,
      '\n',
    )
    .split('\n')) {
    const row = part.trim().replace(/^[【\[]|[】\]]$/g, '')
    if (!row) continue
    if (
      /^(?:注[：:]|备注[：:]|咨询|附件|联系人|请各|温馨提示|https?:|扫码|详情|报名入口|活动群|群号|转发|欢迎)/i.test(
        row,
      )
    )
      break
    if (!rows.length || tier.test(row) || /^[（(]?\d{1,2}[)）.、](?!\d)/.test(row)) rows.push(row)
    else if (/^(?:需|全程|签到|参加|完成|要求)/.test(row) && !benefit.test(row)) break
    else if (
      benefit.test(row) ||
      /^(?:一[个枚把支盏份件]|[+、，,]|及|另赠|并获|可获)/.test(row) ||
      (rows.at(-1).length >= 27 && !/[。！？]$/.test(rows.at(-1)))
    )
      rows[rows.length - 1] += row
    else break
  }
  return rows
}
export function tidyReward(s = '') {
  if (s.includes('\n')) return [...new Set(s.split('\n').map(tidyReward).filter(Boolean))].join('\n')
  const r = cleanText(s, true)
    .split(/活动奖励[】〕)\]）:：,，]*|预计收益[:：]/)
    .at(-1)
    .replace(/^[：:，,。；;]+|[，,。；;]+$/g, '')
    .trim()
  return r
    .replace(/([分时])[:：,，;；](?=(?:需|全程|签到|参与(?!奖|者)|参加(?!者)|完成|要求)).*$/s, '$1')
    .trim()
}
export function structure(raw, ocr = false) {
  const clean = cleanText(raw, ocr)
  const t = clean
    .replace(/[ \t]+/g, '')
    .replace(/^(活动(?:名称|主题|内容|时间|地点|奖励|对象)|报名(?:时间|方式|要求))[,，]/gm, '$1：')
  const matches = [...t.matchAll(tags)]
  const values = {},
    times = []
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i],
      k = m[1] || m[2] || m[3]
    const part = t
      .slice(m.index + m[0].length, matches[i + 1]?.index)
      .replace(/^[，。,:：；;\n]+|[，。,:：；;\n]+$/g, '')
    const v = part.replace(/\n/g, '')
    if (!v) continue
    if (/时间|日期|截止|报名开始|报名结束/.test(k)) {
      const value = part
        .replace(/\n(?=\d{1,2}[:：]\d\d)/g, '')
        .replace(/\n(?=至|到|[—~～-]|\d{4}年|\d{1,2}月)/g, '')
        .split(/[\n。；;，,](?=\D)/)[0]
        .replace(/[（(]星期[一二三四五六日天][）)]/g, '')
        .replace(/(\d[日号]?(?:[）)])?)(?:一一|—+|--+|到|~|～)(?=\d)/g, '$1至')
        .replace(/(\d[:：]\d\d)(?=(?:19|20)\d\d年)/g, '$1至')
        .replace(/(\d{1,2}月)?(\d{1,2})(至|到|[-—~～])(?=\d{1,2}[日号])/g, '$1$2日$3')
      times.push({ k, value })
    }
    if (!values[k]) values[k] = part
    else if (/^(?:活动奖励|奖项设置|奖励设置|奖励标准)$/.test(k)) values[k] += '\n' + part
  }
  const pick = (...keys) =>
    keys
      .map((k) => values[k])
      .find(Boolean)
      ?.split(/\n(?=文件|附件|作品|请|要求|同学|另|说明|注[：:])/)[0]
      .replace(/\n(?!子?活动[一二三四五六七八九十\d]+[：:、])/g, '') || ''
  const name = pick('活动名称', '活动主题', '比赛名称', '讲座主题')
    .split(/[。；;]/)[0]
    .replace(/^(?:活动[一二三四五六七八九十\d]+)[：:、.]/, '')
    .replace(/(“[^”]+),([^”]*”)/g, '$1，$2')
    .trim()
  const lines = rewardRows(
    values['活动奖励'] || values['奖项设置'] || values['奖励设置'] || values['奖励标准'] || '',
  )
  const full = lines[0] || ''
  const reward = tidyReward(lines.join('\n'))
  const condition =
    pick('认定条件', '获得条件', '奖励条件') ||
    (reward && full.startsWith(reward) ? full.slice(reward.length).replace(/^[:：,，;；]/, '') : '')
  return { clean, pick, times, name, reward, condition }
}
const number = '(?:[一二三四五六七八九十]{1,3}|[0-9]{1,2})'
const heading = new RegExp(
  '(?:^|[\\n；;。])\\s*(?:[【[(（]?\\s*(?:[0-9]{1,4}[年./-])?[0-9]{1,2}[月./-][0-9]{1,2}日?\\s*[】\\])）]?\\s*)?[【\\[(（]?活动' +
    number +
    '(?![\\d一二三四五六七八九十])(?=[：:、.】\\])） \\n]|【活动|活动名|$)',
  'gu',
)
export function splitNotices(raw) {
  const text = raw.replace(/\r/g, '').trim()
  if (!text) return []
  const headings = [...text.matchAll(heading)]
  const names = [
    ...text.matchAll(
      /(?:[【[(（](?:活动名称|比赛名称|讲座主题)[】\])）]|(?:活动名称|比赛名称|讲座主题)\s*[:：])/g,
    ),
  ]
  // A bulletin's heading, contents, eligibility and reward sections may all
  // use the same numbers. Split at publication boundaries, not field values.
  const offset = (m) => m.index + (/^[\n；;。]/.test(m[0]) ? 1 : 0)
  const cuts = []
  if (names.length > 1) {
    let i = 0
    for (let n = 1; n < names.length; n++) {
      const name = names[n]
      while (i < headings.length && headings[i].index < name.index) i++
      const h = headings[i - 1]
      const prefix =
        h &&
        h.index > names[n - 1].index &&
        /^[\s【】\[\]（）()活动通知：:、]*$/.test(text.slice(h.index + h[0].length, name.index))
      cuts.push(prefix ? offset(h) : name.index)
    }
  } else if (headings.length > 1) {
    const sections =
      /(?:活动名称|活动主题|活动内容|项目内容|活动对象|参与对象|报名对象|活动奖励|奖励设置|奖项设置|活动流程|活动安排|活动形式|活动要求)\s*[：:】\]）)]/
    const parent =
      names.length ||
      sections.test(text.slice(0, headings[0].index)) ||
      /系列活动|主题活动|子活动|活动分为/.test(text.slice(0, headings[0].index))
    const dated = headings.filter((m) => /\d[月./-]\d/.test(m[0]))
    if (dated.length > 1) cuts.push(...dated.slice(1).map(offset))
    else if (!parent) {
      const separate = headings.every((h, i) => {
        const body = text.slice(h.index + h[0].length, headings[i + 1]?.index).trim()
        return /活动通知|(?:活动|报名|服务|讲座|比赛)(?:时间|日期)|\d+[月日号]|明天|今天|截止|招募/.test(
          body,
        )
      })
      if (separate) cuts.push(...headings.slice(1).map(offset))
    }
  }
  if (cuts.length)
    return [0, ...cuts].map((start, i) => text.slice(start, cuts[i]).trim()).filter(Boolean)
  if (names.length === 1 && headings.length > 1) return [text]
  if (names.length || headings.length || /【(?:活动时间|报名时间|活动奖励)】/.test(text)) {
    return text
      .split(/\n\s*\n+(?=\s*(?:【(?:群公告|活动通知|通知)】|[^\n]{2,35}[，,].*(?:截稿|志愿|学分|可记)))/)
      .map((x) => x.trim())
      .filter(Boolean)
  }
  return text
    .split(
      /\n\s*\n+|\n(?=\s*(?:\d+[、）)]|【(?:群公告|活动|通知)】|.{2,30}[，,].*(?:截稿|报名|讲座|学分|志愿|第二课堂|可记|综测)))|[；;](?=\s*\d+[、）)])/,
    )
    .map((x) => x.trim())
    .filter(Boolean)
}
