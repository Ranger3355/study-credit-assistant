import { parse } from './calendar.mjs'
import { cleanText } from './notice.mjs'

// Compare only notices in one bound source. Preserve digits and punctuation
// inside dates and amounts, particularly 1.5 vs 15.
const compact = (t) =>
  (t || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s。；;，,“”"'【】\[\]·:、]/gu, '')
const different = (a, b) => a && b && a !== b
const amounts = (s) => [...s.matchAll(/\d+(?:\.\d+)?(?:学分|分|小时)/g)].map((x) => x[0]).join('|')
const normalizeName = (t) => compact(t).replace(/^(?:关于|组织参加|转发)|(?:的通知|通知)$/g, '')
const gramSet = (t) =>
  new Set(Array.from({ length: Math.max(0, t.length - 3) }, (_, i) => t.slice(i, i + 4)))
function coverage(a, b) {
  if (!a.grams) a.grams = gramSet(a.body)
  if (!b.grams) b.grams = gramSet(b.body)
  const [x, y] = a.grams.size < b.grams.size ? [a.grams, b.grams] : [b.grams, a.grams]
  if (!x.size) return 0
  let n = 0
  for (const gram of x) if (y.has(gram)) n++
  return n / x.size
}
function describe(item) {
  const body = compact(cleanText(item.text, true))
  const e = parse(item.text, { published: item.published || '', window: true }) || {}
  const name = /请补全|活动片段/.test(e.title) ? '' : normalizeName(e.title)
  const stable = e.start || e.deadline || e.register
  return {
    body,
    name,
    e,
    item,
    stable,
    amounts: amounts(e.reward || ''),
    length: body.length,
    quality:
      (!item.truncated ? 100 : 0) +
      (name ? 10 : 0) +
      (e.start ? 10 : 0) +
      (e.reward ? 8 : 0) +
      (item.direct ? 3 : 0) +
      Math.min(2, body.length / 1000),
  }
}
function same(a, b) {
  const x = a.e,
    y = b.e
  if (!a.body || !b.body) return false
  if (different(x.change, y.change) || !!x.change !== !!y.change) return false
  if (
    different(x.start, y.start) ||
    different(x.end, y.end) ||
    different(x.register, y.register) ||
    different(x.deadline, y.deadline)
  )
    return false
  if (
    different(compact(x.location), compact(y.location)) ||
    different(compact(x.organizer), compact(y.organizer))
  )
    return false
  if (a.body === b.body)
    return !different(a.item.published, b.item.published) || (!!a.stable && !!b.stable)
  if (x.change || y.change) return false
  const shorter = a.length < b.length ? a : b,
    longer = shorter === a ? b : a
  if (shorter.item.truncated && shorter.length >= 32 && longer.body.includes(shorter.body)) return true
  if (different(a.amounts, b.amounts)) return false
  if (different(x.link, y.link)) return false
  if (!a.name || !b.name || a.name !== b.name) {
    // Never merge two distinct named sessions merely because their template matches.
    return (
      !!shorter.item.truncated &&
      shorter.length >= 58 &&
      (!shorter.name || !/活动名称|活动主题|比赛名称/.test(shorter.item.text)) &&
      coverage(shorter, longer) > 0.91
    )
  }
  if (a.name.length < 4 || shorter.length < 16) return false
  if (!a.stable || !b.stable) {
    return shorter.length >= 46 && (longer.body.includes(shorter.body) || coverage(a, b) > 0.93)
  }
  return (
    a.stable === b.stable &&
    (coverage(a, b) >= 0.77 ||
      (a.name.length >= 7 &&
        x.start &&
        y.start &&
        !!((x.location && y.location) || (x.organizer && y.organizer)) &&
        compact(x.reward) === compact(y.reward)))
  )
}
// When two matching complete messages disagree about QR codes, preserve all
// choices so the user must select an entry point. Never follow URLs.
export function consolidate(candidates) {
  if (candidates.length < 2) return candidates
  const groups = []
  for (const item of candidates) {
    const row = describe(item)
    const matches = groups.filter((g) => same(g, row))
    if (matches.length !== 1) {
      groups.push(row)
      continue
    }
    const match = matches[0],
      a = match.item
    const best = row.quality > match.quality ? row : match
    const combined = {
      ...best.item,
      id: a.id || item.id,
      links: [...new Set([...(a.links || []), ...(item.links || [])])],
      published: best.item.published || a.published || item.published || '',
      duplicateCount: (a.duplicateCount || 1) + (item.duplicateCount || 1),
    }
    if (!combined.id) delete combined.id
    Object.assign(match, best, { item: combined })
  }
  return groups.map((g) => g.item)
}
