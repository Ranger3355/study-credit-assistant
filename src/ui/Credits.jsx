import { useState } from 'react'
import { useApp, I, Button, Panel, Popup, Field, formData } from './shared'
import { today, day } from '../core/calendar.mjs'
import { clone } from '../core/state.mjs'
import {
  tracks,
  activeRules,
  baseOf,
  summarize,
  setBase,
  overlaps,
  post,
  revoke,
} from '../core/ledger.mjs'
import { activateManual, locate } from '../core/rules.mjs'
const pair = (t, u) => JSON.stringify([t, u])
const choices = (s) =>
  [
    ...new Set([
      ...tracks.map((t, i) => pair(t, i === 1 ? '小时' : '分')),
      ...[...(activeRules(s)?.rows || []), ...s.bases, ...s.entries].map((x) => pair(x.track, x.unit)),
    ]),
  ].map((x) => JSON.parse(x))
const icons = { 德育: 'Heart', 智育: 'BookOpen', 体育: 'Volleyball', 美育: 'Palette', 劳育: 'Sprout' }
const palette = ['#0fbf94', '#1685ff', '#ff8627', '#8956ff', '#06babf']
export function Credits() {
  const { s, open } = useApp()
  const [selection, set] = useState(null),
    [from, F] = useState(''),
    [to, T] = useState(''),
    [factor, stage] = useState(1)
  const v = activeRules(s),
    chosen = v?.rows.find((x) => x.target),
    [track, unit] =
      selection && selection[2] === s.active
        ? selection
        : chosen
          ? [chosen.track, chosen.unit]
          : ['素拓分', '分']
  const { base, total, balance, details, whole, met } = summarize(s, track, unit, { from, to, factor })
  const opts = { track, unit }
  const full = details.filter((x) => x.target),
    stages = full[0]?.rule?.stages
  return (
    <main className="glass page credits">
      <header>
        <h1>学分中心</h1>
        <div className="actions">
          <Button onClick={() => open('base', opts)}>
            起始总计 <I n="ChevronDown" size={17} />
          </Button>
          <Button icon="Plus" kind="primary" onClick={() => open('earn', opts)}>
            登记实际得分或时长
          </Button>
        </div>
      </header>
      <div className="switchline">
        <div className="tabs">
          {choices(s).map(([t, u]) => (
            <button
              key={pair(t, u)}
              className={track === t && unit === u ? 'on' : ''}
              onClick={() => {
                set([t, u, s.active])
                stage(1)
              }}
            >
              {t}
              {tracks.includes(t) ? '' : ' · ' + u}
            </button>
          ))}
        </div>
        <Button icon="BookOpen" kind="flat" onClick={() => open('rules')}>
          填写毕业要求
        </Button>
      </div>
      <section className="panel summary">
        <div>
          <span>
            {from || to ? '区间新增' : '已记录'}
            {track}
          </span>
          <div>
            <strong>{total}</strong> {unit}
          </div>
        </div>
        <div>
          <h2>
            {full.length
              ? (whole.target
                  ? '总目标 ' + whole.target + ' ' + unit + ' · 还差 ' + whole.gap + ' ' + unit + '　'
                  : '') +
                '须逐项达标 · 已达标 ' +
                met +
                ' / ' +
                full.length +
                ' 项'
              : whole.target
                ? '目标 ' + whole.target + ' ' + unit + ' · ' + whole.percent + '%'
                : '仅展示已记录总数'}
          </h2>
          <p>
            {v?.scope || '未设置适用规则'}
            {base
              ? base.zero
                ? ' · 自 ' + base.until + ' 开始记录'
                : ' · 起始 ' + base.total + ' ' + unit + '，截至 ' + base.until
              : ' · 无起始总计'}
          </p>
          {+balance > 0 && details.length > 0 && (
            <small>
              历史分项未知 · 未分配 {balance} {unit}
            </small>
          )}
          {whole.cap && (
            <p>
              计入目标 {whole.credit} {unit} · {whole.cap.quote}
            </p>
          )}
        </div>
      </section>
      <Panel
        title={details.length ? '模块进度' : '项目进度'}
        actions={
          <Button kind="flat" onClick={() => open('ledger', opts)}>
            查看明细 <I n="ChevronRight" />
          </Button>
        }
      >
        {stages && full.every((x) => x.rule?.stages === stages) && (
          <select value={factor} onChange={(e) => stage(+e.target.value)}>
            <option value={1}>完整要求</option>
            {stages.split(/[,，]/).map((x) => (
              <option key={x} value={+x / 100}>
                阶段 {x}%
              </option>
            ))}
          </select>
        )}
        <div className="creditrow caption">
          <span>{details.length ? '模块' : '项目'}</span>
          <span>已登记</span>
          <span>目标</span>
          <span>记录差额</span>
          <span />
        </div>
        {(details.length ? details : [whole]).map((r, i) => (
          <button
            className="creditrow"
            key={r.mod}
            onClick={() => open('ledger', { ...opts, mod: r.mod })}
          >
            <b>
              <I n={icons[r.mod] || 'GraduationCap'} color={palette[i % 5]} size={26} />
              {r.mod || track}
            </b>
            <span>
              {r.value} {unit}
              {r.cap && (
                <small>
                  可计 {r.credit} · {r.cap.quote}
                </small>
              )}
            </span>
            <span>{r.target ? r.target + ' ' + unit : '—'}</span>
            <span>{r.unknown ? '历史未知' : r.gap ? r.gap + ' ' + unit : '—'}</span>
            <I n="ChevronRight" />
          </button>
        ))}
      </Panel>
      <details>
        <summary>按归属日期查看新增</summary>
        <div className="fields">
          <Field label="开始" type="date" value={from} onChange={(e) => F(e.target.value)} />
          <Field label="结束" type="date" value={to} onChange={(e) => T(e.target.value)} />
        </div>
        <Button
          onClick={() => {
            F('')
            T('')
          }}
        >
          查看累计
        </Button>
      </details>
    </main>
  )
}
function useChoice(track, unit) {
  const { s } = useApp(),
    first = activeRules(s)?.rows.find((x) => x.target),
    [t, setT] = useState(track || first?.track || tracks[0]),
    [u, setU] = useState(unit || first?.unit || '分')
  const choice = (
    <>
      <div className="actions wrap">
        {choices(s).map(([x, y]) => (
          <Button
            key={pair(x, y)}
            kind={t === x && u === y ? 'soft' : 'flat'}
            onClick={() => {
              setT(x)
              setU(y)
            }}
          >
            {x} · {y}
          </Button>
        ))}
      </div>
      <div className="fields">
        <Field label="项目" required value={t} onChange={(e) => setT(e.target.value)} />
        <Field label="单位" required value={u} onChange={(e) => setU(e.target.value)} />
      </div>
    </>
  )
  return { t, u, choice }
}
export function BaseForm({ track, unit, setup = false }) {
  const { s, commit, back, tip, run } = useApp(),
    { t, u, choice } = useChoice(track, unit)
  const b = baseOf(s, t, u)
  const [zero, set] = useState(false),
    [until, date] = useState(null)
  const end = zero ? today() : (until ?? b?.until ?? today())
  const mods = [
    ...new Set(
      [
        ...(activeRules(s)?.rows || [])
          .filter((x) => x.track === t && x.unit === u)
          .map((x) => x.module),
        ...Object.keys(b?.parts || {}),
        ...s.entries.filter((x) => x.track === t && x.unit === u).map((x) => x.module),
      ].filter(Boolean),
    ),
  ]
  const row = { track: t, unit: u, until: end, zero }
  const conflicts = overlaps(s, row)
  const save = (e) => {
    const data = formData(e)
    commit((s) =>
      setBase(
        s,
        {
          ...row,
          total: data.total || '',
          parts: Object.fromEntries(mods.map((m, i) => [m, data['m' + i]])),
        },
        !!data.resolve,
      ),
    )
    if (!setup) back()
    tip('起始值已保存')
  }
  return (
    <form onSubmit={(e) => run(() => save(e))}>
      <div className="tabs">
        <button type="button" className={!zero ? 'on' : ''} onClick={() => set(false)}>
          填写起始总计
        </button>
        <button type="button" className={zero ? 'on' : ''} onClick={() => set(true)}>
          从今天开始
        </button>
      </div>
      {choice}
      {zero ? (
        <p>自 {end} 开始记录，过去的成绩未知。</p>
      ) : (
        <div key={pair(t, u)} className="fields">
          <Field
            label="已有总计"
            name="total"
            placeholder={mods.length ? '或仅填分项' : '请输入已有总数'}
            defaultValue={b?.total || ''}
          />
          <Field
            label="截至日期"
            type="date"
            required
            value={end}
            onChange={(e) => date(e.target.value)}
          />
          {mods.map((m, i) => (
            <Field key={m} name={'m' + i} label={m + '（可留空）'} defaultValue={b?.parts?.[m] ?? ''} />
          ))}
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="warn">
          以下记录与统计范围重叠，原明细保留。
          {conflicts.map((x) => (
            <p key={x.id}>
              {x.title} {x.value}
              {u} · {x.date}
            </p>
          ))}
          <label className="check">
            <input type="checkbox" required name="resolve" />
            已核对，以上记录不另加到总计
          </label>
        </div>
      )}
      <footer>
        <Button type="submit" kind="primary">
          {b ? '确认替换起始值' : '保存起始值'}
        </Button>
      </footer>
    </form>
  )
}
export function Earn({ id, record, track, unit }) {
  const { s, run, back, commit } = useApp(),
    { t, u, choice } = useChoice(record?.track || track, record?.unit || unit)
  const [event, pick] = useState(record?.eventId || id || '')
  const [pending, set] = useState(null)
  const e = s.events.find((x) => x.id === event),
    rules = activeRules(s)?.rows.filter((x) => x.track === t && x.unit === u) || []
  function next(ev) {
    const form = formData(ev),
      title = e?.title || form.title?.trim()
    if (!title) throw Error('请选择活动或填写认定事项')
    const input = { ...record, ...form, title, track: t, unit: u, eventId: e?.id || '手动-' + title }
    const copy = clone(s)
    post(copy, input)
    set({ input, total: summarize(copy, t, u).total })
  }
  return (
    <Popup title={record ? '更正实际记录' : '登记实际得分或时长'}>
      <div hidden={!!pending}>
        <form onSubmit={(ev) => run(() => next(ev))}>
          {choice}
          <Field label="活动场次">
            <select value={event} onChange={(v) => pick(v.target.value)} disabled={!!record}>
              <option value="">其他认定事项</option>
              {s.events.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}　{day(x.start || x.deadline)}
                </option>
              ))}
            </select>
          </Field>
          {!e && <Field label="事项名称" name="title" required defaultValue={record?.title} />}
          {e && (
            <p className="awardReference">
              通知参考 · {e.reward || e.basis?.quote || '未提供'}。请按实际取得填写。
            </p>
          )}
          <div className="fields">
            <Field label="模块（可留空）" list="modules" name="module" defaultValue={record?.module} />
            <datalist id="modules">
              {rules.map((r, i) => (
                <option key={i} value={r.module} />
              ))}
            </datalist>
            <Field label="实际数值" name="value" required defaultValue={record?.value} />
            <Field
              label="归属日期"
              type="date"
              required
              name="date"
              defaultValue={record?.date || today()}
            />
            <Field label="认定批次" name="batch" defaultValue={record?.batch || '首次'} />
          </div>
          {rules.map((r, i) => (
            <small key={i}>{r.quote}</small>
          ))}
          <footer>
            <Button type="submit" kind="primary">
              核对入账影响
            </Button>
          </footer>
        </form>
      </div>
      {pending && (
        <>
          <p>
            {pending.input.title} · {pending.input.date} · {pending.input.batch}
          </p>
          <h2>
            {pending.input.module} {t}　{pending.input.value} {u}
          </h2>
          <p>
            确认后累计 {pending.total} {u}
          </p>
          <footer>
            <Button onClick={() => set(null)}>返回修改</Button>
            <Button
              kind="primary"
              onClick={() =>
                run(() => {
                  commit((s) => post(s, pending.input))
                  back()
                })
              }
            >
              确认计入
            </Button>
          </footer>
        </>
      )}
    </Popup>
  )
}
export function Ledger({ track, unit, mod }) {
  const { s, open, commit } = useApp(),
    [del, set] = useState(null)
  const summary = summarize(s, track, unit)
  return (
    <Popup title={(mod || track) + ' · 认定明细'} large>
      {summary.base && (
        <p>
          起始总计 {summary.base.total} {unit} · {summary.base.until}
        </p>
      )}
      {s.entries
        .filter((x) => x.track === track && x.unit === unit && (!mod || x.module === mod))
        .map((e) => {
          const v = s.versions.find((x) => x.id === e.version),
            active = summary.rows.includes(e),
            copy = clone(s)
          revoke(copy, e.id)
          return (
            <article key={e.id}>
              <h3>
                {e.title}　{e.value} {unit}
              </h3>
              <small>
                {e.module} · {e.date} 归属 · {new Date(e.confirmed).toLocaleString()} 确认 · {e.batch} ·{' '}
                {e.revoked ? '已撤销' : active ? '有效' : '已由统计范围排除'}
              </small>
              <div className="actions wrap">
                {s.events.some((x) => x.id === e.eventId) && (
                  <Button kind="flat" onClick={() => open('detail', { id: e.eventId })}>
                    查看活动
                  </Button>
                )}
                {v && (
                  <Button kind="flat" onClick={() => open('source', { book: v, page: v.rows[0]?.page })}>
                    原规则 · {v.edition}
                  </Button>
                )}
                {!e.revoked && (
                  <>
                    <Button kind="flat" onClick={() => open('earn', { record: e })}>
                      更正
                    </Button>
                    <Button kind="flat" onClick={() => set(e.id)}>
                      撤销
                    </Button>
                  </>
                )}
              </div>
              {del === e.id && !e.revoked && (
                <Button
                  onClick={() => {
                    commit((s) => revoke(s, e.id))
                    set(null)
                  }}
                >
                  撤销后累计 {summarize(copy, track, unit).total} {unit} · 确认撤销
                </Button>
              )}
            </article>
          )
        })}
      <details>
        <summary>变更历史</summary>
        {s.history.map((h) => (
          <p key={h.id}>
            {h.action} · {h.track} {h.title} {h.total ?? h.value} {h.unit} ·{' '}
            {new Date(h.at).toLocaleString()}
          </p>
        ))}
      </details>
    </Popup>
  )
}
export function Source({ book, page }) {
  const { open } = useApp()
  const d = book,
    p = locate(d, { page })
  return (
    <Popup title={d.name || '原始规则'} large>
      <p>{p?.label || '原文'} · {d.edition || '手动填写'}</p>
      <pre>{p?.text || '这是手动填写的毕业要求，没有对应手册原文。'}</pre>
      {p && (
        <Button onClick={() => open('preview', { item: d, page: page || 1 })}>
          查看原件
        </Button>
      )}
    </Popup>
  )
}
const manualRows = (v) => (v?.rows || []).filter((r) => r.track === '素拓分' && r.target)
export function Rules() {
  const { s, back, commit, tip, run } = useApp()
  const v = activeRules(s)
  const rows = manualRows(v)
  const totalRow = rows.find((r) => !r.module)
  const initialCategories = rows
    .filter((r) => r.module)
    .map((r) => ({ module: r.module, target: String(r.target) }))
  const [edition, setEdition] = useState(v?.manual ? v.edition : '')
  const [scope, setScope] = useState(v?.manual ? v.scope : '')
  const [total, setTotal] = useState(v?.manual ? String(totalRow?.target || '') : '')
  const [classified, setClassified] = useState(v?.manual ? initialCategories.length > 0 : false)
  const [categories, setCategories] = useState(v?.manual ? initialCategories : [])
  const addCategory = () => {
    setClassified(true)
    setCategories((items) => [...items, { module: '', target: '' }])
  }
  const updateCategory = (i, key, value) =>
    setCategories((items) => items.map((x, k) => (k === i ? { ...x, [key]: value } : x)))
  const save = (e) =>
    run(() => {
      const data = formData(e)
      commit((school) =>
        activateManual(school, {
          edition: data.edition,
          scope: data.scope,
          total: data.total,
          categories: classified ? categories : [],
        }),
      )
      back()
      tip('毕业要求已保存，学分统计将按新目标计算')
    })
  return (
    <Popup title="填写毕业要求" large>
      <p>
        不读取学生手册。请填写本校培养方案中需要修满的素拓分总数，系统保留总分统计。
        素拓分类型属于可选分类，默认不分类。
      </p>
      {v && (
        <section className="plan">
          <h2>当前生效目标</h2>
          <p>
            {v.edition || '手动填写'} · {v.scope || '本人'} · 总目标 {totalRow?.target || '—'} 分
          </p>
          {!!rows.filter((r) => r.module).length && (
            <div className="minima">
              {rows
                .filter((r) => r.module)
                .map((r) => (
                  <span key={r.module}>
                    {r.module} <b>{r.target} 分</b>
                  </span>
                ))}
            </div>
          )}
        </section>
      )}
      <form onSubmit={save}>
        <div className="fields">
          <Field
            label="培养方案名称（选填）"
            name="edition"
            value={edition}
            onChange={(e) => setEdition(e.target.value)}
            placeholder="例如 2026 级本科培养方案"
          />
          <Field
            label="适用范围（选填）"
            name="scope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            placeholder="例如 2026 级本科生"
          />
          <Field
            label="毕业所需素拓分总目标"
            name="total"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            inputMode="decimal"
            required
            placeholder="例如 8"
          />
        </div>
        <div className="actions wrap">
          <Button type="button" icon="Plus" onClick={addCategory}>
            添加素拓分类型
          </Button>
          {classified && (
            <Button
              type="button"
              kind="flat"
              onClick={() => {
                setClassified(false)
                setCategories([])
              }}
            >
              不分类
            </Button>
          )}
        </div>
        {classified && (
          <section className="panel manualCategories">
            <header>
              <h2>素拓分类型（可选）</h2>
              <small>分类目标合计可以小于总目标，剩余部分仍计入总分。</small>
            </header>
            {categories.map((x, i) => (
              <div className="fields" key={i}>
                <Field
                  label="类型名称"
                  value={x.module}
                  onChange={(e) => updateCategory(i, 'module', e.target.value)}
                  placeholder="例如 德育分"
                  required
                />
                <Field
                  label="类型目标（分）"
                  value={x.target}
                  onChange={(e) => updateCategory(i, 'target', e.target.value)}
                  inputMode="decimal"
                  required
                  placeholder="例如 2"
                />
                <Button
                  type="button"
                  kind="flat"
                  onClick={() => setCategories((items) => items.filter((_, k) => k !== i))}
                >
                  删除
                </Button>
              </div>
            ))}
          </section>
        )}
        <footer>
          <Button type="button" onClick={back}>
            取消
          </Button>
          <Button type="submit" kind="primary">
            保存毕业要求
          </Button>
        </footer>
      </form>
    </Popup>
  )
}
