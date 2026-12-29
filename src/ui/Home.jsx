import { useState, useEffect } from 'react'
import {
  useApp,
  I,
  Button,
  Field,
  Empty,
  FileButton,
  Pair,
  Copy,
  Dot,
  Popup,
  Thumbnail,
  formData,
} from './shared'
import { progressFor, priority, visibleOn, extraCount } from '../core/participation.mjs'
import { InboxItem } from './Reader'
import { Join, RepairButton, Summary } from './Schedule'
import { cleanText } from '../core/notice.mjs'
import { rewardLabel } from '../core/repair.mjs'
import { ready, registration, dateRange, sessionsFor, timelineParts } from '../core/calendar.mjs'
import { categories, uid, now } from '../core/state.mjs'
import {
  allowed,
  active,
  addEvent,
  interval,
  sortByTime,
  monthGrid,
  day,
  pretty,
  pad,
  today,
  parse,
  clock,
  split,
  saveEdit,
  combine,
} from '../core/calendar.mjs'
import { extract } from '../files.mjs'
import { filter as filterSource } from '../core/sources.mjs'
import { draftFromText } from '../core/recognition.mjs'
import { typeOf, signature } from '../core/tasks.mjs'
export const badge = (e) => (
  <span className={'tag c' + e.category}>
    <I n={['CalendarDays', 'Heart', 'PenTool'][e.category]} />
    {categories[e.category] || '其他活动'}
  </span>
)
const timeLabel = (e) =>
  e.start
    ? dateRange(e.start, e.end).endsWith('全天')
      ? '全天'
      : [clock(e.start), clock(e.end)].filter(Boolean).join('–')
    : clock(e.deadline) + ' 截稿'
const sessionSummary = (e, fallback = timeLabel(e)) => {
  const sessions = sessionsFor(e)
  return sessions.length > 1 ? (
    <span className="sessionSummary">
      {sessions.map((x) => (
        <span key={x.label + x.start}>
          {x.label}　{dateRange(x.start, x.end)}
        </span>
      ))}
    </span>
  ) : (
    fallback
  )
}
const compactTitle = (e) => e.title.split(/——|—{1,2}(?=[\u4e00-\u9fff]{3,})/).at(-1) || e.title
const keyTime = (e) => e.start || e.deadline || e.published || today()
const progressClass = (p) =>
  p?.rank >= 4 ? ' earned' : p?.rank >= 3 ? ' completed' : p?.rank === 1 ? ' registered' : ''
const timelineClass = (p, registrationBar, segment = 0) =>
  registrationBar
    ? p?.rank === 1
      ? ' registered'
      : p?.completed || p?.hasEarned
        ? ' completed'
        : ''
    : p?.completed && segment === 0
      ? p.rank >= 4
        ? ' completed earned'
        : ' completed'
      : ''
const overviewLabel = (label) =>
  label === '已得分' ? '已加分' : label === '已记时长' ? '已记时长' : label
