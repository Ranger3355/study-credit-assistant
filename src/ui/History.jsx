import { useState } from 'react'
import { Button, FileButton, Field, Popup, useApp } from './shared'
import { transcript, readTranscriptFile } from '../core/chat.mjs'
import { draftFromText } from '../core/recognition.mjs'
import { Summary } from './Schedule'
import { addEvent, pretty, ready, confirmEvent } from '../core/calendar.mjs'
export function History({ i }) {
  const { db, run, tip, commit, back } = useApp()
  const rule = db.groups[i]
  const [raw, text] = useState(''),
    [review, set] = useState(null),
    [chosen, choose] = useState([])
  const analyse = () => {
    const r = transcript(raw, rule)
    set(r)
    text('')
    choose([])
  }
  const save = () => {
    const counts = []
    commit((s, d) => {
      if (!d.groups[i]?.selected || JSON.stringify(d.groups[i]) !== JSON.stringify(rule))
        throw Error('来源已变更，请重新选择')
      for (const n of chosen) {
        const m = review.items[n]
        const e = draftFromText(m.text, {
          provider: rule.provider || 'wechat',
          account: rule.account,
          group: rule.group,
          published: m.published,
          direct: true,
          label: (rule.provider === 'qq' ? 'QQ · ' : '') + '本人补录 · 单群聊天记录',
        })
        if (!e) continue
        const status = addEvent(s, e)
        counts.push(status === '待确认' && ready(e) ? confirmEvent(s, e) : status)
      }
    })
    back()
    tip(
      '已加入日历 ' +
        counts.filter((x) => x === '日程').length +
        ' 项 · ' +
        counts.filter((x) => x === '待确认').length +
        ' 条待确认 · ' +
        counts.filter((x) => x.includes('重复') || x.includes('合并')).length +
        ' 条已去重或合并',
    )
  }
  return (
    <Popup title="补录单群聊天记录" large>
      <p>
        {rule.account}　/　{rule.group}
      </p>
      {!review ? (
        <>
          <p>
            请只提供此群中本人选取的记录，保留发送人、完整日期和时间。只在当前窗口临时处理，无法确定的边界会标明。不会读取剪贴板、登录聊天软件或推进自动同步时间。
          </p>
          <FileButton
            accept=".txt"
            onFiles={([f]) =>
              run(async () => {
                if (f.size > 1000000 || !f.name.toLowerCase().endsWith('.txt'))
                  throw Error('请选择 1 MB 以内的单群 TXT 文件')
                const result = readTranscriptFile(new Uint8Array(await f.arrayBuffer()), rule)
                set(result)
                text('')
                choose([])
              })
            }
          >
            读取单群 TXT
          </FileButton>
          <small>文件首行请填写「群聊名称：{rule.group}」，或直接粘贴下方格式的原文。</small>
          <Field label="一组记录可包含多条消息">
            <textarea
              rows={9}
              autoFocus
              value={raw}
              onChange={(e) => text(e.target.value)}
              placeholder={
                '示例成员 2027/04/07 15:20\n校园读书会活动通知，明天 19:00 开始。\n示例成员 2027/04/07 15:22\n收到'
              }
            />
          </Field>
          <footer>
            <Button onClick={back}>取消</Button>
            <Button kind="primary" disabled={!raw.trim()} onClick={() => run(analyse)}>
              在本机筛选
            </Button>
          </footer>
        </>
      ) : (
        <>
          <p>
            识别 {review.total} 条消息 · 保留 {review.items.length} 条候选。只保存勾选的通知。
          </p>
          {Object.entries(review.counts).map(([k, v]) => (
            <small key={k}>
              {k} {v}　
            </small>
          ))}
          {!!review.skipped && (
            <div className="warn">
              {review.skipped} 行标题、时间或内容无法归属，已跳过。请核对以下原文。
            </div>
          )}
          {review.items.length > 1 && (
            <Button
              kind="flat"
              onClick={() =>
                choose(chosen.length === review.items.length ? [] : review.items.map((_, n) => n))
              }
            >
              {chosen.length === review.items.length ? '取消全选' : '全选活动'}
            </Button>
          )}
          {review.items.map((m, n) => (
            <article key={n}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={chosen.includes(n)}
                  onChange={(e) =>
                    choose(e.target.checked ? [...chosen, n] : chosen.filter((x) => x !== n))
                  }
                />
                {pretty(m.published)}　{draftFromText(m.text)?.title?.slice(0, 45)}
              </label>
              <Summary e={draftFromText(m.text, { published: m.published, direct: true })} />
              <details>
                <summary>查看原文</summary>
                <pre>{m.text}</pre>
              </details>
            </article>
          ))}
          <footer>
            <Button onClick={() => set(null)}>重新粘贴</Button>
            <Button disabled={!chosen.length} kind="primary" onClick={() => run(save)}>
              加入日历，缺项暂存
            </Button>
          </footer>
        </>
      )}
    </Popup>
  )
}
