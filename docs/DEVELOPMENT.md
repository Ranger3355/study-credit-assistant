# 构建、模块与测试

## 可复现构建

测试工具链为 Windows 11 x64、Node 24.21.0、npm 11.19.0、Electron 45.8.2 和 NSIS 3.12。依赖锁定在 package-lock.json。构建时使用系统随附的 .NET Framework 4.x C# 编译器和 Windows WinMetadata，把读取组件编译为 x64 EXE，无需在用户电脑上执行脚本。首次下载需能访问 npm、Electron 和 electron-builder 对应的公开发布源。构建应用使用常规用户权限。

```powershell
npm.cmd ci
node node_modules/electron/install.js
npm.cmd run build
npm.cmd test
npm.cmd run smoke
node test/model.mjs
node test/fresh-image.mjs
node test/schedule-smoke.mjs
node test/window-smoke.mjs
node test/sync-smoke.mjs
node test/archive-smoke.mjs
npm.cmd start
npm.cmd run pack
Get-FileHash -LiteralPath '.\release\学分助手-Setup-x64.exe' -Algorithm SHA256
```

无签名本地构建。`npm.cmd run pack` 将 Electron 运行时、本地资源、应用包和版权文件封装到按用户安装的 NSIS 安装器。每次生成新的 staging 目录，NSIS 使用明确文件清单卸载程序资源。文件哈希用于核验本次产物，不保证二次打包得到逐字节相同的安装包。源码未绑定任何仓库或更新服务。

## 中文识别和回归

- `models` 包含识别用 ONNX、来源和许可证。构建脚本逐次校验模型摘要，读取器通过 Windows ML 使用 CPU。日常识别不会下载依赖。开发机需要 Windows.AI.winmd、.NET Framework 的 UIAutomationClient、UIAutomationTypes 和 WindowsBase 引用。图像定位需要 Windows 简体中文 OCR。
- `GroupText.cs` 在已绑定独立窗口的唯一具名列表中读取消息并按本次确认使用标准滚动接口，`LineReader.cs` 处理识别框内的文字。`src/core/notice.mjs` 拆分编号、清理占位和识别字段，原文由来源记录保留。`src/core/repair.mjs` 生成可选的历史修复变更，确认前再次检查记录版本。
- `test/model.mjs` 在三种缩放下验证合成通知的关键文字和数字，基础对照忽略空白和标点。另外验证一张 11 行合成图片中的两条通知。`test/fresh-image.mjs` 从空白数据目录走完导入图片、筛选、一键排期和检查奖励。`test/schedule-smoke.mjs` 验证两项报名跨周、三场同日活动、原有记录修复与取消、表单和重启。
- 打包后在开发目录执行 `node test/packaged-smoke.mjs stage-xxxxxx`，传入本次生成的 release 子目录名。仅用于自己刚构建的安装器。它在 runs 下解包，比较每个文件，在原本不存在的用户目录内首次启动，粘贴两条活动后重启复核，不写入安装位置或更改登录项。

## 设计选择

