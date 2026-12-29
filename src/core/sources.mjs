// A connector may commit a cursor only after a fully covered interval is stored.
export const capabilities = ['群文字', '公告', '附件', '7 天历史', '最小化', '锁屏', '增量补齐']
export function status(available = [], versionMatches = false) {
  return Object.fromEntries(
    capabilities.map((k) => [k, versionMatches && available.includes(k) ? '可用' : '未验证']),
  )
}
export const words = (s) =>
  String(s || '')
    .split(/[,，、\n;；]/)
    .map((x) => x.trim())
    .filter(Boolean)
export function filter(rule, m) {
  if (!rule?.selected || !rule.account || rule.account !== m.account || rule.group !== m.group)
    return '未选中此账号与群'
  if (words(rule.deny).length && !m.member?.trim()) return '请核对发送成员'
  if (words(rule.deny).includes(m.member)) return '成员黑名单'
  const allow = words(rule.allow)
  if (allow.length && !allow.includes(m.member)) return '不在成员白名单'
  if (words(rule.exclude).some((s) => m.text.includes(s))) return '命中排除词'
  if (
    words(rule.include).length &&
    !words(rule.include).some((s) => m.text.includes(s)) &&
    !/延期|取消|改为|改至|调整|更正/.test(m.text)
  )
    return '未命中包含词'
  return '符合筛选'
}
export function ingest(rule, { account, now, available, complete, messages }, accept) {
  if (!rule.selected || !account || account !== rule.account)
    return { ...rule, gap: '请重新核对账号和群' }
  if (!available) return { ...rule, gap: '来源不可用，覆盖范围未知' }
  const start = rule.cursor ?? now - 168 * 3600000
  const next = { ...rule, gap: complete ? '' : '覆盖范围未知' }
  for (const m of messages) if (m.at >= start && m.at <= now && filter(rule, m) === '符合筛选') accept(m)
  if (complete) {
    next.cursor = now
    next.lastSuccess = new Date(now).toISOString()
  }
  return next
}
