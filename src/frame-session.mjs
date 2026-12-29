import { spawn } from 'node:child_process'
import path from 'node:path'
// A private pair of inherited pipes per click. The helper binds to the first
// target and exits on EOF, abort, invalid request or any native error.
export function frameSession(signal, dir = __dirname) {
  const child = spawn(path.join(dir, 'GroupReader.exe'), [], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  let bytes = 0,
    buffer = [],
    waiter,
    timer,
    closed = false
  function close() {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    clearTimeout(timer)
    child.stdin.end()
    if (child.exitCode == null) child.kill()
    buffer = []
    waiter?.({ ok: false, code: signal.aborted ? 'gone' : 'unknown' })
    waiter = null
  }
  signal.addEventListener('abort', close, { once: true })
  if (signal.aborted) close()
  child.once('error', close)
  child.once('close', close)
  child.stdin.on('error', close)
  child.stdout.on('data', (chunk) => {
    if (closed || !waiter) return
    bytes += chunk.length
    if (bytes > 48000000) return close()
    buffer.push(chunk)
    if (chunk[chunk.length - 1] !== 10) return
    clearTimeout(timer)
    try {
      const f = JSON.parse(Buffer.concat(buffer).toString('utf8'))
      buffer = []
      bytes = 0
      const resolve = waiter
      waiter = null
      resolve(f)
    } catch {
      close()
    }
  })
  return {
    close,
    call: async (req) => {
      if (closed || waiter || signal.aborted || req.op !== 'history') throw Error('gone')
      return new Promise((resolve) => {
        waiter = resolve
        timer = setTimeout(close, req.move === 'expand' ? 28000 : 20000)
        child.stdin.write(JSON.stringify({ ...req, stream: true }) + '\n', 'utf8')
      })
    },
  }
}
