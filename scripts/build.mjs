import fs from 'node:fs'
import './native.mjs'
import { build } from 'esbuild'
import { createCanvas } from '@napi-rs/canvas'
fs.mkdirSync('dist', { recursive: true })
const opts = { bundle: true, minify: true, legalComments: 'eof', logLevel: 'info' }
await build({
  ...opts,
  entryPoints: ['src/main.mjs'],
  external: ['electron'],
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/main.cjs',
})
await build({
  ...opts,
  entryPoints: ['src/ui/App.jsx'],
  platform: 'browser',
  target: 'chrome135',
  format: 'esm',
  outfile: 'dist/app.js',
  jsx: 'automatic',
})
for (const f of ['preload.cjs', 'index.html']) fs.copyFileSync('src/' + f, 'dist/' + f)
await build({
  ...opts,
  entryPoints: ['src/window-worker.mjs'],
  platform: 'node',
  format: 'cjs',
  outfile: 'dist/window-worker.cjs',
})
for (const p of ['cmaps', 'standard_fonts', 'wasm', 'build/pdf.worker.min.mjs'])
  fs.cpSync('node_modules/pdfjs-dist/' + p, 'dist/' + p.split('/').pop(), { recursive: true })
const licenses = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'decimal.js',
  'fflate',
  'pdfjs-dist',
  'electron',
  'jsqr',
  'pptxgenjs',
  'jszip',
  // Include notices for libraries embedded by JSZip's distribution too.
  'pako',
  'lie',
  'immediate',
  'setimmediate',
  'readable-stream',
  'core-util-is',
  'inherits',
  'isarray',
  'process-nextick-args',
  'safe-buffer',
  'string_decoder',
  'util-deprecate',
]
const notice = licenses.map((n) => {
  const path = 'node_modules/' + n + '/'
  const file = fs.readdirSync(path).find((f) => /^licen[cs]e(\.|$)/i.test(f))
  const license = file
    ? fs.readFileSync(path + file, 'utf8')
    : n === 'isarray'
      ? fs
          .readFileSync(path + 'README.md', 'utf8')
          .split('## License')[1]
          ?.trim()
      : null
  if (!license) throw Error(n)
  return n + ' ' + JSON.parse(fs.readFileSync(path + 'package.json')).version + '\n' + license
})
fs.writeFileSync('dist/THIRD-PARTY.txt', notice.join('\n\n'))
const c = createCanvas(256, 256),
  g = c.getContext('2d')
const grad = g.createLinearGradient(0, 0, 205, 235)
grad.addColorStop(0, '#0866ff')
grad.addColorStop(1, '#3dafff')
g.fillStyle = grad
g.beginPath()
g.roundRect(0, 0, 256, 256, 59)
g.fill()
g.lineWidth = 10
g.strokeStyle = 'white'
g.fillStyle = '#ffffff77'
g.lineJoin = 'round'
g.beginPath()
g.moveTo(128, 87)
g.quadraticCurveTo(81, 64, 54, 80)
g.lineTo(54, 172)
g.quadraticCurveTo(85, 159, 128, 180)
g.quadraticCurveTo(171, 159, 202, 172)
g.lineTo(202, 80)
g.quadraticCurveTo(171, 64, 128, 87)
g.lineTo(128, 180)
g.fill()
g.stroke()
const png = c.toBuffer('image/png'),
  h = Buffer.from('00000100010000000000010020000000000016000000', 'hex')
h.writeUInt32LE(png.length, 14)
fs.writeFileSync('dist/app.ico', Buffer.concat([h, png]))
fs.writeFileSync('dist/icon.png', png)
