import { inflateRawSync } from 'node:zlib'
// Keep only in-memory bands. The log, cursor and renderer never receive these pixels.
// Each row is compared inside the chat body, leaving avatars and scroll bars out.
function rows(frame) {
  const n = 40,
    { w, h, pixels } = frame,
    left = Math.round(w * 0.12),
    width = Math.floor(w * 0.74)
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 120 || h < 80 || pixels.length !== w * h * 4)
    throw Error('layout')
  const out = new Uint32Array(h)
  for (let y = 0; y < h; y++) {
    let v = 2166136261,
      ink = 0
    for (let i = 0; i < n; i++) {
      const offset = (y * w + left + Math.floor((i * width) / n)) * 4
      let q = 0
      for (let k = 0; k < 5; k++) q += pixels[offset + k * 4 + 1]
      if (q < 1100) ink++
      v = Math.imul(v ^ Math.floor(q / 32), 16777619)
    }
    if (ink) out[y] = v >>> 0
  }
  return out
}
// Small animation and fractional-DPI differences can affect every glyph.
// Compare vertical profiles of dark pixels in independent horizontal zones.
// A second plausible translation means the evidence is too weak.
function profile(page) {
  const { w, h, pixels } = page,
    bands = 7,
    ink = new Uint16Array(bands * h)
  for (let y = 0; y < h; y++)
    for (let i = 0; i < bands; i++) {
      let n = 0
      for (let x = Math.floor(w * (0.08 + i * 0.11)); x < w * (0.19 + i * 0.11); x += 3) {
        const v = pixels[(w * y + x) * 4 + 1]
        if (v < 202) n += Math.floor((222 - v) / 15)
      }
      ink[y * bands + i] = n
    }
  return ink
}
function aligned(a, b, min) {
  const x = (a.profile ??= profile(a)),
    y = (b.profile ??= profile(b))
  let best = []
  for (let d = 0; d <= a.h - min; d++) {
    let diff = 0,
      total = 0,
      n = 0,
      changes = 0,
      prev = -1
    for (let i = 6; i < a.h - d - 6; i += 2) {
      let mass = 0
      for (let j = 0; j < 7; j++) {
        const u = x[i * 7 + j],
          v = y[(i + d) * 7 + j]
        mass += u + v
        diff += Math.abs(u - v)
      }
      if (mass > 30) {
        n++
        if (Math.abs(mass - prev) > 20) changes++
      }
      prev = mass
      total += mass
    }
    if (n >= 16 && changes >= 10 && total > 3500 && diff / total < 0.33)
      best.push({ d, error: diff / total })
  }
  best.sort((l, r) => l.error - r.error)
  const top = best[0]
  if (
    !top ||
    top.error > 0.22 ||
    best.some((p) => Math.abs(p.d - top.d) > 3 && p.error < top.error + 0.095)
  )
    return null
  return top.d
}
export function displacement(previous, older) {
  if (previous.w !== older.w || previous.h !== older.h || previous.dpi !== older.dpi)
    throw Error('changed')
  const a = (previous.rows ??= rows(previous)),
    b = (older.rows ??= rows(older)),
    h = a.length
  // An offset must be supported by several distinct non-background scanlines.
  // Ambiguous matches (e.g. a repeated separator) must not join two notices.
  const matches = [],
    neighbors = []
  const min = Math.max(44, Math.floor(h * 0.13))
  for (let d = 0; d <= h - min; d++) {
    let agree = 0,
      disagree = 0,
      nearby = 0
    const distinct = new Set()
    for (let y = 5; y < h - d - 5; y += 2) {
      const x = a[y],
        z = b[y + d]
      if (!x && !z) continue
      if (x === z) {
        agree++
        if (distinct.size < 10) distinct.add(x)
      } else {
        disagree++
        if (x && x === b[y + d + 1]) {
          nearby++
          if (distinct.size < 10) distinct.add(x)
        }
      }
    }
    const ratio = agree / (agree + disagree)
    if (agree >= 8 && distinct.size >= 5 && ratio >= 0.7)
      matches.push({ d, rank: ratio * Math.min(1, agree / 18) })
    // At fractional DPI, different text lines can round in opposite directions.
    // Require both offsets to have evidence and only accept a unique pair.
    if (agree >= 6 && nearby >= 6 && distinct.size >= 8 && (agree + nearby) / (agree + disagree) >= 0.79)
      neighbors.push(nearby > agree ? d + 1 : d)
  }
  matches.sort((a, b) => b.rank - a.rank)
  if (!matches.length || (matches[1] && matches[1].rank > matches[0].rank - 0.1)) {
    if (!matches.length && neighbors.length === 1) return neighbors[0]
    // Require several independent OCR anchors with one consistent displacement.
    const anchors = new Map()
    for (const line of previous.lines) {
      const key = line.text.replace(/\s/g, '')
      if (key.length < 4 || anchors.has(key)) continue
      const hits = older.lines.filter(
        (l) => Math.abs(l.x - line.x) < 3 && l.text.replace(/\s/g, '') === key,
      )
      if (hits.length === 1) anchors.set(key, hits[0].y - line.y)
    }
    const votes = [...anchors.values()].sort((a, b) => a - b)
    if (votes.length < 3) return aligned(previous, older, min)
    const d = votes[Math.floor(votes.length / 2)]
    if (d < 0 || d > h - min || votes.filter((v) => Math.abs(v - d) <= 1).length < votes.length * 0.82)
      return aligned(previous, older, min)
    return d
  }
  return matches[0].d
}
export function decodePage(frame) {
  const input = Buffer.from(frame.pixels || '', 'base64')
  const pixels = frame.compressed ? inflateRawSync(input, { maxOutputLength: 50_000_000 }) : input
  if (pixels.length !== frame.w * frame.h * 4) throw Error('layout')
  return { w: frame.w, h: frame.h, dpi: frame.dpi, lines: frame.lines || [], pixels }
}
export class Strip {
  constructor(p) {
    this.pages = [{ p, start: 0 }]
    this.w = p.w
    this.dpi = p.dpi
    this.height = p.h
    this.top = p
  }
  prepend(p, d) {
    if (!Number.isInteger(d) || d <= 0 || d >= p.h || this.w !== p.w || this.top.h !== p.h)
      throw Error('layout')
    this.pages.unshift({ p, start: this.pages[0].start - d })
    this.top = p
    this.height += d
  }
  render() {
    const w = this.w,
      h = this.height,
      pixels = Buffer.alloc(w * h * 4),
      folds = [],
      lines = []
    const origin = this.pages[0].start
    for (const [index, { p, start }] of this.pages.entries()) {
      const y = start - origin
      // Cut at the midpoint of the shared region, away from clipped glyphs.
      const from = index ? Math.floor((this.pages[index - 1].start + p.h - start) / 2) : 0
      const to =
        index + 1 < this.pages.length ? Math.floor((this.pages[index + 1].start + p.h - start) / 2) : p.h
      p.pixels.copy(pixels, (y + from) * w * 4, from * w * 4, to * w * 4)
      for (const fold of p.folds || []) {
        if (!fold.text) continue
        const at = y + fold.y
        if (!folds.some((m) => Math.abs(m.y - at) < 6)) folds.push({ y: at, text: fold.text })
      }
      for (const row of p.lines) {
        const mid = (row.y + row.bottom) / 2
        if (mid >= from && mid < to) lines.push({ ...row, y: y + row.y, bottom: y + row.bottom })
      }
    }
    const frame = {
      w,
      h,
      lines,
      folds,
      dpi: this.dpi,
      pixels: pixels.toString('base64'),
      seams: this.pages
        .slice(1)
        .map((x, i) => Math.floor((x.start + this.pages[i].start + x.p.h) / 2) - origin),
    }
    pixels.fill(0)
    return frame
  }
  clear() {
    for (const { p } of this.pages) p.pixels.fill(0)
    this.pages = []
  }
}
// Virtualized text lists can return part of the same history on consecutive reads.
export function mergeMessages(latest, older) {
  const tail = latest.slice(0, 180)
  for (let n = Math.min(tail.length, older.length); n >= 1; n--) {
    if (older.at(-n) !== tail[0]) continue
    if (n === 1 && tail[0].length < 16) continue
    if (older.slice(-n).every((x, j) => x === tail[j])) return [...older.slice(0, -n), ...latest]
  }
  return null
}
