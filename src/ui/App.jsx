import { useRef, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Context, I, Popup, Button, Preview } from './shared'
import { Setup, Settings, Restore } from './Settings'
import { ReviewWindow } from './Reader'
import { Repair } from './Schedule'
import { Sync } from './Sync'
import { History } from './History'
import { Calendar, Add, Search, Edit, Pending, Detail, Submit } from './Home'
import { Credits, BaseForm, Earn, Ledger, Rules, Source } from './Credits'
import { Collection, Assets } from './Assets'
import { school, clone, uid, notify } from '../core/state.mjs'
import { today } from '../core/calendar.mjs'
import { receive } from '../core/recognition.mjs'
import { startTask, canRevise } from '../core/tasks.mjs'
import { createWork, archive } from '../works.mjs'
import './style.css'
const pages = ['日历', '待确认', 'AI 任务', '素材', '学分', '消息', '设置']
const icons = ['CalendarDays', 'Inbox', 'WandSparkles', 'Folder', 'GraduationCap', 'Bell', 'Settings']
const views = [Calendar, Pending, Collection, Collection, Credits, Collection, Settings]
const dialogs = {
  reviewWindow: ReviewWindow,
  history: History,
  sync: Sync,
  repair: Repair,
  add: Add,
  edit: Edit,
  detail: Detail,
  submit: Submit,
  search: Search,
  day: Search,
  recent: Search,
  earn: Earn,
  base: (p) => (
    <Popup title="起始总计">
      <BaseForm {...p} />
    </Popup>
  ),
  ledger: Ledger,
  source: Source,
  rules: Rules,
  assets: Assets,
  preview: Preview,
  restore: Restore,
  diagnostics: ({ value }) => (
    <Popup title="诊断预览">
      <pre>{value}</pre>
      <Button onClick={() => desktop.exportFile('诊断信息.json', new TextEncoder().encode(value))}>
        导出
      </Button>
    </Popup>
  ),
}
const shortError = (e) =>
  String(e?.message || e)
    .replace(/^Error invoking remote method.*?Error: /, '')
    .slice(0, 180)
