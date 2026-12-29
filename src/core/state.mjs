export const profileFields = ['学校', '学院', '专业', '班级', '姓名', '学号', '个人邮箱', '联系方式']
export const steps = ['学校资料', '微信与 QQ', 'AI 设置', '已有学分']
export const uid = () => crypto.randomUUID()
export const clone = (o) => structuredClone(o)
export const now = () => new Date().toISOString()
export const colors = ['#167cff', '#56a8ff', '#35cd91', '#9461ff']
export const categories = ['校园活动', '志愿服务', '线上创作']
export function initial() {
  return {
    schema: 1,
    setup: true,
    step: 0,
    school: '',
    schools: [],
    prefs: { colors, reduce: false, solid: false, tray: false },
    models: {},
    groups: [],
  }
}
export function school(db, name = db.school) {
  let s = db.schools.find((x) => x.name === name)
  if (!s) {
    s = {
      id: uid(),
      name,
      profile: { 学校: name },
      events: [],
      history: [],
      notices: [],
      entries: [],
      bases: [],
      versions: [],
      tasks: [],
      files: [],
      inbox: [],
    }
    db.schools.push(s)
  }
  return s
}
export function profile(db, p) {
  const old = school(db),
    name = (p.学校 || '').trim()
  if (!old.name && name && !db.schools.some((s) => s.name === name)) {
    old.name = name
  }
  db.school = name
  const s = school(db)
  if (old !== s) return
  s.profile = Object.fromEntries(profileFields.map((k) => [k, k === '学校' ? name : String(p[k] || '')]))
}
export function advance(db, skipAll = false) {
  if (skipAll || db.step === 3) {
    db.setup = false
    db.step = 0
  } else db.step++
}
export function notify(s, type, id, title, eventId = id) {
  if (!['新活动', 'AI 完成', 'AI 失败', '等待付费授权'].includes(type)) return
  if (!s.notices.some((n) => n.type === type && n.id === id))
    s.notices.unshift({ id, eventId, type, title, time: now(), read: false })
}
export function recover(db) {
  for (const s of db.schools)
    for (const t of s.tasks)
      if (t.state === '生成中') {
        t.state = '中断待核对'
        t.error = '上次运行中断，未自动重试。请先核对服务记录。'
        notify(s, 'AI 失败', t.id, t.title, t.eventId)
      }
  return db
}
export function validate(db) {
  if (db?.schema !== 1 || !Array.isArray(db.schools)) throw Error('数据格式不兼容')
  for (const s of db.schools) {
    for (const k of [
      'events',
      'entries',
      'bases',
      'tasks',
      'files',
      'versions',
      'notices',
      'history',
      'inbox',
    ])
      if (!Array.isArray(s[k])) throw Error('备份不完整')
  }
  return db
}
export function restorePlan(current, incoming) {
  validate(incoming)
  const db = clone(current),
    summary = []
  for (const other of incoming.schools) {
    let s = db.schools.find((x) => x.name === other.name)
    if (!s) {
      db.schools.push(clone(other))
      summary.push((other.name || '未命名学校') + ' · 新增整份档案')
      continue
    }
    if (
      s.id !== other.id &&
      ['events', 'entries', 'bases', 'versions', 'files', 'tasks'].some((k) => s[k].length)
    ) {
      summary.push((s.name || '未命名学校') + ' · 档案编号不同，跳过')
      continue
    }
    if (s.id !== other.id) {
      db.schools[db.schools.indexOf(s)] = clone(other)
      summary.push('恢复到空档案')
      continue
    }
    let n = 0,
      ignored = 0
    for (const k of [
      'events',
      'entries',
      'bases',
      'tasks',
      'files',
      'versions',
      'notices',
      'history',
      'inbox',
    ]) {
      for (const r of other[k]) {
        if (
          s[k].some((a) => a.id === r.id && (k !== 'notices' || r.type === a.type)) ||
          (k === 'bases' && s.bases.some((b) => b.track === r.track && b.unit === r.unit)) ||
          (k === 'entries' &&
            (s.entries.some((b) => b.key === r.key) ||
              s.bases.some((b) => b.track === r.track && b.unit === r.unit && b.until >= r.date))) ||
          (k === 'bases' &&
            s.entries.some((b) => b.track === r.track && b.unit === r.unit && r.until >= b.date))
        ) {
          ignored++
          continue
        }
        s[k].push(clone(r))
        n++
      }
    }
    summary.push(
      (s.name || '未命名学校') + ' · 新增 ' + n + ' 条，保留本机或跳过冲突 ' + ignored + ' 条',
    )
  }
  return { db, summary }
}
