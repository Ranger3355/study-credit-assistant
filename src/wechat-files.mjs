import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const allowed = new Set(['pdf', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'txt', 'md', 'csv'])
const rootNames = new Set(['xwechat_files', 'WeChat Files', 'wechat_files'])
const candidateRoots = new Set()
const found = new Map()
let rootsReady = false

const extension = (name) =>
  path
    .extname(name || '')
    .slice(1)
    .toLowerCase()
const sameName = (a, b) => a.normalize('NFKC').toLowerCase() === b.normalize('NFKC').toLowerCase()
const cleanName = (value) =>
  path
    .basename(String(value || '').trim())
    .replace(/\s+\(?\d+(?:\.\d+)?\s*(?:B|[KMG]B?)\)?\s*$/i, '')
    .normalize('NFKC')
    .toLowerCase()

// The desktop card shortens long names with either an ellipsis glyph or
// three dots. Match the stable prefix and suffix against the real cached
// basename, while retaining exact matching for ordinary names.
const matchesName = (candidate, target) => {
  const a = cleanName(candidate),
    b = cleanName(target)
  if (a === b) return true
  const marker = b.match(/(?:\.\.\.|…|⋯)/)
  if (!marker) return false
  const before = b.slice(0, marker.index).trim(),
    after = b.slice(marker.index + marker[0].length).trim()
  return before.length >= 4 && after.length >= 3 && a.startsWith(before) && a.endsWith(after)
}

function addRoot(value) {
  if (!value) return
  try {
    const root = path.resolve(String(value))
    if (fs.existsSync(root) && fs.statSync(root).isDirectory()) candidateRoots.add(root)
  } catch {
    /* unavailable drive or protected directory */
  }
}

function discoverRoots() {
  if (rootsReady) return
  rootsReady = true
  for (const key of ['XWECHAT_FILES', 'WECHAT_FILES', 'WECHAT_FILE_ROOT', 'WECHAT_DATA'])
    addRoot(process.env[key])
  const home = os.homedir()
  for (const value of [
    path.join(home, 'Documents', 'xwechat_files'),
    path.join(home, 'Documents', 'WeChat Files'),
    path.join(home, 'AppData', 'Roaming', 'Tencent', 'WeChat'),
    path.join(home, 'AppData', 'Local', 'Tencent', 'WeChat'),
  ])
    addRoot(value)

  // WeChat permits a custom data drive. Look only two levels below each
  // Windows drive root, which finds paths such as F:\wx\xwechat_files
  // without crawling arbitrary user documents.
  for (let code = 65; code <= 90; code++) {
    const drive = String.fromCharCode(code) + ':\\'
    if (!fs.existsSync(drive)) continue
    let first = []
    try {
      first = fs.readdirSync(drive, { withFileTypes: true })
    } catch {
      continue
    }
    for (const item of first) {
      if (!item.isDirectory()) continue
      const folder = path.join(drive, item.name)
      if (rootNames.has(item.name)) addRoot(folder)
      for (const name of ['xwechat_files', 'WeChat Files', 'wechat_files'])
        addRoot(path.join(folder, name))
    }
  }
}

async function directories(root) {
  try {
    return await fs.promises.readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
}

async function exactFile(folder, target, depth = 0) {
  if (depth > 4) return []
  const entries = await directories(folder)
  const results = []
  for (const entry of entries) {
    const full = path.join(folder, entry.name)
    if (entry.isFile() && matchesName(entry.name, target)) results.push(full)
    else if (entry.isDirectory() && depth < 4)
      results.push(...(await exactFile(full, target, depth + 1)))
    if (results.length >= 12) break
  }
  return results
}

async function searchRoot(root, target) {
  const candidates = []
  const top = await directories(root)
  for (const account of top) {
    if (!account.isDirectory()) continue
    const base = path.join(root, account.name)
    for (const relative of [
      path.join('msg', 'file'),
      path.join('FileStorage', 'File'),
      path.join('FileStorage', 'MsgAttach'),
    ]) {
      const folder = path.join(base, relative)
      if (!fs.existsSync(folder)) continue
      candidates.push(...(await exactFile(folder, target)))
      if (candidates.length >= 12) break
    }
    if (candidates.length >= 12) break
  }
  return candidates
}

export async function findWeChatFile(fileName) {
  const target = path.basename(String(fileName || '').trim())
  const ext = extension(target)
  if (!target || !allowed.has(ext)) return null
  // The test harness and portable builds can change the data-root variable
  // without restarting the renderer. Add configured roots on every lookup so
  // a newly selected WeChat data drive is picked up immediately.
  for (const key of ['XWECHAT_FILES', 'WECHAT_FILES', 'WECHAT_FILE_ROOT', 'WECHAT_DATA'])
    addRoot(process.env[key])
  discoverRoots()
  const key = target.normalize('NFKC').toLowerCase()
  if (found.has(key)) return found.get(key)
  const matches = []
  for (const root of candidateRoots) {
    matches.push(...(await searchRoot(root, target)))
    if (matches.length >= 12) break
  }
  if (!matches.length) return null
  const ranked = await Promise.all(
    matches.map(async (file) => ({
      file,
      mtime: (await fs.promises.stat(file).catch(() => ({ mtimeMs: 0 }))).mtimeMs,
    })),
  )
  ranked.sort((a, b) => b.mtime - a.mtime)
  const result = ranked[0]?.file || null
  if (result) found.set(key, result)
  return result
}

export function clearWeChatFileCache() {
  found.clear()
}
