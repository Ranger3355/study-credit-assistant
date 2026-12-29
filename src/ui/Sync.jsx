import { useState, useEffect } from 'react'
import { Button, Field, Popup, useApp } from './shared'
import { words } from '../core/sources.mjs'
import { InboxItem } from './Reader'
import { ready } from '../core/calendar.mjs'
import { draftFromText } from '../core/recognition.mjs'
const reasons = {
  checkpoint: '已找到上次读到的位置。',
  file: '只同步所选文件里的文字，不打开聊天软件或链接。',
  current: '最新内容与上次相同，已跳过历史识别。',
  saved: '这是上次保留的活动，本次没有访问聊天窗口。',
  visible: '只检查了当前画面。选择自动翻页可向前查找。',
  unlocated: '未能定位到最新消息，已停止向前查找。',
  unsupported: '这个窗口没有提供可用的翻页方式，只检查了当前内容。',
  boundary: '已找到早于回溯起点的时间标记。',
  limit: '已达到本次读取上限，可能还有更早的通知。',
  gap: '有多处画面无法接上，已停止。请核对可能缺失的通知。',
  unchanged: '向前翻页后内容未变，未能确认更早的消息。',
  edge: '翻页后没有新内容，可能已到顶部或客户端尚未加载更早的消息。',
}
export function Sync({ i }) {
  const { db, readers } = useApp()
  const ongoing = Object.keys(readers).find((k) => readers[k]?.busy && readers[k]?.history)
  const [qq, choose] = useState(db.groups[i ?? ongoing]?.provider === 'qq')
  return (
    <Channel
      key={String(qq)}
      initial={(db.groups[i]?.provider === 'qq') === qq ? i : undefined}
      qq={qq}
      switchTo={choose}
      busy={ongoing != null}
    />
  )
}
function Channel({ initial, qq, switchTo, busy }) {
  const platform = qq ? 'QQ' : '微信'
  const makeRule = (group) => ({
    group,
    selected: true,
    account: '本机' + platform,
    ...(qq ? { provider: 'qq' } : {}),
  })
  const { db, readers, open, run, commit, tip, back, go, close } = useApp()
  const groups = db.groups
    .map((g, i) => ({ ...g, i }))
    .filter((g) => g.selected && (g.provider === 'qq') === qq)
  const active = groups.find((g) => readers[g.i]?.busy && readers[g.i]?.history)
  const [i, select] = useState(initial ?? active?.i ?? groups[0]?.i ?? -1)
  const [name, rename] = useState(''),
    [paging, enable] = useState(false),
    [expand, allowExpand] = useState(false),
    [deep, extend] = useState(false)
  const rule = db.groups[i],
    state = readers[i],
    report = state?.history
  const restricted = !!(words(rule?.allow).length || words(rule?.deny).length)
  const [fileMode, setFile] = useState(false),
    [status, setStatus] = useState({}),
    [reset, askReset] = useState(false)
  useEffect(() => {
    let valid = true
    setStatus({})
    askReset(false)
    if (rule)
      desktop
        .reader('status', i)
        .then((info) => {
          if (valid) setStatus(info || {})
        })
        .catch(() => {})
    return () => {
      valid = false
    }
  }, [i, state?.busy, state?.seen, state?.candidates?.length])
  const archive = fileMode || restricted
  const canStart =
    !busy && !active && !state?.busy && !state?.watch && (!state?.candidates?.length || state.saved)
  const incremental = !!status.at && !deep
  const move = paging || !!status.at || !!state?.saved
  const currentKey = JSON.stringify([db.school, rule])
  const main = [],
    fragments = []
  for (const c of state?.candidates || []) {
    const e = draftFromText(c.text, { direct: c.direct, published: c.published, truncated: c.truncated })
    const list = ready(e) && !c.truncated ? main : fragments
    list.push(
      <InboxItem
        key={c.id}
        i={i}
        c={c}
        onAdded={() => {
          if (state.candidates.length === 1) back()
        }}
      />,
    )
  }
  const bind = () => {
    if (rule) return i
    const group = name.trim()
    if (!group || db.groups.some((g) => g.group === group && (g.provider === 'qq') === qq))
      throw Error('请在群来源中选择已有群，或填写唯一的群名')
    const index = db.groups.length
    commit((s, d) => d.groups.push(makeRule(group)))
    select(index)
    return index
  }
  const start = (pick = false) =>
    run(async () => {
      if (!canStart) return
      tip('')
      const index = bind()
      enable(false)
      allowExpand(false)
      const key = JSON.stringify([db.school, rule || makeRule(name.trim())])
      extend(false)
      if (archive)
        await desktop.reader('archive', index, { key, confirmed: true, pick: pick || !status.file })
      else
        await desktop.reader('history', index, {
          confirmed: true,
          paging: move,
          key,
          deep: move && deep,
          expand: move && expand,
        })
    })
  const stop = () =>
    run(async () => {
      await desktop.reader(state?.saved && !state?.busy ? 'discard' : 'stop', i)
      tip('已停止，已保存的日程不受影响')
    })
  return (
    <Popup title={'同步' + platform}>
      <div className="tabs syncChannels">
        <button
          type="button"
          disabled={busy}
          className={qq ? '' : 'on'}
          aria-pressed={!qq}
          onClick={() => switchTo(false)}
        >
          微信群
        </button>
        <button
          type="button"
          disabled={busy}
          className={qq ? 'on' : ''}
          aria-pressed={qq}
          onClick={() => switchTo(true)}
        >
          QQ 群
        </button>
      </div>
      {groups.length > 0 && (
        <Field label="本次只读这个群">
          <select
            value={i}
            disabled={!!active}
            onChange={(e) => {
              select(+e.target.value)
              setFile(false)
              enable(false)
              allowExpand(false)
              extend(false)
            }}
          >
            {groups.map((g) => (
              <option key={g.i} value={g.i}>
                {g.group} · {g.account}
              </option>
            ))}
            <option value={-1}>添加其他群</option>
          </select>
        </Field>
      )}
      {!rule && (
        <Field
          autoFocus
          label={archive ? '原文所属群名' : '独立群窗口名称'}
          placeholder="输入完整群名，首次填写即可"
          maxLength={100}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
      )}
      {canStart && !restricted && (
        <div className="actions syncModes">
          <Button kind={!archive ? 'primary' : ''} onClick={() => setFile(false)}>
            {platform}窗口
          </Button>
          <Button
            kind={archive ? 'primary' : ''}
            onClick={() => {
              setFile(true)
              allowExpand(false)
            }}
          >
            原文文件
          </Button>
        </div>
      )}
      {status.pending > 0 && !state?.candidates?.length && canStart && (
        <Button onClick={() => run(() => desktop.reader('resume', i, { key: currentKey }))}>
          查看上次待处理的 {status.pending} 条
        </Button>
      )}
      {archive && canStart ? (
        <p>
          无需打开{platform}。选择本人已有的单群 ChatLab JSON、JSONL 或带群名的
          TXT。文件需由你或授权来源更新，首次同步近 7 天，之后提取新增文字。
        </p>
      ) : restricted ? (
        <div className="warn">来源设有成员名单，窗口无法核实发送人。请导入有发送人的单群文字记录。</div>
      ) : (
        !report &&
        !state?.watch && (
          <p>
            {qq
              ? '支持当前 Windows QQ 客户端的独立群窗口读取。群名无需填写人数。请保持窗口展开并切回助手，匹配失败时可改用单群原文文件。'
              : '支持当前 Windows 微信客户端的独立群窗口读取。在微信中单独打开目标群，保持独立窗口展开，可以被遮挡。优先读取消息原文，取不到时在本机识别。无需上传聊天内容。'}
          </p>
        )
      )}
      {state?.error && (
        <div role="alert" className="warn">
          {state.error}
        </div>
      )}
      {state?.watch && <p>此群正在持续读取。停止后可单独同步历史。</p>}
      {report && (
        <article aria-live="polite" className="syncReport">
          <header>
            <h3>{report.phase}</h3>
            <small>{state.method || ''}</small>
          </header>
          {report.route !== 'saved' && (
            <div className="readMetrics">
              {[
                report.route === 'file'
                  ? ['原文', report.segments]
                  : [report.method === 'text' ? '批次' : '画面', report.pages],
                report.route === 'file' ? ['去重', report.existing] : ['文字段', report.segments],
                ['已过滤', report.filtered],
                [report.incremental ? '新增候选' : '活动候选', report.added ?? report.found],
              ].map(([label, n]) => (
                <div key={label}>
                  <strong>{n ?? '–'}</strong>
                  {label}
                </div>
              ))}
            </div>
          )}
          {state.busy ? (
            <p>
              {report.route === 'file'
                ? '正在本机筛选单群文字…'
                : '请保持群窗口展开，完成前不要操作该群。关闭此面板后仍会继续。'}
            </p>
          ) : (
            <>
              <p>
                {report.interrupted
                  ? '群窗口已切到前台，停止翻页，已读候选仍可核对。'
                  : reasons[report.reason]}
                {['window', 'access'].includes(report.route) &&
                  (report.returned ? ' 已回到最新消息附近。' : ' 未能确认回到最新位置。')}
              </p>
              {report.route !== 'saved' && (
                <small>
                  {report.elapsed != null ? '耗时 ' + (report.elapsed / 1000).toFixed(2) + ' 秒 · ' : ''}
                  {report.route !== 'file' && (
                    <>
                      二维码 {report.qr} · 断页 {report.gaps} ·{' '}
                    </>
                  )}
                  {report.committed
                    ? '已保存进度'
                    : report.committed === false
                      ? '覆盖不完整，保留原进度'
                      : '本次未更新进度'}
                </small>
              )}
              {!!report.merged && <small>已合并 {report.merged} 条重复或不完整片段。</small>}
              {!!report.folded && (
                <small>
                  已展开 {report.expanded} / {report.folded} 条折叠消息。
                </small>
              )}
              {report.folded > report.expanded && (
                <div className="warn">
                  {report.readerOpen ? '已有“消息阅读”窗口，请先关闭。' : ''}
                  有折叠内容未读取，请选择“本次展开折叠消息的更多”重新同步，或粘贴文字补录。
                </div>
              )}
              {!!state.skipped && (
                <div className="warn">超出暂存容量，另有 {state.skipped} 条没有保留。</div>
              )}
              {report.located === false && <div className="warn">起点未能定位到最新消息。</div>}
              {!!report.found && state.candidates.length > 0 && (
                <p>点击活动名称可修改。带码加入只保存入口，不打开网址。</p>
              )}
              {!!report.found && !state.candidates.length && (
                <div className="actions">
                  <small>已处理的通知可在日历或待确认中查看。</small>
                  <Button
                    onClick={() => {
                      close()
                      go('待确认')
                    }}
                  >
                    查看待确认
                  </Button>
                </div>
              )}
            </>
          )}
        </article>
      )}
      {main}
      {!!fragments.length && (
        <details>
          <summary>信息不全或有疑问 · {fragments.length} 条</summary>
          {fragments}
        </details>
      )}
      {canStart && !archive && (
        <div className="syncOption">
          {status.at && <b>上次同步 {new Date(status.at).toLocaleString('zh-CN', { hour12: false })}</b>}
          {!status.at && !state?.saved && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={paging}
                  onChange={(e) => {
                    enable(e.target.checked)
                    allowExpand(false)
                  }}
                />
                本次自动翻页，补读之前的通知
              </label>
              <small>
                {paging
                  ? '从最新消息往前查找，首次以近 7 天为目标。翻页可能改变阅读位置和未读状态，中途停止会停在当页。'
                  : '默认仅检查当前画面。'}
              </small>
            </>
          )}
          {!!(status.at || state?.saved) && (
            <small>点击下方同步按钮即允许本次翻页，可能改变该群阅读位置和未读状态。</small>
          )}
          {move && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={expand}
                  onChange={(e) => allowExpand(e.target.checked)}
                />
                本次展开折叠消息的“更多”
              </label>
              {expand && (
                <small>
                  只尝试展开可核对的文字预览，可能弹出“消息阅读”并在读完后关闭。已有全文窗口不会被读取。上次有未展开消息时会重新检查近
                  7 天。
                </small>
              )}
            </>
          )}
          {!!status.at && (
            <label className="check">
              <input type="checkbox" checked={deep} onChange={(e) => extend(e.target.checked)} />
              重新回溯最近 7 天，忽略上次位置
            </label>
          )}
        </div>
      )}
      {canStart && <small>请核对账号与群名。同步进度和待处理活动仅在本机加密保存。</small>}
      {canStart && !!(status.at || status.file || status.pending) && (
        <details>
          <summary>管理本群同步</summary>
          {status.file && archive && <Button onClick={() => start(true)}>更换原文文件</Button>}
          {reset ? (
            <>
              <p>删除本群的同步位置、文件关联及待处理候选。已保存的日程会保留。</p>
              <Button
                onClick={() =>
                  run(async () => {
                    await desktop.reader('forget', i, { key: currentKey })
                    setStatus({})
                    askReset(false)
                    extend(false)
                    enable(false)
                    allowExpand(false)
                  })
                }
              >
                确认清除
              </Button>
            </>
          ) : (
            <Button kind="flat" onClick={() => askReset(true)}>
              清除本群同步记录
            </Button>
          )}
        </details>
      )}
      <footer>
        {!state?.busy && !state?.candidates?.length && (
          <Button
            kind="flat"
            disabled={!rule && !name.trim()}
            onClick={() => run(() => open('history', { i: bind() }))}
          >
            粘贴单群原文
          </Button>
        )}
        {state?.active && (state.busy || state.watch || state.candidates.length > 0) ? (
          <Button onClick={stop}>
            {state.busy ? '停止同步' : state.candidates.length ? '清空候选' : '停止读取'}
          </Button>
        ) : null}
        {canStart ? (
          <Button
            kind="primary"
            disabled={!rule && !name.trim()}
            onClick={() => start()}
            icon="RefreshCw"
          >
            {archive
              ? status.file
                ? '同步新增原文'
                : '选择单群文件'
              : incremental
                ? '翻页同步新增'
                : move
                  ? '开始自动同步'
                  : '检查当前画面'}
          </Button>
        ) : (
          <Button kind="primary" onClick={back}>
            {state?.busy ? '后台继续' : '返回'}
          </Button>
        )}
      </footer>
    </Popup>
  )
}
