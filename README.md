# pet pet

一款以宠物为主角的桌面陪伴应用。宠物住在一座随天气和节气变化的微缩庭园里，也能来到桌面上散步、聊天。首发角色是原创形象「苔苔」。

当前交接基线为第 151 轮：鲲鹏驮着庭院在云海中巡游，庭院内有茶座、池塘和可扩到六盆的盆栽小园；宠物支持桌面展示、聊天和模型配置。视觉规范见 [pet pet 品牌记录](docs/design/pet-pet-brand.md)，详细变化见[迭代日志](docs/plans/mellow-iteration-log.md)。

**给下一位协作者或编码助手**：先读 [AGENTS.md](AGENTS.md) 和[交接包](docs/handoff/README.md)。如果只打磨造型、材质或动作，再读[建模交接](docs/handoff/modeling.md)，先运行现有场景对照，不需要上一段聊天记录或本机用户档案。

## 技术栈

- Electron + React + TypeScript + Three.js
- pnpm workspace + electron-vite

## 开发

使用 Node.js 22 和 pnpm 11。当前 Electron 依赖在本机 Node.js 26 下安装不完整，建议通过 `nvm use` 切换到 Node.js 22。

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm typecheck
pnpm build
node --test tools/test-*.mjs
pnpm --filter @pet-pet/desktop dist:mac
```

`dist:mac` 打出 macOS 本地未签名应用 `pet pet.app`，在 `apps/desktop/release/` 下按架构命名的目录（Apple Silicon 为 `mac-arm64/`）。打包使用项目里已安装的 Electron 运行时（`node_modules/electron/dist`）。

只在浏览器里预览渲染进程时运行以下命令。

```bash
pnpm --filter @pet-pet/desktop exec vite --config src/renderer/vite.config.ts
```

然后打开 <http://127.0.0.1:5173/>。季节、天气和时间的场景预览在设置面板里。开发时也可以用地址参数直接摆好一个状态，例如 `?season=winter&weather=snow&minutes=1080&ui=0`（隐藏文字层）、`?only=grass,clouds`（只构建这些场景部件）；角色帧表是 `?sheet=winter`。

`apps/desktop` 是桌面应用入口，后续可在 `packages/` 中按需求拆分共享能力。

仓库已包含运行所需的 GLB 和应用图标，普通开发不需要先装 Blender，也不需要配置 AI 密钥。修改模型时再按[建模交接](docs/handoff/modeling.md)安装导出工具；需要联网聊天时，在应用设置里配置自己的模型地址和密钥，不要写进仓库。
