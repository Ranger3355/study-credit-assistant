// Evidence comes from a single source page. Whitespace is the only change
// allowed when locating a quote. Do not turn every number in a handbook into a rule.
const compact = (s) => s.replace(/\s/g, '')
const trackPattern =
  /创新创业实践学分|创新创业学分|第二课堂|素质拓展|素拓分|志愿服务时长|志愿时长|劳动考核|综合测评|综测/
const modulePattern = /德育|智育|体育|美育|劳育/
const lower =
  /毕业(?:总)?(?:目标|要求)|目标|至少|不低于|不少于|须达到|需达到|应达|要求达到|应修满|需修满|须修满|最低(?:要求|学分)/
const valuePattern = /(\d+(?:\.\d+)?)(?:个)?(?:第二课堂(?:课程)?)?(学分|分(?!钟|之)|小时|学时)/
const excluded =
  /不及格|学分绩点|评奖评优|入党|奖学金|警示|警告|预警|退学|处分|违纪|留级|评为|综合评定|不作具体|不要求/
const grade = /(?:[一二三四五六1-6]年级|大[一二三四五六])(?:学生)?[^。；]{0,20}(?:累计|至少|达到)/
const scopeOf = (s) =>
  s.match(
    /普通本科生?(?:和|及|、)专科生?|全日制本科(?:学生|生)?|普通本科(?:学生|生)?|专升本(?:学生|生)?|本科(?:学生|生)|专科(?:学生|生)?|\d{4}级/,
  )?.[0] || ''
const identify = (s) => {
  const t = s.match(trackPattern)?.[0]
  return t === '综测' ? '综合测评' : t || (modulePattern.test(s) ? '素拓分' : '')
}
const printed = (t) =>
  t.match(/[-—]\s*(\d{1,4})\s*[-—]\s*$/)?.[1] ||
  t.match(/^(?:[^\d\n]{0,8}\s+)?(\d[ \d]{0,6})\s*\n/)?.[1].replace(/ /g, '') ||
  ''
const unique = (a, key) => [...new Map(a.map((x) => [key(x), x])).values()]
const matchesTopic = (s, track) => s.includes(track) || identify(s) === track

