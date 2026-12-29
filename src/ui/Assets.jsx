import { useState } from 'react'
import { useApp, Button, Popup, Thumbnail, FileButton, Field, Empty, Copy } from './shared'
import { packageFiles } from '../files.mjs'
import { allowed } from '../core/calendar.mjs'
import { grant, typeOf } from '../core/tasks.mjs'
export function Assets({ id }) {
  const { db, s, commit, open, make, run, tip } = useApp()
  const versions = s.files.filter((x) => x.eventId === id),
    e = s.events.find((x) => x.id === id)
  const [index, select] = useState(() =>
      Math.max(
        0,
        versions.findIndex((x) => x.id === e.current),
      ),
    ),
    [note, change] = useState(''),
    [edited, revise] = useState(null)
  const file = versions[index] || versions[0]
  const [chosen, check] = useState([0])
  if (!file) return null
  async function pack() {
    const parts = []
    for (const i of chosen) {
      const item = file.items[i]
      parts.push({ ...item, bytes: await desktop.read(item.hash) })
    }
    if (await desktop.exportFile('作品-v' + file.version + '.zip', packageFiles(parts)))
      tip('已打包，提交状态未改变')
  }
  return (
    <Popup title={e.title} large>
      <div className="tabs">
        {versions.map((x, i) => (
          <button
            key={x.id}
            className={i === index ? 'on' : ''}
            onClick={() => {
              select(i)
              revise(null)
              check([0])
            }}
          >
            V{x.version} {e.current === x.id ? '· 选用' : ''}
          </button>
        ))}
      </div>
      <p>
        {file.label}　{new Date(file.at).toLocaleString()}　{file.note !== file.label ? file.note : ''}
      </p>
      {file.items.map((a, i) => (
        <div className="listrow" key={i}>
          <input
            aria-label={'打包 ' + a.name}
            type="checkbox"
            checked={chosen.includes(i)}
            onChange={(v) => check(v.target.checked ? [...chosen, i] : chosen.filter((n) => n !== i))}
          />
          <Thumbnail item={a} />
          <div className="grow">
            {a.name}
            <small>{Math.ceil(a.size / 1024)} KB</small>
          </div>
          <Button onClick={() => open('preview', { item: a })}>预览</Button>
        </div>
      ))}
      <small>
        {file.meta.pages ? file.meta.pages + ' 页 · ' : ''}
        {file.meta.width
          ? file.meta.width + ' × ' + file.meta.height + ' px'
          : file.meta.count
            ? file.meta.count + ' 字（不含标点）'
            : ''}
      </small>
      {file.report.errors.length > 0 && <div className="warn">{file.report.errors.join(' · ')}</div>}
      <p>需人工核对 · {file.report.manual.join('、')}</p>
      <div className="actions wrap">
        <Button disabled={!chosen.length} onClick={() => run(pack)}>
          打包选中项
        </Button>
        <Button onClick={() => desktop.folder(id)}>打开本地目录</Button>
        <Button onClick={() => open('submit', { id })}>提交说明</Button>
        <Button onClick={() => commit((s) => (s.events.find((x) => x.id === id).current = file.id))}>
          选用此版本
        </Button>
      </div>
      {versions.length > 1 && (
        <details>
          <summary>对比版本</summary>
          <div className="fields">
            {versions.map((x) => (
              <article key={x.id}>
                <b>
                  V{x.version} · {x.note}
                </b>
                <Thumbnail item={x.items[0]} />
                <pre>{x.body}</pre>
              </article>
            ))}
          </div>
        </details>
      )}
      {file.body && ['征文', '文档', '演示文稿', '工作簿'].includes(typeOf(e)) && (
        <details>
          <summary>在本机修改正文</summary>
          <p>请核对真实经历、事实和引用。保存为独立版本，不调用模型。</p>
          {typeOf(e) === '演示文稿' && <p>每行一页，用竖线 | 分隔标题和正文，第一行是封面。</p>}
          {typeOf(e) === '工作簿' && (
            <p>每行一条记录，用竖线 | 分隔各列。首行是表头，所有单元格按文字保存。</p>
          )}
          <textarea rows={12} value={edited ?? file.body} onChange={(v) => revise(v.target.value)} />
          <Button
            kind="primary"
            disabled={!edited?.trim()}
            onClick={() => make(e, '本人修订', null, '', edited.trim())}
          >
            保存修改版
          </Button>
        </details>
      )}
      {db.models.create?.offline && !allowed(e) && typeOf(e) !== '其他' && e.status !== '已取消' && (
        <>
          <Field label="修改意见">
            <textarea
              value={note}
              onChange={(e) => change(e.target.value)}
              placeholder="根据当前版本修改，原版保留"
            />
          </Field>
          <Button kind="primary" onClick={() => make(e, note, null, file.body)}>
            {db.models.create.demo ? '模拟修改' : '继续修改'}
          </Button>
        </>
      )}
      <footer>
        <FileButton multi onFiles={(list) => make(e, '', list)}>
          导入已有作品
        </FileButton>
      </footer>
    </Popup>
  )
}
export function Collection({ page }) {
  const { s, open, commit, go } = useApp()
  const messages = page === '消息',
    tasks = page === 'AI 任务'
  const list = messages
    ? s.notices
    : tasks
      ? s.tasks
      : s.files.filter((x, i, all) => all.findIndex((a) => a.eventId === x.eventId) === i)
  return (
    <main className="glass page">
      <header>
        <h1>{page}</h1>
        {messages && (
          <Button onClick={() => commit((s) => s.notices.forEach((n) => (n.read = true)))}>
            全部已读
          </Button>
        )}
      </header>
      <section className="panel">
        {!list.length && (
          <Empty>
            {messages ? '暂无站内消息' : tasks ? '还没有制作任务' : '从活动详情导入或生成第一份作品'}
          </Empty>
        )}
        {list.map((x, i) => {
          const e = s.events.find((a) => a.id === x.eventId)
          return (
            <div className="listrow" key={i}>
              {messages && !x.read && <i className="red" />}
              {x.items && <Thumbnail item={x.items[0]} />}
              <button
                className="grow"
                style={{ textAlign: 'left' }}
                onClick={() => {
                  if (messages) commit((s) => (s.notices[i].read = true))
                  if (e) open(x.items ? 'assets' : 'detail', { id: e.id })
                }}
              >
                <b>{x.title || e?.title}</b>
                <small>
                  {x.type || x.state || x.label} · {x.provider}{' '}
                  {new Date(x.time || x.at).toLocaleString()}
                </small>
                <small>{x.error}</small>
              </button>
              {tasks && x.state === '生成中' && (
                <Button
                  onClick={() => {
                    desktop.cancel(x.id)
                    commit((s) => (s.tasks[i].state = '已取消'))
                  }}
                >
                  取消
                </Button>
              )}
              {tasks && x.state === '等待付费授权' && (
                <div>
                  <p>
                    {x.provider} · {x.quote.purpose} · 上限 {x.quote.max} {x.quote.unit}
                  </p>
                  <Button onClick={() => commit((s) => grant(s.tasks[i], false))}>取消本次</Button>
                </div>
              )}
              {e && s.files.some((f) => f.eventId === e.id) && (
                <Button onClick={() => open('assets', { id: e.id })}>查看作品</Button>
              )}
            </div>
          )
        })}
      </section>
    </main>
  )
}