- Electron + React + esbuild 便于在不同系统保持一致的中文排版，安装包内置运行时，代价是体积较大。界面使用随包矢量图标和系统中文字体。
- `src/main.mjs` 管理单实例、托盘、登录项、安装信息、文件对话框及本机接口。渲染进程使用 sandbox、上下文隔离、固定 IPC 清单和 CSP。`src/preload.cjs` 不暴露任意文件路径或执行命令。
- `src/core/calendar.mjs` 保留原始发布日期、活动起止、报名与提交截止，以北京时间解析。未知时间空置。标题、位置、时间和来源共同参与合并。规则解析以明确文本为主，复杂转发、多个相对日期、条款冲突都应人工复核。
- `src/core/sources.mjs` 负责过滤、能力标记和模拟游标。`src/windows/GroupWindow.cs` 和 `Reader.cs` 提供限定独立窗口和本地 OCR 能力，使用 JSON 标准输入与输出，不写聊天截图。旧版 probe.ps1 不再随安装包分发。`src/window-reader.mjs` 负责进程绑定、超时、暂停、去重和撤销。`src/window-worker.mjs` 处理接收气泡与二维码，`src/core/recognition.mjs` 用合成语料和规则在本机分类，`src/core/chat.mjs` 处理单群粘贴和长文本重叠检测。详见 [验证范围](COMPATIBILITY.md)。
- `src/core/rules.mjs` 负责引用、适用条款和版本。`src/core/ledger.mjs` 用精确十进制保存数值，输入最多六位小数。分和小时按项目与单位分开。上限默认按每年 8 月 31 日切分，需在条款中核对或修改。历史总计无法拆到各学年，不将其自动归入当期。
- `src/store.mjs` 使用单实例、版本化 JSON 快照、临时文件替换、前一版副本和以摘要为名的附件库。便于个人账本审计。记录容量 50 MB，单次通知或附件 55 MB，素材和含附件备份的附件合计上限 300 MB。大文件和大型备份可能占用较多内存。切换学校不覆盖历史档案。生产无需导入配置样例。
- `src/files.mjs` 用 PDF.js 读取文本层，普通 Office Open XML 通过压缩包和 XML 本地解析。仅读取指定文档部件，忽略宏、批注和隐藏行列。图片和每次导入前 12 张无文字 PDF 页可走本机 OCR。XLSX 日期序列、合并单元格、未缓存公式及复杂版式仍需复核。
- `src/model.mjs` 只向 IPv4 回环地址发送固定 HTTP 请求，禁用重定向。`src/core/tasks.mjs` 分离准入条件、资料占位、授权和校验。`src/works.mjs` 制作海报、DOCX、纯文本和可选 PDF，作品关联活动并按版本归档。`src/core/office.mjs` 通过 PptxGenJS 输出可编辑演示文稿，按每行一页、竖线分隔标题和正文的格式排版。工作簿使用 Office Open XML 的 inlineStr 纯文本单元格，保留前导零，不执行公式。结构不符合要求时保留原文，不能代替模板和人工排版验收。网页源码以文本保留，未执行。音视频仅支持本地成品归档。
- `src/ui` 包含四步向导、日历、来源、学分、素材、消息和设置。学分页面通过 `activateManual` 保存本人填写的素拓分总目标，类型分类默认关闭。界面采用 ISO 日期字符串，未提供多时区选择。报名、完成状态和实际认定相互独立。

## 本机模型

仅使用已确认不收费、无转发的本机模型。配置“设置 → AI 设置 → 本机文本模型”，填写端口和本地模型名，确认本机免费运行，保存后可发固定测试句。要求服务接收 `POST http://127.0.0.1:<端口>/v1/chat/completions` 并返回 `choices[0].message.content`。日常识别和创作可独立开关。连接测试只验证文本响应。服务可能自行联网或留日志，请在配置前确认实际行为。

毕业要求由本人手动填写，软件不会根据不同学校的学生手册推断目标。通知默认走本地规则。创作使用标题、要求、修改意见及部分原稿，先遮盖可识别的个人资料。原附件不直接传给模型。未知格式、署名、内容、引用及原创性须人工核实。未接入云端账号、付费 API、网页聊天或后台计费。可选择允许免费的本机模型根据文本检查结果再生成至多两次，所有版本保留，中断或断连不自动重试。

可选的 CPU 本机测试服务放在 `tools/loopback`，仅供合成数据验证。该服务的生成模型文件和依赖不进仓库或安装包。默认回归不启动该服务。`AI_PORT` 仅控制测试脚本内的虚构配置。

## 测试边界

`test/window-smoke.mjs` 在独立临时用户目录使用合成数据代替消息源和模型返回值。它实际调用本机 OCR、jsQR、桌面核对流程、PPTX 和 XLSX 导出，并验证字数持续不合格时仅生成原稿及两次修正版本。运行前要有简体中文识别组件。该脚本不会读取真实聊天。`test/install.ps1` 可在没有任何同名安装、登录项、快捷方式或个人资料的专用 Windows 测试用户下使用 `-Installer <新版本路径> -Previous <上版路径>`，会安装和卸载测试程序，并临时更改本用户的学分助手登录项。

`npm.cmd test` 默认只使用仓库内合成通知和公开夹具。测试只引用必要的模拟语句与数值。勿把私人聊天、成绩或学校资料提交到仓库。

