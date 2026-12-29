import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, school } from '../src/core/state.mjs'
import { draft, localExtract, review, activate, activateManual } from '../src/core/rules.mjs'
import { post, revoke, summarize } from '../src/core/ledger.mjs'
import { monthGrid, parse, sessionsFor, timelineParts } from '../src/core/calendar.mjs'
import { progressFor, extraCount, priority, visibleOn } from '../src/core/participation.mjs'
import { consolidate } from '../src/core/candidates.mjs'
import {
  timeAnchor,
  textItems,
  likelyNotice,
  reviewBubbles,
  readBubbles,
  fileMessagePrefix,
  fileBody,
} from '../src/core/recognition.mjs'
import { splitNotices } from '../src/core/notice.mjs'
import { scope } from '../src/progress.mjs'
import { rawBatch } from '../src/raw-sync.mjs'
import { catchUp } from '../src/catchup.mjs'
const rule = { account: '别名', group: '演示班级', selected: true }
const timeline =
  '【报名时间】2027年5月18日08:00—2027年5月22日21:00\n【活动时间】2027年5月23日14:00—15:30'
const contest =
  '【活动名称】春日笔记评选\n' +
  timeline +
  '\n【活动奖励】一等奖:智育分5分纪念杯一只\n二等奖:智育分4分雨伞一把\n三等奖:智育分3分台灯一盏\n参与者:智育分2分[图片]\n联系人：示例'
const themed =
  '2027.5.18活动三\n【活动通知】\n【活动名称】读书社第五次专题研读会\n【活动内容】活动一：到教室讨论\n活动二：提交研读成果\n【活动对象】活动一：南校区全体学生\n活动二：全体在校学生\n' +
  timeline +
  '\n【报名方式】进群报名【活动奖励】\n活动一：素拓分-智育分3分\n活动二：素拓分-智育分2分[图片]'