// Rank sections by explicit obligations and degree scope, before looking at
// figures. Short plain-text rules also work without chapter headings.
export function handbookPlan(pages, make) {
  const sources = pages.map((p) => ({ ...p, body: compact(p.text), printed: printed(p.text) }))
  const ranked = []
  const extras = []
  for (const p of sources) {
    if (!trackPattern.test(p.body) && !modulePattern.test(p.body)) continue
    for (const part of p.text.split(/[。；]/)) {
      const sentence = compact(part)
      if (!valuePattern.test(sentence) || excluded.test(sentence) || /\.{4}|[·…]{3}/.test(sentence))
        continue
      const phrases = sentence.split(/、(?=(?:普通|本科|专升本|专科|全日制|\d{4}级))/)
      for (const phrase of phrases) {
        const track = identify(phrase)
        if (!track || !valuePattern.test(phrase) || grade.test(phrase)) continue
        if (/必修课程中|类课程(?:至少|须|需|应).{0,4}修满/.test(phrase) && !scopeOf(phrase)) continue
        const cap = /每学年.{0,10}(?:上限|最多|最高|不超过)/.test(phrase) && !/一般|通常/.test(phrase)
        const target = lower.test(phrase) && !cap
        const score =
          (target ? 4 : 0) +
          (/毕业|在校学习期间|必修|最低学分/.test(sentence) ? 4 : 0) +
          (trackPattern.test(phrase) ? 2 : 0) +
          (/管理办法|实施办法|学分要求|培养方案/.test(p.body) ? 2 : 0)
        const keyword =
          phrase
            .replace(/^第[一二三四五六七八九十\d]+条/, '')
            .match(/^([^，：。]{2,20}?)(?:仅获奖者|可申请|可获|可记)/)?.[1] || ''
        if (!target && !cap && !keyword) continue
        if (!target && !cap && (!trackPattern.test(phrase) || !keyword)) continue
        const pieces = phrase.split(/[，\n]/)
        let prior = ''
        for (const piece of pieces) {
          const quote = prior + piece
          const v = piece.match(valuePattern)
          if (!v) {
            prior = piece.length < 46 ? piece + '，' : ''
            continue
          }
          prior = ''
          if (target && !lower.test(quote)) continue
          if (!cap && !target && !quote.includes(keyword)) continue
          if (target && !trackPattern.test(quote) && !modulePattern.test(quote)) continue
          if (!+v[1] || +v[1] > 10000) continue
          const row = {
            ...make(p.page),
            track,
            unit: v[2],
            scope: scopeOf(quote),
            module: quote.match(modulePattern)?.[0] || '',
            cap: cap ? v[1] : '',
            target: target ? v[1] : '',
            keyword: target || cap ? '' : keyword,
            quote,
            printed: p.printed,
            condition: quote,
          }
          if (target) ranked.push({ score, row })
          else extras.push(row)
        }
      }
    }
  }
  const highest = Math.max(0, ...ranked.map((x) => x.score))
  const picked = ranked.filter((x) => x.score >= Math.min(highest, 8))
  const rows = picked.map((x) => x.row)
  const related = new Set(rows.map((r) => r.page))
  for (const r of extras) {
    if (
      (!highest && sources.length <= 10) ||
      rows.some((x) => x.track === r.track && Math.abs(+x.page - r.page) <= 2)
    ) {
      rows.push(r)
      related.add(r.page)
    }
  }
  const notes = []
  for (const anchor of unique(
    picked.map((x) => x.row),
    (r) => r.track + '|' + r.page,
  )) {
    const { track } = anchor
    const chapter = sources.filter((p) => p.page >= anchor.page - 2 && p.page <= +anchor.page + 5)
    const normal = rows.find(
      (r) => r.track === track && r.target && /本科/.test(r.scope) && !r.scope.includes('专升本'),
    )?.scope
    const separate = rows.some((r) => r.track === track && r.scope.includes('专升本')) && normal
    for (const p of chapter) {
      if (!matchesTopic(p.body, track) && !/(?:必修课程中|本办法从|开始实施)/.test(p.body)) continue
      if (p.page !== anchor.page && p.page < anchor.page && !p.body.includes(track)) continue
      const header = p.body
        .slice(0, 100)
        .match(/[\u4e00-\u9fa5“”]{2,30}(?:管理办法|实施办法|培养方案)/)?.[0]
      if (header?.includes(track)) related.add(p.page)
      const note = (kind, quote, scope = '') => {
        notes.push({ kind, track, page: p.page, quote, scope })
        related.add(p.page)
      }
      for (const s of p.body.split('。')) {
        if (!s || s.length > 360) continue
        if (
          /必修/.test(s) &&
          lower.test(s) &&
          !excluded.test(s) &&
          p.page >= anchor.page &&
          p.page <= +anchor.page + 2
        ) {
          for (const m of s.matchAll(
            /([\u4e00-\u9fa5]{2,9})类(?:课程)?(?:至少|须|需|应|不低于|不少于)(?:修满|获得|达到)?(\d+(?:\.\d+)?)(学分|分|小时|学时)(?:（其中([^）]+)）)?/g,
          )) {
            const mod = m[1].replace(/^.*(?:课程中|其中|必修|包括)/, '')
            if (!mod || m[3] !== anchor.unit) continue
            rows.push({
              ...make(p.page),
              module: mod,
              scope: separate || '',
              track,
              unit: m[3],
              target: m[2],
              quote: m[0],
              condition: m[4] ? '其中' + m[4] + '，计入本项' : '',
              printed: p.printed,
            })
            if (m[4]) note('分项内要求', m[0], separate || '')
          }
        }
        if (grade.test(s) && s.includes('累计') && s.includes(track) && !excluded.test(s))
          note('年级累计', s.replace(/^第[一二三四五六七八九十\d]+条/, ''), separate || '')
        if (/每学年/.test(s) && /警示/.test(s) && s.includes(track)) note('学年提醒', s, separate || '')
        if (/同一项目/.test(s) && /不累加|不重复/.test(s) && s.includes(track)) note('认定方式', s)
        const start = s.match(/从\d{4}(?:级|年)[^。；，]{0,28}?(?:执行|实施)/)
        if (start && p.page >= anchor.page && /本办法/.test(s)) note('适用年级', start[0])
        if (s.includes(track) && /毕业前一个学期/.test(s)) note('办理时间', s.slice(-94))
      }
    }
    if (separate && rows.some((r) => r.track === track && r.module && r.scope === normal)) {
      const transfer = rows.find((r) => r.track === track && r.scope.includes('专升本'))
      notes.push({
        kind: '需核对',
        track,
        scope: transfer.scope,
        page: transfer.page,
        quote: '通用必修分项合计可能超过专升本总要求，分项和年级进度暂不套用，请核对本专业方案。',
      })
    }
  }
  const result = unique(rows, (r) =>
    [r.scope, r.track, r.module, r.unit, r.target, r.cap, r.keyword].join('|'),
  )
  return {
    rows: result,
    skipped: [],
    notes: unique(notes, (n) => n.track + n.quote),
    related: [...related].sort((a, b) => a - b),
  }
}
