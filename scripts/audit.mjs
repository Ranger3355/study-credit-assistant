import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
const dirs = process.argv.slice(2)
if (!dirs.length) throw Error('请指定候选源码或程序资源目录')
let count = 0
const flags = []
const check = (root, relative) => {
  const p = path.join(root, relative)
  if (fs.statSync(p).isDirectory()) return
  count++
  if (
    /(^|[\\/])(?:\.env|\.git[\\/]|\.npmrc|node_modules[\\/]|runs[\\/]|records\.json|handbook-example\.json|cases\.json|START-HERE\.md)|\.(?:gguf|pem|pfx|key|log|pdf|docx|xlsx|sqlite|bak|db|zip)$/i.test(
      relative,
    )
  )
    flags.push('检查文件 ' + relative)
  if (/\.(?:png|ico|wasm|bcmap|ttf|pfb|dll|exe|pak|bin|dat|node)$/i.test(relative)) return
  const data = fs.readFileSync(p, 'utf8')
  if (
    /(?:[A-Z]:[\\\/]+Users[\\\/]+(?!Public|Default)|sk-[A-Za-z\d_-]{22,}|gh[pousr]_[A-Za-z\d]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(
      data,
    )
  )
    flags.push('检查路径或凭据 ' + relative)
}
for (const d of dirs) {
  const dir = path.resolve(d)
  if (fs.statSync(dir).isDirectory())
    for (const name of fs.readdirSync(dir, { recursive: true })) check(dir, name)
  else {
    console.log(path.basename(dir), createHash('sha256').update(fs.readFileSync(dir)).digest('hex'))
  }
}
console.log('本地静态检查文件数', count, '待复核', flags.length)
if (flags.length) {
  console.log(...flags)
  process.exitCode = 1
}
