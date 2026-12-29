import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import { joinLines } from './core/recognition.mjs'
import { scanCodes } from './core/qr.mjs'
GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', location.href).href
const all = (e, tag) => Array.from(e.getElementsByTagNameNS('*', tag))
const value = (e, tag) =>
  all(e, tag)
    .map((t) => t.textContent)
    .join('')
function xml(zip, key) {
  const data = zip[key]
  if (!data) throw Error('缺失文档')
  const t = strFromU8(data)
  if (t.includes('<!DOCTYPE')) throw Error('无效文件')
  const doc = new DOMParser().parseFromString(t, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('文档损坏')
  return doc
}
function office(bytes, type) {
  let n = 0
  const z = unzipSync(bytes, {
    filter: (f) => {
      if (
        !/^(word\/document|xl\/(?:workbook|sharedStrings|worksheets\/sheet\d+))\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(
          f.name,
        )
      )
        return false
      n += f.originalSize
      if (n > 35 * 1024 * 1024) throw Error('文件过大')
      return true
    },
  })
  if (type === 'docx') {
    const doc = xml(z, 'word/document.xml')
    for (const r of all(doc, 'r')) if (all(r, 'vanish').length) r.remove()
    return all(doc, 'p')
      .map((p, i) => ({ page: i + 1, label: '第 ' + (i + 1) + ' 段', text: value(p, 't') }))
      .filter((p) => p.text.trim())
  }
  const strings = z['xl/sharedStrings.xml']
    ? all(xml(z, 'xl/sharedStrings.xml'), 'si').map((v) => value(v, 't'))
    : []
  const rels = all(xml(z, 'xl/_rels/workbook.xml.rels'), 'Relationship')
  const pages = []
  for (const sheet of all(xml(z, 'xl/workbook.xml'), 'sheet')) {
    if (/hidden/i.test(sheet.getAttribute('state'))) continue
    const rel = rels.find((x) => x.getAttribute('Id') === sheet.getAttribute('r:id'))
    if (!rel) continue
    const key = rel.getAttribute('Target').replace(/^\/?xl\//, '')
    const doc = xml(z, 'xl/' + key)
    const hidden = all(doc, 'col').filter((c) => ['1', 'true'].includes(c.getAttribute('hidden')))
    for (const row of all(doc, 'row')) {
      if (['1', 'true'].includes(row.getAttribute('hidden'))) continue
      const cells = []
      for (const cell of all(row, 'c')) {
        const col = Array.from((cell.getAttribute('r') || '').replace(/\d/g, '')).reduce(
          (n, c) => 26 * n + c.charCodeAt(0) - 64,
          0,
        )
        if (hidden.some((x) => +x.getAttribute('min') <= col && +x.getAttribute('max') >= col)) continue
        const v = value(cell, 'v'),
          t = cell.getAttribute('t')
        cells.push(t === 's' ? strings[+v] : t === 'inlineStr' ? value(cell, 't') : v)
      }
      if (cells.join('').trim())
        pages.push({
          page: pages.length + 1,
          label: sheet.getAttribute('name') + ' · 第 ' + row.getAttribute('r') + ' 行',
          text: cells.join('，'),
        })
    }
  }
  return pages
}
async function pdf(bytes) {
  const base = location.href
  return getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useWorkerFetch: false,
    wasmUrl: new URL('wasm/', base).href,
    cMapUrl: new URL('cmaps/', base).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', base).href,
  }).promise
}
export async function pageCount(bytes) {
  const doc = await pdf(bytes)
  try {
    return doc.numPages
  } finally {
    await doc.loadingTask.destroy()
  }
}
export async function pdfPreview(hash, n, canvas) {
  const doc = await pdf(await desktop.read(hash))
  try {
    const p = await doc.getPage(+n)
    const size = p.getViewport({ scale: 1 })
    const viewport = p.getViewport({ scale: Math.min(1250 / size.width, 2000 / size.height) })
    canvas.width = viewport.width
    canvas.height = viewport.height
    await p.render({ canvas, viewport }).promise
  } finally {
    await doc.loadingTask.destroy()
  }
}
export const ext = (name) => name?.split('.').at(-1).toLowerCase()
async function canvasOCR(canvas) {
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw Error('图片读取失败')
  return joinLines(await desktop.ocr(new Uint8Array(await png.arrayBuffer())))
}
async function scanFile(file, codes, issues, pages) {
  const bmp = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  try {
    const ratio = Math.min(1, 1800 / Math.max(bmp.width, bmp.height))
    canvas.width = Math.round(bmp.width * ratio)
    canvas.height = Math.round(bmp.height * ratio)
    const g = canvas.getContext('2d')
    g.fillStyle = 'white'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const image = g.getImageData(0, 0, canvas.width, canvas.height)
    for (const q of scanCodes(image.data, image.width, image.height)) {
      if (q.link) codes.push(q.link)
      else issues.push('二维码不是可复核的普通网页，已忽略')
    }
    try {
      const text = await canvasOCR(canvas)
      if (text) pages.push({ page: 1, label: '图片文字 · 本机识别', ocr: true, text })
      if (!text && !codes.length) issues.push('图片无可读文字或网址，请补录')
    } catch {
      issues.push('请检查 Windows 简体中文 OCR 或补录文字')
    }
  } finally {
    bmp.close()
    canvas.width = 0
  }
}
// A footer alone is not readable handbook content. Use the table of
// contents plus observed printed-page offsets to prioritise scanned chapters.
export async function extract(file, { handbook = false } = {}) {
  const name = file.name,
    kind = ext(name)
  if (file.size > 55 * 1024 * 1024) throw Error('通知或手册超过 55 MB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const hash = await desktop.store(bytes)
  const pages = [],
    issues = [],
    codes = []
  try {
    if (kind === 'pdf') {
      const doc = await pdf(bytes)
      try {
        if (doc.numPages > 800) throw Error('页数超出范围')
        let ocrCount = 0
        const scannedPages = [],
          offsets = [],
          toc = []
        for (let i = 1; i <= doc.numPages; i++) {
          try {
            const page = await doc.getPage(i)
            const content = await page.getTextContent()
            const text = content.items
              .map((x) => (x.str || '') + (x.hasEOL ? '\n' : ''))
              .join('')
              .trim()
            if (handbook) {
              const footer = text.match(/[-—]\s*(\d{1,4})\s*[-—]\s*$/)
              if (footer) offsets.push({ i, printed: +footer[1] })
              if (i <= 14)
                for (const m of text
                  .replace(/[ \t]/g, '')
                  .matchAll(
                    /(?:第二课堂|创新创业实践学分|志愿服务时长|素质拓展|素拓分|培养方案|劳动教育实践)[^\n]{0,26}?[·…．.]{2,}\s*(\d{1,4})/g,
                  ))
                  toc.push(+m[1])
              if (!/[\u4e00-\u9fa5A-Za-z]{2}/.test(text.replace(/\s/g, ''))) {
                scannedPages.push(i)
                page.cleanup()
                continue
              }
            }
            if (text) pages.push({ page: i, label: 'PDF 第 ' + i + ' 页', text })
            else if (ocrCount++ < 12) {
              const canvas = document.createElement('canvas')
              const v = page.getViewport({ scale: 1 })
              const viewport = page.getViewport({
                scale: Math.min(2.5, 1850 / Math.max(v.width, v.height)),
              })
              canvas.width = Math.ceil(viewport.width)
              canvas.height = Math.ceil(viewport.height)
              await page.render({ canvas, viewport }).promise
              const scanned = await canvasOCR(canvas)
              canvas.width = 0
              if (scanned)
                pages.push({
                  page: i,
                  label: '扫描 PDF 第 ' + i + ' 页 · 本机识别',
                  text: scanned,
                  ocr: true,
                })
              issues.push('PDF 第 ' + i + ' 页' + (scanned ? '由 OCR 提取，请复核' : '识别为空，请补录'))
            } else issues.push('PDF 第 ' + i + ' 页尚未识别，前 12 张扫描页后请分段导入')
            page.cleanup()
          } catch {
            issues.push('PDF 第 ' + i + ' 页不可读')
          }
        }
        if (handbook && scannedPages.length) {
          const likely = new Set()
          for (const page of toc) {
            const match = offsets.sort(
              (a, b) => Math.abs(a.printed - page) - Math.abs(b.printed - page),
            )[0]
            const first = page + (match ? match.i - match.printed : 0)
            for (let k = 0; k < 7; k++) likely.add(first + k)
          }
          const inspect = scannedPages.filter(
            (n) => likely.has(n) || !pages.length || doc.numPages <= 12,
          )
          let count = 0
          for (const n of inspect.slice(0, 12)) {
            try {
              const page = await doc.getPage(n),
                canvas = document.createElement('canvas')
              const v = page.getViewport({ scale: 1 }),
                viewport = page.getViewport({ scale: Math.min(2.5, 1850 / Math.max(v.width, v.height)) })
              canvas.width = Math.ceil(viewport.width)
              canvas.height = Math.ceil(viewport.height)
              await page.render({ canvas, viewport }).promise
              const text = await canvasOCR(canvas)
              canvas.width = 0
              page.cleanup()
              if (text) {
                pages.push({ page: n, label: '扫描 PDF 第 ' + n + ' 页 · 本机识别', text, ocr: true })
                count++
              }
            } catch {
              /* summarised below */
            }
          }
          pages.sort((a, b) => a.page - b.page)
          if (count) issues.push(count + ' 页使用了本机文字识别，需核对原件')
          if (scannedPages.length > count)
            issues.push(
              '有 ' +
                (scannedPages.length - count) +
                ' 页仅有页码、插图或无法读取，未用于判断。若有遗漏，可单独导入相关章节。',
            )
        }
        if (handbook && issues.some((x) => x.endsWith('页不可读'))) {
          const bad = issues.filter((x) => x.endsWith('页不可读'))
          issues.splice(
            0,
            issues.length,
            ...issues.filter((x) => !bad.includes(x)),
            bad.length + ' 页无法读取',
          )
        }
      } finally {
        await doc.loadingTask.destroy()
      }
    } else if (['docx', 'xlsx'].includes(kind)) pages.push(...office(bytes, kind))
    else if (['txt', 'md', 'csv'].includes(kind))
      pages.push({ page: 1, label: '文本', text: new TextDecoder().decode(bytes) })
    else if (['png', 'jpg', 'jpeg', 'webp'].includes(kind)) await scanFile(file, codes, issues, pages)
    else issues.push('暂不支持解析，保留原件，可另存为 DOCX / XLSX 或补文字')
    if (!pages.length && !issues.length && !codes.length) issues.push('无可提取文字，可手动补录')
  } catch (err) {
    issues.push('读取失败，文件可能加密、损坏或过大。请替换文件或补文字')
  }
  return { name, hash, pages, issues, codes }
}
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export function docx(text) {
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        text
          .split('\n')
          .map(
            (p, i) =>
              '<w:p><w:pPr><w:spacing w:after="165" w:line="420"/>' +
              (i === 0 ? '<w:jc w:val="center"/>' : '') +
              '</w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="宋体"/><w:sz w:val="' +
              (i === 0 ? 34 : 24) +
              '"/></w:rPr><w:t xml:space="preserve">' +
              esc(p) +
              '</w:t></w:r></w:p>',
          )
          .join('') +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>',
    ),
  })
}
export function packageFiles(named) {
  return zipSync(
    Object.fromEntries(named.map(({ name, bytes }) => [name.replace(/[\\/:*?"<>|]/g, '_'), bytes])),
  )
}
