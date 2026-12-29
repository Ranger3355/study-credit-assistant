import { useState, useMemo } from 'react'
import { useApp, Button, Popup, I } from './shared'
import { interval, dateRange, ready, confirmEvent, pretty } from '../core/calendar.mjs'
import { repairs, applyRepairs, rewardLabel } from '../core/repair.mjs'
export function Summary({ e }) {
  if (!e) return null
  return (
    <div className="timeline">
      {e.register && (
        <div>
          <span>报名</span>
          {dateRange(e.regStart, e.register)}
        </div>
      )}
      {e.start && (
        <div>
          <span>活动</span>
          {dateRange(e.start, e.end)}
        </div>
      )}
      {e.deadline && (
        <div>
          <span>截稿</span>
          {pretty(e.deadline)}
        </div>
      )}
      {rewardLabel(e) && (
        <div className="awardRows">
          <span>奖励</span>
          {rewardLabel(e)}
        </div>
      )}
    </div>
  )
}
export function Join({ e }) {
  const { run, commit, close, go, setMonth, select, open, tip } = useApp()
  return ready(e) ? (
    <Button
      kind="primary"
      onClick={() =>
        run(() => {
          commit((s) =>
            confirmEvent(
              s,
              s.events.find((x) => x.id === e.id),
            ),
          )
          close()
          go('日历')
          const d = interval(e)[0]
          select(d)
          setMonth(d.slice(0, 7))
          tip('已加入日历')
        })
      }
    >
      加入日历
    </Button>
  ) : (
    <Button onClick={() => open('edit', { id: e.id })}>补全信息</Button>
  )
}
export function RepairButton() {
  const { s, open } = useApp()
  const n = useMemo(() => repairs(s).length, [s])
  return n ? (
    <button className="fixOld" onClick={() => open('repair')}>
      <I n="CalendarCheck" size={18} />
      预览修复 {n} 项活动
      <I n="ChevronRight" size={17} />
    </button>
  ) : null
}
export function Repair() {
  const { s, commit, run, tip, close, go, setMonth, select } = useApp()
  const [items] = useState(() => repairs(s))
  const [chosen, choose] = useState(() => items.map((x) => x.id))
  const records = items.filter((p) => chosen.includes(p.id))
  return (
    <Popup title="修复识别结果">
      <p>按原通知重新识别。只更新勾选的活动，保留原文、作品和学分明细。</p>
      {items.map((p) => (
        <article className="fixItem" key={p.id}>
          <label className="check">
            <input
              type="checkbox"
              checked={chosen.includes(p.id)}
              onChange={(v) =>
                choose(v.target.checked ? [...chosen, p.id] : chosen.filter((id) => id !== p.id))
              }
            />
            <b>{p.after.title}</b>
          </label>
          <small>
            原记录 · {p.before.title}　{dateRange(p.before.start, p.before.end)}　
            {p.manual ? '曾手动确认' : p.status}
          </small>
          <Summary e={p.after} />
          <details>
            <summary>查看字段变化和原文</summary>
            {Object.entries({
              title: '名称',
              regStart: '报名起',
              register: '报名止',
              start: '活动起',
              end: '活动止',
              reward: '奖励',
              condition: '条件',
              category: '分类',
              creative: '可制作材料',
              content: '内容',
              organizer: '主办方',
              location: '地点',
              eligibility: '对象',
              submission: '报名方式',
              requirements: '要求',
            }).map(
              ([k, t]) =>
                p.before[k] !== p.after[k] && (
                  <p key={k}>
                    {t}　{String(p.before[k] || '空')} → {String(p.after[k] || '空')}
                  </p>
                ),
            )}
            <pre>{p.source}</pre>
          </details>
        </article>
      ))}
      <footer>
        <Button onClick={close}>取消</Button>
        <Button
          disabled={!records.length}
          kind="primary"
          onClick={() =>
            run(() => {
              commit((s) => applyRepairs(s, records))
              const d = records[0].after.start.slice(0, 10)
              setMonth(d.slice(0, 7))
              select(d)
              close()
              go('日历')
              tip('已修复 ' + records.length + ' 项，原记录保留在详情中')
            })
          }
        >
          修复并加入日历
        </Button>
      </footer>
    </Popup>
  )
}
