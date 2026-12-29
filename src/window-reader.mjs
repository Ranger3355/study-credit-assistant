import { deflateRaw } from 'node:zlib'
import { promisify } from 'node:util'
import { frameSession } from './frame-session.mjs'
import { execFile } from 'node:child_process'
import { Worker } from 'node:worker_threads'
import { randomUUID, createHash } from 'node:crypto'
import path from 'node:path'
import { readArchive } from './raw-sync.mjs'
import { scope, combine, week } from './progress.mjs'
import { catchUp, lastRecords } from './catchup.mjs'
import { words } from './core/sources.mjs'
import { overlap } from './core/chat.mjs'
import { noticeParts } from './core/recognition.mjs'
import { extractCachedFile } from './wechat-file-extract.mjs'

const stamp = (m) =>
  createHash('sha256')
    .update(JSON.stringify([m.published || '', m.text, m.links]))
    .digest('hex')

export function native(request, signal) {
  return new Promise((resolve) => {
    const fail = () => resolve({ ok: false, code: 'unknown' })
    const child = execFile(
      path.join(__dirname, 'GroupReader.exe'),
      [],
      {
        windowsHide: true,
        timeout: 19500,
        maxBuffer: 48 * 1024 * 1024,
        encoding: 'utf8',
        signal,
      },
      (error, data) => {
        if (error) return fail()
        try {
          resolve(JSON.parse(data))
        } catch {
          fail()
        }
      },
    )
    child.stdin.on('error', fail)
    child.stdin.end(JSON.stringify(request) + '\n', 'utf8')
  })
}
const encode = promisify(deflateRaw)
export async function resolveFileCandidates(result, signal, lookup = extractCachedFile) {
  const fileEntries = [...(result?.candidates || []), ...(result?.fileCards || [])].filter(
    (candidate) => candidate.file && candidate.fileName,
  )
  if (!result?.ok || !fileEntries.length) return result
  const candidates = [],
    seenFiles = new Set()
  for (const candidate of [...(result.candidates || []), ...(result.fileCards || [])]) {
    const isFile = candidate.file && candidate.fileName
    if (isFile) {
      const key = JSON.stringify([candidate.fileName, candidate.published || '', candidate.text])
      if (seenFiles.has(key)) continue
      seenFiles.add(key)
    }
    if (!isFile) {
      candidates.push(candidate)
      continue
    }
    if (signal.aborted) throw Error('gone')
    let cached
    try {
      cached = await lookup(candidate.fileName)
    } catch {
      cached = { found: false, reason: 'error' }
    }
    if (!cached.found) {
      if (!candidate.pendingFile) candidates.push({ ...candidate, fileLookup: 'missing' })
      continue
    }
    if (!cached.parsed) {
      if (!candidate.pendingFile)
        candidates.push({ ...candidate, fileLookup: cached.reason || 'unparsed' })
      continue
    }
    const source = [candidate.text, cached.text].filter(Boolean).join('\n').slice(0, 50000)
    const parts = noticeParts(source, { file: true })
    const accepted = parts.length ? parts : candidate.pendingFile ? [] : [candidate.text]
    const keys = new Set()
    for (const text of accepted) {
      const key = text.replace(/\s+/g, '')
      if (!key || keys.has(key)) continue
      keys.add(key)
      candidates.push({
        ...candidate,
        text,
        pendingFile: false,
        fileParsed: true,
        filePages: cached.pages || 1,
        fileLookup: 'parsed',
      })
    }
  }
  return { ...result, candidates, fileCards: [] }
}

