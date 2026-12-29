import path from 'node:path'
import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { consolidate } from './core/candidates.mjs'
import { writeAtomic } from './store.mjs'
export const week = 168 * 3600000
export const fingerprint = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
export const itemKey = (c) =>
  fingerprint([c.text.normalize('NFKC').replace(/\s/gu, ''), c.published || '', c.links || []])
export const scope = (db, r) =>
  fingerprint([
    db.schools?.find((s) => s.name === db.school)?.id || db.school,
    ...(r.provider === 'qq' ? ['qq'] : []),
    r.account,
    r.group,
    r.include || '',
    r.exclude || '',
    r.allow || '',
    r.deny || '',
  ])
// This store is independent of records.json and is never exported as a
// transferable grant. A saved position and its unhandled activities are one write.
export class SyncShelf {
  constructor(root, protection) {
    this.dir = path.join(root, '同步进度')
    this.protection = protection
    this.tail = Promise.resolve()
  }
  filename(key) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error('unsafe')
    return path.join(this.dir, key + '.bin')
  }
  async load(key) {
    await this.tail
    const file = this.filename(key)
    if (!fs.existsSync(file)) return {}
    try {
      if (fs.statSync(file).size > 24 * 1024 * 1024) throw Error()
      const { result } = await this.protection.decryptStringAsync(fs.readFileSync(file))
      const payload = JSON.parse(result)
      if (payload.version !== 1 || payload.key !== key || !Array.isArray(payload.data.pending))
        throw Error()
      return payload.data
    } catch {
      throw Error('shelf')
    }
  }
  save(key, data, signal) {
    const text = JSON.stringify({ version: 1, key, data })
    const task = this.tail.then(async () => {
      if (signal?.aborted) throw Error('gone')
      try {
        if (Buffer.byteLength(text) > 20 * 1024 * 1024) throw Error()
        const bytes = await this.protection.encryptStringAsync(text)
        if (signal?.aborted) throw Error()
        fs.mkdirSync(this.dir, { recursive: true })
        writeAtomic(this.filename(key), bytes)
      } catch {
        throw Error(signal?.aborted ? 'gone' : 'shelf')
      }
    })
    this.tail = task.catch(() => {})
    return task
  }
  async forget(key) {
    await this.tail
    const file = this.filename(key)
    if (fs.existsSync(file)) fs.unlinkSync(file)
  }
}
export function combine(previous, candidates) {
  const prior = previous.pending || []
  const seen = new Set([...(previous.seen || []), ...prior.map(itemKey)])
  const added = []
  for (const c of candidates) {
    const k = itemKey(c)
    if (seen.has(k)) continue
    seen.add(k)
    added.push({ ...c, id: randomUUID() })
  }
  if (!added.length) return { pending: prior, seen: [...seen].slice(-1600), added: 0 }
  if (added.length > 1800) throw Error('capacity')
  const existing = new Set(prior.map((c) => c.id))
  const pending = consolidate([...prior, ...added])
  if (pending.length > 600) throw Error('capacity')
  const fresh = pending.filter((c) => !existing.has(c.id))
  return {
    pending: [...fresh, ...pending.filter((c) => existing.has(c.id))],
    seen: [...seen].slice(-1600),
    added: fresh.length,
  }
}
// Only irreversible fingerprints of a handful of lines are kept as markers.
// Timestamp-less items are not assigned invented publication times.
const lineKey = (t) => fingerprint(t.normalize('NFKC').replace(/\s/gu, '')).slice(0, 24)
export function marks(frame) {
  if (frame.method === 'text')
    return frame.messages
      .filter((t) => t.length >= 8)
      .slice(-6)
      .map(lineKey)
  return frame.lines
    .filter(
      (l) => l.bottom < frame.h - 3 && l.text.replace(/\s/g, '').length >= 5 && l.y > frame.h * 0.27,
    )
    .slice(-10)
    .map((l) => ({ id: lineKey(l.text), y: Math.round(l.y - frame.h), x: Math.round(l.x) }))
}
export function locateMark(frame, mark) {
  if (!mark?.length) return
  if (frame.method === 'text') {
    if (mark.length < 2 || typeof mark[0] !== 'string') return
    const selected = frame.messages.map((t, i) => [lineKey(t), i, t.length]).filter((m) => m[2] >= 8)
    const end = selected.findLastIndex(
      ([, i], j) =>
        j >= mark.length - 1 && mark.every((k, n) => k === selected[j - mark.length + 1 + n][0]),
    )
    if (end >= 0) return selected[end][1] + 1
    return
  }
  if (mark.length < 3 || !mark[0]?.id) return
  const lines = frame.lines
    .filter((l) => l.text.replace(/\s/g, '').length >= 5)
    .map((l) => ({ ...l, id: lineKey(l.text) }))
  const positions = []
  for (const m of mark) {
    const found = lines.filter((l) => l.id === m.id && Math.abs(l.x - m.x) < 4)
    if (found.length === 1) positions.push({ id: m.id, pos: found[0].y - m.y })
  }
  for (const { pos } of positions) {
    const support = new Set(positions.filter((p) => Math.abs(p.pos - pos) <= 3).map((p) => p.id))
    if (support.size >= 3 && support.size >= positions.length * 0.8 && pos > 0 && pos <= frame.h + 3)
      return pos
  }
}
