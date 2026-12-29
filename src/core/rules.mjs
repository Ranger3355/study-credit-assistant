import { handbookPlan } from './handbook.mjs'
import { uid, now, clone } from './state.mjs'
import { classify } from './calendar.mjs'
import { amount, activeRules } from './ledger.mjs'
export function draft(name, hash, pages, issues = []) {
  return {
    id: uid(),
    hash,
    name,
    pages,
    issues,
    scope: '',
    edition: name,
    rows: [],
    skipped: [],
    created: now(),
  }
}
export const emptyRule = (page = 1) => ({
  scope: '',
  track: '',
  module: '',
  unit: '',
  target: '',
  cap: '',
  cutoff: '08-31',
  keyword: '',
  condition: '',
  page,
  printed: '',
  quote: '',
  from: '',
  to: '',
  stages: '',
})
export function localExtract(d) {
  const plan = handbookPlan(d.pages, emptyRule)
  return {
    ...d,
    ...plan,
    scope: plan.rows.some((r) => r.scope) && !plan.rows.some((r) => r.scope === d.scope) ? '' : d.scope,
  }
}
const normalize = (v) => String(v || '').replace(/\s/g, '')
export function review(d, scope = d.scope) {
  const accepted = [],
    rejected = []
  const rows = d.rows.filter((r) => !r.scope || r.scope === scope)
  function reason(r) {
    if (!scope?.trim()) return '需要明确适用范围'
    if (!r.track || !r.unit || !r.quote || !r.page) return '缺少项目、单位或依据'
    const page = d.pages.find((x) => +x.page === +r.page)
    if (!page || !normalize(page.text).includes(normalize(r.quote))) return '无法在指定原文定位'
    if (!r.quote.includes(r.unit)) return '单位与原文不符'
    if (!r.keyword && [r.target, r.cap].every((x) => x === '' || x == null))
      return '缺少目标、上限或活动匹配条件'
    for (const k of ['target', 'cap']) {
      if (r[k] === '' || r[k] == null) continue
      try {
        if (!amount(r[k]).gt(0)) return '数值无效'
      } catch {
        return '数值无效'
      }
      if (![...r.quote.matchAll(/\d+(?:\.\d+)?/g)].some((m) => amount(m[0]).equals(r[k])))
        return '数值未在依据中找到'
      if (
        rows.some(
          (x) =>
            x.track === r.track &&
            x.module === r.module &&
            x.unit === r.unit &&
            x[k] !== '' &&
            x[k] != null &&
            String(x[k]) !== String(r[k]),
        )
      )
        return '数值冲突'
    }
    if (r.keyword && !r.quote.includes(r.keyword)) return '关键词未在原文中出现'
    if (r.cap && (!/^\d\d-\d\d$/.test(r.cutoff) || /一般|通常/.test(r.quote)))
      return '核对计入周期或软性上限'
    if (
      r.stages &&
      r.stages
        .split(/[,，]/)
        .some(
          (x) =>
            !Number(x) ||
            Number(x) > 100 ||
            Number(x) < 0 ||
            !normalize(page.text).includes(x.trim() + '%'),
        )
    )
      return '阶段比例缺少原文'
    return ''
  }
  for (const r of rows) {
    let why
    try {
      why = reason(r)
    } catch {
      why = '条款无效'
    }
    if (why) rejected.push({ ...r, why })
    else accepted.push(r)
  }
  return { accepted, rejected }
}
export function difference(s, rows) {
  const before = activeRules(s)?.rows || []
  const key = (r) => [r.track, r.module, r.unit, r.keyword].join('/')
  const find = (rs, r) => rs.find((x) => key(x) === key(r))
  return {
    新增: rows.filter((r) => !find(before, r)),
    修改: rows.filter((r) => find(before, r) && JSON.stringify(find(before, r)) !== JSON.stringify(r)),
    移除: before.filter((r) => !find(rows, r)),
  }
}
export function activate(s, d) {
  if (s.active === d.id) return
  const { accepted, rejected } = review(d)
  if (!accepted.length || !d.scope || !d.edition) throw Error('请先核对适用范围、版本和有效条款')
  const version = { ...clone(d), rows: clone(accepted), rejected, at: now() }
  s.versions.push(version)
  s.active = version.id
  s.draft = null
  for (const e of s.events) classify(s, e)
}
// Manual graduation requirements deliberately contain only user-entered
// targets. They do not depend on a handbook layout or OCR output.
export function activateManual(s, input = {}) {
  const total = amount(input.total || 0)
  if (!total.gt(0)) throw Error('请输入大于 0 的素拓分总目标')
  const categories = (input.categories || [])
    .map((x) => ({ module: String(x.module || '').trim(), target: String(x.target || '').trim() }))
    .filter((x) => x.module || x.target)
  if (categories.some((x) => !x.module || !x.target)) throw Error('请补全每个素拓分类型的名称和目标')
  if (categories.some((x) => !amount(x.target).gt(0))) throw Error('素拓分类型目标必须大于 0')
  const categoryTotal = categories.reduce((sum, x) => sum.plus(amount(x.target)), amount(0))
  if (categoryTotal.gt(total)) throw Error('分类目标合计不能超过素拓分总目标')
  const version = {
    id: uid(),
    manual: true,
    name: '手动填写的毕业要求',
    edition: String(input.edition || '手动填写'),
    scope: String(input.scope || '本人'),
    pages: [],
    rows: [
      {
        ...emptyRule(),
        track: '素拓分',
        unit: '分',
        target: total.toString(),
        quote: '用户手动填写的毕业要求',
      },
      ...categories.map((x) => ({
        ...emptyRule(),
        track: '素拓分',
        module: x.module,
        unit: '分',
        target: amount(x.target).toString(),
        quote: '用户手动填写的素拓分类型要求',
      })),
    ],
    rejected: [],
    at: now(),
  }
  s.versions.push(version)
  s.active = version.id
  s.draft = null
  for (const e of s.events) classify(s, e)
  return version
}
export function locate(d, r) {
  return d.pages.find((x) => +x.page === +r.page)
}
