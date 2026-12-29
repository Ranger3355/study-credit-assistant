import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  shell,
  clipboard,
  dialog,
  nativeTheme,
  session,
  powerMonitor,
  safeStorage,
} from 'electron'
import { SyncShelf, scope } from './progress.mjs'
import { WindowMonitor, native, reasons } from './window-reader.mjs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import os from 'node:os'
import fs from 'node:fs'
import { Store, safeName, writeAtomic } from './store.mjs'
import { generate, cancel } from './model.mjs'
const monitor = new WindowMonitor(() => {
  if (win && !win.isDestroyed()) win.webContents.send('readerChanged')
})
const NAME = '学分助手'
app.setName(NAME)
app.setAppUserModelId('local.study.CreditAssistant')
const testRoot = !app.isPackaged && process.env.CREDIT_HOME
if (testRoot) app.setPath('userData', path.resolve(testRoot))
const local = app.getPath('userData')
const html = path.join(__dirname, 'index.html')
const url = pathToFileURL(html).href
const folder = path.join(local, '个人数据')
let win,
  tray,
  quitting = false,
  store,
  stay = false
const show = () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_, argv) => {
    if (!argv.includes('--background')) show()
  })
  app.on('before-quit', () => {
    quitting = true
    monitor.clear()
  })
  app
    .whenReady()
    .then(start)
    .catch(() => {
      dialog.showErrorBox(NAME, '启动失败。请核对个人目录权限或备份文件。原数据已保留。')
      app.quit()
    })
}
async function probe() {
  const r = await native({ op: 'probe' })
  return r.ok ? r : { build: os.release(), arch: os.arch(), unknown: true }
}
async function startup(value) {
  if (!app.isPackaged) return { enabled: false, disabled: true, info: '开发运行，不注册启动项' }
  const args = ['--background'],
    opts = { name: NAME, path: process.execPath, args }
  if (typeof value === 'boolean')
    app.setLoginItemSettings({ ...opts, openAtLogin: value, enabled: value })
  const result = app.getLoginItemSettings(opts)
  const entry = result.launchItems?.find((x) => x.name === NAME && x.scope === 'user')
  const enabled = entry
    ? entry.enabled
    : result.openAtLogin && result.executableWillLaunchAtLogin !== false
  return {
    enabled,
    info: enabled
      ? '已开启 · 登录后进入托盘'
      : value === true || entry || result.openAtLogin
        ? '系统阻止或未生效，请查看 Windows 启动应用'
        : '已关闭 · 手动启动',
  }
}
function handle(name, fn) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.senderFrame?.url !== url || event.sender !== win.webContents) throw Error('未知页面')
    try {
      return await fn(...args)
    } catch (e) {
      throw Error(e.code ? '本机文件操作失败 · ' + e.code : String(e.message).slice(0, 150))
    }
  })
}
async function saveAs(name, bytes) {
  const safe = safeName(name)
  const r = await dialog.showSaveDialog(win, {
    defaultPath: safe,
    filters: [{ name: '导出文件', extensions: [path.extname(safe).slice(1)] }],
  })
  if (r.canceled) return false
  if (path.extname(r.filePath).toLowerCase() !== path.extname(safe).toLowerCase())
    throw Error('请保留原扩展名')
  writeAtomic(r.filePath, bytes)
  return true
}
async function start() {
  store = new Store(folder)
  monitor.shelf = new SyncShelf(folder, safeStorage)
  if (fs.existsSync(store.file)) {
    const backup = path.join(folder, '升级前-' + app.getVersion() + '.json')
    if (!fs.existsSync(backup)) fs.copyFileSync(store.file, backup)
  }
  const db = store.load(true)
  for (const key of ['lock-screen', 'suspend'])
    powerMonitor.on(key, () => {
      monitor.paused = true
      monitor.clear('locked')
    })
  for (const key of ['unlock-screen', 'resume'])
    powerMonitor.on(key, () => {
      monitor.paused = false
    })
  stay = db.prefs.tray
  store.save(db)
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  win = new BrowserWindow({
    title: NAME,
    width: 1330,
    height: 880,
    minWidth: 480,
    minHeight: 420,
    show: false,
    backgroundColor: '#dfeeff',
    icon: path.join(__dirname, 'app.ico'),
    webPreferences: {
      backgroundThrottling: !testRoot,
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', () => monitor.clear())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('close', (e) => {
    if (stay && !quitting && tray) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => {
    if (!quitting) app.quit()
  })
  try {
    tray = new Tray(path.join(__dirname, 'app.ico'))
    tray.setToolTip(NAME)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开学分助手', click: show },
        { label: '完全退出', click: () => app.quit() },
      ]),
    )
    tray.on('double-click', show)
  } catch {
    tray = null
  }
  ipcMain.on('save', (event, data) => {
    try {
      if (event.senderFrame?.url !== url || event.sender !== win.webContents) throw Error()
      store.save(data)
      monitor.validate(data)
      stay = data.prefs.tray
      event.returnValue = true
    } catch {
      event.returnValue = false
    }
  })
  handle('load', () => store.load())
  handle('probe', probe)
  handle('reader', async (action, i, value) => {
    if (action === 'list') return [...monitor.sessions.keys()].map((k) => [k, monitor.current(k)])
    if (!Number.isInteger(i) || i < 0) return null
    if (action === 'start') await monitor.start(store.load(), i, value)
    else if (action === 'history' && value?.confirmed === true) {
      const db = store.load()
      if (value.key !== JSON.stringify([db.school, db.groups[i]])) throw Error('来源已变化，请重新核对')
      await monitor.history(db, i, value.paging === true, value.deep === true, value.expand === true)
    } else if (action === 'archive' && value?.confirmed === true) {
      let file
      if (value.pick === true) {
        const r = await dialog.showOpenDialog(win, {
          title: '选择本人授权的单群原文',
          properties: ['openFile'],
          filters: [{ name: '单群 TXT 或 ChatLab', extensions: ['txt', 'json', 'jsonl'] }],
        })
        if (r.canceled || r.filePaths.length !== 1) return null
        file = r.filePaths[0]
      }
      const db = store.load()
      if (value.key !== JSON.stringify([db.school, db.groups[i]])) throw Error('来源已变化，请重新核对')
      await monitor.fileHistory(db, i, file)
    } else if (action === 'refresh') await monitor.scan(i)
    else if (action === 'stop') monitor.stop(i)
    else if (action === 'discard') await monitor.discard(i)
    else if (action === 'resume' || action === 'forget') {
      const db = store.load(),
        rule = db.groups[i]
      if (!rule?.selected || value?.key !== JSON.stringify([db.school, rule]))
        throw Error('来源发生变化')
      if (action === 'resume') await monitor.resume(db, i)
      else {
        if (monitor.current(i)?.busy) throw Error('请先停止同步')
        monitor.stop(i)
        await monitor.shelf.forget(scope(db, rule))
      }
    } else if (action === 'status') {
      const db = store.load(),
        rule = db.groups[i]
      if (!rule?.selected) return null
      const entry = await monitor.shelf.load(scope(db, rule))
      return { at: entry.window?.at, pending: entry.pending?.length || 0, file: !!entry.file }
    } else if (action === 'drop') monitor.drop(i, value)
    return monitor.current(i)
  })
  handle('ocr', async (bytes) => {
    if (!(bytes instanceof Uint8Array) || bytes.length > 14000000) throw Error('图片过大')
    const reply = await native({ op: 'ocr', data: Buffer.from(bytes).toString('base64') })
    if (!reply.ok) throw Error(reasons[reply.code] || reasons.ocr)
    return reply.lines
  })
  handle('startup', startup)
  handle('nativeTheme', () => ({
    solid: nativeTheme.prefersReducedTransparency || nativeTheme.shouldUseHighContrastColors,
  }))
  handle('copy', (v) => clipboard.writeText(String(v)))
  handle('link', async (href) => {
    const link = new URL(href)
    if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password)
      throw Error('仅支持网页地址')
    const result = await dialog.showMessageBox(win, {
      message: '将在默认浏览器打开链接',
      detail: link.href,
      buttons: ['取消', '打开'],
      cancelId: 0,
      defaultId: 0,
    })
    if (result.response === 1) await shell.openExternal(link.href)
  })
  handle('store', (b) => store.put(b))
  handle('read', (h) => store.read(h))
  handle('exportFile', (name, b) => saveAs(name, b))
  handle('folder', async (id) => {
    if (!id) return shell.openPath(folder)
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('缺少活动编号')
    const s = store.load().schools.find((x) => x.events.some((e) => e.id === id))
    const dir = path.join(folder, '素材', id)
    for (const file of s.files.filter((f) => f.eventId === id)) {
      const dest = path.join(dir, 'v' + Number(file.version))
      fs.mkdirSync(dest, { recursive: true })
      for (const a of file.items) {
        const target = path.join(dest, safeName(a.name))
        if (!fs.existsSync(target)) fs.writeFileSync(target, store.read(a.hash), { flag: 'wx' })
      }
    }
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    return shell.openPath(dir)
  })
  handle('backup', (include) => saveAs('学分助手-个人备份.zip', store.pack(include)))
  handle('inspect', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: '个人备份', extensions: ['zip'] }],
    })
    if (r.canceled) return null
    const file = r.filePaths[0]
    if (fs.statSync(file).size > 360 * 1024 * 1024) throw Error('备份过大')
    return store.inspect(fs.readFileSync(file))
  })
  handle('restore', () => {
    monitor.clear()
    return store.restore()
  })
  handle('printDocument', async (text) => {
    if (typeof text !== 'string' || text.length > 80000) throw Error('文稿过长')
    const escaped = text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
    const [title, ...lines] = escaped.split('\n')
    const document =
      '<!doctype html><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>作品</title><style>@page{size:A4;margin:24mm 23mm}body{font:12pt/1.95 SimSun,serif;white-space:pre-wrap;overflow-wrap:anywhere}h1{text-align:center;font:600 18pt/1.5 Microsoft YaHei;margin:0 0 22pt}</style><h1>' +
      title +
      '</h1>' +
      lines.join('\n')
    const preview = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        javascript: false,
        contextIsolation: true,
        partition: 'print-' + Date.now(),
      },
    })
    try {
      await preview.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(document))
      return new Uint8Array(
        await preview.webContents.printToPDF({
          preferCSSPageSize: true,
          printBackground: false,
          displayHeaderFooter: false,
        }),
      )
    } finally {
      preview.destroy()
    }
  })
  handle('generate', generate)
  handle('cancel', cancel)
  handle('diagnostics', () => ({
    应用: NAME,
    版本: app.getVersion(),
    架构: os.arch(),
    系统: os.release(),
    微信接入: [...monitor.sessions.values()].some((s) => s.watch && !s.ended)
      ? '独立群窗口读取中'
      : '未持续读取',
    数据格式: 1,
  }))
  await win.loadFile(html)
  if (!testRoot && (!process.argv.includes('--background') || !tray)) win.show()
}
