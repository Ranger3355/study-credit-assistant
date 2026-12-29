// Optional CPU-only development adapter for synthetic examples. No model downloads.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { getLlama, LlamaChatSession } from 'node-llama-cpp'
import { draft, localExtract } from '../../src/core/rules.mjs'
const modelPath = path.resolve(process.argv[2] || '')
if (!/\.gguf$/i.test(modelPath) || !fs.statSync(modelPath).isFile()) throw Error('请指定本机 GGUF 文件')
const port = Number(process.env.AI_PORT || 19417)
const llama = await getLlama({ gpu: false, build: 'never' })
const model = await llama.loadModel({ modelPath })
let busy = false
// Only select among source excerpts. Unsupported patterns stay out of the adopted list.
async function groundedRules(user, session, signal) {
  const raw = user.split('原文：').slice(1).join('原文：')
  const pages = [...raw.matchAll(/第(\d+)页：([\s\S]*?)(?=\n第\d+页：|$)/g)].map((m) => ({
    page: Number(m[1]),
    text: m[2],
  }))
  const found = localExtract(draft('本机候选', '', pages)).rows.filter(
    (r) => r.target || r.cap || r.keyword,
  )
  if (found.length > 16) throw Error('请按小节处理')
  const grammar = await llama.createGrammarForJsonSchema({
    type: 'object',
    properties: {
      kind: {
        oneOf: [
          { const: '毕业目标' },
          { const: '学年上限' },
          { const: '活动条件' },
          { const: '不明确' },
        ],
      },
    },
  })
  const rows = []
  for (const r of found) {
    session.resetChatHistory()
    const q =
      '请按原文判断计分条款的类别。毕业必须完成的分数属于毕业目标；学校每年限制认可的分数属于学年上限；参加具体活动可获得的分数属于活动条件。无法确定的条款选择不明确。只输出 JSON。原文：' +
      r.quote
    const output = await session.prompt(q, { signal, temperature: 0, grammar, maxTokens: 50 })
    const { kind } = JSON.parse(output)
    if (
      (r.target && kind === '毕业目标') ||
      (r.cap && kind === '学年上限') ||
      (r.keyword && kind === '活动条件')
    )
      rows.push(r)
    else
      rows.push({ ...r, target: '', cap: '', keyword: '', condition: '分类未通过，请核对 · ' + r.quote })
  }
  return JSON.stringify({ rows })
}
const server = http.createServer(async (req, res) => {
  if (
    req.url !== '/v1/chat/completions' ||
    req.method !== 'POST' ||
    req.headers.origin ||
    req.headers['content-type'] !== 'application/json'
  ) {
    res.writeHead(403)
    return res.end()
  }
  if (busy) {
    res.writeHead(429)
    return res.end()
  }
  busy = true
  let context
  const ctrl = new AbortController()
  res.on('close', () => ctrl.abort())
  try {
    const chunks = []
    let length = 0
    for await (const chunk of req) {
      length += chunk.length
      if (length > 120000) throw Error('请求过大')
      chunks.push(chunk)
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const [system, user] = data.messages.map((m) => String(m.content))
    context = await model.createContext({ contextSize: 4096, threads: 4 })
    const session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      systemPrompt: system,
    })
    const output =
      data.response_format?.type === 'json_object'
        ? await groundedRules(user, session, ctrl.signal)
        : await session.prompt(user, {
            signal: ctrl.signal,
            temperature: 0.7,
            maxTokens: 880,
            seed: 55,
            repeatPenalty: { penalty: 1.18, lastTokens: 480, frequencyPenalty: 0.14 },
          })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: output } }] }))
  } catch {
    if (!res.destroyed) {
      res.writeHead(422)
      res.end()
    }
  } finally {
    if (context) await context.dispose()
    busy = false
  }
})
server.listen(port, '127.0.0.1', () => console.log('本机模型就绪，端口', port))
if (process.env.TEST_MINUTES)
  setTimeout(() => server.close(), Number(process.env.TEST_MINUTES) * 60000).unref()