const timelineBackground = (e, dates, left, right, state) => {
  if (!e.sessionSegments?.length || e.sessionSegments.length <= 1) return ''
  const parts = timelineParts(e, dates[left], dates[right])
  const total = parts.reduce((sum, part) => sum + part.days, 0)
  if (!total) return ''
  const segmentCompleted = (part) => {
    if (part.kind === 'gap') return true
    const labels = part.label?.split('、').filter(Boolean) || []
    if (labels.length && state?.sessionCompleted)
      return labels.every((label) => state.sessionCompleted[label] === true)
    return !!part.completed
  }
  let offset = 0
  const stops = []
  for (const part of parts) {
    const start = ((offset / total) * 100).toFixed(4)
    offset += part.days
    const end = ((offset / total) * 100).toFixed(4)
    const color = segmentCompleted(part) ? '#dfe5ec' : 'color-mix(in srgb, var(--clr) 21%, white)'
    stops.push(`${color} ${start}%`, `${color} ${end}%`)
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`
}
export function EventList({ events, empty = '暂无活动' }) {
  const { open, s, hoverEvent, setHoverEvent, setHoverHide } = useApp()
  const progress = progressFor(s)
  return events.length ? (
    <div className="activityList">
      <Button
        kind="flat hoverHideButton"
        icon="EyeOff"
        title="悬停时隐藏窗口，日历时间轴不变"
        aria-label="悬停隐藏窗口"
        onMouseEnter={() => setHoverHide(true)}
        onMouseLeave={() => setHoverHide(false)}
      >
        悬停隐藏窗口
      </Button>
      {events.map((e) => (
        <button
          className={
            'listrow activityRow' +
            (progress.get(e.id)?.rank ? ' handled' : '') +
            (hoverEvent && hoverEvent !== e.id ? ' is-faded' : '') +
            (hoverEvent === e.id ? ' is-hovered' : '')
          }
          key={e.id}
          onClick={() => open('detail', { id: e.id })}
          onMouseEnter={() => setHoverEvent(e.id)}
          onMouseLeave={() => setHoverEvent(null)}
        >
          <Dot i={e.category} />
          <span className="grow">
            <b>{e.title}</b>
            <small>
              {sessionSummary(e, dateRange(e.start, e.end) || pretty(e.deadline) + ' 截稿')}　
              {active(e) ? '' : e.issue || e.status}
              {e.register && <span> · 报名 {dateRange(e.regStart, e.register)}</span>}
            </small>
            {progress.get(e.id)?.earned && (
              <small className="earnedAmount">{progress.get(e.id).earned}</small>
            )}
          </span>
          {active(e) && <span className="progressBadge">{progress.get(e.id)?.label}</span>}
          <I n="ChevronRight" />
        </button>
      ))}
    </div>
  ) : (
    <Empty>{empty}</Empty>
  )
}
export function Calendar() {
  const {
    db,
    commit,
    s,
    selected,
    select,
    month,
    setMonth,
    open,
    go,
    readers,
    hoverEvent,
    setHoverEvent,
  } = useApp()
  const syncing = Object.values(readers).find((r) => r?.busy && r.history)
  const [y, m] = month.split('-').map(Number)
  const show = db.prefs.registrations !== false
  const progress = progressFor(s)
  const allActivities = s.events.filter((e) => active(e)).sort(sortByTime)
  const timelineEvents = allActivities
    .slice()
    .sort(priority(progress))
    .filter((e) => !hoverEvent || e.id === hoverEvent)
  const weeks = monthGrid(month, timelineEvents, show, progress, hoverEvent)
  const move = (n) => {
    const dt = new Date(Date.UTC(y, m - 1 + n, 1))
    setMonth(dt.toISOString().slice(0, 7))
  }
  const mark = (d) => {
    select(d)
    setMonth(d.slice(0, 7))
  }
  return (
    <div className="home">
      <main className="glass cal">
        <header className="month">
          <h1>
            {y}年{m}月
          </h1>
          <div className="arrows">
            <button aria-label="上月" onClick={() => move(-1)}>
              <I n="ChevronLeft" />
            </button>
            <button aria-label="下月" onClick={() => move(1)}>
              <I n="ChevronRight" />
            </button>
          </div>
          <Button onClick={() => mark(today())}>今天</Button>
          <span className="grow" />
          <Button
            icon="RefreshCw"
            kind="syncAction"
            aria-label="同步微信 / QQ"
            title="同步微信 / QQ"
            onClick={() => open('sync')}
          >
            <span>{syncing ? '同步中' : '同步微信 / QQ'}</span>
          </Button>
          <Button icon="Search" aria-label="搜索" onClick={() => open('search')} />
          <Button icon="Plus" onClick={() => open('add')}>
            补录
          </Button>
        </header>
        <div className="gridwrap">
          <div className="calendar" key={month}>
            <div className="weekdays">
              {Array.from('一二三四五六日').map((x) => (
                <b key={x}>周{x}</b>
              ))}
            </div>
            {weeks.map((week) => {
              const { dates, items } = week
              const tall = items.some((x) => x.lane > 0)
              const lanes = items.some((x) => x.lane >= 2) ? 3 : 2
              const extras = dates.map((_, i) =>
                extraCount(hoverEvent ? timelineEvents : allActivities, week, i, lanes, show),
              )
              return (
                <div
                  className={'week ' + (tall ? 'tall' : '') + (lanes === 3 ? ' third' : '')}
                  key={dates[0]}
                >
                  {dates.map((d, i) => (
                    <div
                      key={d}
                      className={'date ' + (d.startsWith(month) ? '' : 'dim')}
                      style={{ gridColumn: i + 1 }}
                      onClick={() => select(d)}
                    >
                      <button
                        aria-label={d}
                        onClick={() => {
                          select(d)
                          open('day', { d })
                        }}
                        aria-current={d === today() ? 'date' : undefined}
                        aria-pressed={d === selected}
                        className={d === today() ? 'today' : d === selected ? 'selected' : ''}
                      >
                        {+d.slice(-2)}
                      </button>
                      {extras[i] > 0 && (
                        <button className="extra" onClick={() => open('day', { d })}>
                          另有 {extras[i]} 项
                        </button>
                      )}
                    </div>
                  ))}
                  {items
                    .filter((x) => x.lane < lanes)
                    .map(({ left, right, lane, e, registrationBar }) => (
                      <button
                        title={
                          (registrationBar ? '报名 · ' : '') +
                          e.title +
                          ' · ' +
                          (e.sessionSegments?.length > 1
                            ? e.sessionSegments
                                .map((x) => x.label + ' ' + dateRange(x.start, x.end))
                                .join('，')
                            : dateRange(e.start, e.end))
                        }
                        key={e.id + (registrationBar ? '-reg' : '-event')}
                        data-kind={registrationBar ? 'registration' : 'activity'}
                        className={
                          'event c' +
                          e.category +
                          (registrationBar
                            ? ' regBar'
                            : e.start && interval(e)[0] === interval(e)[1]
                              ? ' single'
                              : ' span') +
                          timelineClass(progress.get(e.id), registrationBar, e.segment)
                        }
                        style={{
                          gridColumn: left + 1 + ' / ' + (right + 2),
                          gridRow: lane + 2,
                          ...(registrationBar
                            ? {}
                            : (() => {
                                const background = timelineBackground(
                                  e,
                                  dates,
                                  left,
                                  right,
                                  progress.get(e.id),
                                )
                                return background ? { background } : {}
                              })()),
                        }}
                        onClick={() => open('detail', { id: e.id })}
                      >
                        <b>
                          {registrationBar && <em>报名</em>}
                          {compactTitle(e)}
                          {registrationBar && right - left >= 2 && (
                            <small className="rangeHint">
                              {+registration(e)[0].slice(-2)}日–{+registration(e)[1].slice(-2)}日
                            </small>
                          )}
                        </b>
                        {!registrationBar && e.start && e.sessionSegments?.length <= 1 && (
                          <span>{timeLabel(e)}</span>
                        )}
                        {!registrationBar && hoverEvent === e.id && e.regStart && e.register && (
                          <small className="hoverRegistration">
                            报名 {dateRange(e.regStart, e.register)}
                          </small>
                        )}
                      </button>
                    ))}
                </div>
              )
            })}
          </div>
        </div>
        <footer className="legend">
          {categories.map((c, i) => (
            <span key={c}>
              <Dot i={i} />
              {c}
            </span>
          ))}
          <label className="check regToggle">
            <input
              type="checkbox"
              checked={show}
              onChange={(evt) =>
                commit((_, d) => {
                  d.prefs.registrations = evt.target.checked
                })
              }
            />
            显示报名期
          </label>
        </footer>
      </main>
      <aside>
        <section className="glass">
          <button className="asideHead" onClick={() => open('recent')}>
            <h2>活动总览</h2>
            <I n="ChevronRight" />
          </button>
          <RepairButton />
          {allActivities.map((e) => (
            <button
              className={'recent' + (hoverEvent && hoverEvent !== e.id ? ' is-faded' : '')}
              key={e.id}
              onClick={() => open('detail', { id: e.id })}
              onMouseEnter={() => setHoverEvent(e.id)}
              onMouseLeave={() => setHoverEvent(null)}
            >
              <span className="dateTile">
                {+keyTime(e).slice(5, 7)}月<strong>{+keyTime(e).slice(8, 10)}</strong>
              </span>
              <span>
                <b>{e.title}</b>
                <small className={'overviewStatus' + progressClass(progress.get(e.id))}>
                  {overviewLabel(progress.get(e.id)?.label || '待参与')}
                </small>
                <small>{sessionSummary(e, timeLabel(e) || categories[e.category])}</small>
              </span>
            </button>
          ))}
          {!allActivities.length && (
            <Empty>
              还没有活动
              <br />
              <Button kind="flat" onClick={() => open('add')}>
                粘贴通知或拖入文件
              </Button>
            </Empty>
          )}
        </section>
        <section className="glass">
          <button className="asideHead" onClick={() => go('素材')}>
            <h2>
              <I n="Sparkles" color="var(--main)" fill="var(--main)" />
              AI 素材
            </h2>
            <I n="ChevronRight" />
          </button>
          {s.tasks
            .filter((t) => ['生成中', '等待付费授权', '中断待核对'].includes(t.state))
            .map((t) => (
              <button className="asset" key={t.id} onClick={() => go('AI 任务')}>
                <Thumbnail />
                <span>
                  <b>{t.title}</b>
                  <small>{t.state}</small>
                  {t.state === '生成中' && <progress />}
                </span>
              </button>
            ))}
          {s.files
            .filter((f, i, a) => a.findIndex((x) => x.eventId === f.eventId) === i)
            .slice(0, 3)
            .map((f) => {
              const e = s.events.find((x) => x.id === f.eventId)
              return (
                <div className="asset" key={f.id}>
                  <Thumbnail item={f.items[0]} />
                  <div>
                    <b>{e?.title}</b>
                    <small>
                      <Dot i={f.failed ? 2 : 1} />
                      {f.label}
                    </small>
                    <div className="actions">
                      <Button kind="flat" onClick={() => open('assets', { id: f.eventId })}>
                        预览
                      </Button>
                      <Button kind="flat" onClick={() => open('submit', { id: f.eventId })}>
                        提交说明
                      </Button>
                    </div>
                  </div>
                </div>
              )
            })}
          {!s.files.length && !s.tasks.some((t) => t.state === '生成中') && (
            <Empty>
              还没有作品
              <br />
              完成制作或导入后在这里查看
            </Empty>
          )}
        </section>
      </aside>
    </div>
  )
}
export function Search({ kind, d }) {
  const { s, open, db } = useApp(),
    [term, set] = useState('')
  const progress = progressFor(s)
  const events = s.events
    .filter((e) =>
      kind === 'day'
        ? visibleOn(e, d, db.prefs.registrations !== false)
        : kind === 'recent'
          ? active(e)
          : JSON.stringify([e.title, e.organizer, e.sources, e.location])
              .toLowerCase()
              .includes(term.toLowerCase()),
    )
    .sort(kind === 'recent' ? sortByTime : priority(progress))
  return (
    <Popup title={kind === 'day' ? d : kind === 'recent' ? '活动总览' : '搜索活动及来源'}>
      {kind === 'search' && (
        <input
          autoFocus
          placeholder="输入活动名、群名或原文"
          value={term}
          onChange={(e) => set(e.target.value)}
        />
      )}
      {kind === 'day' && events.length > 0 && (
        <div className="dayStats">
          {['待参与', '已报名', '已提交', '已通过', '已完成', '已得分', '已记时长'].map((label) => {
            const count = events.filter((e) => progress.get(e.id)?.label === label).length
            return count > 0 ? (
              <small key={label}>
                {label} {count}
              </small>
            ) : null
          })}
        </div>
      )}
      <EventList events={events} />
      {d && (
        <Button icon="Plus" onClick={() => open('edit', { d })}>
          手动新建
        </Button>
      )}
    </Popup>
  )
}
const conditionLabel = (e) => {
  const value = e.condition || ''
  if (
    !value ||
    value === e.reward ||
    /希望|目的|意义|影响|旨在|引导|提升|增强|培养|营造|通过这次活动/.test(value)
  )
    return ''
  return e.category === 1 && value.includes('签到') ? value.split(/可记|可获/)[0] : value
}
export function Pending() {
  const { s, open, readers, db } = useApp()
  return (
    <main className="page glass">
      <header>
        <h1>待确认</h1>
        <Button icon="Plus" onClick={() => open('add')}>
          补录
        </Button>
      </header>
      <RepairButton />
      {Object.entries(readers)
        .filter(([, r]) => r.candidates.length > 0)
        .map(([i, r]) => (
          <section className="panel" key={i}>
            <h2>
              {db.groups[i]?.provider === 'qq' ? 'QQ 群' : '微信'}候选 · {r.candidates.length}
            </h2>
            <p>
              {r.saved
                ? '仅在本机加密暂存，点击通知可核对时间和报名入口。'
                : '点击通知可核对时间和报名入口，停止读取时清空。'}
            </p>
            {r.candidates.map((c) => (
              <InboxItem key={c.id} c={c} i={+i} />
            ))}
          </section>
        ))}
      <section className="panel">
        {s.events
          .filter((e) => e.status === '待确认')
          .map((e) => (
            <div className="listrow" key={e.id}>
              <button className="grow pendingTitle" onClick={() => open('detail', { id: e.id })}>
                <b>{e.title}</b>
                <small>
                  {ready(e)
                    ? dateRange(e.start, e.end) || pretty(e.deadline) + ' 截稿'
                    : e.issue || '日期待补'}{' '}
                  {rewardLabel(e)}
                </small>
              </button>
              <Join e={e} />
            </div>
          ))}
        {!s.events.some((e) => e.status === '待确认') && <Empty>目前没有需要核对的活动</Empty>}
      </section>
      {s.inbox.length > 0 && (
        <section className="panel">
          <h2>原始附件</h2>
          {s.inbox.map((f) => (
            <div className="listrow" key={f.id}>
              <span className="grow">
                {f.name}
                <small>{f.issues.join(' · ') || '已存原件'}</small>
              </span>
              <Button onClick={() => open('preview', { item: f })}>查看</Button>
              <Button onClick={() => open('add', { original: f })}>补文字</Button>
            </div>
          ))}
        </section>
      )}
      <details>
        <summary>已忽略与已取消</summary>
        <EventList events={s.events.filter((x) => ['已忽略', '已取消'].includes(x.status))} />
      </details>
    </main>
  )
}
export function Add({ files = [], original }) {
  const { db, commit, open, back, go, setMonth, tip, run } = useApp()
  const [ruleId, choose] = useState(''),
    [sender, author] = useState('')
  const rule = ruleId === '' ? null : db.groups[+ruleId]
  const [docs, setDocs] = useState(original ? [original] : []),
    [busy, setBusy] = useState(false),
    [content, setContent] = useState(''),
    [qr, setQR] = useState(''),
    [published, setDate] = useState(''),
    [group, setGroup] = useState('')
  const consume = async (list) => {
    setBusy(true)
    try {
      for (const f of list) {
        const doc = await extract(f)
        setDocs((old) => (old.some((x) => x.hash === doc.hash) ? old : [...old, doc]))
      }
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (files.length) run(() => consume(files))
  }, [])
  function save() {
    const report = [],
      inserted = []
    commit((s) => {
      const meta = {
        group: rule?.group || group.trim() || '本地补录',
        published,
        ...(rule ? { account: rule.account, provider: rule.provider || 'wechat' } : {}),
      }
      const accept = (raw, m) => {
        if (rule) {
          const reason = filterSource(rule, {
            group: m.group,
            account: rule.account,
            member: sender.trim(),
            text: raw,
          })
          if (reason !== '符合筛选') {
            report.push(reason)
            return
          }
        }
        const e = m.ocr ? draftFromText(raw, m) : parse(raw, m),
          r = addEvent(s, e)
        report.push(r)
        if (e && s.events.includes(e)) inserted.push(e)
      }
      const single = split(content)
      const choice = docs.some((f) => f.codes?.includes(qr)) ? qr : ''
      for (const text of single)
        accept(text, {
          ...meta,
          ...(single.length === 1 && choice ? { qr: choice, ocr: true } : {}),
          attachments: docs.map(({ name, hash }) => ({ name, hash })),
        })
      for (const f of docs) {
        if (!s.inbox.some((x) => x.hash === f.hash))
          s.inbox.unshift({ id: uid(), hash: f.hash, name: f.name, issues: f.issues })
        if (original) continue
        const groups = extGroup(f)
        for (const p of groups)
          split(p.text).forEach((t, i) =>
            accept(t, {
              ...meta,
              ...(p.ocr
                ? {
                    ocr: true,
                    qr:
                      !single.length && split(p.text).length === 1 && choice && f.codes?.includes(choice)
                        ? choice
                        : '',
                  }
                : {}),
              hash: f.hash,
              name: f.name,
              part: p.label + '-' + i,
              label: p.label,
              page: p.page,
            }),
          )
      }
    })
    back()
    const first = inserted.find(active)
    if (first) {
      setMonth(interval(first)[0].slice(0, 7))
      go('日历')
    } else if (inserted.length || docs.length) go('待确认')
    tip(
      [...new Set(report)].map((x) => x + ' ' + report.filter((v) => x === v).length).join(' · ') ||
        '原件已保存至待确认',
    )
  }
  return (
    <Popup title="补录通知">
      <details>
        <summary>来源和发布日期（选填）</summary>
        <div className="fields">
          <Field
            label="来源群（可留空）"
            placeholder="本地补录"
            disabled={!!rule}
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          />
          <Field
            label="原发布日期"
            type="date"
            value={published}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        {db.groups.some((x) => x.selected) && (
          <div className="fields">
            <Field label="可选 · 按勾选的来源筛选">
              <select
                value={ruleId}
                onChange={(v) => {
                  choose(v.target.value)
                  if (v.target.value !== '') setGroup(db.groups[+v.target.value].group)
                }}
              >
                <option value="">直接补录</option>
                {db.groups.map(
                  (r, i) =>
                    r.selected && (
                      <option key={i} value={i}>
                        {r.account} · {r.group}
                      </option>
                    ),
                )}
              </select>
            </Field>
            {rule && (
              <Field
                label="发送成员（仅用于本机筛选）"
                value={sender}
                onChange={(v) => author(v.target.value)}
              />
            )}
          </div>
        )}
      </details>
      <Field label="粘贴通知 · 多条可用空行分隔">
        <textarea
          rows={6}
          autoFocus
          placeholder="粘贴活动通知、群公告或聊天记录…"
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </Field>
      {content.trim() &&
        content.length < 40000 &&
        split(content)
          .slice(0, 5)
          .map((x, i) => {
            const draft = parse(x, { published })
            return draft ? (
              <div key={i} className="pastePreview">
                <b>{draft.title}</b>
                <Summary e={draft} />
              </div>
            ) : null
          })}
      <div
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          run(() => consume(Array.from(e.dataTransfer.files)))
        }}
      >
        <FileButton onFiles={(fs) => run(() => consume(fs))} multi>
          导入附件
        </FileButton>
        <small>拖入 DOCX、PDF、XLSX、TXT 或图片，全部在本机解析</small>
      </div>
      {docs.map((d) => (
        <div key={d.hash} className="listrow">
          <span className="grow">
            {d.name}
            <small>
              {d.issues.join(' · ') ||
                (d.codes?.length ? d.codes.length + ' 个二维码网址 · ' : '') +
                  d.pages?.length +
                  ' 段可读'}
            </small>
          </span>
          <Button icon="X" onClick={() => setDocs(docs.filter((x) => x !== d))} />
        </div>
      ))}
      {docs.some((d) => d.codes?.length > 0) && (
        <div className="qrChoice">
          <b>图片二维码 · 本机识别</b>
          <p>请核对网址。只关联单条粘贴通知或同一张图片中的活动，不自动打开。多条通知请分别补录。</p>
          <label className="check">
            <input type="radio" name="qr" checked={!qr} onChange={() => setQR('')} />
            不关联
          </label>
          {docs
            .flatMap((d) => d.codes || [])
            .map((url, n) => (
              <label key={n} className="check">
                <input
                  type="radio"
                  name="qr"
                  disabled={split(content).length > 1}
                  checked={qr === url}
                  onChange={() => setQR(url)}
                />
                <span>{url}</span>
              </label>
            ))}
        </div>
      )}
      <footer>
        <Button kind="flat" onClick={() => open('edit', {})}>
          手动新建
        </Button>
        <Button
          kind="primary"
          disabled={busy || (!content.trim() && !docs.length)}
          onClick={() => run(save)}
        >
          {busy ? '读取中…' : '导入活动'}
        </Button>
      </footer>
    </Popup>
  )
}
function extGroup(f) {
  if (!f.name.toLowerCase().endsWith('docx')) return f.pages
  return [
    {
      text: f.pages.map((x) => x.text).join('\n'),
      label: '段落 ' + (f.pages[0]?.page || 1) + '–' + f.pages.at(-1)?.page,
      page: 1,
    },
  ]
}
const dateFields = {
  published: '原始发布',
  start: '活动开始',
  end: '活动结束',
  deadline: '截稿',
  regStart: '报名开始',
  register: '报名截止',
}
const fields = {
  location: '地点',
  organizer: '主办方',
  eligibility: '参加资格',
  reward: '预计收益',
  condition: '认定条件',
  content: '活动内容',
  requirements: '作品与活动要求',
  naming: '文件命名',
  email: '投稿邮箱',
  link: '报名或提交链接',
  submission: '报名与提交说明',
}
export function Edit({ id, d }) {
  const { s, commit, close, go, setMonth, run } = useApp()
  const e = s.events.find((x) => x.id === id) || {
    id: uid(),
    title: '',
    start: d || '',
    category: 0,
    sources: [],
    created: now(),
    past: [],
  }
  const dates = (keys) =>
    keys.map((k) => (
      <Field key={k} label={dateFields[k]}>
        <div className="flex">
          <input type="date" name={k} defaultValue={day(e[k])} />
          <input type="time" name={k + 'Time'} defaultValue={clock(e[k])} />
        </div>
      </Field>
    ))
  const plain = (keys) =>
    keys.map((k) =>
      ['reward', 'content', 'eligibility'].includes(k) ? (
        <Field label={fields[k]} key={k}>
          <textarea
            name={k}
            rows={Math.max(1, Math.min(6, (e[k] || '').split('\n').length))}
            defaultValue={e[k] || ''}
          />
        </Field>
      ) : (
        <Field label={fields[k]} key={k} name={k} defaultValue={e[k] || ''} />
      ),
    )
  function save(ev) {
    const data = formData(ev)
    for (const k in dateFields) {
      data[k] = data[k] ? data[k] + (data[k + 'Time'] ? 'T' + data[k + 'Time'] : '') : ''
      delete data[k + 'Time']
    }
    data.category = +data.category
    data.creative = !!data.creative || data.category === 2
    const edited = { ...e, ...data }
    const action = ev.nativeEvent.submitter?.value || '日程'
    commit((s) => saveEdit(s, edited, action))
    close()
    go(action === '日程' ? '日历' : '待确认')
    if (action === '日程') setMonth(interval(edited)[0].slice(0, 7))
  }
  return (
    <Popup title={id ? '编辑活动' : '手动新建'} large>
      <form onSubmit={(e) => run(() => save(e))}>
        <div className="fields">
          <Field label="活动名称" required name="title" defaultValue={e.title} />
          <Field label="分类">
            <select name="category" defaultValue={e.category}>
              {categories.map((c, i) => (
                <option key={c} value={i}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          {dates(['start', 'end'])}
          {plain(['location', 'reward'])}
        </div>
        <details>
          <summary>报名与截稿时间</summary>
          <div className="fields">
            {dates(['regStart', 'register', 'deadline', 'published'])}
            {plain(['link', 'submission'])}
          </div>
        </details>
        <details>
          <summary>活动说明与作品要求</summary>
          <div className="fields">
            {plain([
              'condition',
              'eligibility',
              'content',
              'organizer',
              'requirements',
              'naming',
              'email',
            ])}
          </div>
          <label className="check">
            <input type="checkbox" name="creative" defaultChecked={e.creative} />
            有可在线制作的材料
          </label>
        </details>
        <footer>
          <Button type="submit" value="待确认">
            暂存待确认
          </Button>
          <Button kind="primary" type="submit" value="日程">
            {active(e) ? '保存修改' : '加入日历'}
          </Button>
        </footer>
      </form>
    </Popup>
  )
}
export function Detail({ id }) {
  const { s, db, open, commit, back, run, tip, make } = useApp()
  const e = s.events.find((x) => x.id === id),
    [target, setTarget] = useState('')
  if (!e) return null
  const change = (data) =>
    commit((s) =>
      Object.assign(
        s.events.find((x) => x.id === id),
        data,
        { updated: now() },
      ),
    )
  const file = s.files.find((x) => x.eventId === id)
  const task = s.tasks.find((x) => x.eventId === id && x.state === '生成中')
  const model = db.models.create,
    why = allowed(e)
  const can = !why && model?.offline && typeOf(e) !== '其他'
  const state = progressFor(s).get(e.id)
  const when = dateRange(e.start, e.end),
    sessions = sessionsFor(e)
  return (
    <Popup title={badge(e)} drawer>
      <h1>{e.title}</h1>
      <p>
        {e.published && pretty(e.published) + '发布 · '}
        {[...new Set(e.sources.map((x) => x.group))].join('、') || '本人补录'}
      </p>
      {active(e) && (
        <div className="participation">
          <div className="progressLine">
            <span className={'progressBadge' + (state.rank ? ' done' : '')}>{state.label}</span>
            {state.earned && <b>{state.earned}</b>}
          </div>
          <div className="markActions">
            <Button
              icon={e.registered ? 'Check' : 'CalendarCheck'}
              onClick={() => change({ registered: !e.registered })}
            >
              {e.registered ? '已报名 · 撤销标记' : '标记已报名'}
            </Button>
            {!state.earned && sessions.length <= 1 && (
              <Button icon="Check" onClick={() => change({ completed: !e.completed })}>
                {e.completed ? '撤销完成' : '标记已完成'}
              </Button>
            )}
          </div>
          {sessions.length > 1 && (
            <div className="sessionProgress">
              <b>小活动完成状态</b>
              {sessions.map((session) => {
                const done = !!state.sessionCompleted?.[session.label]
                return (
                  <div className="sessionProgressRow" key={session.label + session.start}>
                    <span>
                      <strong>{session.label}</strong>
                      <small>{dateRange(session.start, session.end)}</small>
                    </span>
                    {!state.earned && (
                      <Button
                        icon={done ? 'Check' : 'Circle'}
                        onClick={() =>
                          change({
                            completed: false,
                            sessionCompleted: {
                              ...Object.fromEntries(
                                sessions.map((x) => [x.label, !!state.sessionCompleted?.[x.label]]),
                              ),
                              [session.label]: !done,
                            },
                          })
                        }
                      >
                        {done ? '撤销完成' : '标记已完成'}
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <Button icon="GraduationCap" kind="primary recordScore" onClick={() => open('earn', { id })}>
            {state.earned ? '继续登记得分或时长' : '登记实际得分或时长'}
          </Button>
        </div>
      )}
      {e.status !== '日程' && (
        <div className="warn">
          {e.status}　{e.issue || (!e.reward ? '请核对收益与活动时间' : '')}
        </div>
      )}
      <div className="pairs">
        <Pair icon="CalendarDays" label="截稿时间">
          {pretty(e.deadline)}
        </Pair>
        <Pair icon="CalendarDays" label={e.regStart ? '报名时间' : '报名截止'}>
          {dateRange(e.regStart, e.register)}
        </Pair>
        <Pair icon="Clock" label={e.category === 1 ? '服务时间' : '活动时间'}>
          {sessions.length > 1 ? (
            <span className="sessionTimes">
              {sessions.map((x) => (
                <span key={x.label + x.start}>
                  {x.label}　{dateRange(x.start, x.end)}
                </span>
              ))}
            </span>
          ) : (
            when.trim()
          )}
        </Pair>
        <Pair icon="MapPin" label={e.category === 1 ? '集合地点' : '地点'}>
          {e.location}
        </Pair>
        <Pair icon="Gift" label={e.category === 1 && e.reward?.match(/小时/) ? '志愿时长' : '预计收益'}>
          {e.category === 1 && !e.reward?.includes('\n') && e.reward?.match(/[\d.]+小时/)
            ? e.reward.match(/[\d.]+小时/)[0]
            : rewardLabel(e)}
        </Pair>
        <Pair icon="CalendarCheck" label="认定条件">
          {conditionLabel(e)}
        </Pair>
        <details>
          <summary>活动说明与要求</summary>
          <Pair icon="FileText" label="活动内容">
            {e.content}
          </Pair>
          <Pair icon="Image" label="作品要求">
            {e.requirements
              ?.split('，')
              .filter((x) => !e.reward?.includes(x))
              .join('，')}
          </Pair>
          <Pair icon="Folder" label="文件命名">
            {e.naming}
          </Pair>
          <Pair icon="GraduationCap" label="参加资格">
            {e.eligibility}
          </Pair>
          <Pair icon="Info" label="主办方">
            {e.organizer}
          </Pair>
        </details>
        {e.basis && (
          <button
            className="listrow"
            onClick={() =>
              open('source', {
                book: s.versions.find((x) => x.id === e.basis.version),
                page: e.basis.page,
              })
            }
          >
            手册依据 · {e.basis.file} 第 {e.basis.page} 页 / 段　{e.basis.quote}
          </button>
        )}
        {e.creative && (
          <button className="listrow" onClick={() => open('submit', { id })}>
            <I n="Send" />
            提交方式
            <span className="grow" />
            {e.email ? '邮箱投稿' : e.link ? '链接投稿' : '提交说明'}
            <I n="ChevronRight" />
          </button>
        )}
        {!e.creative && e.submission && (
          <Pair icon="Send" label="报名说明">
            {e.submission}
          </Pair>
        )}
      </div>
      <details>
        <summary>
          <I n="FileText" />
          查看原始通知 <span className="grow" />
          {e.sources.length} 份
        </summary>
        {e.sources.map((m, i) => (
          <article key={i}>
            <small>
              {m.group} · {m.published} {m.label}
            </small>
            {(m.ocr || m.window) && (
              <>
                <pre>{cleanText(m.text, true)}</pre>
                <details>
                  <summary>原始识别文字</summary>
                  <pre>{m.text}</pre>
                </details>
              </>
            )}
            {!m.ocr && !m.window && <pre>{m.text}</pre>}
            {m.qr && (
              <p className="qrChoice">
                本人关联的二维码地址　<span>{m.qr}</span>
              </p>
            )}
            {(m.hash ? [m] : m.attachments || []).map((a) => (
              <Button key={a.hash} onClick={() => open('preview', { item: a, page: a.page || 1 })}>
                {a.name}
              </Button>
            ))}
          </article>
        ))}
        {e.past.map((x, i) => (
          <p key={i}>
            {x.title && '原名称 ' + x.title + ' · '}原时间 {x.start} – {x.end} · {x.location}
          </p>
        ))}
      </details>
      {e.status === '待确认' ? (
        <div className="stack">
          <Join e={e} />
          <Button
            onClick={() => {
              change({ status: '已忽略' })
              back()
            }}
          >
            忽略
          </Button>
        </div>
      ) : null}
      {e.creative ? (
        <div className="stack">
          {why && <div className="warn">{why}</div>}
          {file ? (
            <Button kind="primary" onClick={() => open('assets', { id })}>
              预览作品 · 版本管理
            </Button>
          ) : can ? (
            <Button
              icon="Sparkles"
              kind="primary"
              disabled={!!task || e.status === '已取消'}
              onClick={() => make(e)}
            >
              {task ? '正在制作…' : model.demo ? '模拟制作 · 本机样例' : '一键 AI 完成'}
            </Button>
          ) : null}
          <FileButton kind={file || can ? 'flat' : 'primary'} multi onFiles={(fs) => make(e, '', fs)}>
            导入已有作品
          </FileButton>
          {!can && !why && <small>此任务尚无可用生成服务，可在设置中查看能力。</small>}
        </div>
      ) : (
        <div className="stack">
          {e.link && (
            <Button kind="primary" icon="ExternalLink" onClick={() => desktop.link(e.link)}>
              打开报名链接
            </Button>
          )}
        </div>
      )}
      <div className="actions wrap">
        <Button onClick={() => open('edit', { id })}>编辑</Button>
        {!active(e) && (
          <Button icon="GraduationCap" kind="primary" onClick={() => open('earn', { id })}>
            登记实际得分或时长
          </Button>
        )}
        {e.creative && (
          <Button onClick={() => open('submit', { id })}>{e.submitted || '提交说明'}</Button>
        )}
      </div>
      <details>
        <summary>合并到已有活动</summary>
        <select value={target} onChange={(v) => setTarget(v.target.value)}>
          <option value="">选择保留的活动</option>
          {s.events
            .filter((x) => x.id !== id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.title} {keyTime(x)}
              </option>
            ))}
        </select>
        <Button
          disabled={!target}
          onClick={() =>
            run(() => {
              commit((s) => combine(s, id, target))
              back()
              tip('已合并来源')
            })
          }
        >
          确认合并来源
        </Button>
      </details>
    </Popup>
  )
}
export function Submit({ id }) {
  const { s, commit } = useApp(),
    e = s.events.find((x) => x.id === id)
  const sig = signature(e, s.profile)
  const body = '您好，随附《' + e.title + '》投稿材料，请查收。' + (sig.mail ? '\n' + sig.mail : '')
  return (
    <Popup title="提交说明">
      <h2>{e.title}</h2>
      <pre>{e.submission || e.requirements || '未提供'}</pre>
      {[
        ['收件人', e.email],
        ['建议主题', e.title],
        ['正文草稿', body],
      ].map(([name, value]) => (
        <div className="listrow" key={name}>
          <div className="grow">
            <small>{name}</small>
            <pre>{value || '未提供'}</pre>
          </div>
          <Copy value={value} />
        </div>
      ))}
      {sig.missing.length > 0 && <p>本机待补 · {sig.missing.join('、')}</p>}
      {e.link && (
        <Button icon="ExternalLink" onClick={() => desktop.link(e.link)}>
          打开提交入口
        </Button>
      )}
      <p>请自行发送、上传并核对收件人。当前为{e.submitted || '待本人提交'}。</p>
      <footer>
        {['已提交', '已通过'].map((label) => (
          <Button
            key={label}
            onClick={() =>
              commit((s) =>
                Object.assign(
                  s.events.find((x) => x.id === id),
                  { submitted: label, marked: now() },
                ),
              )
            }
          >
            标记{label}
          </Button>
        ))}
      </footer>
    </Popup>
  )
}