test('四档奖品保留，奖励说明、联系人和图片标签不会混入', () => {
  for (const text of [contest, contest.replace('参与者', '参与奖')]) {
    const parsed = parse(text)
    assert.equal(parsed.reward.split('\n').length, 4)
    assert.match(parsed.reward, /纪念杯一只[\s\S]*雨伞一把[\s\S]*台灯一盏[\s\S]*2分/)
    assert.doesNotMatch(parsed.reward, /联系人|图片|活动奖励/)
    assert.equal(parsed.start, '2027-05-23T14:00')
    assert.equal(parsed.register, '2027-05-22T21:00')
  }
})
test('同一主题下的子活动保留各自正式时间，活动目的不进入认定条件', () => {
  const e = parse(
    '活动名称：冬日主题实践活动\n' +
      '报名时间：2027年5月18日08:00—2027年5月30日20:00\n' +
      '活动时间：活动一：2027年5月23日09:00—11:00；活动二：2027年5月24日14:00—16:00；活动三：2027年5月25日18:00—20:00\n' +
      '活动奖励：活动一：素拓分-德育分3分；活动二：素拓分-智育分2分；活动三：素拓分-智育分1分\n' +
      '活动目的：通过这次活动，希望带给学生更深入的思考和成长。',
    { published: '2027-05-18' },
  )
  assert.deepEqual(
    e.sessions.map((x) => [x.label, x.start, x.end]),
    [
      ['活动一', '2027-05-23T09:00', '2027-05-23T11:00'],
      ['活动二', '2027-05-24T14:00', '2027-05-24T16:00'],
      ['活动三', '2027-05-25T18:00', '2027-05-25T20:00'],
    ],
  )
  assert.equal(e.condition, '')
  assert.match(e.reward, /活动一.*3分.*活动二.*2分.*活动三.*1分/s)
  const bars = monthGrid('2027-05', [Object.assign(e, { status: '日程' })], true)
    .flatMap((w) => w.items)
    .filter((x) => !x.e.registrationBar)
  assert.equal(bars.length, 2)
  assert.ok(bars.every((x) => x.e.sessionSegments.length === 3))
  assert.ok(bars.some((x) => x.e.start === '2027-05-23T09:00' && x.e.end === '2027-05-25T20:00'))
})
test('标记首个子活动完成后，后续子活动仍保留各自正式时间', () => {
  const e = parse(
    '活动名称：分段实践活动\n' +
      '报名时间：2027年5月18日08:00—2027年5月30日20:00\n' +
      '活动时间：活动一：2027年5月23日09:00—11:00；活动二：2027年5月24日14:00—16:00；活动三：2027年5月25日18:00—20:00',
    { published: '2027-05-18' },
  )
  Object.assign(e, { status: '日程', completed: true })
  const bars = monthGrid('2027-05', [e], true)
    .flatMap((w) => w.items)
    .filter((x) => !x.e.registrationBar)
  assert.equal(bars.length, 2)
  assert.ok(bars.every((x) => x.e.sessionSegments.length === 3))
  assert.ok(bars.some((x) => x.e.start === '2027-05-23T09:00' && x.e.end === '2027-05-25T20:00'))
})
test('已有活动缺少 sessions 字段时，从原文恢复每个子活动的正式时间', () => {
  const raw =
    '活动名称：红色主题活动\n' +
    '活动时间：\n' +
    '活动一：2026年12月26日13:00~2026年12月26日15:30\n' +
    '活动二：2026年12月26日13:00~2027年1月2日18:00\n' +
    '活动三：2026年12月26日13:00~2027年1月2日18:00\n' +
    '活动奖励：活动一素拓分-德育分3分；活动二素拓分-智育分3分；活动三素拓分-智育分3分'
  const parsed = parse(raw, { published: '2026-12-23' })
  const legacy = { ...parsed }
  delete legacy.sessions
  assert.deepEqual(
    sessionsFor(legacy).map((x) => [x.label, x.start, x.end]),
    [
      ['活动一', '2026-12-26T13:00', '2026-12-26T15:30'],
      ['活动二', '2026-12-26T13:00', '2027-01-02T18:00'],
      ['活动三', '2026-12-26T13:00', '2027-01-02T18:00'],
    ],
  )
  const partial = {
    ...parsed,
    sessions: parsed.sessions.filter((x) => x.label !== '活动一'),
  }
  assert.deepEqual(
    sessionsFor(partial).map((x) => x.label),
    ['活动一', '活动二', '活动三'],
  )
  const bars = monthGrid('2026-12', [{ ...legacy, status: '日程' }], true)
    .flatMap((w) => w.items)
    .filter((x) => !x.e.registrationBar && x.e.start.startsWith('2026-12-26'))
  assert.equal(bars.length, 2)
  assert.ok(bars.every((x) => x.e.sessionSegments.length === 3))
  assert.ok(bars.every((x) => x.e.start === '2026-12-26T13:00' && x.e.end === '2027-01-02T18:00'))
})
test('大活动只占一条总时间轴，空档显示灰色区段，小活动完成状态独立计算', () => {
  const e = parse(
    '活动名称：分段志愿活动\n' +
      '活动时间：活动一：2027年5月23日09:00—11:00；活动二：2027年5月26日14:00—16:00；活动三：2027年5月28日18:00—20:00\n' +
      '活动奖励：活动一素拓分-德育分1分；活动二素拓分-智育分1分；活动三素拓分-体美劳分1分',
    { published: '2027-05-18' },
  )
  Object.assign(e, { status: '日程', sessionCompleted: { 活动一: true } })
  const parts = timelineParts(e, '2027-05-23', '2027-05-28')
  assert.deepEqual(
    parts.map((x) => [x.kind, x.label, x.start, x.end, x.days, x.completed]),
    [
      ['session', '活动一', '2027-05-23', '2027-05-23', 1, true],
      ['gap', '', '2027-05-24', '2027-05-25', 2, undefined],
      ['session', '活动二', '2027-05-26', '2027-05-26', 1, false],
      ['gap', '', '2027-05-27', '2027-05-27', 1, undefined],
      ['session', '活动三', '2027-05-28', '2027-05-28', 1, false],
    ],
  )
  const progress = progressFor({ events: [e], entries: [] }).get(e.id)
  assert.equal(progress.completed, false)
  assert.equal(progress.completedCount, 1)
  assert.equal(progress.label, '已完成 1/3')
  assert.equal(
    monthGrid('2027-05', [e], false)
      .flatMap((w) => w.items)
      .filter((x) => !x.registrationBar).length,
    2,
  )
})
test('跨月大活动按小活动正式日期着色', () => {
  const e = parse(
    '活动名称：红色主题活动\n' +
      '活动时间：活动一：2026年12月26日13:00~2026年12月26日15:30\n' +
      '活动二：2026年12月26日13:00~2027年1月2日18:00\n' +
      '活动三：2026年12月26日13:00~2027年1月2日18:00\n' +
      '活动奖励：活动一素拓分-德育分3分；活动二素拓分-智育分3分；活动三素拓分-智育分3分',
    { published: '2026-12-23' },
  )
  Object.assign(e, { status: '日程', sessionCompleted: { 活动一: true } })
  const parts = timelineParts(e, '2026-12-26', '2027-01-02')
  assert.deepEqual(
    parts.map((x) => [x.kind, x.label, x.start, x.end, x.days, x.completed]),
    [
      ['session', '活动一', '2026-12-26', '2026-12-26', 1, true],
      ['gap', '', '2026-12-27', '2027-01-01', 6, undefined],
      ['session', '活动二、活动三', '2027-01-02', '2027-01-02', 1, false],
    ],
  )
  const rendered = monthGrid('2026-12', [e], false)
    .flatMap((w) => w.items)
    .find((x) => !x.registrationBar && x.e.sessionSegments?.length === 3)
  assert.deepEqual(
    timelineParts(rendered.e, '2026-12-26', '2027-01-02').map((x) => [x.kind, x.label, x.completed]),
    [
      ['session', '活动一', true],
      ['gap', '', undefined],
      ['session', '活动二、活动三', false],
    ],
  )
  e.sessionCompleted['活动二'] = true
  assert.equal(timelineParts(e, '2026-12-26', '2027-01-02').at(-1).completed, false)
  e.sessionCompleted['活动三'] = true
  assert.equal(timelineParts(e, '2026-12-26', '2027-01-02').at(-1).completed, true)
})
test('子项目在内容、对象、奖励内重复编号仍保留一个主题', () => {
  const { candidates } = reviewBubbles([{ text: themed }], rule)
  assert.equal(candidates.length, 1)
  const e = parse(candidates[0].text)
  assert.equal(e.title, '读书社第五次专题研读会')
  assert.match(e.reward, /活动一.*3分\n活动二.*2分/)
  assert.match(e.eligibility, /全体在校学生/)
  assert.match(e.content, /研读成果/)
  assert.equal(
    splitNotices(
      '活动一：社区合唱会\n活动时间：5月23日09:00\n活动奖励：美育分1分\n活动二：公开讲座\n活动时间：5月23日19:00\n活动奖励：智育分2分',
    ).length,
    2,
  )
  assert.equal(splitNotices(themed + '\n2027.5.18活动四\n' + contest).length, 2)
})
test('去除动员和孤立奖励，同时保留有具体信息的正式通知', () => {
  for (const text of [
    '请各班支书认真落实本次赛事动员工作，鼓励大家积极参加本次大赛',
    '活动二：素拓分-智育分2分',
    '附件一：创意大赛.pdf',
    '有谁知道报名活动什么时候开始吗？',
  ])
    assert.equal(likelyNotice(text), false)
  assert.equal(likelyNotice('关于组织参加校园创意大赛的通知，报名截止5月8日，参加可获学分'), true)
  assert.equal(parse(contest + '\n如有抄袭取消参赛资格').change, undefined)
  assert.equal(parse('5月20日校园读书会活动取消').change, '取消')
})
test('文件形式的活动通知进入待核对，并保留原文件名', () => {
  const raw =
    fileMessagePrefix +
    '关于举办广西科技大学“心手相牵行志愿，暖心服务在科大”国际志愿者活动日主题活动通知 (1129).pdf\n1.2 MB'
  const bubbles = textItems(['2027/5/21 12:00', raw], Date.parse('2027-05-22T10:00:00+08:00'))
  assert.equal(bubbles.length, 1)
  assert.equal(bubbles[0].file, true)
  assert.equal(bubbles[0].fileName.endsWith('.pdf'), true)
  assert.doesNotMatch(fileBody(raw), /\.pdf$/i)
  const result = reviewBubbles(bubbles, rule)
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].file, true)
  assert.match(result.candidates[0].text, /国际志愿者活动日主题活动通知/)
})
test('转发片段与完整公告聚合，不跨日期、不同分值或不同主题误合并', () => {
  const one = { text: contest, links: ['https://example.org/a'] }
  const parts = [
    one,
    { ...one, text: contest.slice(0, 58), truncated: true },
    { ...one, links: ['https://example.org/b'] },
  ]
  const result = consolidate(parts)
  assert.equal(result.length, 1)
  assert.equal(result[0].links.length, 2)
  assert.equal(result[0].text, contest)
  for (const t of [
    themed,
    contest.replace('23日', '24日'),
    contest.replace('5分', '6分'),
    contest.replace('笔记', '诗词'),
  ]) {
    assert.equal(consolidate([one, { text: t }]).length, 2)
  }
})
test('日历按活动去重，单日折叠已报名与已得分，撤销后恢复手工状态', () => {
  const s = school(initial())
  const a = parse(contest),
    b = parse(themed)
  Object.assign(a, { status: '日程', registered: true })
  Object.assign(b, { status: '日程', regStart: b.start, register: b.end })
  s.events.push(a, b)
  let states = progressFor(s)
  const week = monthGrid('2027-05', [b], true).find((w) => w.dates.includes('2027-05-23'))
  assert.equal(extraCount(s.events, week, week.dates.indexOf('2027-05-23'), 3, true), 1)
  assert.equal([...s.events].sort(priority(states))[0].id, b.id)
  const row = post(s, { track: '素拓分', unit: '分', value: '1.5', eventId: a.id, date: '2027-05-23' })
  assert.equal(progressFor(s).get(a.id).label, '已得分')
  const scoredBars = monthGrid('2027-05', [a], true, progressFor(s)).flatMap((w) => w.items)
  assert.equal(scoredBars.filter((x) => x.registrationBar).length, 0)
  assert.equal(scoredBars.filter((x) => !x.registrationBar).length, 1)
  revoke(s, row.id)
  assert.equal(progressFor(s).get(a.id).label, '已报名')
  a.completed = true
  assert.equal(progressFor(s).get(a.id).label, '已完成')
  assert.equal(monthGrid('2027-05', [a], true).flatMap((w) => w.items).length, 1)
  a.completed = false
  const registeredBars = monthGrid('2027-05', [{ ...a, registered: true }], true).flatMap((w) => w.items)
  assert.equal(registeredBars.filter((x) => !x.registrationBar).length, 1)
  assert.equal(registeredBars.filter((x) => x.registrationBar).length, 1)
  const focused = monthGrid('2027-05', [{ ...a, registered: true }], true, progressFor(s), a.id)
  assert.equal(focused.flatMap((w) => w.items).filter((x) => x.e.registrationBar).length, 1)
  assert.equal(visibleOn({ ...b, registered: true }, '2027-05-23', true), true)
})
test('同一时段先占用三条正式活动，已报名正式时间保持可见', () => {
  const s = school(initial())
  const events = Array.from({ length: 4 }, (_, i) => {
    const e = parse(
      `活动名称：同场活动${i + 1}\n报名时间：2027年5月20日08:00—2027年5月23日12:00\n活动时间：2027年5月23日14:00—15:30\n活动奖励：素拓分-智育分${i + 1}分`,
      { published: '2027-05-20' },
    )
    Object.assign(e, { status: '日程', registered: i === 3 })
    return e
  })
  s.events.push(...events)
  const progress = progressFor(s)
  const items = monthGrid('2027-05', events, true, progress)
    .flatMap((w) => w.items)
    .filter((x) => !x.registrationBar && x.e.start?.startsWith('2027-05-23'))
  assert.deepEqual(
    items.filter((x) => x.lane < 3).map((x) => x.e.id),
    events.slice(0, 3).map((x) => x.id),
  )
  assert.equal(items.find((x) => x.e.id === events[3].id)?.lane, 3)
})
test('毕业要求可以只填写素拓分总目标，类型分类默认关闭', () => {
  const s = school(initial())
  const v = activateManual(s, { edition: '示例培养方案', scope: '本科生', total: '8' })
  assert.equal(v.manual, true)
  assert.deepEqual(
    v.rows.map((r) => [r.track, r.module, r.target]),
    [['素拓分', '', '8']],
  )
  const w = activateManual(s, {
    edition: '分类示例',
    scope: '本科生',
    total: '8',
    categories: [
      { module: '德育分', target: '2' },
      { module: '智育分', target: '3' },
    ],
  })
  assert.deepEqual(
    w.rows.map((r) => r.module),
    ['', '德育分', '智育分'],
  )
  assert.throws(() => activateManual(s, { total: '3', categories: [{ module: '德育分', target: '4' }] }))
})
test('长手册仅保留毕业总要求与必修分项，不把学年警示、评优门槛或嵌套分重复记入', () => {
  const pages = Array.from({ length: 400 }, (_, j) => ({
    page: j + 1,
    text: '考试及格得60分。累计不及格学分达20学分留级。优秀奖学金综合测评至少90分。',
  }))
  pages.push(
    {
      page: 401,
      text: '第二课堂制度管理办法。本科学生在校学习期间应至少获得8个第二课\n堂学分、专升本学生应至少获得3个第二课堂学分方可毕业。',
    },
    {
      page: 402,
      text: '第二课堂必修课程中思想成长类课程至少修满1学分，实践实习类课程至少修满2.5学分（其中劳动教育实践不少于1学分），创新创业类课程至少修满2学分。',
    },
    {
      page: 403,
      text: '三年级学生需累计完成至少4个第二课堂课程学分。每学年第二课堂学分少于2分的学生予以学分警示。',
    },
  )
  const d = localExtract(draft('练习册', '', pages))
  assert.equal(d.rows.length, 5)
  assert.equal(d.skipped.length, 0)
  assert.equal(review(d, '专升本学生').accepted.length, 1)
  d.scope = '本科学生'
  const s = school(initial())
  activate(s, d)
  const result = summarize(s, '第二课堂', '学分')
  assert.equal(result.whole.target, '8')
  assert.deepEqual(
    result.details.map((x) => x.target),
    ['1', '2.5', '2'],
  )
  assert.ok(d.notes.some((n) => n.kind === '年级累计'))
  assert.ok(d.notes.some((n) => n.kind === '分项内要求'))
})
test('同一条中多类毕业要求分别选用，单位与 PDF 页码可回查', () => {
  const d = localExtract(
    draft('汇编', '', [
      {
        page: 61,
        text: '创新创业实践学分要求\n普通本科生和专科生毕业资格审查时，创新创业实践学分不低于 5 分；专升本学生毕业资格审查时，创新创业实践学分不低于 2 分。-52-',
      },
    ]),
  )
  for (const [scope, n] of [
    ['普通本科生和专科生', '5'],
    ['专升本学生', '2'],
  ]) {
    const { accepted, rejected } = review(d, scope)
    assert.equal(accepted.length, 1)
    assert.equal(accepted[0].target, n)
    assert.equal(accepted[0].printed, '52')
    assert.equal(rejected.length, 0)
  }
  assert.equal(
    localExtract(
      draft('一般学则', '', [{ page: 1, text: '修完培养方案规定学分即可毕业，课程不及格15学分警示。' }]),
    ).rows.length,
    0,
  )
})
test('同名同账号的 QQ 和微信进度隔离，拒绝混平台文件，七天过滤和增量生效', () => {
  const qq = { ...rule, provider: 'qq' }
  assert.notEqual(scope(initial(), qq), scope(initial(), rule))
  const now = Date.now(),
    stamp = Math.floor(now / 1000)
  const head = {
    _type: 'header',
    chatlab: { version: '0.0.2' },
    meta: { type: 'group', platform: 'QQ', name: rule.group, groupId: '1' },
  }
  const line = (text, t) => ({ _type: 'message', timestamp: t, sender: '1', type: 0, content: text })
  const file = Buffer.from(
    [head, line(contest, stamp - 86400 * 8), line('课表发错了', stamp - 33), line(themed, stamp - 4)]
      .map((x) => JSON.stringify(x))
      .join('\n') + '\n',
  )
  assert.throws(() => rawBatch(file, '.jsonl', rule, null, now), /source/)
  const batch = rawBatch(file, '.jsonl', qq, null, now)
  assert.equal(batch.candidates.length, 1)
  const next = Buffer.concat([file, Buffer.from(JSON.stringify(line(contest, stamp - 1)) + '\n')])
  assert.equal(rawBatch(next, '.jsonl', qq, batch.file, now).candidates.length, 1)
})
test('展开仅在本次允许且已定位时触发，正文只替换对应气泡', async () => {
  const p = Buffer.alloc(360 * 190 * 4)
  for (let y = 57; y < 96; y++)
    for (let x = 55; x < 174; x++) p.set([240, 238, 238, 255], (y * 360 + x) * 4)
  const f = {
    ok: true,
    route: 'window',
    focusSame: true,
    lines: [{ x: 68, right: 155, y: 64, bottom: 82, text: '2027.5...更多' }],
    w: 360,
    h: 190,
    dpi: 96,
    digest: 'a',
    folded: [72],
    pixels: p.toString('base64'),
  }
  for (const enabled of [false, true]) {
    let calls = 0,
      expanded = false
    const { report } = await catchUp({
      rule,
      lease: 'lease',
      signal: new AbortController().signal,
      allowPaging: true,
      allowExpand: enabled,
      progress() {},
      maxPages: 1,
      call: async (r) => {
        if (r.move === 'expand') {
          calls++
          return { ok: true, expanded: true, text: contest }
        }
        return r.move === 'latest' ? { ...f, atBottom: true } : f
      },
      process: async (frame) => {
        const b = readBubbles(frame, Buffer.from(frame.pixels, 'base64'))
        expanded = b[0]?.text === contest
        return { ok: true, total: b.length, filtered: 0, qr: 0, candidates: [] }
      },
    })
    assert.equal(calls, +enabled)
    assert.equal(expanded, enabled)
    assert.equal(report.expanded, +enabled)
  }
})
test('QQ 原文支持带群名和发送人后置的单群 TXT，遇到另一消息对象拒绝整个文件', () => {
  const now = Date.parse('2027-05-22T10:00:00+08:00')
  const file =
    '消息记录\n消息分组:我的QQ群\n消息对象:演示班级\n========\n2027-05-21 9:22:41 甲同学(10001)\n' +
    contest
  const qq = { ...rule, provider: 'qq' }
  const rows = rawBatch(Buffer.from(file), '.txt', qq, null, now)
  assert.equal(rows.candidates.length, 1)
  assert.doesNotMatch(JSON.stringify(rows), /甲同学|10001/)
  assert.throws(
    () => rawBatch(Buffer.from(file + '\n消息对象:另一个群'), '.txt', qq, null, now),
    /其他群/,
  )
})
test('QQ 日期支持斜线，七天外连续多条文字和图片不会作为新消息', () => {
  const now = Date.parse('2027-05-22T10:00:00+08:00')
  assert.equal(timeAnchor('2027/5/15 10:00', now), '2027-05-15T10:00')
  assert.equal(timeAnchor('2027/05/15 09:59', now), 'old')
  assert.equal(timeAnchor('09:59', now), '')
  const bubbles = textItems(
    ['2027/5/12 11:00', '普通聊天', contest, '[图片]', themed, '2027/5/21 12:00', contest],
    now,
    undefined,
    true,
  )
  assert.deepEqual(
    bubbles.map((x) => x.published),
    ['old', 'old', 'old', '2027-05-21T12:00'],
  )
  const rows = reviewBubbles(bubbles, { ...rule, provider: 'qq' }).candidates
  assert.equal(rows.length, 1)
  assert.equal(rows[0].direct, true)
})
test('QQ 原文增量只请求已授权群的相邻图片，头部未变则不再翻页', async () => {
  const now = Date.parse('2027-05-22T10:00:00+08:00')
  const messages = [
    '2027/05/11 11:11',
    contest,
    '[图片]',
    '2027/05/21 12:00',
    contest + '\n扫码报名',
    '[图片]',
    '闲聊',
    '[图片]',
  ]
  const f = { ok: true, method: 'text', route: 'access', focusSame: true, messages, digest: 'qq-sample' }
  const pictures = []
  const input = {
    rule: { ...rule, provider: 'qq' },
    lease: 'test',
    signal: new AbortController().signal,
    now,
    allowPaging: true,
    progress() {},
    call: async (r) => {
      assert.equal(r.provider, 'qq')
      assert.equal(r.name, rule.group)
      if (r.move === 'picture') pictures.push(r.pictureIndex)
      assert.ok(['picture', 'latest', 'peek'].includes(r.move))
      return { ...f, atBottom: true }
    },
    process: async (frame) => {
      const bubbles = textItems(frame.messages, now, frame.since, true)
      return { ok: true, qr: 0, total: bubbles.length, ...reviewBubbles(bubbles, rule) }
    },
  }
  const first = await catchUp(input)
  assert.equal(first.report.reason, 'boundary')
  assert.equal(first.candidates.length, 1)
  assert.deepEqual(pictures, [5])
  const next = await catchUp({ ...input, checkpoint: { head: first.head, mark: first.mark } })
  assert.equal(next.report.reason, 'current')
  assert.equal(next.candidates.length, 0)
  assert.deepEqual(pictures, [5])
  let returns = 0
  const partial = await catchUp({
    ...input,
    call: async (r) =>
      r.move === 'latest' && ++returns === 2 ? { ok: false, code: 'foreground' } : input.call(r),
  })
  assert.equal(partial.report.returned, false)
  assert.equal(partial.report.interrupted, true)
  assert.equal(partial.candidates.length, 1)
})
