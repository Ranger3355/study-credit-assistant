import jsQR from 'jsqr'

// Never follow QR payloads. Return ordinary web addresses for explicit review only.
export function webAddress(value) {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^(?:http|https):\/\//i.test(value) ||
    /[\s\\\p{Cc}\p{Cf}]/u.test(value)
  )
    return ''
  try {
    const url = new URL(value)
    if (
      url.username ||
      url.password ||
      !url.hostname ||
      url.port ||
      url.hostname.includes(':') ||
      !url.hostname.includes('.') ||
      /\.(?:local|localhost|internal|lan)\.?$/i.test(url.hostname) ||
      /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
    )
      return ''
    return url.href
  } catch {
    return ''
  }
}

export function scanCodes(bytes, w, h, bgra = false) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    w * h > 8000000 ||
    bytes.length !== w * h * 4
  )
    return []
  const data = new Uint8ClampedArray(bytes),
    out = []
  for (let j = 0; j < data.length; j += 4) {
    if (bgra) {
      const b = data[j]
      data[j] = data[j + 2]
      data[j + 2] = b
    }
    data[j + 3] = 255
  }
  // Two coloured passes recover cyan/blue cards that have little luminance contrast.
  function tryArea(x, y, width, height, c) {
    const map = new Uint8ClampedArray(width * height * 4)
    for (let v = 0; v < height; v++)
      for (let u = 0; u < width; u++) {
        const dst = (v * width + u) * 4,
          src = ((y + v) * w + x + u) * 4
        if (c < 0) {
          map[dst] = data[src]
          map[dst + 1] = data[src + 1]
          map[dst + 2] = data[src + 2]
        } else map[dst] = map[dst + 1] = map[dst + 2] = (data[src + c] - 90) * 1.55
        map[dst + 3] = 255
      }
    const q = jsQR(map, width, height)
    if (!q) return false
    const link = webAddress(q.data)
    const pts = ['topLeftCorner', 'topRightCorner', 'bottomRightCorner', 'bottomLeftCorner'].map(
      (k) => q.location[k],
    )
    const left = Math.max(0, x + Math.floor(Math.min(...pts.map((p) => p.x))) - 3)
    const right = Math.min(w, x + Math.ceil(Math.max(...pts.map((p) => p.x))) + 3)
    const top = Math.max(0, y + Math.floor(Math.min(...pts.map((p) => p.y))) - 3)
    const bottom = Math.min(h, y + Math.ceil(Math.max(...pts.map((p) => p.y))) + 3)
    for (let j = top; j < bottom; j++) data.fill(255, (j * w + left) * 4, (j * w + right) * 4)
    if (!out.some((item) => item.link === link)) out.push({ link, top, bottom })
    return true
  }
  for (let k = 0; k < 4; k++) {
    if (!tryArea(0, 0, w, h, -1) && !tryArea(0, 0, w, h, 0) && !tryArea(0, 0, w, h, 1)) break
  }
  return out
}
