import { parentPort, workerData } from 'node:worker_threads'
import { readBubbles, reviewBubbles, textItems } from './core/recognition.mjs'
import { scanCodes } from './core/qr.mjs'
try {
  const { frame, rule } = workerData
  const direct = frame.method === 'text'
  const pixels = direct ? null : Buffer.from(frame.pixels, 'base64')
  if (!direct && pixels.byteLength !== frame.w * frame.h * 4) throw Error()
  let bubbles = direct
    ? textItems(frame.messages, frame.now, frame.since, frame.history && rule.provider === 'qq')
    : readBubbles(frame, pixels)
  if (frame.history) {
    if (!direct && frame.clip) bubbles = bubbles.filter((b) => b.top >= frame.clip - 5)
    const lastOld = bubbles.findLastIndex((b) => b.published === 'old')
    if (lastOld >= 0) bubbles = bubbles.slice(lastOld + 1)
  }
  const results = reviewBubbles(bubbles, rule)
  // A QR from an unrelated image does not belong in an activity.
  const interested = results.candidates.filter((m) =>
    /扫码|二维码|报名|入群|扫描|链接|进群/.test(m.text),
  )
  const codes = []
  // Scan only a bounded area below a matching message. Tall stitched strips may
  // contain several unrelated pictures and can exceed a decoder's pixel limit.
  if (!direct && interested.length) {
    if (!frame.history) codes.push(...scanCodes(pixels, frame.w, frame.h, true))
    else
      for (const item of interested) {
        const y = Math.max(0, item.end - 16)
        const to = Math.min(
          frame.h,
          y + Math.ceil(frame.dpi * 6),
          bubbles.find((b) => b.top > item.end)?.top || frame.h,
        )
        if (to - y < 55) continue
        for (const code of scanCodes(
          pixels.subarray(y * frame.w * 4, to * frame.w * 4),
          frame.w,
          to - y,
          true,
        ))
          if (!codes.some((c) => c.link === code.link && Math.abs(c.top - (code.top + y)) < 16))
            codes.push({ ...code, top: code.top + y, bottom: code.bottom + y })
      }
  }
  const mapCandidate = (m) => ({
    text: m.text.slice(0, 9000),
    file: !!m.file,
    ...(m.file ? { fileName: m.fileName || m.text.slice(0, 240) } : {}),
    pendingFile: !!m.pendingFile,
    expanded: !!m.expanded,
    direct,
    joined: !!m.joined,
    history: !!frame.history,
    truncated: m.truncated || m.text.length > 9000,
    published: m.published,
    links:
      !m.multiple && interested.includes(m)
        ? codes
            .filter(
              (c) =>
                c.link &&
                c.top >= m.end - 4 &&
                c.top - m.end < frame.dpi * 2.2 &&
                !bubbles.some((other) => other.top > m.end && other.top < c.top),
            )
            .map((c) => c.link)
        : [],
  })
  const candidates = results.candidates.map(mapCandidate)
  const fileCards = (results.fileCards || [])
    .filter((m) => !candidates.some((c) => c.fileName === m.fileName && c.published === m.published))
    .map(mapCandidate)
  pixels?.fill(0)
  parentPort.postMessage({
    ok: true,
    candidates,
    fileCards,
    filtered: results.filtered,
    total: bubbles.length,
    qr: codes.length,
    old: bubbles.some((b) => b.published === 'old'),
  })
} catch {
  parentPort.postMessage({ ok: false, code: 'ocr' })
}