`npm.cmd run smoke` 启动隐藏的独立测试实例，向 `runs` 写入合成档案和运行截图。请使用空白测试机、隔离账号进行安装回归。`test/install.ps1` 会临时安装本程序、写入真实的当前用户登录项、检测开关、覆盖安装、卸载及重装。脚本发现同名程序、档案、快捷方式或启动项即停止。它不替代手工重启登录和双系统净机验收。

```powershell
pwsh -File .\test\install.ps1 -Installer '.\release\学分助手-Setup-x64.exe'
```

发布前在独立候选源码目录运行 `node scripts/audit.mjs <候选目录> <安装文件>`，再单独扫描打包阶段程序资源。检查脚本仅筛查常见路径、文件类型与凭据格式，人工逐项检查仍不可省略。

## 按需补读

- 主进程对照当前学校和完整群规则校验请求。窗口授权仅用于本次操作。翻页前后检查身份、标题、窗口、尺寸和 DPI。目标窗口被用户切到前台时取消翻页。翻页只对绑定的消息区域发送滚轮指令。微信单独勾选展开后，组件才可定向操作已核验的折叠文字。没有通用坐标或键盘输入接口。
- `src/catchup.mjs` 优先使用 UI Automation 提供的消息列表。支持的微信版本缺少列表时，`GroupPaging.cs` 定向翻页，`src/frame-session.mjs` 复用读取进程，使用压缩帧和内存摘要避免重复传输。对齐相邻画面后，识别工作与下一批读取交错进行，优先复识接收文字。二维码在本机解码。
- `src/core/pages.mjs` 在批次间保留一页上下文，不跨断页拼接。普通自动同步最多 200 个画面，重新回溯最多 280 个。首次以 168 小时为界，下次以成功同步开始时刻或匹配的上次消息位置为界。最新摘要未变时直接返回。只有确认最新位置、遇到有效边界、零已知断页且成功回位，才推进位置。客户端未给出准确时间时仍可能遗漏或多读。
- `src/raw-sync.mjs` 校验所选单群文件和群元数据，按消息时间和同秒摘要筛选。JSONL 仅在旧字节前缀完全一致、上次以换行结束且无成员规则时跳过旧记录解析。仍需读取旧字节并核对摘要。文件格式见[单群原文](SINGLE-GROUP.md)。
- `src/progress.mjs` 按学校、账号别名、群名和筛选规则分隔状态。独立维护文件和窗口位置，共用待处理活动与去重摘要。每个范围最多 600 条候选及 1600 个近期摘要。以 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) 加密后原子替换。仅同步数据获得此保护。窗口图像不落盘，未处理候选可含文字和二维码地址。系统账户下其他程序仍有权限风险。
- `test/catchup.test.mjs` 和 `test/increment.test.mjs` 覆盖边界、授权、取消、进度、原文格式和隔离。`test/sync-smoke.mjs` 在独立的 Electron 档案中验证界面、后台进度、取消、带码加入、TXT 和多种宽度。`test/archive-smoke.mjs` 用合成 JSONL 验证加密落盘、重启、追加、错群拒绝与清除。真实测试须由本人指定唯一群并允许翻页，禁止将真实画面、成员、原文或二维码加入仓库。
## 第二轮回归

- 学分目标由 `src/core/rules.mjs` 的 `activateManual` 保存。旧版 `handbook.mjs` 仅为历史测试和旧数据兼容保留，当前界面不会导入或扫描学生手册。
- `src/core/candidates.mjs` 在同一来源内部比较标题、日期、分值与片段重叠，保留冲突入口供选择。`participation.mjs` 依据当前有效账目与本人标记计算日历优先级。
- `test/second.test.mjs` 和 `node test/second-smoke.mjs` 包含多档奖励、多主题、日历状态、活动总览悬停聚焦、手动培养要求及平台隔离。用 `node test/archive-smoke.mjs --qq` 验证 QQ 单群原文、关闭重开与增量。合成素材不含真实用户信息。对真实客户端测试时仅选择已获授权的独立群，切勿将真实消息、凭据或学校材料放入测试目录。
