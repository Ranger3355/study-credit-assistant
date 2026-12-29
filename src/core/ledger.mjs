import Decimal from 'decimal.js'
import { uid, clone, now } from './state.mjs'
import { today } from './calendar.mjs'
export const tracks = ['素拓分', '志愿时长', '综合测评']
export function amount(v) {
  const x = String(v ?? '').trim()
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(x)) throw Error('请输入有效非负数，最多六位小数')
  return new Decimal(x)
}
export const plus = (values) => values.reduce((sum, x) => sum.plus(amount(x)), new Decimal(0))
export const match = (x, t, u) => x.track === t && x.unit === u
export function priceKey(r) {
  return JSON.stringify([r.eventId, r.batch || '首次', r.track, r.unit])
}
export function baseOf(s, track, unit) {
  return s.bases.find((x) => match(x, track, unit))
}
export const validDate = (d) =>
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().startsWith(d)
function check(x) {
  if (!x.track.trim() || !x.unit.trim()) throw Error('请核对项目与单位')
  if (!validDate(x.date)) throw Error('请填写有效日期')
}
function covered(b, e) {
  return b && match(e, b.track, b.unit) && (b.zero ? e.date < b.until : e.date <= b.until)
}
export function overlaps(s, b) {
  return s.entries.filter((e) => !e.revoked && covered(b, e))
}
export function setBase(s, b, resolve = false) {
  check({ ...b, date: b.until })
  const prior = baseOf(s, b.track, b.unit)
  const parts = b.zero
    ? {}
    : Object.fromEntries(Object.entries(b.parts || {}).filter(([, v]) => v !== '' && v != null))
  const sum = plus(Object.values(parts))
  const total = b.zero ? amount(0) : b.total === '' && Object.keys(parts).length ? sum : amount(b.total)
  if (sum.gt(total)) throw Error('分项超过历史总计，原值保留')
  const overlap = overlaps(s, b)
  if (overlap.length && !resolve) throw Error('截至日期覆盖已记成绩，请先核对重叠项')
  if (prior) s.history.push({ ...clone(prior), id: uid(), action: '替换起始总计', at: now() })
  const row = {
    ...b,
    id: prior?.id || uid(),
    total: total.toString(),
    parts,
    at: now(),
    version: s.active,
  }
  if (prior) Object.assign(prior, row)
  else s.bases.push(row)
  return row
}
export function post(s, input) {
  const r = {
    ...input,
    track: input.track.trim(),
    batch: input.batch?.trim() || '首次',
    unit: input.unit.trim(),
  }
  check(r)
  if (!r.eventId) throw Error('请选择活动或填写认定事项')
  const val = amount(r.value)
  if (val.isZero()) throw Error('请填写实际取得的正数')
  const key = priceKey(r)
  const old = s.entries.find((x) => x.id === r.id)
  if (old?.revoked) throw Error('该记录已撤销')
  const duplicate = s.entries.find((x) => x.key === key && x.id !== old?.id && !x.revoked)
  if (duplicate) throw Error('同一场次、批次和项目已确认，请从明细更正')
  if (covered(baseOf(s, r.track, r.unit), r))
    throw Error('归属日期已被起始值覆盖或早于统计起点，请先核对')
  if (old) s.history.push({ ...clone(old), id: uid(), entry: old.id, action: '更正前', at: now() })
  const row = {
    ...r,
    value: val.toString(),
    key,
    id: old?.id || uid(),
    confirmed: old?.confirmed || now(),
    updated: now(),
    version: old ? old.version : s.active,
  }
  if (old) Object.assign(old, row)
  else s.entries.push(row)
  return row
}
export function revoke(s, id) {
  const r = s.entries.find((e) => e.id === id)
  if (r && !r.revoked) {
    r.revoked = now()
    s.history.push({ ...clone(r), id: uid(), entry: id, action: '撤销', at: now() })
  }
}
export function year(d, cut = '08-31') {
  return +d.slice(0, 4) + (d.slice(5) > cut ? 1 : 0)
}
export function activeRules(s) {
  return s.versions.find((v) => v.id === s.active)
}
export function summarize(s, track, unit, { from = '', to = '', factor = 1 } = {}) {
  const base = baseOf(s, track, unit)
  const includeBase = !from && !to
  const entries = s.entries.filter((e) => match(e, track, unit) && !e.revoked && !covered(base, e))
  const visible = (e) => (!from || e.date >= from) && (!to || e.date <= to)
  const rows = entries.filter(visible)
  const initial = includeBase && base ? base.total : '0'
  const total = plus([initial, ...rows.map((r) => r.value)])
  const balance = amount(initial).minus(plus(includeBase ? Object.values(base?.parts || {}) : []))
  const rules = activeRules(s)?.rows.filter((r) => match(r, track, unit)) || []
  const modules = [
    ...new Set(
      [
        ...rules.map((r) => r.module),
        ...Object.keys(base?.parts || {}),
        ...rows.map((r) => r.module),
      ].filter(Boolean),
    ),
  ]
  function calc(mod) {
    const limits = rules.filter((r) => (r.module || '') === mod)
    const rule = limits.find((x) => x.target !== '' && x.target != null)
    const cap = limits.find((x) => x.cap !== '' && x.cap != null)
    const filter = (r) => !mod || r.module === mod
    const opening = mod ? (includeBase && base?.parts?.[mod]) || '0' : initial
    const value = plus([opening, ...rows.filter(filter).map((x) => x.value)])
    let credit = amount(opening)
    const used = new Map()
    for (const e of entries
      .filter(filter)
      .sort((a, b) => a.date.localeCompare(b.date) || a.confirmed.localeCompare(b.confirmed))) {
      const period = year(e.date, cap?.cutoff || '08-31'),
        prior = used.get(period) || amount(0)
      const part = cap
        ? Decimal.max(0, Decimal.min(e.value, amount(cap.cap).minus(prior)))
        : amount(e.value)
      used.set(period, prior.plus(part))
      if (visible(e)) credit = credit.plus(part)
    }
    const target = rule && includeBase ? amount(rule.target).times(factor) : null
    const unknown = !!(mod && balance.gt(0))
    const gap = target && !unknown ? Decimal.max(0, target.minus(credit)) : null
    return {
      mod,
      value: String(value),
      credit: String(credit),
      target: target?.toString(),
      gap: gap?.toString(),
      percent:
        target?.gt(0) && !unknown ? credit.times(100).div(target).toDecimalPlaces(2).toString() : null,
      unknown,
      cap,
      rule,
    }
  }
  const details = modules.map(calc)
  return {
    total: String(total),
    rows,
    base,
    balance: String(balance),
    details,
    whole: calc(''),
    met: details.filter((r) => r.gap === '0').length,
  }
}
