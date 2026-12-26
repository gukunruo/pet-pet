# 第 1.1 项：DeepSeek Harness 与 dsh-pet 的边界

调研日期：2026-11-15｜状态：本项完成，整体竞品调研继续｜进度见[项目待办](../plans/pi-pet-roadmap.md)。

## 这次要回答什么

确定本机桌宠依赖了哪些 DeepSeek Harness 能力，以及做独立的 Pi Pet 时哪些能力需要自行承担。这里研究的是实际安装的 0.3.6，另把上次记录的 0.4.8 差异单独标明。

## 本机已确认

- DeepSeek Harness 应用版本 `0.2.1-rc.5`；桌面 profile 的 `dsh-pet` 版本 `0.3.6`。分别读取应用版本信息和安装包 [package.json](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/package.json)；这只是本机版本，不代表上游最新版本。
- 应用与插件辅助进程正在运行。本轮只读请求其本机状态接口，HTTP 200，返回一只 `main` 宠物和 `balance`、`workStatus`、`notify` 三类状态；没有读取或输出对话内容、密钥和余额值。
- 根据已安装插件的 [host/index.ts](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/src/host/index.ts:111)，宿主侧依赖 `webServer`、`agentDefaultModel`、`credentials`、`llm`、`commands`。这是插件声明的依赖，并非对整个 DeepSeek Harness 能力的完整盘点。

## 按职责拆开

| 部分 | 已安装版里的职责和证据 | 对 Pi Pet 的启发 |
| --- | --- | --- |
| DeepSeek Harness 宿主 | 给插件提供模型选择、模型调用、凭据、命令和路由等接口；[碎碎念源码](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/src/host/whisper.ts:1)说明模型与凭据由 `ctx.llm` 处理 | 独立应用要自己设计模型适配、凭据存储和设置，不能假定有 `ctx.llm` |
| dsh-pet 宿主侧 | 组织角色配置、人设、聊天和本地状态；[状态结构](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/src/host/state.ts:33)区分全局状态与每只宠物的说话、动作状态 | 研究事件、行为、角色内容和聊天边界；不必照搬 DSH 服务结构 |
| dsh-pet 桌面辅助进程 | 创建透明置顶窗口；加载宠物配置和动画；[renderer.js](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/runtime/electron-helper/renderer.js:1)、[窗口创建](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/runtime/electron-helper/main.js:405)说明窗口和资源路径 | 这是复刻透明窗口、动画、交互和多屏问题时的重要研究对象 |
| dsh-pet 角色素材 | 安装包提供 WebM 动画和动作分类；上次本机测得 106 个 WebM 文件约 52 MB | 奶娃要有自己的可用动作资源；文件数不是首版指标，授权须单独确认 |

上述分工从源码得出；不同版本或其他部署形态可能不同，尚未逐项做动态调用追踪。

## 安装版与上游源码不能混用

| 场景 | 本机 0.3.6 | 上次调研的上游 0.4.8 源码快照 |
| --- | --- | --- |
| 依托 DSH | 插件可调用 DSH 模型接口，具体能否聊天取决于实际服务与配置；本轮未调用真实模型 | 支持宿主形态；本轮未运行该版本 |
| 独立运行 | [安装版说明](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/README.md:87)列出动画和交互可用，余额、碎碎念、对话和通知不可用；[LLM 替身](/Users/tal/.dsh/profiles/desktop/node_modules/dsh-pet/src/standalone/shims/dsh-llm.ts:1)明确没有模型后端 | 上次记录显示独立模式可配置 OpenAI 兼容或 Anthropic 的接口、模型和密钥；[固定源码快照](https://github.com/PC2005-cloud/dsh-pet/blob/33938a355f422525886c3facd883d7179c58ebf4/dsh-pet/src/standalone/ai-config.ts#L18-L26)。这是源码证据，未在本机运行验证 |

这次尝试重新访问上游 GitHub 文档，连接重置和一次有针对性的重试均失败；0.4.8 信息沿用[先前固定快照调研](./dsh-pet-research.md)，不作为当前线上版本的结论。

## 对我们的初步结论

1. **Pi Pet 定位为独立桌面应用**：不用安装 DeepSeek Harness。桌面动画和本地行为需要自己的运行链路。
2. **AI 应是可选的独立能力**：配置接口后聊天；不配置或模型失败时，本地点击、动作和基本互动仍可用。具体适配方式留到技术方案阶段比较。
3. **先研究 dsh-pet 的体验与独立实现，再评估代码复用**：源码和素材的许可分别核对，不把 DSH 专属服务直接当作 Pi Pet 的前置依赖。
4. **这只是第一小步**：动画的切换与完成回执、真实拖拽手感、角色包、AI 实际调用及 Windows 均需按[项目待办](../plans/pi-pet-roadmap.md)继续验证。

本项没有修改或启动新的桌宠进程、配置模型、生成图片或视频、编写 Pi Pet 业务代码，也没有提交或推送。
