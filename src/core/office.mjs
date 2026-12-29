import pptxgen from 'pptxgenjs'
import { zipSync, strToU8, unzipSync } from 'fflate'
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack = 'http://schemas.openxmlformats.org/package/2006/relationships'
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
export function rowsOf(raw) {
  return raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:[| :—-]+|```.*)$/.test(l))
    .map((l) =>
      l
        .replace(/^[|｜]|[|｜]$/g, '')
        .split(/[|｜\t]/)
        .map((s) => s.trim()),
    )
}
function verify(bytes, key) {
  const z = unzipSync(bytes, { filter: (f) => f.name === key || f.name === '[Content_Types].xml' })
  if (!z[key]?.length || !z['[Content_Types].xml']?.length) throw Error('作品结构校验失败')
}
export function spreadsheet(text) {
  const rows = rowsOf(text)
  const n = rows[0]?.length
  if (
    !n ||
    n < 2 ||
    n > 16 ||
    rows.length > 501 ||
    rows.length < 2 ||
    rows.some((row) => row.length !== n || row.some((s) => s.length > 3000))
  )
    throw Error('需有表头和数据行，列数保持一致，支持 2–16 列和最多 500 条数据')
  const col = (i) => String.fromCharCode(65 + i)
  const range = 'A1:' + col(n - 1) + rows.length
  const widths = rows[0].map((_, i) =>
    Math.min(55, Math.max(16, ...rows.map((r) => r[i].length * 2 + 4))),
  )
  const style =
    '<styleSheet xmlns="' +
    ns +
    '"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Microsoft YaHei"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1A538D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" horizontal="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  const sheet =
    '<worksheet xmlns="' +
    ns +
    '"><dimension ref="' +
    range +
    '"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    widths
      .map(
        (v, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + v + '" customWidth="1"/>',
      )
      .join('') +
    '</cols><sheetData>' +
    rows
      .map(
        (row, j) =>
          '<row r="' +
          (j + 1) +
          '" ht="' +
          (j
            ? Math.min(
                390,
                Math.max(25, ...row.map((s, i) => Math.ceil((2 * s.length + 1) / widths[i]) * 19)),
              )
            : 32) +
          '" customHeight="1">' +
          row
            .map(
              (s, i) =>
                '<c r="' +
                col(i) +
                (j + 1) +
                '" t="inlineStr" s="' +
                (j ? 0 : 1) +
                '"><is><t xml:space="preserve">' +
                xml(s) +
                '</t></is></c>',
            )
            .join('') +
          '</row>',
      )
      .join('') +
    '</sheetData><autoFilter ref="' +
    range +
    '"/></worksheet>'
  const parts = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="' +
      pack +
      '"><Relationship Id="rId1" Type="' +
      rel +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><sheets><sheet name="明细" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships xmlns="' +
      pack +
      '"><Relationship Id="rId1" Type="' +
      rel +
      '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' +
      rel +
      '/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': style,
    'xl/worksheets/sheet1.xml': sheet,
  }
  const bytes = zipSync(
    Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(prefix + v)])),
  )
  verify(bytes, 'xl/worksheets/sheet1.xml')
  return { bytes, meta: { format: 'xlsx', size: bytes.length, rows: rows.length - 1, columns: n } }
}
export async function presentation(text, by = '') {
  const rows = rowsOf(text)
  if (
    rows.length < 2 ||
    rows.length > 32 ||
    rows.some(
      (row) =>
        row.length < 2 || !row[0] || !row[1] || row[0].length > 40 || row.slice(1).join('').length > 220,
    )
  )
    throw Error('需 2–32 页。每行用竖线分隔标题和正文，标题最多 40 字，每页正文最多 220 字')
  const doc = new pptxgen()
  doc.layout = 'LAYOUT_WIDE'
  doc.author = '学分助手'
  doc.company = ''
  doc.title = rows[0][0]
  doc.theme = { headFontFace: 'Microsoft YaHei', bodyFontFace: 'Microsoft YaHei', lang: 'zh-CN' }
  rows.forEach(([heading, ...body], i) => {
    const slide = doc.addSlide()
    const cover = i === 0,
      ink = cover ? 'FFFFFF' : '183655',
      accent = cover ? '93EBD4' : '197362'
    slide.background = { color: cover ? '113960' : 'F5F9FB' }
    const label = (s, x, y, w, h, fontSize, color, bold = false) =>
      slide.addText(s, {
        x,
        y,
        w,
        h,
        fontFace: 'Microsoft YaHei',
        fontSize,
        color,
        bold,
        margin: 0,
        fit: 'shrink',
        valign: 'middle',
        lang: 'zh-CN',
      })
    label(
      String(i + 1).padStart(2, '0') + '  /  ' + String(rows.length).padStart(2, '0'),
      0.88,
      0.49,
      1.95,
      0.52,
      15,
      accent,
      true,
    )
    slide.addShape(doc.ShapeType.line, {
      x: 0.9,
      y: 1.19,
      w: 11.5,
      h: 0,
      line: { color: accent, width: 1.4 },
    })
    label(
      heading,
      0.88,
      cover ? 1.65 : 1.49,
      11.4,
      1.38,
      heading.length > 19 ? 30 : cover ? 44 : 36,
      ink,
      true,
    )
    label(body.join('\n'), 0.91, 3.02, 11.44, 3.23, body.join('').length > 125 ? 19 : 24, ink)
    if (cover && by) label(by, 0.9, 6.39, 11.4, 0.48, 15, accent)
    if (!cover) label(rows[0][0], 0.9, 6.63, 11.4, 0.42, 13, accent)
  })
  const bytes = new Uint8Array(await doc.write({ outputType: 'arraybuffer', compression: true }))
  verify(bytes, 'ppt/slides/slide' + rows.length + '.xml')
  return { bytes, meta: { format: 'pptx', size: bytes.length, pages: rows.length } }
}
