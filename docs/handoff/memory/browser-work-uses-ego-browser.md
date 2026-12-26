---
name: browser-work-uses-ego-browser
description: 用户要求浏览器相关的工作用 ego-browser，不要用无头 Chrome
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1151caad-672d-44c1-b2ee-be686c46ade5
  modified: 2026-12-12T09:04:14.441Z
---

2026-12-12 用户明确要求：浏览器操作和验证用 ego-browser（ego lite），不要再用无头 Chrome 脚本。

**Why:** 用户在看到我用自写的 Chrome DevTools 协议脚本做验证后提出的要求。

**How to apply:** 需要打开页面、截图、改视口、模拟减少动态效果、读控制台时，先读 ego-browser skill 并运行 `ego-browser skill`，通过 `ego-browser nodejs` 驱动。脚本拿不到命令行参数和环境变量，配置直接写进脚本；放大截图要用 `page.cdp("Page.captureScreenshot", { clip: { ..., scale } })`，`page.screenshot()` 的 `raw` 不放大。相关项目见 [[mellow-lobby-prototypes]]。
