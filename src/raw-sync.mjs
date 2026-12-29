import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { readTranscriptFile } from './core/chat.mjs'
import { filter } from './core/sources.mjs'
import { likelyNotice } from './core/recognition.mjs'
import { splitNotices } from './core/notice.mjs'
import { fingerprint, week } from './progress.mjs'
const max = 32 * 1024 * 1024
const fail = () => {
  throw Error('format')
}
function decode(b) {
  try {
    return new TextDecoder('utf8', { fatal: true }).decode(b)
  } catch {
    fail()
  }
}
function parse(line) {
  try {
    return JSON.parse(line)
  } catch {
    fail()
  }
}
function header(data, rule) {
  const m = data?.meta
  if (
    !data?.chatlab?.version ||
    m?.type !== 'group' ||
    m.name !== rule.group ||
    !(rule.provider === 'qq' ? /^(qq|qqnt)$/i : /^(wechat|weixin|微信)$/i).test(m.platform)
  )
    throw Error('source')
  return fingerprint(['ChatLab', m.name, m.groupId || '', m.platform])
}
const localDate = (stamp) => new Date(stamp + 8 * 3600 * 1000).toISOString().slice(0, 19)
function parseChat(bytes, ext, rule, prev) {
  if (ext === '.txt') {
    const result = readTranscriptFile(bytes, rule)
    return {
      source: fingerprint([rule.provider === 'qq' ? 'qq-txt' : 'txt', rule.group]),
      skipped: result.skipped,
      total: result.total,
      list: result.items.map((m) => ({
        at: Date.parse(m.published + '+08:00'),
        text: m.text,
        id: fingerprint(m),
      })),
    }
  }
  const jsonl = ext === '.jsonl'
  let root,
    records,
    start = 0
  if (jsonl) {
    const eol = bytes.indexOf(10)
    if (eol < 0) fail()
    root = parse(decode(bytes.subarray(0, eol)))
    if (root?._type !== 'header') fail()
    const id = header(root, rule)
    if (prev?.source && id !== prev.source) throw Error('source')
    // Only parse appended records if all old bytes still match the last snapshot.
    if (
      prev?.length > 0 &&
      prev.length <= bytes.length &&
      bytes[prev.length - 1] === 10 &&
      prev.prefix === hashBytes(bytes.subarray(0, prev.length)) &&
      !rule.allow &&
      !rule.deny
    )
      start = prev.length
    records = decode(bytes.subarray(start || eol + 1))
      .split(/\r?\n/)
      .filter((x) => x.trim())
      .map(parse)
    if (records.some((x) => !['member', 'message'].includes(x?._type))) fail()
  } else {
    root = parse(decode(bytes))
    if (!Array.isArray(root?.messages)) fail()
    records = root.messages
  }
  const source = header(root, rule)
  if (prev?.source && source !== prev.source) throw Error('source')
  const members = new Map()
  for (const m of jsonl ? records.filter((x) => x._type === 'member') : root.members || []) {
    if (!m?.platformId) fail()
    members.set(m.platformId, m.groupNickname || m.accountName || '')
  }
  const list = []
  for (const m of records) {
    if (jsonl && m._type === 'member') continue
    if (
      !m ||
      typeof m.sender !== 'string' ||
      !Number.isSafeInteger(m.timestamp) ||
      m.timestamp < 1 ||
      m.timestamp > 9999999999 ||
      !Number.isInteger(m.type)
    )
      fail()
    if (m.groupId != null && String(m.groupId) !== String(root.meta.groupId)) throw Error('source')
    if (m.type === 0 && typeof m.content !== 'string') fail()
    const member = m.groupNickname || m.accountName || members.get(m.sender) || ''
    if (typeof member !== 'string') fail()
    list.push({
      at: m.timestamp * 1000,
      id: fingerprint([m.sender, m.timestamp, m.type, m.content]),
      text: m.type === 0 ? m.content : '',
      member,
    })
  }
  return { source, list, skipped: 0, append: !!start }
}
const hashBytes = (b) => createHash('sha256').update(b).digest('hex')
export function rawBatch(bytes, ext, rule, prev, now = Date.now()) {
  if (
    !['.json', '.jsonl', '.txt'].includes(ext) ||
    bytes.length > max ||
    !rule.selected ||
    !rule.account ||
    !rule.group
  )
    fail()
  const since = prev?.at ?? now - week
  if (since > now) throw Error('clock')
  const parsed = parseChat(bytes, ext, rule, prev)
  if (prev?.source && prev.source !== parsed.source) throw Error('source')
  if (parsed.skipped) throw Error('format')
  const candidates = [],
    edge = new Set(prev?.edge || []),
    seen = new Set()
  let at = since,
    fresh = 0,
    filtered = 0,
    future = false
  for (const row of parsed.list) {
    if (row.at > now) {
      future = true
      continue
    }
    if (row.at < since || (row.at === since && edge.has(row.id)) || seen.has(row.id)) continue
    fresh++
    seen.add(row.id)
    at = Math.max(at, row.at)
    let accepted = false
    if (row.text) {
      if (row.text.length > 50000) throw Error('format')
      for (const text of splitNotices(row.text)) {
        if (
          ext !== '.txt' &&
          filter(rule, { account: rule.account, group: rule.group, member: row.member, text }) !==
            '符合筛选'
        )
          continue
        if (!likelyNotice(text)) continue
        accepted = true
        candidates.push({
          text: text.slice(0, 9000),
          published: localDate(row.at),
          direct: true,
          history: true,
          file: true,
          links: [],
          truncated: text.length > 9000,
        })
      }
    }
    if (!accepted) filtered++
  }
  const current = new Set(at === since ? edge : [])
  for (const row of parsed.list) if (row.at === at) current.add(row.id)
  if (current.size > 5000) throw Error('capacity')
  return {
    candidates,
    file: {
      source: parsed.source,
      at,
      edge: [...current],
      length: future ? 0 : bytes.length,
      prefix: hashBytes(bytes),
    },
    report: {
      method: 'text',
      route: 'file',
      phase: '原文同步结束',
      reason: 'file',
      segments: fresh,
      filtered,
      found: candidates.length,
      pages: 0,
      gaps: 0,
      qr: 0,
      joined: 0,
      existing: 0,
      incremental: !!prev,
      since,
      append: !!parsed.append,
    },
  }
}
export async function readArchive(file, rule, previous, signal) {
  if (!path.isAbsolute(file) || file.startsWith('\\\\') || file.startsWith('//') || file.includes('\0'))
    throw Error('file')
  let bytes
  try {
    const a = await fs.lstat(file)
    if (!a.isFile() || a.isSymbolicLink() || a.size > max || a.size === 0) throw Error()
    bytes = await fs.readFile(file, { signal })
    const b = await fs.lstat(file)
    if (a.ino !== b.ino || a.size !== bytes.length || a.size !== b.size || a.mtimeMs !== b.mtimeMs)
      throw Error()
  } catch {
    throw Error('file')
  }
  try {
    const result = rawBatch(bytes, path.extname(file).toLowerCase(), rule, previous)
    result.file.path = file
    return result
  } finally {
    bytes.fill(0)
  }
}
