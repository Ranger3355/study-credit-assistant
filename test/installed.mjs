import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const exe = path.resolve(process.argv[2]),
  home = path.resolve(process.argv[3]),
  mode = process.argv[4]
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const app = await electron.launch({
  executablePath: exe,
  args: ['--background', '--disable-gpu', '--user-data-dir=' + home],
  env,
  timeout: 20000,
})
try {
  const p = await app.firstWindow()
  await p.waitForLoadState('domcontentloaded')
  p.setDefaultTimeout(12000)
  const stats = await app.evaluate(({ app, BrowserWindow }) => ({
    name: app.getName(),
    path: app.getPath('userData'),
    visible: BrowserWindow.getAllWindows()[0].isVisible(),
    packaged: app.isPackaged,
  }))
  console.log('installed app', stats.name, stats.visible, stats.packaged)
  assert.equal(stats.path, home)
  assert.equal(stats.packaged, true)
  assert.equal(stats.name, '学分助手')
  await p.locator('#root > div').waitFor()
  const startup = async (val) => p.evaluate((value) => window.desktop.startup(value), val)
  const boot = await startup()
  if (mode === 'reinstall') {
    const checked = await p.evaluate(() => desktop.probe())
    assert.equal(checked.ok, true)
    const active = await p.evaluate(() => desktop.reader('list'))
    assert.equal(active.length, 0)
    console.log('PASS packaged native probe, no enabled sources')
  }
  console.log('startup', mode, boot.enabled)
  if (mode === 'diagnostic') {
    assert.equal(boot.enabled, false)
    try {
      console.log(await startup(true))
      console.log(
        await app.evaluate(({ app }) => {
          const r = app.getLoginItemSettings({ path: process.execPath, args: ['--background'] })
          return [
            r.openAtLogin,
            r.executableWillLaunchAtLogin,
            r.launchItems.filter((x) => x.name === '学分助手').map((x) => [x.scope, x.enabled, x.args]),
          ]
        }),
      )
    } finally {
      console.log('off', await startup(false))
    }
  } else if (mode === 'install') {
    assert.equal(boot.enabled, false)
    const b = p.getByRole('button', { name: '跳过引导' })
    await b.waitFor()
    await b.evaluate((el) => el.click())
    const data = await p.evaluate(async () => {
      const db = await desktop.load()
      const hash = await desktop.store(new TextEncoder().encode('sample file'))
      const s = db.schools[0]
      s.files.push({ id: 'test', eventId: '1', items: [{ name: 'test.txt', hash }] })
      s.entries.push({
        id: '1',
        key: 'test',
        title: '测试事项',
        track: '积分',
        unit: '分',
        date: '2026-12-01',
        value: '1.5',
        eventId: '1',
      })
      return desktop.save(db)
    })
    assert.ok(data)
    const on = await startup(true)
    console.log(
      'toggle',
      on,
      await app.evaluate(({ app }) => {
        const result = app.getLoginItemSettings({ path: process.execPath, args: ['--background'] })
        return [
          result.openAtLogin,
          result.executableWillLaunchAtLogin,
          result.launchItems.filter((x) => x.name === '学分助手').map((x) => [x.scope, x.enabled]),
        ]
      }),
    )
    assert.ok(on.enabled)
  } else {
    const info = await p.evaluate(async () => {
      const s = (await desktop.load()).schools[0]
      return [
        s.entries.length,
        s.entries[0].value,
        new TextDecoder().decode(await desktop.read(s.files[0].items[0].hash)),
      ]
    })
    assert.deepEqual(info, [1, '1.5', 'sample file'])
    assert.equal(boot.enabled, mode === 'upgrade')
    if (mode === 'upgrade') {
      assert.equal((await startup(false)).enabled, false)
      assert.equal((await startup(true)).enabled, true)
    }
    console.log('restored', ...info)
  }
} finally {
  await app.close()
}
