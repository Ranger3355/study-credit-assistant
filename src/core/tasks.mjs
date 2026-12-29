import { uid, now, profileFields, notify } from './state.mjs'
export function typeOf(e) {
  const t = e.title + ' ' + e.requirements
  if (/PPTX?|演示文稿|幻灯片/i.test(t)) return '演示文稿'
  if (/Excel|xlsx|电子表格|工作簿/i.test(t)) return '工作簿'
  if (/海报|宣传画/.test(t)) return '海报'
  if (/编程|网页|代码/.test(t)) return '编程'
  if (/视频|动画|音频|音乐|PPT|绘画/.test(t)) return '其他'
  if (/征文|故事|诗歌|文章|征稿|稿件|诗词/.test(t)) return '征文'
  if (/策划|报告|文档|方案|总结/.test(t)) return '文档'
  return '其他'
}
export function signature(e, p) {
  const t = [e.requirements, e.naming, e.submission, ...(e.sources || []).map((m) => m.text)].join('\n')
  const anonymous = /匿名|不署名|不得.{0,8}(?:姓名|个人信息)|禁止署名/.test(t)
  const separate = /报名表.{0,12}(单独|另附)|(?:单独|另附).{0,10}报名表/.test(t)
  const missing = new Set()
  function fill(s) {
    const ks = profileFields.filter(
      (k) =>
        s.includes(k) ||
        (k === '联系方式' && /电话|手机/.test(s)) ||
        (k === '个人邮箱' && s.includes('邮箱')),
    )
    return ks
      .map((k) => {
        if (!p[k]) missing.add(k)
        return p[k] || '待补' + k
      })
      .join(' ')
  }
  const lines = t.split(/[\n。；，]/)
  const by =
    anonymous || separate
      ? ''
      : fill(lines.filter((x) => /落款|署名/.test(x) && !/匿名|报名表/.test(x)).join(''))
  const mail = anonymous
    ? ''
    : fill(lines.filter((x) => /邮件|正文|联系/.test(x) && /注明|填写|附|提供|写明/.test(x)).join(''))
  const form = separate ? fill(lines.filter((x) => x.includes('报名表')).join('')) : ''
  const filename =
    !anonymous && !separate && e.naming
      ? e.naming.replace(/学校|学院|专业|班级|姓名|学号|个人邮箱|联系方式/g, (k) => {
          if (!p[k]) missing.add(k)
          return p[k] || '待补' + k
        })
      : ''
  return {
    filename,
    anonymous,
    form,
    mail: anonymous ? '' : mail,
    by: anonymous || separate ? '' : by,
    missing: [...missing],
  }
}
export function redact(text, profile) {
  let t = String(text)
  for (const k of profileFields) {
    const v = profile[k]
    if (v) t = t.replaceAll(v, '[资料]')
  }
  return t.replace(
    /https?:\/\/[^\s，。]+|[\w.+-]+@[\w.-]+|(?:\+?86)?1\d{10}|\d{5,}|(?:姓名|联系人|手机号|学号|微信号|QQ)[:： ]*[^,，。；\n]+/gi,
    '[已移除]',
  )
}
export function promptFor(e, profile, opinion, previous = '') {
  const kind = typeOf(e)
  const brief = { 主题: e.title, 要求: e.requirements, 修改意见: opinion, 原稿: previous.slice(0, 4500) }
  const cmd = {
    海报: '为校园海报写三行文字。第一行是少于十字的短标题，第二行是十五字以内的标语，第三行只写主色十六进制色值。',
    编程: '提供一个自包含的单文件网页项目源码，只输出 HTML。不要外部依赖。',
    征文: '写一篇完整中文征文。除非有指定字数，写约300字，描写一个细节，三段各有不同的场景，末段收束。首行标题，随后为自然段，直接交付正文，不要重复。',
    文档: '请写一份完整的中文文档，首行标题，分段叙述。',
    演示文稿:
      '只输出可直接排版的演示文稿。第一行为封面标题|副标题，余下每行一页，每行严格用 标题|正文 的格式。默认共5页，每页标题少于20字，正文60到100字。不要输出编号、表头或Markdown。',
    工作簿:
      '只输出以竖线 | 分隔的文本表格，每行一条记录，首行是列名，所有行列数相同。不要表格分隔行、公式、代码块或说明。不得虚构统计数据、成绩和人员。',
  }[kind]
  if (!cmd) throw Error('该类型目前仅可手动归档')
  return (
    cmd +
    '不得以学生本人身份叙述。不要使用第一人称。不要解释，不要包含任何署名。资料如下：' +
    redact(JSON.stringify(brief), profile)
  )
}
export function startTask(s, e, provider, quote = null) {
  const t = {
    id: uid(),
    title: e.title,
    eventId: e.id,
    state: quote ? '等待付费授权' : '生成中',
    at: now(),
    provider,
    quote,
  }
  s.tasks.unshift(t)
  if (quote) notify(s, '等待付费授权', t.id, t.title, e.id)
  return t
}
// A paid connector must acquire a fresh grant for each call, including retries.
export function grant(t, agree) {
  if (t.state !== '等待付费授权') return
  if (!agree) {
    t.state = '已取消'
    return
  }
  if (
    !t.quote?.unit ||
    !(t.quote.max > 0) ||
    Date.parse(t.quote.expires) <= Date.now() ||
    !Number.isFinite(Date.parse(t.quote.expires))
  )
    throw Error('估价无效或授权已过期')
  t.authorization = { ...t.quote, provider: t.provider, granted: now(), used: false }
  t.state = '本次已授权'
}
export function consume(t, provider, cost) {
  const a = t.authorization
  if (
    !a ||
    a.used ||
    provider !== a.provider ||
    cost > a.max ||
    !(cost >= 0) ||
    Date.parse(a.expires) <= Date.now()
  ) {
    t.state = '等待付费授权'
    return false
  }
  a.used = true
  return true
}
export function inspectText(body, essay = true) {
  const lines = body
    .split('\n')
    .map((x) => x.trim())
    .filter((x) => x.length > 14)
  const errors = []
  if (
    essay &&
    /(^|\n)\s*(?:#{2,}|[-*]\s+\*\*|【(?:写作思路|提纲|大纲)】)|情感共鸣|具体场景描述|希望这篇/.test(body)
  )
    errors.push('检测到提纲、排版标记或说明文字，请核对正文')
  if (new Set(lines).size < lines.length || /(.{24,})\1{2,}/.test(body.slice(0, 5500)))
    errors.push('检测到重复段落')
  if (!/[。！？…!?.」』”’）)]$/.test(body.trim())) errors.push('结尾可能截断')
  return errors
}
export function validateWork(kind, e, meta) {
  const errors = [],
    manual = ['主题与活动要求', '提交附件及署名']
  const spec = e.requirements || ''
  const limit = spec.match(/(?:不超过|最多|小于)?(\d+(?:\.\d+)?)\s*MB/i)
  if (limit && meta.size > +limit[1] * 1024 * 1024) errors.push('文件超过体积限制')
  if (!meta.size) errors.push('文件为空')
  if (kind === '海报') {
    if (
      (/PNG/i.test(spec) && meta.format !== 'png') ||
      (/JPE?G/i.test(spec) && !['jpg', 'jpeg'].includes(meta.format))
    )
      errors.push('图片格式不符')
    const sz = spec.match(/(\d+)\s*[×xX*]\s*(\d+)/)
    if (sz && (+sz[1] !== meta.width || +sz[2] !== meta.height)) errors.push('尺寸不符')
    if (!meta.width || !meta.height) errors.push('无法读取图片尺寸')
    if (
      (/竖版/.test(spec) && meta.width >= meta.height) ||
      (/横版/.test(spec) && meta.width <= meta.height)
    )
      errors.push('画幅不符')
    if (
      /A3/i.test(spec) &&
      ![meta.width, meta.height].sort((a, b) => a - b).every((v, i) => v === [3508, 4961][i])
    )
      errors.push('请核对 A3 尺寸')
    manual.push('文字、印刷分辨率和出血')
  } else if (['征文', '文档'].includes(kind)) {
    const range = spec.match(/(\d+)\s*(?:[-–~至]\s*(\d+))?\s*字/)
    if (range) {
      const n = meta.count,
        min = +range[1],
        max = +range[2] || 0
      if (
        !n ||
        (max
          ? n < min || n > max
          : /不超过|以内|最多/.test(spec)
            ? n > min
            : /至少|不少于|以上/.test(spec)
              ? n < min
              : n !== min)
      )
        errors.push('字数需调整')
    }
    if (/docx|word/i.test(spec) && meta.format !== 'docx') errors.push('需要 Word 格式')
    manual.push('版式、页数和引用')
  } else if (kind === '演示文稿') {
    if (meta.format !== 'pptx' || !meta.pages) errors.push('未能验证 PPTX')
    manual.push('逐页检查字体、溢出、配图及指定模板')
  } else if (kind === '工作簿') {
    if (meta.format !== 'xlsx' || !meta.rows) errors.push('未能验证 XLSX')
    manual.push('数据真实性、模板和公式，默认单元格为纯文本')
  } else manual.push('源码可运行性和目录结构')
  const pages = spec.match(/(\d+)\s*页/)
  if (pages && meta.pages && meta.pages !== Number(pages[1])) errors.push('请核对页数要求')
  if (/pdf/i.test(spec) && !meta.hasPdf && meta.format !== 'pdf') errors.push('需另行导出 PDF')
  return { errors, manual }
}
export function canRevise(result, config, round) {
  return !!(
    config?.autoFix &&
    config.offline &&
    !config.demo &&
    round < 2 &&
    result.body &&
    result.failed &&
    result.report.errors.some((s) => /字数|提纲|截断|重复段落|页数|第一人称|排版/.test(s))
  )
}
