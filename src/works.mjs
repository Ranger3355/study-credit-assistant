import { strToU8 } from 'fflate'
import { docx, ext, pageCount } from './files.mjs'
import { allowed } from './core/calendar.mjs'
import { presentation, spreadsheet } from './core/office.mjs'
import { uid, now, notify } from './core/state.mjs'
import { typeOf, signature, promptFor, validateWork, inspectText, redact } from './core/tasks.mjs'
const clean = (s) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 65)
const store = async (name, bytes, preview) => ({
  name,
  hash: await desktop.store(bytes),
  size: bytes.length,
  preview,
})
const xml = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function demo(kind, e, note) {
  if (kind === '演示文稿')
    return (
      e.title +
      '|模拟排版示例\n观察记录|请用实地观察和本人资料补充案例。\n行动安排|整理记录，核对来源，分组讨论。'
    )
  if (kind === '工作簿') return '环节|工作内容|核对结果\n前期|准备资料|待确认\n现场|核对记录|待确认'
  if (kind === '海报')
    return e.title + '\n让每个好奇的脚步，都遇见春天\n' + (note ? '#346f62' : '#245894')
  if (kind === '编程') return '<!doctype html><meta charset="utf-8"><h1>' + xml(e.title) + '</h1>'
  return (
    e.title +
    '\n\n清晨，教学楼前的石阶还覆着一层薄薄的雨水。第一辆自行车从树下经过，枝头的水珠才开始往下落。校园的一天，常常从这些几乎听不见的声音里开始。\n\n图书馆窗边的桌子上，摊着一本植物图鉴。书页间夹着一枚银杏叶，旁边的铅笔字写着：“等它变黄，再来这里读一遍。”跨过一个春天和一个夏天，这句小小的约定，像是留给陌生读者的一封信。\n\n' +
    (note
      ? '现在，树影又一次落在窗前。那本书合上了，风却把故事翻到了下一页。'
      : '傍晚的光越过操场，把每一个归来的身影拉得很长。树叶年年生长，那封信也就一直有新的收件人。')
  )
}
async function poster(e, body, by) {
  const [title, sub] = body.split('\n').filter(Boolean)
  const color = body.match(/#[\da-f]{6}/i)?.[0] || '#225697'
  const spec = e.requirements,
    dim = spec.match(/(\d+)\s*[×xX*]\s*(\d+)/)
  let [w, h] = dim ? [+dim[1], +dim[2]] : /A3/i.test(spec) ? [3508, 4961] : [1240, 1754]
  if (!dim && /横版/.test(spec)) [w, h] = [h, w]
  if (w * h > 20000000 || w < 100 || h < 100 || w > 8000 || h > 8000) throw Error('画幅超出可生成范围')
  const lines = (title || e.title)
    .replace(/^[#*\s]+/, '')
    .slice(0, 16)
    .match(/.{1,8}/gu)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1000 1414" preserveAspectRatio="none"><defs><linearGradient id="sky" x2=".3" y2="1"><stop stop-color="#faf5df"/><stop offset="1" stop-color="#a7ded5"/></linearGradient><path id="leaf" d="M0 0 Q-90 -100 0 -195 Q92 -100 0 0" /></defs><path fill="url(#sky)" d="M0 0h1000v1414H0z"/><circle cx="701" cy="749" r="225" fill="#ff987a"/><path d="M0 1050Q500 560 1000 910V1414H0" fill="#85c6b5"/><path d="M0 933 Q450 1210 1000 734V1414H0" fill="${color}"/><path d="M0 1070 Q410 939 1000 1260V1414H0" fill="#123749"/><g fill="#f9e7ba">${Array.from({ length: 13 }, (_, i) => `<use href="#leaf" transform="translate(${45 + i * 83} ${1190 + 82 * Math.sin(i / 2)}) rotate(${i * 24 - 130}) scale(${0.28 + (i % 4) / 6})"/>`).join('')}</g><g font-family="Microsoft YaHei, sans-serif"><text x="78" y="115" font-size="32" letter-spacing="7" fill="${color}">${xml(e.title.slice(0, 22))}</text><path d="M80 155H920" stroke="${color}" stroke-width="2"/>${lines.map((t, i) => `<text x="73" y="${309 + i * 117}" font-size="100" font-weight="bold" fill="#153546">${xml(t)}</text>`).join('')}<text x="82" y="526" font-size="37" fill="#193e48">${xml((sub || '').slice(0, 22))}</text><text x="75" y="1344" font-size="28" fill="#fff">${xml(by)}</text></g></svg>`
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').drawImage(img, 0, 0)
  const jpg = /jpe?g/i.test(spec) && !/png/i.test(spec)
  const blob = await new Promise((res) => c.toBlob(res, jpg ? 'image/jpeg' : 'image/png', 0.95))
  const image = await createImageBitmap(blob)
  const data = { width: image.width, height: image.height, size: blob.size, format: jpg ? 'jpg' : 'png' }
  image.close()
  return { svg, bytes: new Uint8Array(await blob.arrayBuffer()), data }
}
export async function createWork(e, s, cfg, id, note, files, previous, localText) {
  const items = [],
    kind = typeOf(e),
    sig = signature(e, s.profile)
  let meta = {},
    body = '',
    report = { manual: ['请自行检查格式、内容及署名'], errors: [] }
  if (files) {
    for (const f of files) {
      if (
        f.size > 300 * 1024 * 1024 ||
        !f.size ||
        ![
          'png',
          'jpg',
          'jpeg',
          'webp',
          'docx',
          'pdf',
          'txt',
          'zip',
          'pptx',
          'xlsx',
          'mp3',
          'wav',
          'mp4',
          'mov',
          'md',
          'svg',
          'psd',
          'csv',
          'webm',
        ].includes(ext(f.name))
      )
        throw Error('文件为空、超过 300 MB 或格式不支持')
      const bytes = new Uint8Array(await f.arrayBuffer())
      items.push(await store(f.name, bytes))
    }
  } else {
    if ((!localText && (allowed(e) || !cfg?.offline)) || kind === '其他') throw Error('当前不可代生成')
    const prompt = promptFor(e, s.profile, note, previous)
    body = localText || (cfg.demo ? demo(kind, e, note) : await desktop.generate(id, cfg, prompt))
    if (!localText && ['征文', '文档'].includes(kind)) {
      body = body
        .replace(/^【(?:作文标题|征文标题|标题|题目)】\s*/, '')
        .replace(/^【正文】\s*/m, '')
        .replace(/\n+(---\s*)?希望这篇[^\n]*$/, '')
        .trim()
    }
    if (!body?.trim()) throw Error('无可用成品')
    if (sig.anonymous || sig.form) {
      const sanitized = redact(body, s.profile)
      if (body !== sanitized) report.errors.push('身份信息已替换，请复核匿名正文')
      body = sanitized
    }
    const name = clean(sig.anonymous || sig.form ? '作品' : sig.filename || e.title) || '作品'
    if (kind === '海报') {
      const { svg, bytes, data } = await poster(
        sig.anonymous || sig.form ? { ...e, title: redact(e.title, s.profile) } : e,
        body,
        sig.by,
      )
      meta = data
      items.push(await store(name + '.' + meta.format, bytes), await store(name + '.svg', strToU8(svg)))
    } else if (kind === '演示文稿' || kind === '工作簿') {
      try {
        const output = kind === '演示文稿' ? await presentation(body, sig.by) : spreadsheet(body)
        meta = output.meta
        items.push(await store(name + '.' + meta.format, output.bytes, body))
        if (kind === '工作簿' && sig.by) report.manual.push('按要求在表格中填写署名')
      } catch {
        const bytes = strToU8(body)
        items.push(await store(name + '-待整理.txt', bytes, body))
        meta = { format: 'txt', size: bytes.length }
        report.errors.push('排版失败，已保留原文。每行用竖线分隔标题和正文，或使用相同的表格列数')
      }
    } else if (kind === '编程') {
      const project = body.replace(/^```(?:html)?\s*|\s*```$/gi, '')
      items.push(await store('index.html.txt', strToU8(project), project))
      meta = { size: items[0].size, format: 'txt' }
      report.errors.push('仅源码草稿，需本人检查并保存为 HTML')
    } else {
      report.errors.push(...inspectText(body, kind === '征文'))
      const text = body + (sig.by ? '\n\n' + sig.by : '')
      const bytes = docx(text)
      items.push(await store(name + '.docx', bytes, text), await store(name + '.txt', strToU8(text)))
      meta = { format: 'docx', size: bytes.length, count: body.replace(/[\s\p{P}]/gu, '').length }
    }
    if (/pdf/i.test(e.requirements) && ['征文', '文档'].includes(kind)) {
      const bytes = await desktop.printDocument(body + (sig.by ? '\n\n' + sig.by : ''))
      meta.pages = await pageCount(bytes)
      meta.hasPdf = true
      meta.size = Math.max(bytes.length, meta.size)
      items.unshift(await store(name + '.pdf', bytes))
    }
    if (
      !localText &&
      kind === '征文' &&
      /我(?:们)?(?:与|走进|曾经|亲身|参观|参加|经历|发现|来到|踏|遇到|记得|决定|和朋友)/.test(body)
    )
      report.errors.push('含第一人称叙述，请本人核实经历并改稿')
    if (sig.form) items.push(await store('报名表待填字段.txt', strToU8(sig.form)))
    const check = validateWork(kind, e, meta)
    report.manual = [...new Set([...report.manual, ...check.manual])]
    report.errors.push(...check.errors, ...sig.missing.map((k) => '待补' + k))
    if (/披露|声明使用/.test(e.requirements)) report.manual.push('请按要求披露 AI 使用情况')
  }
  const failed = !!report.errors.length
  return {
    id: uid(),
    eventId: e.id,
    at: now(),
    task: id,
    items,
    body,
    meta,
    note,
    report,
    failed,
    label: files
      ? '本人导入'
      : failed
        ? '待修正'
        : localText
          ? '本人修订'
          : cfg.demo
            ? '模拟样例'
            : '待本人提交',
  }
}
export function archive(s, file) {
  file.version = s.files.filter((x) => x.eventId === file.eventId).length + 1
  s.files.unshift(file)
  const event = s.events.find((x) => x.id === file.eventId)
  if (event && !file.failed) event.current = file.id
  const t = file.task && s.tasks.find((x) => x.id === file.task)
  if (t) {
    t.state = file.failed ? 'AI 失败' : 'AI 完成'
    t.error = file.report.errors.join('、')
    notify(s, t.state, t.id, t.title, t.eventId)
  }
}
