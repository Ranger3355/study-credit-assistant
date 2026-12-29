// Only accept a transcript explicitly provided by its user. Never poll the clipboard.
// Missing dates or ambiguous message boundaries cannot silently inherit a sender.
import { filter } from './sources.mjs'
import { likelyNotice } from './recognition.mjs'
import { pad, today, split } from './calendar.mjs'
const header =
  /^([^\n]{1,64}?)\s+((?:19|20)\d\d)[年./-](\d\d?)[月./-](\d\d?)日?\s+(\d\d?)[:：](\d\d)(?:[:：](\d\d))?\s*(?:$|[:：]\s*(.*)$)/
const malformed =
  /^.{1,64}\s+(?:(?:\d{2,4}[年./-]\d{1,2}[月./-]\d{1,2}日?|今天|昨天|前天|星期[一二三四五六日天])\s*)?\d{1,2}[:：]\d{2}(?:[:：]\d{2})?\s*$/
export function transcript(text, rule) {
  if (!rule?.selected || !rule.account || !rule.group) throw Error('请选择已保存的来源')
  if (text.length > 250000) throw Error('内容较长，请按同一群分批粘贴，每批不超过 25 万字')
  if (rule.provider === 'qq') {
    // Legacy single-group TXT places the sender after the date. Normalize
    // only a full header. Never interpret a date in the notice as the sender.
    text = text
      .replace(/\r/g, '')
      .split('\n')
      .map((line) => {
        const name = line.trim().match(/^(?:消息对象|群聊名称)[:：]\s*(.+)$/)
        if (name && name[1].trim() !== rule.group) throw Error('发现其他群的记录，请只提供所选 QQ 群')
        const m = line
          .trim()
          .match(
            /^((?:19|20)\d\d[-/.]\d{1,2}[-/.]\d{1,2}\s+\d{1,2}:\d\d(?::\d\d)?)\s+(.{1,64}?)(?:\(\d{4,15}\)|<[^<>\s]{2,80}>)$/,
          )
        return m ? m[2].trim() + ' ' + m[1] : line
      })
      .join('\n')
  }
  const messages = []
  let current,
    skipped = 0
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const raw = line.trim()
    const named = raw.match(/^群聊名称[:：]\s*(.+)$/)
    if (named && named[1].trim() !== rule.group)
      throw Error('发现其他群的记录，已取消。请只粘贴所选群的消息')
    const m = /^(?:活动|报名|服务|比赛|签到|投稿|培训|提交|截止)(?:时间|日期|截止)[：: ]/.test(raw)
      ? null
      : raw.match(header)
    if (m) {
      const date = [m[2], pad(+m[3]), pad(+m[4])].join('-')
      const published = date + 'T' + pad(+m[5]) + ':' + m[6] + (m[7] ? ':' + m[7] : '')
      const stamp = Date.parse(published + '+08:00')
      if (!Number.isFinite(stamp) || +m[5] > 23 || today(stamp) !== date) {
        current = null
        skipped++
        continue
      }
      current = { member: m[1].trim(), published, lines: [m[8] || ''] }
      messages.push(current)
    } else if (
      (malformed.test(raw) &&
        !/^(?:活动|报名|服务|比赛|签到|投稿|培训|提交|截止)(?:时间|日期|截止)[：: ]/.test(raw)) ||
      /^(?:[-=]{4,}|以下是.+聊天记录|群聊名称[:：])/.test(raw)
    ) {
      current = null
      skipped++
    } else if (current) current.lines.push(line)
    else if (raw) skipped++
  }
  if (!messages.length) throw Error('未识别到发送人和完整日期，请核对格式，或使用普通补录')
  const items = [],
    counts = {}
  for (const m of messages) {
    const body = m.lines.join('\n').trim()
    const reason = filter(rule, {
      account: rule.account,
      group: rule.group,
      member: m.member,
      text: body,
    })
    const label = reason !== '符合筛选' ? reason : !likelyNotice(body) ? '无明确活动线索' : ''
    if (label) {
      counts[label] = (counts[label] || 0) + 1
      continue
    }
    // Keep no member name and no unrelated message body in the result.
    for (const text of split(body))
      if (
        likelyNotice(text) &&
        filter(rule, { account: rule.account, group: rule.group, member: m.member, text }) === '符合筛选'
      )
        items.push({ published: m.published, text })
  }
  return { items, counts, skipped, total: messages.length }
}

// Join only clipped, consecutive views of a long notification. An exact overlap
// across two or more full lines is required. The result stays in review.
export function overlap(a, b) {
  if (!a.truncated || !b.truncated || (a.published && b.published && a.published !== b.published)) return
  const first = a.text.trim().split('\n'),
    second = b.text.trim().split('\n')
  if (first.length < 2 || second.length < 2 || first.length > 180 || second.length > 180) return
  for (let n = Math.min(first.length, second.length); n >= 2; n--) {
    const shared = first.slice(-n).join('\n')
    if (shared.length < 24 || shared !== second.slice(0, n).join('\n')) continue
    if (new Set(shared.replace(/[\s\p{P}\d]/gu, '')).size < 10) continue
    const text = [...first, ...second.slice(n)].join('\n')
    if (text.length > 9000 || text === a.text || text === b.text) continue
    const names = [...text.matchAll(/(?:活动名称|活动主题)[:：]([^\n]+)/g)].map((m) => m[1])
    if (new Set(names).size > 1) continue
    return {
      text,
      truncated: true,
      joined: true,
      published: a.published || b.published,
      links: [...new Set([...a.links, ...b.links])].slice(0, 4),
    }
  }
}
export function readTranscriptFile(bytes, rule) {
  if (bytes.length > 1000000) throw Error('请选择小于 1 MB 的单群文本文件')
  const enc =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  let text
  try {
    text = new TextDecoder(enc, { fatal: true }).decode(bytes)
  } catch {
    throw Error('请使用 UTF-8 或带 BOM 的 UTF-16 文本')
  }
  if (text.includes('\0')) throw Error('文件不是可识别的单群文本')
  if (rule.provider === 'qq') {
    const first = text
      .split(/\r?\n/, 10)
      .map((x) => x.trim())
      .filter((x) => x && !/^(?:[-=]{4,}|消息记录|消息分组[:：])/.test(x))[0]
    const obj = first?.match(/^消息对象[:：]\s*(.+)$/)
    if (obj) {
      if (obj[1].trim() !== rule.group) throw Error('文件消息对象与所选 QQ 群不符')
      const begin = text.indexOf(first) + first.length
      return transcript(text.slice(begin).replace(/^[\s=-]+/, ''), rule)
    }
  }
  const group = text
    .trimStart()
    .split(/\r?\n/, 1)[0]
    .match(/^群聊名称[:：]\s*(.+)$/)?.[1]
    ?.trim()
  if (!group || group !== rule?.group) throw Error('文件首行必须标注所选群的完整群聊名称')
  return transcript(text.trimStart().replace(/^[^\n]+\n/, ''), rule)
}
