import { consolidate } from './core/candidates.mjs'
import { decodePage, displacement, mergeMessages, Strip } from './core/pages.mjs'
import { marks, locateMark } from './progress.mjs'
import { likelyNotice, timeAnchor } from './core/recognition.mjs'
import { scanCodes } from './core/qr.mjs'
const week = 168 * 3600000
const normalized = (t) => t.normalize('NFKC').replace(/\s/gu, '')
const onScreen = (row, frame) => Math.abs((row.x + row.right - frame.w) / 2) < (14 * frame.dpi) / 96
export function lastRecords(db, rule, now) {
  const s = db.schools?.find((s) => s.name === db.school)
  const sources = (s?.events || [])
    .flatMap((e) => e.sources || [])
    .filter(
      (m) =>
        m.window &&
        (m.provider || 'wechat') === (rule.provider || 'wechat') &&
        m.group === rule.group &&
        m.account === rule.account &&
        !m.truncated &&
        m.text?.length >= 32,
    )
  const saved = sources.map((m) => Date.parse(m.received)).filter((n) => n > 0 && n <= now)
  const latest = saved.length ? Math.max(...saved) : null
  // A saved item is a landmark, not proof that every intermediate message was read.
  return {
    since: rule.cursor && rule.cursor <= now ? rule.cursor : Math.min(now - week, latest || now),
    known: new Set(
      sources.map((x) => JSON.stringify([normalized(x.text), x.published || '', x.qr || ''])),
    ),
  }
}
function hasBoundary(frame, now, since, page) {
  const lines =
    frame.method === 'text'
      ? frame.messages
      : frame.lines
          .filter((l) => {
            if (!onScreen(l, frame)) return false
            // A centered date inside a message is not a publication marker.
            const x = Math.round((59 * frame.dpi) / 96),
              y = Math.floor((l.y + l.bottom) / 2)
            const j = (y * frame.w + x) * 4
            return ![240, 238, 238].every((v, k) => Math.abs(page.pixels[j + k] - v) <= 2)
          })
          .map((l) => l.text)
  return lines.some((v) => timeAnchor(v, now, since) === 'old')
}
const check = (signal) => {
  if (signal.aborted) throw Error('gone')
}
export async function catchUp({
  call,
  process,
  signal,
  rule,
  lease,
  progress,
  now = Date.now(),
  known = new Set(),
  since = now - week,
  maxPages = 36,
  refine = false,
  checkpoint,
  allowPaging = false,
  allowExpand = false,
}) {
  const incremental = !!checkpoint?.at
  let head,
    mark,
    clip = 0
  const report = {
    incremental,
    pages: 0,
    segments: 0,
    filtered: 0,
    qr: 0,
    joined: 0,
    gaps: 0,
    existing: 0,
    reason: '',
    since,
    phase: '定位目标',
    route: 'none',
    returned: false,
    folded: 0,
    expanded: 0,
  }
  let strip,
    text,
    lastDigest,
    method,
    route,
    moved = false,
    previous,
    matches = []
  const publish = (phase) => {
    report.phase = phase
    progress({ ...report })
  }
  const fetch = async (move, extra = {}) => {
    check(signal)
    const f = await call(
      {
        op: 'history',
        name: rule.group,
        provider: rule.provider,
        lease,
        move,
        route,
        allowPaging,
        allowExpand: allowPaging && allowExpand,
        ...extra,
      },
      signal,
    )
    check(signal)
    if (!f?.ok) throw Error(f?.code || 'unknown')
    if (!f.focusSame) throw Error('focus')
    if (route && route !== f.route) throw Error('changed')
    return f
  }
  async function latest(start, goal) {
    let last = start
    for (let i = 0; i < 40; i++) {
      const r = await fetch('latest', { last, shortStep: i === 0 && !goal })
      if (r.atBottom || (r.digest && r.digest === goal))
        return { ok: true, same: !!r.digest && r.digest === start }
      if (!r.digest) return { ok: false }
      last = r.digest
    }
    return { ok: false }
  }
  function collect(r) {
    if (!r?.ok) throw Error('ocr')
    report.segments += r.total
    report.filtered += r.filtered
    report.qr += r.qr
    for (const c of r.candidates) {
      if (pictures.has(c.text) && pictures.get(c.text).length) c.links = pictures.get(c.text)
      const key = normalized(c.text)
      if (!key) continue
      if (
        (c.links?.length ? c.links : ['']).some((link) =>
          known.has(JSON.stringify([key, c.published || '', link])),
        )
      ) {
        report.existing++
        continue
      }
      const duplicate = matches.find(
        (m) => m.key === key && (!m.published || !c.published || m.published === c.published),
      )
      if (duplicate) {
        duplicate.links = [...new Set([...duplicate.links, ...c.links])].slice(0, 4)
        duplicate.truncated = duplicate.truncated && c.truncated
        duplicate.published ||= c.published
        continue
      }
      if (c.joined) report.joined++
      matches.push({ ...c, key, history: true })
    }
  }
  const pictures = new Map()
  async function readPictures(f) {
    if (rule.provider !== 'qq' || route !== 'access' || !allowPaging || !report.located) return
    const cut = locateMark(f, checkpoint?.mark) || 0
    let old = false
    const queue = []
    for (let i = cut; i < f.messages.length; i++) {
      const t = f.messages[i],
        when = timeAnchor(t, now, since)
      if (when) {
        old = when === 'old'
        continue
      }
      const body = f.messages[i - 1]
      if (
        old ||
        i <= cut ||
        t !== '[图片]' ||
        body.length < 12 ||
        !likelyNotice(body) ||
        pictures.has(body) ||
        !/群|报名|扫码|扫描|二维码|登记|招募/.test(body)
      )
        continue
      queue.push(i)
    }
    for (const index of queue.reverse()) {
      check(signal)
      if (pictures.size >= 32) break
      const body = f.messages[index - 1]
      pictures.set(body, [])
      const result = await fetch('picture', { last: f.digest, pictureIndex: index })
      if (!result.pixels) continue
      const pixels = Buffer.from(result.pixels, 'base64')
      try {
        const links = scanCodes(pixels, result.w, result.h, true)
          .map((c) => c.link)
          .filter(Boolean)
        pictures.set(body, [...new Set(links)])
        report.qr += links.length
      } finally {
        pixels.fill(0)
      }
    }
  }
  const queue = []
  async function consume() {
    const r = await queue.shift()
    check(signal)
    collect(r)
  }
  async function flush() {
    check(signal)
    if (!strip && !text) return
    publish('整理通知')
    const frame = text ? { method: 'text', messages: text.slice(clip) } : strip.render()
    if (!text && clip) frame.clip = clip
    clip = 0
    if (queue.length) await consume()
    queue.push(
      Promise.resolve(process({ ...frame, history: true, now, since, refine }, rule, signal)).catch(
        () => ({ ok: false }),
      ),
    )
    if (!refine) await consume()
    strip?.clear()
    strip = null
    text = null
  }
  // Open only an identified incoming preview. An overlapping page may
  // contain the same preview again. Carry its text along with that bubble.
  async function unfold(f, page, previous, offset) {
    if (!f.folded || !allowPaging || !report.located || route !== 'window') return
    const boundary = locateMark(f, checkpoint?.mark)
    const markers = f.lines.filter((l) => onScreen(l, f) && timeAnchor(l.text, now, since) === 'old')
    page.folds = []
    for (const y of Array.isArray(f.folded) ? f.folded : [f.folded]) {
      if (!Number.isInteger(y) || y <= 0 || y >= f.h || y < boundary || markers.some((l) => l.y > y))
        continue
      const carried = previous?.folds?.find((m) => Math.abs(m.y + offset - y) < 6)
      if (carried) {
        page.folds.push({ ...carried, y })
        continue
      }
      const item = { y }
      page.folds.push(item)
      report.folded++
      if (!allowExpand || report.folded > 12) continue
      check(signal)
      publish('读取折叠通知')
      await new Promise((resolve) => setTimeout(resolve, 600))
      check(signal)

      const res = await call(
        {
          op: 'history',
          name: rule.group,
          lease,
          route,
          allowPaging: true,
          allowExpand: true,
          move: 'expand',
          last: f.digest,
          foldIndex: Array.isArray(f.folded) ? f.folded.indexOf(y) : 0,
        },
        signal,
      )
      check(signal)
      if (!res?.ok) throw Error(res?.code || 'changed')
      if (res.expanded && typeof res.text === 'string' && res.text.length <= 9000) {
        item.text = res.text
        report.expanded++
      } else {
        report.expandError = res.why || (res.hover ? 'hover' : 'unverified')
        if (res.why === 'open') report.readerOpen = true
      }
    }
  }
  async function append(f) {
    if (f.method === 'text') {
      report.expanded += Number.isInteger(f.expanded) ? f.expanded : 0
      await readPictures(f)
      if (text) {
        const combined = mergeMessages(text, f.messages)
        if (!combined) {
          report.gaps++
          await flush()
        } else text = combined
      }
      text ||= f.messages
    } else {
      const page = decodePage(f)
      let applied = false
      if (strip) {
        const d = displacement(strip.top, page)
        if (d === 0) {
          page.pixels.fill(0)
          return false
        }
        if (d == null) {
          // A delayed picture render can replace most of the common region.
          // Keep the pieces apart when even a fresh still cannot be aligned.
          const still = await fetch('peek')
          if (still.method === 'text') throw Error('changed')
          if (still.digest !== f.digest) {
            const retry = decodePage(still)
            const offset = displacement(strip.top, retry)
            if (offset > 0) {
              page.pixels.fill(0)
              retry.pixels.fill(0)
              return append(still)
            }
            retry.pixels.fill(0)
          }
          if (route === 'window' && allowPaging && report.bridges !== 3 && f.h >= 650) {
            // Revisit the overlap halfway between the two frames. Never guess an
            // offset from a uniform background or a repeated separator.
            report.bridges = (report.bridges || 0) + 1
            await fetch('latest', { shortStep: true, last: f.digest })
            const bridge = await fetch('peek')
            const mid = decodePage(bridge)
            const before = displacement(strip.top, mid)

            mid.pixels.fill(0)
            if (before > 0) {
              page.pixels.fill(0)
              return append(bridge)
            }
            page.pixels.fill(0)
            report.gaps++
            await flush()
            return append(bridge)
          }
          report.gaps++
          report.lastGap = report.pages
          await flush()
        } else if ((strip.height + d) * page.w > 10000000 || strip.pages.length >= 12) {
          // Keep the final page of each batch as context for the next one.
          const carry = { ...strip.top, pixels: Buffer.from(strip.top.pixels) }
          await flush()
          strip = new Strip(carry)
        }
        if (strip) {
          await unfold(f, page, strip.top, d)
          applied = true
          strip.prepend(page, d)
        }
      }
      if (!applied) await unfold(f, page)
      strip ||= new Strip(page)
    }
    report.pages++
    lastDigest = f.digest
    const cut = locateMark(f, checkpoint?.mark)
    if (cut !== undefined) {
      clip = cut
      report.reason = 'checkpoint'
    } else if (hasBoundary(f, now, since, strip?.top)) report.reason = 'boundary'
    return true
  }
  try {
    publish('检查独立群窗口')
    previous = await fetch('peek', checkpoint?.head ? { last: checkpoint.head } : {})
    route = report.route = previous.route || 'none'
    method = previous.method === 'text' ? 'text' : 'image'
    report.method = method
    if (!allowPaging && route !== 'none') throw Error('unsafe')
    if (route !== 'none') {
      publish('定位最新消息')
      const bottom = await latest(previous.digest)
      report.located = bottom.ok
      moved = true
      if (!bottom.same) previous = await fetch('peek', checkpoint?.head ? { last: checkpoint.head } : {})
      if (bottom.ok && checkpoint?.head && previous.digest === checkpoint.head) {
        return {
          report: {
            ...report,
            phase: '没有新消息',
            pages: 1,
            returned: true,
            reason: 'current',
            found: 0,
            priorGap: !!checkpoint.partial,
            folded: checkpoint.missed || 0,
          },
          candidates: [],
          head: checkpoint.head,
          mark: checkpoint.mark,
        }
      }
      if ((previous.method === 'text' ? 'text' : 'image') !== method) throw Error('changed')
    }
    if (previous.same) previous = await fetch('peek')
    head = previous.digest
    mark = marks(previous)
    await append(previous)
    if (report.located === false) report.reason = 'unlocated'
    if (route === 'none') report.reason = allowPaging ? 'unsupported' : 'visible'
    while (!report.reason && report.pages < Math.min(maxPages, 280)) {
      publish('向前查找通知')
      let f = await fetch('older', { last: lastDigest })
      if (f.same || f.digest === lastDigest) {
        // Some clients briefly keep the same frame while fetching older data.
        // Read again once without a second scroll before reporting an edge.
        f = await fetch('peek', { last: lastDigest })
      }
      if (f.same || f.digest === lastDigest) {
        report.reason = report.pages === 1 ? 'unchanged' : 'edge'
        break
      }
      if ((f.method === 'text' ? 'text' : 'image') !== method) throw Error('changed')
      if (!(await append(f))) {
        report.reason = report.pages === 1 ? 'unchanged' : 'edge'
        break
      }
      if (report.gaps >= 2) {
        report.reason = 'gap'
        break
      }
      if (matches.length >= 600) {
        report.reason = 'limit'
        break
      }
    }
    report.reason ||= 'limit'
    if (moved && !signal.aborted) {
      publish('返回最新消息')
      try {
        report.returned = (await latest(lastDigest, previous.digest)).ok
      } catch (error) {
        // No more reads once the user takes over. Keep already verified
        // batches for review, but never advance the cursor without a return.
        if (rule.provider !== 'qq' || error.message !== 'foreground' || signal.aborted) throw error
        report.returned = false
        report.interrupted = true
      }
    }
    await flush()
    if (queue.length) await consume()
    // Prefer a longer complete notification over the same clipped edge text.
    const unique = matches
      .filter(
        (a) =>
          !a.truncated ||
          a.key.length < 18 ||
          !matches.some((b) => b !== a && !b.truncated && b.key.includes(a.key)),
      )
      .map(({ key, ...c }) => c)
    const candidates = consolidate(unique)
    report.merged = matches.length - candidates.length
    report.found = candidates.length
    return { report: { ...report, phase: '检查结束' }, candidates, head, mark }
  } finally {
    strip?.clear()
  }
}
