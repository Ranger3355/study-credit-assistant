import { generate } from '../src/model.mjs'
import { review, draft, emptyRule, localExtract } from '../src/core/rules.mjs'
import assert from 'node:assert/strict'
if (!process.env.AI_PORT) throw Error('请先指定本人免费的本机推理端口')
const content = '2025级素拓分毕业要求5分。'
const d = draft('虚构入学手册', '', [{ page: 1, text: content }])
d.scope = '2025级'
const local = review(localExtract(d))
console.log(
  'local targets',
  local.accepted.map((x) => x.target),
)
assert.equal(local.accepted[0]?.target, '5')
const prompt =
  '仅提取有原文依据的学校计分条款。返回 JSON {"rows":[{"page":文件页码数字,"printed":"印刷页","scope":"适用分组","track":"项目","module":"模块","unit":"单位","target":"目标数字","cap":"每学年硬上限","keyword":"原文活动名","condition":"条件与例外","quote":"逐字原文"}]}。未知字段为空，不猜测。原文：第1页：' +
  content
const reply = await generate(
  'rules',
  { offline: true, port: +process.env.AI_PORT, model: process.env.AI_MODEL || 'qwen2.5-0.5b' },
  prompt,
  true,
)
let rows
try {
  rows = JSON.parse(reply).rows
} catch {
  throw Error('模型未返回有效 JSON，本地草稿及已生效版本不受影响')
}
d.rows = rows.map((r) =>
  Object.fromEntries(
    Object.keys(emptyRule()).map((k) => [k, String(r[k] ?? emptyRule()[k]).slice(0, 2000)]),
  ),
)
const result = review(d)
console.log(
  'AI targets',
  result.accepted.map((x) => x.target),
  'rejected',
  result.rejected.map((x) => x.why),
)
assert.equal(result.accepted[0]?.target, '5')
