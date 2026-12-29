import { plus } from './ledger.mjs'
import {
  interval,
  registration,
  active,
  sortByTime,
  eventSegments,
  sessionsFor,
  completedSessionCount,
  allSessionsCompleted,
} from './calendar.mjs'

// Read effective user actions. Neither a notification nor its estimated reward
// is evidence of attendance. Revoking the last entry restores the manual state.
export function progressFor(school) {
  const entries = new Map()
  for (const row of school.entries) {
    if (row.revoked) continue
    if (!entries.has(row.eventId)) entries.set(row.eventId, [])
    entries.get(row.eventId).push(row)
  }
  const result = new Map()
  for (const e of school.events) {
    const list = entries.get(e.id) || []
    const sessions = sessionsFor(e)
    const completedCount = completedSessionCount(e)
    const completed = allSessionsCompleted(e)
    const units = new Map()
    for (const x of list) {
      const key = JSON.stringify([x.track, x.unit])
      if (!units.has(key)) units.set(key, { track: x.track, unit: x.unit, values: [] })
      units.get(key).values.push(x.value)
    }
    const earned = [...units.values()]
      .map((x) => x.track + ' ' + plus(x.values).toString() + x.unit)
      .join(' · ')
    const label = earned
      ? list.every((x) => x.unit === '小时')
        ? '已记时长'
        : '已得分'
      : completed
        ? '已完成'
        : sessions.length > 1 && completedCount
          ? `已完成 ${completedCount}/${sessions.length}`
        : e.submitted === '已通过'
          ? '已通过'
          : e.submitted === '已提交'
            ? '已提交'
            : e.registered
              ? '已报名'
              : '待参与'
    const rank = earned
      ? 4
      : completed || e.submitted === '已通过'
        ? 3
        : e.submitted === '已提交'
          ? 2
          : e.registered
            ? 1
            : 0
    // Keep the source flags available to the calendar.  A ledger entry means
    // the activity has been awarded, but it does not automatically mean the
    // student marked the formal activity as completed.  The timeline uses
    // these flags separately so an awarded activity can stay vivid until the
    // user explicitly marks it complete.
    result.set(e.id, {
      rank,
      label,
      earned,
      hasEarned: !!earned,
      completed,
      completedCount,
      sessionCount: sessions.length,
      sessionCompleted: Object.fromEntries(
        sessions.map((x) => [x.label, completed ? true : !!e.sessionCompleted?.[x.label]]),
      ),
      registered: !!e.registered,
    })
  }
  return result
}
export const priority = (progress) => (a, b) =>
  (progress.get(a.id)?.rank || 0) - (progress.get(b.id)?.rank || 0) || sortByTime(a, b)
const eventIntervals = (e) => eventSegments(e).map(interval)
export function visibleOn(e, d, show) {
  return (
    active(e) &&
    [...eventIntervals(e), ...(show && e.regStart && e.register ? [registration(e)] : [])].some(
      ([a, b]) => a && b && a <= d && b >= d,
    )
  )
}
// A registration and its activity can share a date. A day dialog lists each
// event once, so the overflow count must use event IDs, not calendar bars.
export function extraCount(events, week, i, lanes, show) {
  const visible = new Set(
    week.slots[i]
      .slice(0, lanes)
      .filter(Boolean)
      .map((e) => e.id),
  )
  return events.filter((e) => !visible.has(e.id) && visibleOn(e, week.dates[i], show)).length
}
