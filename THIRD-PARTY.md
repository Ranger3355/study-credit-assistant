# 第三方组件与资源

应用原创代码和文档使用 MIT 许可证，版权归学分助手 Contributors。第三方组件、模型、字体及其声明保留原有许可。下表列出构建与运行所用的部分组件。

| 组件 | 本地版本 | 作用 | 包内声明 |
|---|---|---|---|
| Electron | 45.8.2 | 桌面运行时 | MIT，另含 Chromium 及第三方声明 |
| React / React DOM / scheduler | 19.3.1 / 19.3.1 / 0.28.0 | 视图 | MIT |
| Lucide React | 1.94.0 | 矢量图标 | ISC，保留完整上游声明 |
| decimal.js | 10.6.0 | 十进制计算 | MIT |
| jsQR | 1.4.0 | 离线识别二维码 | Apache-2.0 |
| qrcode | 1.5.4 | 仅用于生成合成测试图片 | MIT |
| PptxGenJS | 4.0.1 | PPTX 生成 | MIT |
| JSZip | 3.10.2 | 演示文件封装 | 选择 MIT，保留上游声明 |
| fflate | 0.8.4 | ZIP、Office 文件 | MIT |
| pdfjs-dist | 6.5.438 | PDF 读取和预览 | Apache-2.0，另含字符映射、标准字体、WASM 的许可文件 |
| esbuild / electron-builder | 0.28.2 / 26.18.0 | 打包和获取工具链 | MIT |
| @napi-rs/canvas | 1.2.1 | 构建应用图标 | MIT |
| playwright-core | 1.66.1 | 窗口自动化 | Apache-2.0 |
| Prettier / TypeScript | 3.10.3 / 7.1.2 | 开发工具 | MIT / Apache-2.0 |
| node-llama-cpp | 3.22.4 | 独立可选 CPU 测试工具 | 见 tools/loopback 独立锁文件和包内声明，未随 EXE 分发 |

安装目录内的 `LICENSE` 与 `LICENSES.chromium.html` 属于 Electron 发行包。`resources/app/LICENSE` 是学分助手许可证。`resources/app/dist/THIRD-PARTY.txt` 汇编运行库及 JSZip 相关依赖的声明，另有 PDF.js 字体、字符映射与 WASM 各自的许可文件。源码中的 [依赖清单](docs/dependency-lock.md) 列出根项目锁文件记录的开发、测试和可选依赖。

构建使用 electron-builder 提供的 NSIS 和 rcedit 工具。安装器采用 LZMA 压缩。NSIS 主体、插件与压缩模块的适用条款见 [NSIS 许可页](https://nsis.sourceforge.io/License)。中文界面使用系统字体。

应用图标在 scripts/build.mjs 中以矢量路径构建。海报排版由本项目的 SVG 和 Canvas 代码绘制。界面截图使用虚构内容。未附任何真实学校资料或生成式模型权重。

### 随包中文识别模型

`ch_PP-OCRv4_rec_infer.onnx` 来自 [RapidOCR 1.4.4 发布包](https://pypi.org/project/rapidocr-onnxruntime/1.4.4/)，上游项目为 [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) 与 [RapidOCR](https://github.com/RapidAI/RapidOCR)。只使用原始识别模型及内嵌字表。该版本包内元数据标明 Apache-2.0，源码附[来源和摘要](models/NOTICE.txt)及[许可证](models/LICENSE.txt)，安装器中附 PP-OCR-NOTICE.txt 与 PP-OCR-LICENSE.txt。上游许可声明另见 [RapidOCR](https://github.com/RapidAI/RapidOCR/blob/main/LICENSE) 和 [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR/blob/main/LICENSE)。此处仅记录上游声明和制品来源。
