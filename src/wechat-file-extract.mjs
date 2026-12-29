import fs from 'node:fs'
import path from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { findWeChatFile } from './wechat-files.mjs'

const MAX_BYTES = 55 * 1024 * 1024
const MAX_TEXT = 50000
let pdfjs

const ext = (name) =>
  path
    .extname(name || '')
    .slice(1)
    .toLowerCase()
const xmlText = (value) =>
  String(value || '')
    .replace(/<w:tab\s*\/?>(?![^<]*<)/gi, ' ')
    .replace(/<w:(?:br|cr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/[ \t]+/g, ' ')
    .trim()

function officeText(bytes, kind) {
  const zip = unzipSync(bytes, { filter: (entry) => entry.originalSize <= 35 * 1024 * 1024 })
  if (kind === 'docx') {
    const xml = zip['word/document.xml'] && strFromU8(zip['word/document.xml'])
    if (!xml) return ''
    return xml
      .split(/<\/w:p\s*>/i)
      .map(xmlText)
      .filter(Boolean)
      .join('\n')
  }
  if (kind === 'pptx') {
    return Object.entries(zip)
      .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort(([a], [b]) => {
        const an = +(a.match(/slide(\d+)/i)?.[1] || 0)
        const bn = +(b.match(/slide(\d+)/i)?.[1] || 0)
        return an - bn
      })
      .map(([, data]) =>
        strFromU8(data)
          .split(/<a:p\b[\s\S]*?>/i)
          .slice(1)
          .map((part) => xmlText(part.split(/<\/a:p\s*>/i)[0]))
          .filter(Boolean)
          .join(' '),
      )
      .filter(Boolean)
      .join('\n')
  }
  const shared = zip['xl/sharedStrings.xml'] ? strFromU8(zip['xl/sharedStrings.xml']) : ''
  const strings = [...shared.matchAll(/<si[\s\S]*?<\/si>/gi)].map((m) => xmlText(m[0]))
  const pages = []
  for (const [name, data] of Object.entries(zip)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) continue
    const xml = strFromU8(data)
    for (const row of xml.matchAll(/<row\b[\s\S]*?<\/row>/gi)) {
      const cells = []
      for (const cell of row[0].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const attrs = cell[1],
          body = cell[2]
        const value = body.match(/<v[^>]*>([\s\S]*?)<\/v>/i)?.[1]
        const inline = body.match(/<t[^>]*>([\s\S]*?)<\/t>/i)?.[1]
        if (value == null && inline == null) continue
        const text = /\bt=["']s["']/i.test(attrs) ? strings[+value] || '' : (inline ?? value)
        if (text != null && String(text).trim()) cells.push(xmlText(text))
      }
      if (cells.length) pages.push(cells.join('，'))
    }
  }
  return pages.join('\n')
}

async function pdfText(bytes) {
  pdfjs ||= await import('pdfjs-dist/legacy/build/pdf.mjs')
  const document = await pdfjs.getDocument({
    data: bytes,
    disableWorker: true,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise
  try {
    const pages = []
    for (let i = 1; i <= Math.min(document.numPages, 120); i++) {
      const page = await document.getPage(i)
      const content = await page.getTextContent()
      const text = content.items
        .map((item) => (item.str || '') + (item.hasEOL ? '\n' : ''))
        .join(' ')
        .replace(/[ \t]+\n/g, '\n')
        .trim()
      if (text) pages.push(text)
      page.cleanup()
    }
    return { text: pages.join('\n'), pages: pages.length }
  } finally {
    await document.cleanup()
    await document.loadingTask.destroy()
  }
}

export async function extractCachedFile(fileName) {
  const file = await findWeChatFile(fileName)
  if (!file) return { found: false }
  const stat = await fs.promises.stat(file)
  if (!stat.isFile() || stat.size > MAX_BYTES) return { found: true, parsed: false, reason: 'size' }
  const kind = ext(file)
  const bytes = await fs.promises.readFile(file)
  let text = '',
    pages = 1
  if (kind === 'pdf') ({ text, pages } = await pdfText(new Uint8Array(bytes)))
  else if (['docx', 'xlsx', 'pptx'].includes(kind)) text = officeText(new Uint8Array(bytes), kind)
  else if (['txt', 'md', 'csv'].includes(kind)) text = bytes.toString('utf8')
  else return { found: true, parsed: false, reason: 'format' }
  text = text
    .normalize('NFKC')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, MAX_TEXT)
  return text
    ? { found: true, parsed: true, text, pages, name: path.basename(file) }
    : { found: true, parsed: false, reason: 'empty' }
}
