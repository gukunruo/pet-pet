# 皮一下（Pi Pet）

一个以有趣互动和陪伴为目标的桌面宠物项目。首发角色计划为奶娃，未来可以扩展其他宠物。

当前仓库是项目初始化骨架，桌宠、AI 对话和宠物素材等功能尚未实现。

## 技术栈

- Electron + React + TypeScript
- pnpm workspace + electron-vite

## 开发

使用 Node.js 22 和 pnpm 11。当前 Electron 依赖在本机 Node.js 26 下安装不完整，建议通过 `nvm use` 切换到 Node.js 22。

```bash
pnpm install
pnpm dev
pnpm typecheck
pnpm build
```

`apps/desktop` 是桌面应用入口，后续可在 `packages/` 中按需求拆分共享能力。