function App({ initial }) {
  const current = useRef(initial),
    [db, setDb] = useState(initial),
    [page, go] = useState('日历'),
    [stack, stackSet] = useState([]),
    [msg, message] = useState(''),
    [selected, select] = useState(today()),
    [month, setMonth] = useState(today().slice(0, 7)),
    [probe, report] = useState({ unknown: true }),
    [readers, setReaders] = useState({}),
    [solid, opaque] = useState(false),
    [hoverEvent, setHoverEvent] = useState(null),
    [hoverHide, setHoverHide] = useState(false)
  const s = school(db),
    timer = useRef(null)
  const replace = (next) => {
    current.current = next
    setDb(next)
  }
  const tip = (text) => {
    clearTimeout(timer.current)
    message(text)
    timer.current = setTimeout(() => message(''), 5200)
  }
  const run = (fn) => {
    try {
      return Promise.resolve(fn()).catch((e) => tip(shortError(e)))
    } catch (e) {
      tip(shortError(e))
    }
  }
  const commit = (fn, schoolId) => {
    const next = clone(current.current),
      x = schoolId ? next.schools.find((y) => y.id === schoolId) : school(next)
    fn(x, next)
    if (!desktop.save(next)) throw Error('保存失败，原数据保留。请核对空间与目录权限。')
    replace(next)
  }
  const open = (kind, p = {}) => stackSet((st) => [...st, { kind, key: uid(), ...p }])
  const back = () => {
    setHoverEvent(null)
    setHoverHide(false)
    stackSet((st) => st.slice(0, -1))
  }
  const close = () => {
    setHoverEvent(null)
    setHoverHide(false)
    stackSet([])
  }
  useEffect(() => {
    desktop.probe().then(report)
    desktop.nativeTheme().then((r) => opaque(r.solid))
    let serial = 0
    const sync = async () => {
      const ticket = ++serial
      const list = await desktop.reader('list')
      if (ticket !== serial) return
      setReaders(Object.fromEntries(list))
      for (const [i, state] of list) {
        const d = current.current,
          rule = d.groups[i]
        if (!state?.active || state.key !== JSON.stringify([d.school, rule])) continue
        for (const c of state.candidates) {
          if (!c.published || c.truncated || c.links?.length) continue
          try {
            commit((s) => receive(s, rule, c))
            void desktop.reader('drop', i, c.id)
          } catch {
            break
          }
        }
      }
    }
    const unwatch = desktop.watchReader(sync)
    sync()
    const drag = (e) => e.preventDefault()
    const drop = (e) => {
      e.preventDefault()
      const files = Array.from(e.dataTransfer.files)
      if (files.length) open('add', { files })
    }
    const error = (e) => {
      e.preventDefault()
      tip(shortError(e.reason || e.error))
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('drop', drop)
    window.addEventListener('error', error)
    window.addEventListener('unhandledrejection', error)
    return () => {
      unwatch()
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragover', drag)
      window.removeEventListener('error', error)
      window.removeEventListener('unhandledrejection', error)
    }
  }, [])
  const make = (e, note = '', files = null, previous = '', localText = '') =>
    run(async () => {
      const cfg = db.models.create
      let id
      if (!files && !localText)
        commit((s) => {
          if (s.tasks.some((x) => x.state === '生成中' && x.eventId === e.id))
            throw Error('该活动已有任务')
          id = startTask(s, e, cfg.demo ? '本机模拟' : cfg.model).id
        })
      const schoolId = s.id
      if (!files && !localText) {
        close()
        go('AI 任务')
      }
      try {
        for (let round = 0; round <= 2; round++) {
          const f = await createWork(e, s, cfg, id, note, files, previous, localText)
          let saved = false,
            repeat = false
          commit((s, d) => {
            const task = s.tasks.find((x) => x.id === id)
            if (id && task?.state !== '生成中') return
            repeat =
              !!id &&
              JSON.stringify(cfg) === JSON.stringify(d.models.create) &&
              JSON.stringify(e) === JSON.stringify(s.events.find((x) => x.id === e.id)) &&
              canRevise(f, cfg, round)
            if (repeat) {
              task.error = '正在本机免费修正，第 ' + (round + 1) + ' 轮'
              archive(s, { ...f, task: undefined, sourceTask: id })
            } else archive(s, f)
            saved = true
          }, schoolId)
          if (saved && (files || localText)) {
            close()
            open('assets', { id: e.id })
          }
          if (!saved || !repeat) break
          note =
            '修正第 ' +
            (round + 1) +
            ' 轮。请返回符合原要求的完整作品。需解决 ' +
            f.report.errors.join('、')
          previous = f.body
        }
      } catch (err) {
        if (!files && !localText)
          commit((s) => {
            const t = s.tasks.find((x) => x.id === id)
            if (!t || t.state === '已取消') return
            t.state = 'AI 失败'
            t.error = shortError(err)
            notify(s, 'AI 失败', id, e.title, e.id)
          }, schoolId)
        else throw err
      }
    })
  const V = views[pages.indexOf(page)],
    prefs = db.prefs
  const css = Object.fromEntries(prefs.colors.map((c, i) => [i ? '--c' + (i - 1) : '--main', c]))
  const col = prefs.colors[0]
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16))
  if (col[0] * 0.299 + col[1] * 0.587 + col[2] * 0.114 > 155) css['--on'] = '#102040'
  return (
    <Context.Provider
      value={{
        db,
        s,
        page,
        go,
        open,
        close,
        back,
        commit,
        run,
        tip,
        replace,
        make,
        selected,
        select,
        month,
        setMonth,
        probe,
        readers,
        msg,
        hoverEvent,
        setHoverEvent,
        hoverHide,
        setHoverHide,
      }}
    >
      <div
        className={'app ' + (prefs.reduce ? 'reduce ' : '') + (solid || prefs.solid ? 'solid' : '')}
        style={css}
      >
        {db.setup ? (
          <Setup />
        ) : (
          <>
            <nav className="glass">
              <img src="icon.png" className="logo" />
              {pages.map((p, i) => (
                <button
                  aria-label={p}
                  title={p}
                  key={p}
                  className={page === p ? 'on' : ''}
                  onClick={() => go(p)}
                >
                  <I size={27} n={icons[i]} />
                  {i === 1 &&
                    (s.events.some((e) => e.status === '待确认') ||
                      Object.values(readers).some((r) => r.candidates?.length)) && <i className="red" />}
                  {i === 5 && s.notices.some((x) => !x.read) && <i className="red" />}
                </button>
              ))}
            </nav>
            <V key={page + s.id} page={page} />
          </>
        )}
        {stack.map(({ kind, key, ...p }) => {
          const D = dialogs[kind]
          return <D key={key} kind={kind} {...p} />
        })}
        {msg && !stack.length && (
          <div role="status" className="toast">
            {msg}
          </div>
        )}
      </div>
    </Context.Provider>
  )
}
desktop
  .load()
  .then((db) => createRoot(document.getElementById('root')).render(<App initial={db} />))
  .catch(() => {
    document.getElementById('root').textContent = '无法读取本机记录。请保留原数据并检查目录权限。'
  })
