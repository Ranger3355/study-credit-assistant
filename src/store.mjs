import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { initial, restorePlan, validate, school, recover } from './core/state.mjs'
const max = 300 * 1024 * 1024
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const valid = (h) => /^[a-f0-9]{64}$/.test(h)
export function safeName(s) {
  const name = path
    .basename(String(s))
    .normalize()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e]/g, '_')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(-110)
  if (
    !name ||
    /^(con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(name) ||
    /\.(exe|dll|scr|com|pif|bat|cmd|ps1|vbs|js|wsf|msi|lnk|url|reg|hta|cpl|chm|scf|html?)$/i.test(name)
  )
    throw Error('文件名或格式不受支持')
  return name
}
export function writeAtomic(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(temp, data, { flush: true, flag: 'wx' })
  try {
    fs.renameSync(temp, file)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
}
export class Store {
  constructor(root) {
    this.root = root
    this.dir = path.join(root, '附件')
    fs.mkdirSync(this.dir, { recursive: true })
    this.file = path.join(root, 'records.json')
  }
  load(restart = false) {
    const db = fs.existsSync(this.file)
      ? validate(JSON.parse(fs.readFileSync(this.file, 'utf8')))
      : initial()
    school(db)
    return restart ? recover(db) : db
  }
  save(db) {
    validate(db)
    const text = JSON.stringify(db)
    if (Buffer.byteLength(text) > 50 * 1024 * 1024) throw Error('记录超过容量')
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak')
    writeAtomic(this.file, text)
  }
  put(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length > max) throw Error('单个文件上限 300 MB')
    const hash = digest(bytes),
      file = path.join(this.dir, hash)
    if (!fs.existsSync(file)) writeAtomic(file, bytes)
    return hash
  }
  read(hash) {
    if (!valid(hash)) throw Error('附件编号无效')
    const bytes = fs.readFileSync(path.join(this.dir, hash))
    if (digest(bytes) !== hash) throw Error('文件校验失败')
    return bytes
  }
  pack(include) {
    const data = recover(this.load())
    data.models = {}
    data.groups = []
    data.prefs = initial().prefs
    data.setup = false
    data.step = 0
    const files = { 'data.json': strToU8(JSON.stringify(data)) }
    let total = 0
    const refs = new Set()
    JSON.stringify(data, (k, v) => {
      if (k === 'hash' && valid(v)) refs.add(v)
      return v
    })
    if (include)
      for (const h of refs) {
        const bytes = this.read(h)
        total += bytes.length
        if (total > max) throw Error('附件合计超过 300 MB，请先备份记录')
        files['files/' + h] = bytes
      }
    return zipSync(files, { level: 1 })
  }
  inspect(bytes) {
    let total = 0
    if (bytes.length > max + 55 * 1024 * 1024) throw Error('备份文件过大')
    const files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize
        if (total > max + 51 * 1024 * 1024 || !/^data\.json$|^files\/[a-f0-9]{64}$/.test(f.name))
          throw Error('无效的备份')
        return true
      },
    })
    const data = validate(JSON.parse(strFromU8(files['data.json'])))
    delete files['data.json']
    for (const [name, content] of Object.entries(files))
      if (digest(content) !== name.slice(6)) throw Error('备份校验失败')
    const { summary } = restorePlan(this.load(), data)
    this.pending = { data, files }
    return [
      ...summary,
      '可恢复附件 ' + Object.keys(files).length + ' 份。服务、自启动和来源权限保留本机设置。',
    ]
  }
  restore() {
    if (!this.pending) throw Error('请重新选择备份')
    const { data, files } = this.pending
    const d = restorePlan(this.load(), data).db
    for (const bytes of Object.values(files)) this.put(bytes)
    this.save(d)
    this.pending = null
    return d
  }
}
