# AGENTS.md — pet pet 协作指南

给任何接手这个仓库的 coding agent（Codex / ChatGPT / Claude Code / 其他）。先读这里，再按链接深入。
用户用中文沟通；所有回复、文档与注释用中文，代码标识符用英文。

## 这是什么

「pet pet」是一座长在桌面上的微缩庭园：Electron 33 + React 19 + Three.js r180 + electron-vite 2 的
mac 桌面应用（`apps/desktop`，pnpm workspace，Node 22）。每天打开看一眼此刻的天色与四季，摸摸苔苔（可自定义的
3D 宠物），照料小树、喂鱼、拆信、拍明信片；小岛驮在一只《庄子·逍遥游》里的墨色鲲鹏背上，在云海里游。

**交接基线**：第 151 轮（2026-12-26），包含新版盆栽操作、六种植物、小蜗牛闲逛与喂食；当前待办见产品迭代章程。

## 先读这些（按顺序，约 15 分钟）

1. `docs/handoff/README.md` — 交接包：现状、架构地图、命令、验证流程、本机坑、待办、协作约定。
2. `docs/handoff/modeling.md` — 建模专项：Blender 程序化管线、资产清单、材质映射、鲲鹏/小岛/苔苔的设计约束与改法。
3. `docs/plans/mellow-product-loop.md` — 产品迭代章程（质量红线、每轮流程）+ 待办池。
4. `docs/design/mellow-diorama-redesign.md` — 设计记录，最后几节是现况。
5. `docs/plans/mellow-iteration-log.md` — 每轮做了什么、验证了什么。
6. `docs/handoff/memory/` — 从 Claude Code 记忆同步过来的「记忆」快照（长期约束、踩过的坑、每轮要点）。

## 常用命令

```bash
nvm use                        # Node 22（README 说 Node 26 下 Electron 安装不完整）
pnpm install
pnpm dev                       # Electron 开发（apps/desktop）
pnpm --filter @pet-pet/desktop exec vite --config src/renderer/vite.config.ts   # 只起浏览器预览 http://127.0.0.1:5173/
pnpm typecheck                 # 必须通过
pnpm build                     # electron-vite build（改渲染大包/资源/主进程后跑）
pnpm --filter @pet-pet/desktop dist:mac  # 打未签名 mac app：apps/desktop/release/mac-arm64/pet pet.app
```

隐藏冒烟（不弹窗；`report.json` 的 `saved.problems` 必须 `[]`，`pet-report.json` 的 `page.bubble` 应为「我在这儿。」）：

```bash
cd apps/desktop
# 每次跑之前把上次的临时 userData 挪开（不要 rm -rf，会被安全审查拦下）
[ -d "$TMPDIR/mellow-smoke" ] && mv "$TMPDIR/mellow-smoke" "$TMPDIR/mellow-smoke-old-$(date +%s)"
MELLOW_SMOKE_OUT=/tmp/mellow-smokeNN MELLOW_SMOKE_HIDDEN=1 ./node_modules/.bin/electron .
# 打包版：MELLOW_SMOKE_OUT=/tmp/mellow-smokeNN MELLOW_SMOKE_HIDDEN=1 "release/mac-arm64/pet pet.app/Contents/MacOS/pet pet"
```

## 硬规则

- **验证才算完成**：改完跑 `pnpm typecheck`；改了渲染大包/资源/主进程跑 `pnpm build`；改了主进程 / 设置存储 /
  桌宠 / 启动链路，跑隐藏冒烟（未打包 + `dist:mac` 打包各一次）。
- **浏览器验收用 ego-browser**（先 `ego-browser nodejs` 里 `createTaskSpace()`；先读 `~/.claude/skills/ego-browser`），
  **不要用无头 Chrome / Playwright**。收尾清掉测试用的 `localStorage`（`mellow.dev.settings`、`mellow.garden.v1`、
  `mellow.welcome.v1`）并 `task.finish({ keep: [] })`。
