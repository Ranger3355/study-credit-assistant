import { useState, useEffect } from 'react'
import { useApp, Button, I, Popup, Panel, Field, formData, Empty } from './shared'
import { profileFields, profile, advance, steps, colors, categories, uid } from '../core/state.mjs'
import { filter, status } from '../core/sources.mjs'
import { BaseForm } from './Credits'
import { WindowReader } from './Reader'
export function Profile({ onNext, setup }) {
  const { db, s, commit, tip } = useApp()
  return (
    <>
      <form
        id="profile"
        key={s.id}
        onSubmit={(e) => {
          const data = formData(e)
          commit((_, db) => profile(db, data))
          if (e.nativeEvent.submitter?.value === 'next') onNext()
          else if (e.nativeEvent.submitter?.value === 'enter') commit((s, d) => advance(d, true))
          else tip('已保存本机档案')
        }}
      >
        <div className="fields">
          <Field
            wide
            label="学校（选填）"
            name="学校"
            defaultValue={s.profile.学校 || ''}
            list="schools"
            placeholder="可留空，直接进入日历"
          />
        </div>
        <details open={setup ? undefined : true}>
          <summary>学院、专业与署名资料</summary>
          <div className="fields">
            {profileFields.slice(1).map((k) => (
              <Field
                key={k}
                label={k}
                name={k}
                defaultValue={s.profile[k] || ''}
                list={k === '学校' ? 'schools' : undefined}
                placeholder="选填"
              />
            ))}
          </div>
        </details>
        <datalist id="schools">
          {db.schools.map((x) => (
            <option value={x.name} key={x.id} />
          ))}
        </datalist>
        {!setup && (
          <>
            <p>只保存在本机。切换学校会保留原校记录。</p>
            <footer>
              <Button type="submit">保存资料</Button>
            </footer>
          </>
        )}
      </form>
    </>
  )
}
export function Sources({ setup }) {
  const { db, commit, open, probe, tip, readers } = useApp(),
    [cur, set] = useState(db.groups.length ? 0 : -1)
  const [rule, update] = useState(db.groups[cur] || { selected: false }),
    [member, M] = useState(''),
    [text, T] = useState('')
  const choose = (i) => {
    set(i)
    update(db.groups[i] || { selected: false })
  }
  const why = filter(rule, { account: rule.account, group: rule.group, member, text })
  return (
    <>
      <p>
        {probe.unknown
          ? '未能读取安装信息'
          : probe.installed
            ? '微信 ' + probe.installed + (probe.running ? ' · 进程运行中' : ' · 未运行')
            : probe.running
              ? '检测到微信进程'
              : '未检测到微信安装信息'}
        {'　'}Windows {probe.build} {probe.arch}
      </p>
      <details>
        <summary>查看本机兼容性</summary>
        <div className="actions wrap">
          {Object.entries(status()).map(([k, v]) => (
            <small key={k}>
              {k} ·{' '}
              {k === '群文字' && readers[cur]?.seen
                ? readers[cur].method || '可见片段'
                : k === '最小化' || k === '锁屏'
                  ? '暂停'
                  : k === '7 天历史' || k === '增量补齐'
                    ? readers[cur]?.history?.pages
                      ? '已检查 ' + readers[cur].history.pages + ' 个画面，完整性未知'
                      : '尚未检查'
                    : v}
            </small>
          ))}
        </div>
      </details>
      <div className="actions wrap">
        <Button onClick={() => open('add')}>粘贴消息或导入附件</Button>
        {db.groups[cur]?.selected && (
          <Button
            disabled={JSON.stringify(rule) !== JSON.stringify(db.groups[cur])}
            onClick={() => open('history', { i: cur })}
          >
            补录单群聊天记录
          </Button>
        )}
        {db.groups.map((x, i) => (
          <Button key={i} kind={cur === i ? 'soft' : 'flat'} onClick={() => choose(i)}>
            {x.provider === 'qq' ? 'QQ · ' : '微信 · '}
            {x.group}
            {readers[i]?.active ? ' · 已启用' : ''}
          </Button>
        ))}
        <Button icon="Plus" onClick={() => choose(-1)}>
          新来源
        </Button>
      </div>
      <WindowReader
        key={cur + '-' + JSON.stringify(db.groups[cur])}
        i={cur}
        dirty={JSON.stringify(rule) !== JSON.stringify(db.groups[cur])}
      />
      <div className="fields">
        <Field label="群来源">
          <select
            value={rule.provider || 'wechat'}
            onChange={(e) => {
              const { provider, ...rest } = rule
              update(e.target.value === 'qq' ? { ...rest, provider: 'qq' } : rest)
            }}
          >
            <option value="wechat">微信</option>
            <option value="qq">QQ</option>
          </select>
        </Field>
        <Field
          label="本机账号别名"
          value={rule.account || ''}
          placeholder="自定别名，无需真实账号或密码"
          onChange={(e) => update({ ...rule, account: e.target.value })}
        />
        <Field
          label="群名称"
          value={rule.group || ''}
          placeholder="与独立窗口标题完全相同"
          onChange={(e) => update({ ...rule, group: e.target.value })}
        />
      </div>
      <details>
        <summary>成员和关键词筛选</summary>
        <div className="fields">
          {Object.entries({
            allow: '成员白名单',
            deny: '成员黑名单',
            include: '包含关键词',
            exclude: '排除关键词',
          }).map(([k, v]) => (
            <Field
              key={k}
              label={v}
              placeholder="多项用逗号分隔"
              value={rule[k] || ''}
              onChange={(e) => update({ ...rule, [k]: e.target.value })}
            />
          ))}
        </div>
      </details>
      <label className="check">
        <input
          type="checkbox"
          checked={rule.selected}
          onChange={(e) => update({ ...rule, selected: e.target.checked })}
        />
        选中该群的筛选规则
      </label>
      <footer>
        <Button
          disabled={!rule.group?.trim() || !rule.account?.trim()}
          onClick={() => {
            const saved = { ...rule, account: rule.account.trim(), group: rule.group.trim() }
            if (
              db.groups.some(
                (x, k) =>
                  k !== cur &&
                  x.group === saved.group &&
                  x.account === saved.account &&
                  (x.provider || 'wechat') === (saved.provider || 'wechat'),
              )
            )
              return tip('此账号与群已存在，请选择已有来源')
            commit((s, d) => {
              d.groups[cur < 0 ? d.groups.length : cur] = saved
            })
            update(saved)
            if (cur < 0) set(db.groups.length)
            tip('来源已保存。修改授权范围会结束原有读取。')
          }}
        >
          保存来源
        </Button>
      </footer>
      <details>
        <summary>测试规则</summary>
        <div className="fields">
          <Field label="模拟成员" value={member} onChange={(e) => M(e.target.value)} />
          <Field label="模拟消息" value={text} onChange={(e) => T(e.target.value)} />
        </div>
        <p>{why}</p>
      </details>
    </>
  )
}
export function AIConfig({ onNext }) {
  const { db, s, open, commit, tip, run } = useApp()
  function save(e) {
    const data = formData(e),
      models = {}
    for (const k of ['read', 'create']) {
      const mode = data[k]
      if (mode === 'off') continue
      const demo = mode === 'demo'
      if (!demo && (!data[k + 'ok'] || !data[k + 'model'] || !data[k + 'port']))
        throw Error('请填写模型、端口并确认本机免费运行')
      models[k] = { port: +data[k + 'port'], model: data[k + 'model'], offline: true, demo }
      if (k === 'create' && !demo) models[k].autoFix = !!data.autoFix
    }
    commit((_, d) => {
      d.models = models
    })
    if (e.nativeEvent.submitter?.value === 'next') onNext()
    else tip('已保存模型设置，未发送数据')
  }
  return (
    <>
      <form id="models" onSubmit={(e) => run(() => save(e))}>
        <p>
          仅支持本人确认免费且不转发云端的本机服务。使用 127.0.0.1 的
          /v1/chat/completions。可随时停用。不会自动下载模型或切换付费服务。
        </p>
        {['read', 'create'].map((k) => {
          const c = db.models[k]
          return (
            <article key={k}>
              <header>
                <h3>{k === 'read' ? '日常识别' : '作品生成'}</h3>
                <Button
                  kind="flat"
                  disabled={!c || c.demo}
                  onClick={() =>
                    run(async () => {
                      await desktop.generate(uid(), c, '仅回答数字 1')
                      tip('本机文本服务已响应，未传个人信息')
                    })
                  }
                >
                  测试已保存连接
                </Button>
              </header>
              <p>
                {k === 'read'
                  ? '微信群、QQ 群和图片仅用本机 OCR、轻量分类模型和规则，免费且不发往网页或模型服务。本机文本模型只用于可选的本地辅助。'
                  : '仅发送标题、脱敏要求和修改内容。支持征文、文档、可编辑 PPTX 与 XLSX、海报文案与排版、网页源码草稿。'}
              </p>
              <select name={k} defaultValue={c?.demo ? 'demo' : c?.offline ? 'local' : 'off'}>
                <option value="off">未启用 · 仅本地规则</option>
                <option value="local">本机文本模型 · 免费</option>
                {k === 'create' && <option value="demo">模拟制作 · 无模型、不计费</option>}
              </select>
              <div className="fields">
                <Field
                  label="本机端口"
                  type="number"
                  min={1024}
                  max={65535}
                  name={k + 'port'}
                  defaultValue={c?.port || 11434}
                />
                <Field
                  label="模型名称"
                  placeholder="本机已有模型"
                  name={k + 'model'}
                  defaultValue={c?.model}
                />
              </div>
              <label className="check">
                <input type="checkbox" name={k + 'ok'} defaultChecked={c?.offline && !c.demo} />
                确认此服务仅本机运行，不联网、不额外计费
              </label>
              {k === 'create' && (
                <label className="check">
                  <input type="checkbox" name="autoFix" defaultChecked={!!c?.autoFix} />
                  允许本机免费模型针对字数、提纲或排版问题自动修正，最多两轮，保留每版。断连不重试。
                </label>
              )}
            </article>
          )
        })}
        <footer>
          <Button type="submit">保存 AI 设置</Button>
        </footer>
      </form>
      <Button icon="BookOpen" onClick={() => open('rules')}>
        填写毕业要求
      </Button>
    </>
  )
}
function General() {
  const { db, commit, open, tip, run } = useApp(),
    [state, set] = useState({ disabled: true })
  const pref = db.prefs
  const config = (values) => commit((_, d) => Object.assign(d.prefs, values))
  useEffect(() => {
    desktop.startup().then(set)
  }, [])
  return (
    <>
      <Panel title="启动与退出">
        <label className="check">
          <input
            type="checkbox"
            disabled={state.disabled}
            checked={!!state.enabled}
            onChange={(e) => run(async () => set(await desktop.startup(e.target.checked)))}
          />
          登录 Windows 后自动启动
        </label>
        <p>{state.info}</p>
        <small>
          关闭时，重启电脑后请手动打开学分助手。在日历点击同步，可补读上次同步以来的消息。
          当前版本需重新授权独立群窗口，也可导入单群原文。
        </small>
        <label className="check">
          <input
            type="checkbox"
            checked={pref.tray}
            onChange={(e) => config({ tray: e.target.checked })}
          />
          关闭窗口后留在托盘
        </label>
        <Button
          onClick={() =>
            commit((_, d) => {
              d.setup = true
              d.step = 0
            })
          }
        >
          继续初始设置
        </Button>
      </Panel>
      <Panel
        title="外观"
        actions={
          <Button kind="flat" onClick={() => config({ colors, reduce: false, solid: false })}>
            恢复默认
          </Button>
        }
      >
        <div className="actions wrap">
          {['主题色', ...categories].map((c, i) => (
            <label className="check" key={c}>
              <input
                type="color"
                value={pref.colors[i]}
                onChange={(e) => config({ colors: pref.colors.with(i, e.target.value) })}
              />
              {c}
              <Button kind="flat" onClick={() => config({ colors: pref.colors.with(i, colors[i]) })}>
                重置
              </Button>
            </label>
          ))}
        </div>
        {['reduce', 'solid'].map((k, i) => (
          <label key={k} className="check">
            <input
              type="checkbox"
              checked={pref[k]}
              onChange={(e) => config({ [k]: e.target.checked })}
            />
            {i ? '使用不透明背景' : '关闭过渡动效'}
          </label>
        ))}
      </Panel>
      <Panel title="个人备份与恢复">
        <p>
          备份为未加密
              ZIP，含个人档案、活动、作品与成绩。请妥善保存。恢复跳过冲突项，不迁移来源授权与模型设置。
        </p>
        <div className="actions wrap">
          <Button onClick={() => desktop.folder()}>打开数据目录</Button>
          {[false, true].map((x) => (
            <Button
              key={String(x)}
              onClick={() =>
                run(async () => {
                  if (await desktop.backup(x)) tip('备份已保存')
                })
              }
            >
              {x ? '含附件备份' : '仅备份记录'}
            </Button>
          ))}
          <Button
            onClick={() =>
              run(async () => {
                const plan = await desktop.inspect()
                if (plan) open('restore', { plan })
              })
            }
          >
            恢复个人备份
          </Button>
        </div>
      </Panel>
      <Panel title="学分助手">
        <p>本地候选构建 · 北京时间 · 源码与发布许可待维护者确认</p>
        <Button
          onClick={async () =>
            open('diagnostics', { value: JSON.stringify(await desktop.diagnostics(), null, 2) })
          }
        >
          预览诊断信息
        </Button>
      </Panel>
    </>
  )
}
const configs = [Profile, Sources, AIConfig]
export function Setup() {
  const { db, commit, go } = useApp()
  const step = db.step,
    C = configs[step] || BaseForm
  function next(all) {
    commit((s, d) => advance(d, all))
    go('日历')
  }
  return (
    <div className={'wizard step' + step}>
      <header className="glass">
        <h2>
          <img className="logo" src="icon.png" />
          学分助手
        </h2>
        <div className="steps">
          {steps.map((t, i) => (
            <span key={i} className={i === step ? 'active' : ''}>
              <strong>{i < step ? '✓' : i + 1}</strong>
              {t}
            </span>
          ))}
        </div>
        <Button kind="flat" onClick={() => next(true)}>
          跳过引导
        </Button>
      </header>
      <main className="glass page">
        <div className="setupBody" key={step}>
          <h1>{['从日历开始', '添加群来源', '本机识别已就绪', '记录已有学分'][step]}</h1>
          <p>
            {
              [
                '无需注册。资料只保存在本机，随时可在设置里补充。',
                '添加后需由你开启读取。也可以跳过，直接粘贴通知。',
                '日常识别免费，无需配置其他服务。',
                '可稍后在学分页补充，跳过不会把历史成绩记为零。',
              ][step]
            }
          </p>
          {step === 0 ? (
            <C setup onNext={() => next(false)} />
          ) : (
            <details className="optionalStep">
              <summary>{['', '配置账号与群', '配置可选模型', '填写起始总计或从今天开始'][step]}</summary>
              <C setup onNext={() => next(false)} />
            </details>
          )}
        </div>
        <footer className="bottom">
          {step > 0 && <Button onClick={() => commit((s, d) => d.step--)}>返回</Button>}
          <span className="grow" />
          {step > 0 && step < 3 && (
            <Button kind="flat" onClick={() => next(false)}>
              跳过本步
            </Button>
          )}
          <Button
            kind={step === 0 ? 'flat' : 'primary'}
            type={[0, 2].includes(step) ? 'submit' : 'button'}
            form={step === 0 ? 'profile' : step === 2 ? 'models' : undefined}
            value="next"
            onClick={() => {
              if (step === 1 || step === 3) next(false)
            }}
          >
            {step === 3 ? '完成引导' : step === 0 ? '继续设置' : '下一步'}
          </Button>
          {step === 0 && (
            <Button kind="primary" type="submit" form="profile" value="enter">
              进入日历
            </Button>
          )}
        </footer>
      </main>
    </div>
  )
}
export function Settings() {
  const [i, set] = useState(0),
    C = [General, ...configs][i]
  return (
    <main className="glass page">
      <header>
        <h1>设置</h1>
      </header>
      <div className="tabs">
        {['通用', ...steps.slice(0, 3)].map((t, j) => (
          <button key={t} className={i === j ? 'on' : ''} onClick={() => set(j)}>
            {t}
          </button>
        ))}
      </div>
      {i === 0 ? (
        <C />
      ) : (
        <Panel title={steps[i - 1]}>
          <C />
        </Panel>
      )}
    </main>
  )
}
export function Restore({ plan }) {
  const { replace, run, close, tip } = useApp()
  return (
    <Popup title="恢复差异预览">
      {plan.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      <footer>
        <Button onClick={close}>取消</Button>
        <Button
          kind="primary"
          onClick={() =>
            run(async () => {
              replace(await desktop.restore())
              close()
              tip('恢复完成')
            })
          }
        >
          确认恢复
        </Button>
      </footer>
    </Popup>
  )
}