export async function processFrame(frame, rule, signal) {
  if (frame.refine && frame.pixels && frame.lines?.length) {
    const pixels = Buffer.from(frame.pixels, 'base64')
    const x = Math.round((59 * frame.dpi) / 96)
    const lines = frame.lines.filter((l) => {
      const j = (Math.floor((l.y + l.bottom) / 2) * frame.w + x) * 4
      return (
        l.x >= x - 5 &&
        l.right < frame.w - (36 * frame.dpi) / 96 &&
        l.y >= 0 &&
        l.bottom <= frame.h &&
        [240, 238, 238].every((v, k) => Math.abs(pixels[j + k] - v) <= 3)
      )
    })
    if (lines.length) {
      const data = (await encode(pixels, { level: 1 })).toString('base64')
      pixels.fill(0)
      if (signal.aborted) throw Error('gone')
      const result = await native({ op: 'refine', w: frame.w, h: frame.h, data, lines }, signal)
      if (!result.ok || result.lines.length !== lines.length) throw Error('ocr')
      result.lines.forEach((r, i) => Object.assign(lines[i], r))
    }
  }
  if (signal.aborted) throw Error('gone')
  const result = await new Promise((resolve) => {
    const worker = new Worker(path.join(__dirname, 'window-worker.cjs'), { workerData: { frame, rule } })
    const finish = (result) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      worker.terminate()
      resolve(result)
    }
    const stop = () => finish({ ok: false, code: 'ocr' })
    const timer = setTimeout(stop, 14500)
    signal.addEventListener('abort', stop, { once: true })
    worker.once('error', stop)
    worker.once('message', finish)
  })
  return resolveFileCandidates(result, signal)
}
export const reasons = {
  format: '单群原文格式或时间不完整，请核对 TXT 或 ChatLab 文件。',
  source: '原文的群名、平台或群编号与所选来源不符，已停止。',
  file: '单群原文不可读取、正在变动或超过 32 MB，请检查文件后重试。',
  clock: '系统时间早于已保存进度，请核对日期。',
  shelf: '同步进度暂时无法安全保存或读取。本次没有覆盖旧进度。',
  capacity: '待处理候选过多。请先整理待确认通知，进度未推进。',
  unsupported: '该窗口没有响应翻页请求，已停止。',
  foreground: '检测到正在使用目标群，已停止。请切回学分助手后重试。',
  pending: '请先处理或主动清空上次未保存的候选。',
  missing: '未找到完全同名的独立群窗口。请双击目标群重新打开并确认。',
  multiple: '存在同名窗口，已停止。请只保留本人授权的一个独立群窗口。',
  changed: '群窗口、进程或尺寸已变化，请重新确认。',
  version: '此窗口未提供可验证的读取能力，请检查窗口布局或改用原文文件。',
  minimized: '群窗口最小化，当前暂停。还原同一窗口后重试。',
  noSize: '请核对群窗口尺寸，过大或过小均会暂停。',
  unsafe: '名称无法安全定位，请核对独立群窗口完整名称。',
  layout: '无法确定消息区与输入区边界，已停止识别。请检查浅色主题或窗口布局。',
  blank: '该窗口暂时无法单独读取。',
  language: '未检测到 Windows 简体中文 OCR，请检查语言选项中的光学字符识别组件。',
  ocr: '本机识别失败或超时，未启用其他服务。',
  unknown: '读取组件未就绪，请检查系统版本和应用权限。',
  focus: '读取期间前台窗口变化。结果已丢弃，请重试。',
  locked: '锁屏或休眠已终止读取，请重新确认窗口。',
  gone: '授权已失效。请核对账号、学校和群。',
}
const signature = (db, i) => JSON.stringify([db.school, db.groups[i]])
const activeRule = (db, i) => {
  if (!Number.isInteger(i)) return
  const rule = db.groups[i]
  if (
    !rule?.account?.trim() ||
    !rule?.group?.trim() ||
    !rule.selected ||
    words(rule.allow).length ||
    words(rule.deny).length
  )
    return
  return rule
}
export class WindowMonitor {
  constructor(emit, call = native, process = processFrame) {
    this.emit = emit
    this.call = call
    this.process = process
    this.sessions = new Map()
    this.paused = false
  }
  validate(db) {
    for (const [i, s] of this.sessions)
      if (s.key !== signature(db, i) || (!s.fromFile && !activeRule(db, i))) this.stop(i)
  }
  current(i) {
    const s = this.sessions.get(i)
    if (!s) return null
    return {
      active: !s.ended,
      watch: s.watch,
      saved: !!s.cache,
      history: s.history,
      busy: s.busy,
      error: s.error,
      seen: s.seen,
      method: s.method,
      unchanged: s.unchanged,
      total: s.total,
      filtered: s.filtered,
      qr: s.qr,
      candidates: s.candidates,
      skipped: s.skipped,
      key: s.key,
    }
  }
  stop(i, reason) {
    const s = this.sessions.get(i)
    if (!s) return
    clearTimeout(s.timer)
    s.ctrl.abort()
    if (reason)
      Object.assign(s, {
        error: reasons[reason],
        ended: true,
        busy: false,
        watch: false,
        lease: null,
        last: null,
        candidates: [],
        history: undefined,
        cache: undefined,
        removed: new Set(),
        lastIds: [],
      })
    else this.sessions.delete(i)
    this.emit()
  }
  clear(reason) {
    for (const i of [...this.sessions.keys()]) this.stop(i, reason)
  }
  create(db, i, watch, fromFile = false) {
    this.stop(i)
    const rule =
      fromFile && db.groups[i]?.selected && db.groups[i].group && db.groups[i].account
        ? db.groups[i]
        : activeRule(db, i)
    if (!rule || this.paused) throw Error(reasons.gone)
    const s = {
      ctrl: new AbortController(),
      key: signature(db, i),
      fromFile,
      rule,
      watch: watch === true,
      busy: false,
      candidates: [],
      removed: new Set(),
      lastIds: [],
      total: 0,
      filtered: 0,
      qr: 0,
      skipped: 0,
    }
    this.sessions.set(i, s)
    return s
  }
  async start(db, i, watch) {
    this.create(db, i, watch)
    return this.scan(i)
  }
  async resume(db, i) {
    const prev = this.sessions.get(i)
    if (prev?.busy || prev?.watch || prev?.candidates.length || this.paused) throw Error(reasons.pending)
    const s = this.create(db, i, false, true),
      key = scope(db, s.rule)
    s.busy = true
    try {
      const cache = await this.shelf.load(key)
      if (s.ctrl.signal.aborted || this.paused) return
      s.cache = cache
      s.shelfKey = key
      s.candidates = cache.pending || []
      s.history = { phase: '上次待处理', route: 'saved', reason: 'saved', found: s.candidates.length }
    } finally {
      s.busy = false
      this.emit()
    }
  }
  async fileHistory(db, i, file) {
    const prior = this.sessions.get(i)
    if (!this.shelf || prior?.busy || prior?.watch || (prior?.candidates?.length && !prior.cache))
      throw Error(reasons.pending)
    const s = this.create(db, i, false, true)
    s.busy = true
    s.history = { phase: '读取单群原文', route: 'file' }
    this.emit()
    const { signal } = s.ctrl,
      started = Date.now()
    try {
      const key = scope(db, s.rule)
      const previous = await this.shelf.load(key)
      if (signal.aborted) return
      const target = file || previous.file?.path
      if (!target) throw Error('file')
      const result = await readArchive(target, s.rule, previous.file, signal)
      if (signal.aborted) return
      const combined = combine(previous, result.candidates)
      const next = { ...previous, file: result.file, pending: combined.pending, seen: combined.seen }
      await this.shelf.save(key, next, signal)
      if (signal.aborted) return
      s.cache = next
      s.shelfKey = key
      Object.assign(s, {
        method: '单群原文',
        candidates: combined.pending,
        seen: new Date().toISOString(),
        total: result.report.segments,
        filtered: result.report.filtered,
        qr: 0,
        history: {
          ...result.report,
          existing: result.candidates.length - combined.added,
          added: combined.added,
          committed: true,
          elapsed: Date.now() - started,
        },
      })
    } catch (e) {
      if (!signal.aborted) this.stop(i, Object.hasOwn(reasons, e.message) ? e.message : 'format')
    } finally {
      if (!signal.aborted) {
        s.busy = false
        this.emit()
      }
    }
  }
  async history(db, i, allowPaging = false, deep = false, expand = false) {
    const prior = this.sessions.get(i)
    if (prior?.busy || prior?.watch || (prior?.candidates.length && (!prior.cache || !allowPaging)))
      throw Error(reasons.pending)
    if ([...this.sessions.values()].some((s) => s.busy && s.history)) throw Error('已有同步正在进行')
    const s = this.create(db, i, false)
    s.busy = true
    s.history = { phase: '检查授权', pages: 0 }
    const { signal } = s.ctrl
    this.emit()
    try {
      const started = Date.now()
      const key = scope(db, s.rule)
      const cache = allowPaging && this.shelf ? await this.shelf.load(key) : undefined
      if (signal.aborted) return
      const old = cache?.window
      if (old?.at > started) throw Error('clock')
      const checkpoint = !deep && old && !(expand && old.missed) && old.at <= started ? old : undefined
      const binding = await this.call(
        { op: 'bind', name: s.rule.group, provider: s.rule.provider },
        signal,
      )
      if (signal.aborted) return
      if (!binding.ok || !binding.lease) throw Error(binding.code || 'unknown')
      if (binding.minimized) throw Error('minimized')
      s.lease = binding.lease
      const now = Date.now()
      if (this.call === native) s.stream = frameSession(signal)
      const { report, candidates, head, mark } = await catchUp({
        refine: !!s.stream,
        now,
        maxPages: deep === true ? 280 : 200,
        allowPaging: allowPaging === true,
        allowExpand: allowPaging === true && expand === true,
        ...lastRecords(db, s.rule, now),
        since: checkpoint?.at || now - week,
        checkpoint,
        rule: s.rule,
        lease: s.lease,
        call: s.stream?.call || this.call,
        process: this.process,
        signal,
        progress: (state) => {
          if (signal.aborted) return
          s.history = state
          this.emit()
        },
      })
      if (signal.aborted) return
      report.elapsed = Date.now() - started
      let items = candidates.slice(0, 100).map((c) => ({ ...c, id: randomUUID() }))
      if (cache) {
        const combined = combine(cache, candidates)
        const next = { ...cache, pending: combined.pending, seen: combined.seen }
        const closed = ['boundary', 'checkpoint', 'current'].includes(report.reason)
        const missed = report.folded - report.expanded
        if (
          report.located &&
          report.returned &&
          report.gaps === 0 &&
          closed &&
          head &&
          (!expand || !missed)
        ) {
          next.window = { at: now, head, mark, missed: missed || (!deep && old?.missed) || 0 }
        }
        report.committed = !!next.window && next.window.at === now
        report.added = combined.added
        await this.shelf.save(key, next, signal)
        if (signal.aborted) return
        s.cache = next
        s.shelfKey = key
        items = combined.pending
      }
      Object.assign(s, {
        history: report,
        method:
          report.method === 'text'
            ? s.rule.provider === 'qq'
              ? 'QQ 原文'
              : '微信原文'
            : '本机中文识别',
        total: report.segments,
        filtered: report.filtered,
        qr: report.qr,
        skipped: cache ? 0 : Math.max(0, candidates.length - 100),
        seen: new Date().toISOString(),
        lease: null,
        candidates: items,
      })
    } catch (error) {
      if (!signal.aborted)
        this.stop(i, Object.hasOwn(reasons, error.message) ? error.message : 'unknown')
    } finally {
      s.stream?.close()
      if (!signal.aborted) {
        s.busy = false
        this.emit()
      }
    }
  }
  drop(i, id) {
    const s = this.sessions.get(i)
    if (!s) return
    const dropped = s.candidates.find((c) => c.id === id)
    if (dropped) {
      s.removed.add(stamp(dropped))
      if (s.removed.size > 300) s.removed.delete(s.removed.values().next().value)
    }
    s.candidates = s.candidates.filter((c) => c.id !== id)
    if (s.cache) {
      s.cache.pending = s.candidates
      this.shelf.save(s.shelfKey, s.cache).catch(() => {
        s.error = reasons.shelf
        this.emit()
      })
    }
    this.emit()
  }
  async discard(i) {
    const s = this.sessions.get(i)
    if (s?.busy) throw Error(reasons.pending)
    if (s?.cache) await this.shelf.save(s.shelfKey, { ...s.cache, pending: [] })
    if (this.sessions.get(i) === s) this.stop(i)
  }
  async scan(i) {
    const s = this.sessions.get(i)
    if (!s || s.ended || s.busy || s.history || this.paused) return
    clearTimeout(s.timer)
    s.busy = true
    this.emit()
    const { signal } = s.ctrl,
      name = s.rule.group
    try {
      if (!s.lease) {
        const binding = await this.call({ op: 'bind', name, provider: s.rule.provider }, signal)
        if (signal.aborted) return
        if (!binding.ok || !binding.lease) return this.stop(i, binding.code || 'unknown')
        s.lease = binding.lease
      }
      const frame = await this.call(
        { op: 'read', name, provider: s.rule.provider, lease: s.lease, last: s.last },
        signal,
      )
      if (signal.aborted) return
      if (!frame.ok) {
        if (['minimized', 'layout', 'blank'].includes(frame.code)) {
          s.error = reasons[frame.code]
          return
        }
        return this.stop(i, frame.code || 'unknown')
      }
      if (!frame.focusSame) {
        s.error = reasons.focus
        return
      }
      s.error = ''
      s.unchanged = frame.same
      if (!frame.same) {
        const r = await this.process(frame, s.rule, signal)
        if (signal.aborted) return
        if (!r.ok) {
          s.error = reasons.ocr
          return
        }
        s.last = frame.digest
        s.method =
          frame.method === 'text'
            ? s.rule.provider === 'qq'
              ? 'QQ 原文'
              : '微信原文'
            : frame.lines?.some((x) => x.score >= 0.72)
              ? '本机中文模型'
              : 'Windows OCR'
        s.total = r.total
        s.filtered = r.filtered
        s.qr = r.qr
        const fresh = []
        for (const c of r.candidates) {
          if (s.removed.has(stamp(c))) continue
          const old = s.candidates.find(
            (m) => m.text === c.text && (!m.published || !c.published || m.published === c.published),
          )
          if (old) {
            old.links = [...new Set([...old.links, ...c.links])].slice(0, 4)
            fresh.push(old.id)
            continue
          }
          const prior = s.candidates.filter((x) => s.lastIds.includes(x.id) && !fresh.includes(x.id))
          const pairs = prior.map((p) => overlap(p, c) || overlap(c, p)).filter(Boolean)
          const next = { ...c, id: randomUUID() }
          if (pairs.length === 1) {
            // A new candidate keeps any edits to the earlier clip intact.
            const joined = pairs[0]
            if (s.removed.has(stamp(joined)) || s.candidates.some((x) => x.text === joined.text))
              continue
            Object.assign(next, joined)
            s.removed.add(stamp(c))
            if (s.removed.size > 300) s.removed.delete(s.removed.values().next().value)
          }
          fresh.push(next.id)
          s.candidates.unshift(next)
          if (s.candidates.length > 30) {
            s.skipped++
            s.candidates.pop()
          }
        }
        s.lastIds = fresh
      }
      s.seen = new Date().toISOString()
    } catch {
      if (!signal.aborted) this.stop(i, 'unknown')
    } finally {
      s.busy = false
      if (!signal.aborted) {
        if (s.watch && !s.ended) s.timer = setTimeout(() => this.scan(i), 5000)
        this.emit()
      }
    }
  }
}