- **别打扰用户屏幕**：不要随便起 Electron 窗口；用隐藏冒烟或浏览器预览。只有需要看真实窗口时才启动 dev。
- **不写硬编码色值**：颜色、字体、圆角、阴影、动效一律用 `apps/desktop/src/renderer/styles/tokens.css` 的令牌。
- **建模只改 `tools/blender/build_assets.py`**：全程序化、确定性（固定种子）、不下载外部素材；重导出 GLB 后必须在
  应用里亲眼验收（首页 / 鲲鹏全景 / 夜景 / 雪景 / 方块沙盒）。
- **发布 / 外部副作用**：推送、合并、发版或重写历史仍需用户明确授权；本地提交按下节执行。
- 详细规则见 `docs/handoff/README.md` 与 `docs/plans/mellow-product-loop.md`。

## 本地提交规则

- **完成一个完整功能或模块后，自行判断并本地提交，不用逐次询问。** 以能否独立说明、验收和回退为准，不按文件数或迭代轮数切分。蜗牛步态和盆栽工具栏可以分别提交；同一建模改动的 Blender 源文件和导出的 GLB 应一起提交。
- **提交前确认完成**：主要使用路径已接通，相关测试和本项目要求的验证已通过，该功能所需的代码、资产、测试和文档齐全。主要路径未完成、必要检查未运行或失败时，不作为完整功能提交；说明缺项。
- **只提交本次相关改动**：检查暂存区差异，不带入用户已有的无关改动、密钥、本机配置、临时文件或构建产物。无法安全拆分时先不提交。用简短中文说明改动，例如 `feat: 增加盆栽扩盆功能`；交接时报告提交哈希和验证结果。
- **默认只 commit，不 push**。这条规则不授权推送远端、合并、发布或补写旧提交历史。任务明确要求不提交时，以该任务的限制为准。

## 高价值提醒（踩过的坑）

- **改 `src/shared/*.ts` 后，dev 模式的主进程不会自动热重启**（electron-vite 只热更新渲染进程）→ 重启 dev 或跑
  `dist:mac`；凡是渲染进程直接消费的设置/档案字段，渲染端都要自己做兜底清洗。
- 本机 `cd` 在 Bash 里会报 `GVM_ROOT not set` → 用 `zsh -c 'cd … && …'` 或绝对路径。pnpm 需要
  `export npm_config_store_dir=/Users/tal/Library/pnpm/store/v11`。Python heredoc 里写中文可能 UTF-8 报错 →
  用文件 + ASCII 脚本，或直接写 `.py` 文件。
- Blender 的 `bpy` 在本机是隔离 venv `/tmp/mellow-bpy`（/tmp 可能被清）：重建命令
  `uv venv --python 3.13 /tmp/mellow-bpy && uv pip install --python /tmp/mellow-bpy/bin/python bpy==5.3.1`。
- 浏览器预览（`localApi.ts`）用 `localStorage["mellow.dev.settings"]` 模拟设置，加载时过 `mergeSettings` 清洗；
  开发调试钩子在 `import.meta.env.DEV` 下：`window.__mellow`、`__mellowDiorama`、`__mellowAmbience`、`__mellowPet`。
- 旧版的 `@mellow/desktop` 数据目录及 `mellow.*` 持久化键仍用于读取已有档案。设计文档见 [pet pet 品牌记录](docs/design/pet-pet-brand.md)。
- 设计文档每轮追加一节（编号顺延，当前到「六十三」），迭代日志每轮加一条，待办池做完打勾，交接记忆同步更新。

## 下一步（2026-12-22 之后）

- 建模优化：用户计划用 **GPT-6.2sol / ChatGPT** 继续打磨建模 → 直接读 `docs/handoff/modeling.md`。
- 待办：`P2-2` Windows 实机验收与打包目标、`P2-4` 沙盒雾天远景格线、`P2-5` 首次城市提示与台词气泡重叠。
- 新的体验打磨选题：从 `docs/plans/mellow-product-loop.md` 的产品定位与质量红线出发自己提。
