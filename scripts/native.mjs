import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
if (process.platform !== 'win32') throw Error('读取组件需要在 Windows 上编译')
const root = process.env.SystemRoot
const runtime = path.join(root, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
const compiler = path.join(runtime, 'csc.exe')
const refs = [
  'System.Runtime',
  'System.Runtime.WindowsRuntime',
  'System.Runtime.InteropServices.WindowsRuntime',
  'System.Web.Extensions',
  'System.Drawing',
]
const metadata = ['AI', 'Media', 'Foundation', 'Storage', 'Globalization', 'Graphics']
fs.mkdirSync('dist', { recursive: true })
execFileSync(
  compiler,
  [
    '/nologo',
    '/target:exe',
    '/platform:x64',
    '/optimize+',
    '/codepage:65001',
    '/out:dist\\GroupReader.exe',
    ...refs.map((x) => '/reference:' + path.join(runtime, x + '.dll')),
    ...metadata.map(
      (x) => '/reference:' + path.join(root, 'System32', 'WinMetadata', 'Windows.' + x + '.winmd'),
    ),
    'src\\windows\\GroupWindow.cs',
    ...['UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'].map(
      (x) => '/reference:' + path.join(runtime, 'WPF', x + '.dll'),
    ),
    'src\\windows\\LineReader.cs',
    'src\\windows\\GroupText.cs',
    'src\\windows\\QQGroup.cs',
    'src\\windows\\GroupPaging.cs',
    'src\\windows\\Folded.cs',
    'src\\windows\\Reader.cs',
  ],
  { stdio: 'inherit', windowsHide: true },
)
const { createHash } = await import('node:crypto')
const model = 'ch_PP-OCRv4_rec_infer.onnx'
const bytes = fs.readFileSync(path.join('models', model))
if (
  createHash('sha256').update(bytes).digest('hex') !==
  '48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b'
)
  throw Error('识别模型校验未通过')
fs.writeFileSync(path.join('dist', model), bytes)
fs.copyFileSync('models/LICENSE.txt', 'dist/PP-OCR-LICENSE.txt')
fs.copyFileSync('models/NOTICE.txt', 'dist/PP-OCR-NOTICE.txt')
