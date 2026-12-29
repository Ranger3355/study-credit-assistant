import { useState } from 'react'
import { Button, Field, useApp, Popup } from './shared'
import { words } from '../core/sources.mjs'
import { draftFromText, receive } from '../core/recognition.mjs'
import { Summary } from './Schedule'
import { cleanText } from '../core/notice.mjs'
import { ready, interval } from '../core/calendar.mjs'

export function InboxItem({ i, c, onAdded }) {
  const { open, go, commit, run, tip, db, select, setMonth } = useApp()
  const rule = db.groups[i]
  const e = draftFromText(c.text, { published: c.published, direct: c.direct, truncated: c.truncated })
  const link = c.history && !c.truncated && !e?.link && c.links?.length === 1 ? c.links[0] : ''
  return (
    <div className="listrow">
      <button className="pendingTitle grow" onClick={() => open('reviewWindow', { i, id: c.id })}>
        <b>{e?.title || '活动片段'}</b>
        <Summary e={e} />
        {c.file && (
          <small>
            文件消息 · {c.fileName || '未知文件'}{' '}
            {c.fileParsed
              ? `· 已从微信缓存解析 ${c.filePages || 1} 页正文`
              : c.fileLookup === 'missing'
                ? '· 未找到缓存原件'
                : '· 等待补全'}
          </small>
        )}
        {c.expanded && <small>已读取折叠正文</small>}
        {!!link && <small>相邻报名码 · {new URL(link).hostname} · 点标题核对</small>}
      </button>
      {ready(e) && (!c.links?.length || link) ? (
        <Button
          kind="primary"
          onClick={() =>
            run(async () => {
              let result
              commit((s, d) => {
                if (JSON.stringify(d.groups[i]) !== JSON.stringify(rule))
                  throw Error('来源已变化，请重新选择')
                result = receive(s, rule, c, true, link)
              })
              await desktop.reader('drop', i, c.id)
              if (result === '日程') {
                const day = interval(e)[0]
                select(day)
                setMonth(day.slice(0, 7))
                go('日历')
                onAdded?.()
              }
              tip(result === '日程' ? '已加入日历' : result)
            })
          }
        >
          {link ? '带码加入日历' : '加入日历'}
        </Button>
      ) : (
        <Button onClick={() => open('reviewWindow', { i, id: c.id })}>
          {c.links?.length ? '选择报名入口' : '补全信息'}
        </Button>
      )}
    </div>
  )
}
export function ReviewWindow({ i, id }) {
  const { db, readers, back } = useApp()
  const item = readers[i]?.candidates.find((x) => x.id === id)
  return (
    <Popup title={db.groups[i]?.provider === 'qq' ? '核对 QQ 群片段' : '核对微信片段'}>
      {item ? (
        <Review i={i} rule={db.groups[i]} item={item} onDone={back} />
      ) : (
        <p>已停止或该候选已处理。</p>
      )}
    </Popup>
  )
}
function Review({ i, rule, item: c, onDone }) {
  const { commit, tip, run, go, setMonth, select } = useApp()
  const [text, set] = useState(c.text),
    [qr, link] = useState(''),
    [published, date] = useState(c.published || '')
  const e = draftFromText(text, { published, direct: c.direct })
  const dismiss = async () => {
    await desktop.reader('drop', i, c.id)
    onDone?.()
  }
  return (
    <details className="scanResult" open={onDone ? true : undefined}>
      <summary>
        {e?.title?.slice(0, 38) || '请核对文字'}{' '}
        {c.expanded ? '· 折叠正文' : c.joined ? '· 拼接片段' : c.truncated ? '· 片段' : ''}{' '}
        {c.links.length ? '· 有二维码' : ''}
      </summary>
      <Summary e={e} />
      {c.joined && (
        <div className="warn">已按相邻画面的重叠部分拼接。请核对消息边界、漏字和活动名称。</div>
      )}
      {c.file && (
        <div className="fileMessageHint">
          <b>已识别文件消息</b>
          <small>
            {c.fileParsed
              ? `已从聊天缓存自动提取 ${c.filePages || 1} 页正文，请核对识别结果。`
              : `${c.fileName || '原文件'} 未能从聊天缓存提取正文。请重新同步该群后再试，或直接核对下方识别文字。`}
          </small>
        </div>
      )}
      <details open={!ready(e)}>
        <summary>查看和修正文字</summary>
        <Field label={c.direct ? '消息文字' : '识别文字'}>
          <textarea
            rows={6}
            value={text === c.text ? cleanText(text, !c.direct) : text}
            onChange={(evt) => set(evt.target.value)}
          />
        </Field>
        <Field
          label="原始发布时间（可留空）"
          type="datetime-local"
          value={published}
          onChange={(evt) => date(evt.target.value)}
        />
      </details>
      {c.links.length > 0 && (
        <div className="qrChoice">
          <b>邻近二维码 · 请选择对应入口</b>
          <p>仅在本机解码。请核对域名和通知内容，保存不会访问链接。</p>
          <label className="check">
            <input type="radio" name={c.id} checked={!qr} onChange={() => link('')} />
            不关联
          </label>
          {c.links.map((url) => (
            <label className="check" key={url}>
              <input type="radio" name={c.id} checked={qr === url} onChange={() => link(url)} />
              <span>{url}</span>
            </label>
          ))}
        </div>
      )}
      <footer>
        <Button kind="flat" onClick={dismiss}>
          丢弃
        </Button>
        <Button
          kind="primary"
          disabled={!e}
          onClick={() =>
            run(async () => {
              let result
              commit((s) => {
                result = receive(s, rule, { ...c, text, published }, true, qr)
              })
              await dismiss()
              if (result === '日程') {
                const d = interval(e)[0]
                setMonth(d.slice(0, 7))
                select(d)
                go('日历')
                tip('已加入日历')
              } else tip(result === '待确认' ? '已暂存，请补全缺失的信息' : result)
            })
          }
        >
          {ready(e) ? '加入日历' : '暂存待补全'}
        </Button>
      </footer>
    </details>
  )
}
export function WindowReader({ i, dirty }) {
  const { db, readers, run, tip, open } = useApp()
  const rule = db.groups[i],
    state = readers[i]
  const [agree, confirm] = useState(false)
  const start = (continuous) =>
    run(async () => {
      if (!agree || dirty) return
      confirm(false)
      await desktop.reader('start', i, continuous)
    })
  if (!rule) return null
  const restricted = words(rule.allow).length || words(rule.deny).length
  return (
    <article className="readerPanel">
      <header>
        <h3>独立群窗口 · 本机免费识别</h3>
        <span className="readerStatus">
          {state?.active
            ? state.busy
              ? '正在检查'
              : state.watch
                ? '本次持续读取'
                : state.history
                  ? '按需同步'
                  : '单次检查'
            : '未开启'}
        </span>
      </header>
      <p>
        双击目标群，保持独立窗口展开，可被遮挡。先尝试读取消息列表原文，未提供原文时仅识别可见气泡和邻近二维码。下方的单次检查和持续读取只看当前画面。
      </p>
      {rule.selected && !dirty && !restricted && (
        <Button icon="RefreshCw" onClick={() => open('sync', { i })}>
          {state?.history ? '查看同步进度与结果' : '按需同步历史消息'}
        </Button>
      )}
      {state?.error && <div className="warn">{state.error}</div>}
      {state?.active ? (
        <>
          <div className="actions wrap">
            {!state.history && (
              <Button disabled={state.busy} onClick={() => run(() => desktop.reader('refresh', i))}>
                重新检查
              </Button>
            )}
            <Button
              onClick={() =>
                run(async () => {
                  await desktop.reader(state.saved ? 'discard' : 'stop', i)
                  tip('已停止，本次未保存的候选已清除')
                })
              }
            >
              停止并清空候选
            </Button>
          </div>
          {state.seen && (
            <>
              <small>
                {state.method || '本机识别'} · 最近检查{' '}
                {new Date(state.seen).toLocaleString('zh-CN', { hour12: false })}
                {state.unchanged ? ' · 画面未变化' : ''}
              </small>
              <div className="readMetrics">
                {[
                  ['接收文字段', state.total],
                  ['本机过滤', state.filtered],
                  ['二维码', state.qr],
                  ['候选待核对', state.candidates.length],
                ].map(([t, n]) => (
                  <div key={t}>
                    <strong>{n}</strong>
                    {t}
                  </div>
                ))}
              </div>
              <p>
                时间明确的完整通知自动处理。
                {state.saved
                  ? '其他候选加密保存在本机，清空后不再保留。'
                  : '其余候选仅在内存暂存，停止或锁屏即清空。'}
                {state.skipped ? '已移除 ' + state.skipped + ' 条早期候选。' : ''}
              </p>
              {state.candidates.map((c) => (
                <Review key={c.id} item={c} i={i} rule={rule} />
              ))}
            </>
          )}
        </>
      ) : dirty || !rule.selected ? (
        <p>请先选中该群并保存来源。</p>
      ) : restricted ? (
        <div className="warn">
          窗口识别无法可靠核实成员身份。此来源已设置成员名单，仅可补录并指定发送成员。
        </div>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => confirm(e.target.checked)} />
            我已核对{rule.provider === 'qq' ? ' QQ ' : '微信'}账号「{rule.account}
            」与唯一同名的独立群窗口「{rule.group}」，允许本次只读识别。
          </label>
          <div className="actions wrap">
            <Button disabled={!agree} onClick={() => start(false)}>
              检查一次
            </Button>
            <Button disabled={!agree} kind="primary" onClick={() => start(true)}>
              本次持续读取
            </Button>
          </div>
          <small>
            每轮约 5 秒后再检查。窗口识别建议使用浅色主题和简体中文
            OCR。需要自动翻页时请使用「按需同步历史消息」。变更账号前请先停止。
          </small>
        </>
      )}
    </article>
  )
}
