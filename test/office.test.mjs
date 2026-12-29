import test from 'node:test'
import assert from 'node:assert/strict'
import { spreadsheet, presentation } from '../src/core/office.mjs'
import { typeOf, canRevise, validateWork } from '../src/core/tasks.mjs'
import { strFromU8, unzipSync } from 'fflate'
test('工作簿是纯文字，保留前导零并阻止公式执行', () => {
  const out = spreadsheet('编号|内容\n001|=2+3\n002|<第一项>&其他')
  const sheet = strFromU8(unzipSync(out.bytes)['xl/worksheets/sheet1.xml'])
  assert.match(sheet, /001/)
  assert.match(sheet, /&lt;第一项&gt;&amp;其他/)
  assert.doesNotMatch(sheet, /<f[ >]/)
  assert.equal(out.meta.rows, 2)
  assert.equal(out.meta.columns, 2)
  assert.throws(() => spreadsheet('标题|栏目\n不完整'))
  assert.equal(typeOf({ title: '读书会', requirements: '提交 Excel' }), '工作簿')
})
test('演示文稿可编辑文本与页数验证', async () => {
  const out = await presentation(
    '风中树影|校园摄影分享\n光与影|选择午后斜射的光线。\n取景练习|同一棵树，换三个拍摄角度。',
  )
  const xml = unzipSync(out.bytes)
  assert.equal(Object.keys(xml).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length, 3)
  assert.match(strFromU8(xml['ppt/slides/slide2.xml']), /<a:t>光与影<\/a:t>/)
  assert.equal(typeOf({ title: '分享', requirements: '制作3页PPT' }), '演示文稿')
  assert.equal(validateWork('演示文稿', { requirements: '3页PPT' }, out.meta).errors.length, 0)
  assert.ok(validateWork('演示文稿', { requirements: '5页PPT' }, out.meta).errors.length > 0)
  await assert.rejects(presentation('只有一个标题'))
})
test('免费修正仅对本人启用的本机服务执行，最多两轮，手动项不触发', () => {
  const output = { failed: true, body: '样稿', report: { errors: ['字数需调整'] } }
  const cfg = { offline: true, autoFix: true }
  assert.equal(canRevise(output, cfg, 0), true)
  assert.equal(canRevise(output, cfg, 1), true)
  assert.equal(canRevise(output, cfg, 2), false)
  for (const v of [{ demo: true }, { offline: false }, { autoFix: false }])
    assert.equal(canRevise(output, { ...cfg, ...v }, 0), false)
  assert.equal(canRevise({ ...output, report: { errors: ['待补姓名'] } }, cfg, 0), false)
})
