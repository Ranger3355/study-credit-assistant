import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'
import {
  fileMessagePrefix,
  fileBody,
  fileNameOf,
  isFileCardText,
  reviewBubbles,
  textItems,
} from '../src/core/recognition.mjs'
import { resolveFileCandidates } from '../src/window-reader.mjs'

test('微信缓存中的同名文件会自动定位并提取正文', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'study-credit-wechat-'))
  const folder = path.join(root, 'wxid-test', 'msg', 'file', '2026-12')
  fs.mkdirSync(folder, { recursive: true })
  const name = '国际志愿者活动通知.txt'
  fs.writeFileSync(
    path.join(folder, name),
    '活动时间：2026年12月5日10:00—16:30\n活动奖励：志愿时长2小时',
  )
  const previous = process.env.XWECHAT_FILES
  process.env.XWECHAT_FILES = root
  try {
    const { extractCachedFile } = await import(`../src/wechat-file-extract.mjs?${randomUUID()}`)
    const result = await extractCachedFile(name)
    assert.equal(result.found, true)
    assert.equal(result.parsed, true)
    assert.match(result.text, /活动时间/)
    assert.match(result.text, /志愿时长2小时/)
  } finally {
    if (previous === undefined) delete process.env.XWECHAT_FILES
    else process.env.XWECHAT_FILES = previous
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('微信缓存中的 PPTX 文件会自动提取幻灯片文字', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'study-credit-wechat-pptx-'))
  const folder = path.join(root, 'wxid-test', 'msg', 'file', '2026-12')
  fs.mkdirSync(folder, { recursive: true })
  const name = '志愿活动说明.pptx'
  const bytes = zipSync({
    'ppt/slides/slide1.xml': strToU8(
      '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><a:p><a:r><a:t>活动时间：2026年12月5日</a:t></a:r></a:p><a:p><a:r><a:t>活动奖励：志愿时长2小时</a:t></a:r></a:p></p:cSld></p:sld>',
    ),
  })
  fs.writeFileSync(path.join(folder, name), bytes)
  const previous = process.env.XWECHAT_FILES
  process.env.XWECHAT_FILES = root
  try {
    const { extractCachedFile } = await import(`../src/wechat-file-extract.mjs?${randomUUID()}`)
    const result = await extractCachedFile(name)
    assert.equal(result.found, true)
    assert.equal(result.parsed, true)
    assert.match(result.text, /活动时间:2026年12月5日/)
    assert.match(result.text, /活动奖励:志愿时长2小时/)
  } finally {
    if (previous === undefined) delete process.env.XWECHAT_FILES
    else process.env.XWECHAT_FILES = previous
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('微信文件卡片支持 1.2M 大小与长文件名省略号，并从缓存模糊定位', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'study-credit-wechat-ellipsis-'))
  const folder = path.join(root, 'wxid-test', 'msg', 'file', '2026-12')
  fs.mkdirSync(folder, { recursive: true })
  const full =
    '关于举办广西科技大学“心手相牵行志愿，暖心服务在科大”国际志愿者活动日主题活动通知 (1129).pdf'
  fs.writeFileSync(path.join(folder, full), 'placeholder')
  const previous = process.env.XWECHAT_FILES
  process.env.XWECHAT_FILES = root
  try {
    const { findWeChatFile, clearWeChatFileCache } = await import(
      `../src/wechat-files.mjs?${randomUUID()}`
    )
    clearWeChatFileCache()
    assert.equal(
      await findWeChatFile('关于举办广西科技大学“心手相牵行志愿，暖...129).pdf'),
      path.join(folder, full),
    )
    const raw = fileMessagePrefix + '关于举办广西科技大学“心手相牵行志愿，暖...129).pdf\n1.2M'
    assert.equal(isFileCardText(raw), true)
    assert.equal(fileNameOf(raw).endsWith('.pdf'), true)
    assert.doesNotMatch(fileBody(raw), /1\.2M|\.pdf$/i)
    const bubbles = textItems(['2026/12/27 09:00', raw], Date.parse('2026-12-27T10:00:00+08:00'))
    assert.equal(bubbles.length, 1)
    assert.equal(bubbles[0].file, true)
    assert.equal(
      reviewBubbles(bubbles, { selected: true, account: '测试账号', group: '赤石大王' }).candidates
        .length,
      1,
    )
  } finally {
    if (previous === undefined) delete process.env.XWECHAT_FILES
    else process.env.XWECHAT_FILES = previous
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('QQ 与微信文件对象共用正文判定，缓存正文会重新进入活动候选', async () => {
  const name = '附件一.txt'
  const rows = textItems(
    [{ type: 'file', filename: name, content: '附件一.txt\n1.2M' }],
    Date.parse('2026-12-27T10:00:00+08:00'),
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].file, true)
  assert.equal(rows[0].fileName, name)
  const queued = reviewBubbles(rows, {
    selected: true,
    account: '测试账号',
    group: '赤石大王',
    provider: 'qq',
  })
  assert.equal(queued.candidates.length, 0)
  assert.equal(queued.fileCards.length, 1)
  const result = await resolveFileCandidates(
    { ok: true, candidates: queued.candidates, fileCards: queued.fileCards },
    new AbortController().signal,
    async () => ({
      found: true,
      parsed: true,
      pages: 2,
      text: '活动名称：赤石大王志愿服务\n活动时间：2026年12月30日10:00至12:00\n活动奖励：志愿时长2小时',
    }),
  )
  assert.equal(result.fileCards.length, 0)
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].fileParsed, true)
  assert.match(result.candidates[0].text, /赤石大王志愿服务/)
})
