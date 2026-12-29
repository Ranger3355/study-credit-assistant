import { parse, ready, confirmEvent, split } from './calendar.mjs'
import { now } from './state.mjs'
import { tidyReward } from './notice.mjs'
const keys = [
  'title',
  'start',
  'end',
  'regStart',
  'register',
  'reward',
  'condition',
  'category',
  'creative',
  'content',
  'organizer',
  'location',
  'eligibility',
  'submission',
  'requirements',
]
const snapshot = (e) => Object.fromEntries(keys.map((k) => [k, e[k] ?? '']))
export function repairs(s) {
  const proposals = []
  for (const e of s.events) {
    if (!['待确认', '日程'].includes(e.status) || e.change || e.corrected || e.sources.length !== 1)
      continue
    const a = e.sources[0]
    if (
      !a.text ||
      a.truncated ||
      !/(?:活动名称|活动主题|比赛名称)/.test(a.text) ||
      split(a.text).length !== 1
    )
      continue
    const generic = /^(?:活动[一二三四五六七八九十\d]+|活动片段.*|待核对活动)$/.test(e.title)
    if (e.manual && !generic) continue
    const updated = parse(a.text, { ...a, published: a.published || e.published || '' })
    if (!ready(updated) || !updated.start || !updated.reward || updated.issue) continue
    // Only offer a new activity time when an explicit date exists in the source.
    if (!/(?:活动|服务|比赛)(?:时间|日期)/.test(a.text)) continue
    const after = snapshot(updated)
    if (e.manual) {
      for (const key of keys) {
        if (['title', 'start', 'end', 'regStart', 'register', 'reward', 'condition'].includes(key))
          continue
        const old = e[key]
        const extracted =
          typeof old === 'string' && /【(?:活动|报名)|活动奖励|报名时间|\[图片\]/.test(old)
        if (old !== undefined && old !== '' && !extracted) after[key] = old
      }
    }
    const before = snapshot(e)
    if (
      !generic &&
      before.title === after.title &&
      before.reward === after.reward &&
      before.register === after.register &&
      before.start === after.start &&
      before.end === after.end &&
      before.regStart === after.regStart &&
      before.condition === after.condition
    )
      continue
    if (s.events.some((x) => x.id !== e.id && x.title === after.title && x.start === after.start))
      continue
    proposals.push({ id: e.id, before, after, manual: !!e.manual, source: a.text, status: e.status })
  }
  return proposals
}
export function applyRepairs(s, proposals) {
  for (const p of proposals) {
    const e = s.events.find((x) => x.id === p.id)
    if (
      !e ||
      e.status !== p.status ||
      e.corrected ||
      JSON.stringify(snapshot(e)) !== JSON.stringify(p.before) ||
      p.source !== e.sources[0]?.text
    )
      throw Error('活动已更新，请重新打开修复预览')
    if (s.events.some((x) => x.id !== e.id && x.title === p.after.title && x.start === p.after.start))
      throw Error('发现同名同场活动，请先核对')
    e.past.push({ ...p.before, status: e.status, at: now() })
    Object.assign(e, p.after, { corrected: true, issue: '', updated: now() })
    confirmEvent(s, e)
    for (const item of s.notices)
      if (item.type === '新活动' && item.eventId === e.id) item.title = e.title
  }
}
export const rewardLabel = (e) =>
  (tidyReward(e.reward) || e.basis?.condition || '').replace(/\n+/g, '；')
