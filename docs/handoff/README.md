# pet pet · 交接包

> 写给下一位接手的人或 agent（ChatGPT / Codex / GPT-6.2sol / Claude Code）。
> 读完这一页 + [`modeling.md`](modeling.md) 就能直接开工，不需要再向用户要背景。
> 交接基线：2026-12-26（第 151 轮）。文档权威顺序：**代码 > 本交接包 > 设计文档最新几节 > 记忆快照**。历史记录中的本机路径和临时验收文件不是克隆后的依赖。

## 接手后先做什么

1. 用 Node.js 22 和 pnpm 11 跑 `pnpm install --frozen-lockfile`、`pnpm dev`。仓库带有 GLB 和应用图标，本地启动不需要 Blender、模型密钥或原开发机的配置。
2. 先看首页和鲲鹏全景，再点房旁木台进入盆栽小园。小园支持四盆扩到六盆，空盆先选种才播种；蜗牛白天会自行慢爬，喂食只短时加速。小园状态与种植结算在 `app/PottingDialog.tsx`、`app/potting.ts`；实景摆放和蜗牛动作在 `scene/diorama/potting.ts`。
3. 做建模微调先读 [建模交接](modeling.md)，模型源为 `tools/blender/build_assets.py`，保留已有的 GLB 命名节点和轴心。一次只挑一个改动，先在真实场景记录旧效果，再对比同机位的昼夜和窄窗。功能演进与未验证项见[迭代日志](../plans/mellow-iteration-log.md)和[待办池](../plans/mellow-product-loop.md)。

## 1. 三十秒速览

- **产品**：一座长在桌面上的微缩庭园。打开就看见此刻的天色、四季与天气；摸摸宠物（默认「苔苔」，可在「捏宠工坊」
  里换成奶娃 / 云朵兔 / 小煤球或对话生成新形象）；照料小树、喂锦鲤、拆信、拍明信片、看云海；小岛驮在一只
  《庄子·逍遥游》里的墨色鲲鹏背上。不是效率工具，是让人愿意停一会儿、越用越有感情的小世界。
- **技术栈**：Electron 33 + React 19 + Three.js r180 + electron-vite 2.3 + TypeScript 5.7 + pnpm workspace，应用在 `apps/desktop`。
- **现状**：第 151 轮更新盆栽交互与植物，验证了窄窗键盘、隐藏 Electron 重开及构建。Windows 实机验收和较慢设备上的可见窗口长时性能仍待验证。
- **品牌**。产品显示名为 `pet pet`，GitHub 仓库为 `gukunruo/pet-pet`，根包为 `pet-pet`，桌面工作区为 `@pet-pet/desktop`。双宠图形与小写字标用于应用首帧、首页、应用图标与菜单栏。旧数据目录与 macOS bundle ID 用于延续原有档案。见 [pet pet 品牌记录](../design/pet-pet-brand.md)。
- **黑白开屏**。按电脑本地时间 06:00–17:59 白底黑标，其余时段黑底白标。窗口创建时固定配色，同步给原生窗口与首帧；浏览器预览自行按本地时间判定。场景就绪或失败后都释放遮罩，不改大厅和 Dock 配色。
- **建模**：第 50 轮扩大池塘，将穿进水面的鲲鹏岩甲压到池底以下。继续建模先读
  [`modeling.md`](modeling.md) 与[设计记录第四十九节](../design/mellow-diorama-redesign.md#四十九第-50-轮扩大池塘与修复岩甲穿模)。
- **场景比例**：第 104 轮将小岛默认收至旧版线性尺寸的 89%，鲲鹏默认不变。「设置 → 庭院外观 → 在全景中调整」可分别预览并保存小岛与鲲鹏的大小；旧档无此字段时用新默认。实体、热区和装饰归属见[建模交接](modeling.md#7-独立比例与岛背接缝)。
- **巡游**：第 52 轮由 `scene/diorama/flight.ts` 统一驱动微缩与沙盒的鲲鹏动作，岛下云海由 `cloudSea.ts` 生成。首页约 33° 俯视，开启「减少动态」时冻结动作和云海流动。细节见[设计记录第五十一节](../design/mellow-diorama-redesign.md#五十一第-52-轮鲲鹏巡游体积云海与首页机位)。
- **云海性能**：第 53 轮把云海体积采样放到宽高各减半的缓冲区，沿原云面合成，可见 Electron 窗口已核对巡游与昼夜画面。帧时与测试范围见[设计记录第五十二节](../design/mellow-diorama-redesign.md#五十二第-53-轮electron-巡游实测与云海渲染优化)。
- **宠物**。四个内置形象在工坊各有一个招牌动作，苔苔理芽、奶娃捧腹笑、云朵兔连蹦、小煤球缩成团。庭院与透明桌宠都有实际走动，点击与阴影跟随宠物。奶娃用独立网格和左右脚形态键，步态包含支撑、抬脚和落脚。见[建模交接](modeling.md)与[第 57 轮设计记录](../design/mellow-diorama-redesign.md#五十六第-57-轮宠物招牌动作与走动)。
- **宠物交流**。大厅底栏打开内嵌聊天，桌宠右键在宠物旁打开独立聊天窗。两处复用 `PetChat.tsx`，各保留当前会话的内存记录。点击「录音」和「结束录音」后可编辑转写草稿，再手动发送。`main/pet-voice.ts` 发送音频到配置的转写服务。桌宠小窗由主进程托管，透明桌宠持续保留原有的窗口行为。macOS 深夜主动关心默认关闭，仍由 `main/pet-activity.ts` 控制。见[第 61 轮设计记录](../design/mellow-diorama-redesign.md#六十第-61-轮语音转写与桌宠聊天)。
- **回复朗读**。两处聊天的宠物消息都可点「朗读」或「停止朗读」。`usePetReplySpeech.ts` 只选本机声线，中文优先普通话。`petReadReplies` 默认关闭，开启后只在前台、未录音转写、未勿扰时自动播放。手动朗读在勿扰中可用。收起、失焦、隐藏或开始录音会停播。见[第 63 轮设计记录](../design/mellow-diorama-redesign.md#六十二第-63-轮宠物回复朗读)。
- **聊天排障**。文字聊天、录音转写、朗读分开检查。开场「试播问候」只用本机声线，不调用模型。录音转写配置有效时，即使关闭文字模型也可以转为草稿，但不能发送。「测试接口」只检测文字模型；实际转写要在桌面客户端试录。聊天失败可以直接「检查模型」。见[第 98 轮设计记录](../design/mellow-diorama-redesign.md#九十七第-98-轮奶娃聊天与语音排障)。
- **小院和桌宠可以同时打开**。小院底栏「显示桌宠／带回小院」只迁移角色；窗口关闭按钮、托盘/Dock 打开小院和桌宠右键「打开小院」只操作小院窗口。宠物在桌面时，小院不显示模型、影子或点击热区，仍可照料庭院。位置沿用内存中的 `PetState.visible`，不写入用户设置。见[第 112 轮设计记录](../design/mellow-diorama-redesign.md#一百零七第-112-轮小院和桌宠独立开启)。
- **工坊预览**。桌宠在外时，工坊仍可编辑；点击「带回小院预览」才迁移角色，不退出工坊并保留草稿、展开项和焦点。失败就地重试；减少动态时可看静态形象。见[第 113 轮设计记录](../design/mellow-diorama-redesign.md#一百零八第-113-轮-留在工坊预览宠物)。
- **工坊微调**。手动微调在内置形象之后，外观控件先于名字与性格；展开仅滚动右栏。工坊特写稳定跟随宠物，冬雪只淡出近景雪花。见[第 114 轮设计记录](../design/mellow-diorama-redesign.md#一百零九第-114-轮-工坊边调外观边看清宠物)。
- **从模型设置回到聊天**。桌宠「检查模型」暂时收起当前聊天窗，小院打开，桌宠仍留在桌面；关设置后直接在桌宠上再次打开「聊聊天」即可继续。草稿和失败消息只保留在内存，不写盘。修改模型地址或名称时保留草稿和失败消息，但旧对话不再发送给新模型。失败消息可以追加到已有草稿，也可以单独重试；发送第一条消息会停止试播问候。
- **全天陪伴和每日资讯**。第 140 轮拆开搭话与资讯：适中活跃约 3 分钟可开始、后续 10–18 分钟；活泼约 1 分钟、后续 4–9 分钟。旧档保留已选强度。小院右上角与桌宠菜单共用本机 7 日收件箱，资讯不因气泡消失、勿扰、隐藏桌宠或重启丢失；订阅的新内容每日最多一份。主进程负责调度、收件箱和唯一阅读窗，辅助进程只转发打开请求、显示桌面气泡与未读数。见[专项设计](../design/pet-pet-companion.md)。
- **桌宠物理**。辅助进程由 `pet-motion.ts` 管理原生坐标，`pet-physics.ts` 计算重力、碰撞、摩擦、散步和多屏拓扑。设置「桌宠与形象 → 桌宠陪伴」和桌宠右键菜单可切换活动屏幕与勿扰。勿扰暂停自主动作、主动气泡和全天陪伴调度。见[第 59 轮设计记录](../design/mellow-diorama-redesign.md#五十八第-59-轮桌宠物理活动屏幕与勿扰)。
- **提交边界**：完整功能或模块通过验收后可自行做本地提交；推送、合并和发布仍需用户明确授权。详见根目录 [本地提交规则](../../AGENTS.md#本地提交规则)。应用数据和沟通记录都留在各自本机，不作为交接依赖。

## 2. 怎么和用户协作

- 用**中文**回复、写文档与注释；代码标识符用英文。
- 用户希望 agent **自主推进、持续迭代、不计成本追求效果与体验**：自己看现状、自己提选题、做完验证、写回文档，
  不需要等用户一句一句催。
- 工作流按风险匹配（根目录 `AGENTS.md` / 用户全局规则）：小改直接做；跨模块/有行为设计先探索再实施；架构、
  数据、外部服务类改动要分阶段验证。
- **浏览器验收只用 ego-browser**（不要用无头 Chrome / Playwright；用户明确要求过）。先看
  `~/.claude/skills/ego-browser` 与记忆快照 `memory/browser-work-uses-ego-browser.md`。
- **别打扰用户屏幕**：验证优先用隐藏冒烟或浏览器预览；只有确实需要看真实窗口时才起 dev Electron。
- 改了 UI / 3D / 建模要**亲眼看截图**（至少首页 + 改到的那处 + 夜景或另一季），不要只靠编译通过。
- 每轮结束更新：`docs/design/mellow-diorama-redesign.md`（末尾追加新一节，编号顺延）、
  `docs/plans/mellow-iteration-log.md`（追加一条）、`docs/plans/mellow-product-loop.md`（待办打勾 / 加新项）、
  `docs/handoff/memory/`（把要点同步进记忆快照）。

## 3. 功能地图（已经做出来的东西）

| 模块 | 说明 | 主要文件 |
| --- | --- | --- |
| 3D 大厅 | 微缩小岛 + 房子 + 院子 + 鲲鹏 + 云海；四季、24 节气、真实天气（Open-Meteo）、昼夜、四套主题（清透/暖润/节气/粉彩）、三套摆设（石灯/园灯/小树与石头） | `scene/diorama.ts`、`scene/diorama/*` |
| 视角与交互 | 首页 / 近景 / 小树 / 小屋 / 信箱 / 园灯 / 池塘 / 屋内 / 鲲鹏全景；拖拽环绕、滚轮缩放、左右键切换、双击、Home 回院子；热区气泡 | `diorama.ts`、`App.tsx`、`FocusCard.tsx` |
| 宠物与装扮 | 苔苔的配色、小角、尾巴、小翅膀、体型、三种眼睛（圆眼/笑眼/亮眼）、铃铛、蝴蝶结；季节装扮（围巾/草帽/头花/手套）；内置形象 + 「我的档案」最多 6 套 + AI 对话生成（模型可配置） | `shared/pet-profile.ts`、`diorama/mossy.ts`、`diorama/character.ts`、`PetStudioDialog.tsx`、`ModelSettings.tsx` |
| 小院玩法 | 摸苔苔、喂鱼、钓鱼、浇树/施肥/摇树（成长阶段、开花、结果）、拆信与「以前的信」归档、节气/初雪/开花/结果/首次钓鱼事件信 | `App.tsx`、`garden.ts`、`letters.ts`、`diorama/yard.ts` |
| 桌宠 | 独立透明窗口（240×300），可拖甩、自由落体、撞边回弹、实际沿屏幕走动，支持单屏、多屏和勿扰；点击互动、右键打开桌宠聊天小窗，跟随装扮与形象 | `app/Pet.tsx`、`main/pet*.ts`、`scene/diorama/character.ts` |
| 明信片 | 三种版式（暖纸/白边相片/信笺）、三种字体、钤印开关、按节气/相伴天数/天气的题字池；保存、复制图片、拖出到桌面 | `postcard.ts`、`PostcardDialog.tsx`、`shared/api.ts`、`main/index.ts` |
| 设置 | 「宠物与陪伴」「小院」「App 与辅助功能」三组。固定的中性磨砂页头承载搜索、返回和关闭，下面显示白底列表。`/` 或 ⌘K 搜索，↑↓ 和 Enter 选择。工坊、模型设置和明信片可逐层返回并恢复入口焦点 | `SettingsDialog.tsx`、`App.tsx`、`tokens.css` |
| 无障碍与体验 | 减少动态（跟随系统/开/关）、减少透明、快捷键面板（`?`）、首次欢迎引导（可重播）、底部操作条、`review`、天气详情面板 | `App.tsx`、`Shortcuts.tsx`、`WeatherPanel.tsx`、`ambience.ts` |
| 环境音 | WebAudio 本机现合成风声/雨声/雪声/底噪，按天气风力昼夜季节混合，默认关闭，后台自动静音挂起 | `app/ambience.ts` |
| 方块沙盒 | 与 3D 院子同布局的体素版小岛（按需搭建），可切换昼夜与天气 | `scene/diorama/voxel.ts` |
| 主进程 | 单实例、隐藏标题栏（仅 macOS）、托盘（macOS 文字「慢慢」；Win/Linux 内联小芽图标）、桌宠辅助进程、天气拉取与缓存、设置 JSON 存储、IPC | `main/*`、`preload/index.ts`、`shared/api.ts` |

### 设计文档索引（`docs/design/`）

- `mellow-diorama-redesign.md` — **现况主文档**，第 1–49 节（最近几节记录庭院建模与池塘扩建）。
- `mellow-modeling-audit.md` — 第 25 轮建模审查清单（A1–A8 / B1–B7 / C1–C4 / D1 全部已完成）。
- `mellow-product-loop.md` / `mellow-iteration-log.md` — 迭代章程、待办池、每轮日志。
- 其余（`mellow-season-art-direction.md`、`mellow-themes.md`、`mellow-pet-window.md`、`mellow-environment-system.md` 等）
  是早期方向与阶段记录，冲突时以代码与 `mellow-diorama-redesign.md` 为准。

## 4. 工程结构

```
apps/desktop/
  electron.vite.config.ts      main / preload / renderer 三份构建配置；renderer 有 inlineGlb 插件（GLB → data URL）
  electron-builder.yml         只有 macOS dir 目标（未签名，输出 release/mac-arm64/pet pet.app）
  src/
    main/                      Electron 主进程
      index.ts                 窗口、托盘、IPC、单实例、smoke 入口、退出逻辑（~550 行）
      pet.ts / pet-window.ts / pet-helper.ts / pet-messages.ts   桌宠子进程与窗口
      weather-controller.ts    天气拉取/缓存
      settings.ts              SettingsStore（mergeSettings 清洗后落盘到 userData/settings.json）
      tray-icon.ts             内联 32×32 小芽 PNG data URL（Windows/Linux 托盘用）
    preload/index.ts           contextBridge 暴露 window.mellow
    shared/                    主进程与渲染进程共用
      types.ts                 Settings / WeatherState / OutfitState / ModelConfig / SoundConfig ...
      settings-schema.ts       DEFAULT_SETTINGS、mergeSettings、校验器
      pet-profile.ts           PetProfile / SavedPet / 预设 / sanitizePetProfile（旧档案缺新字段会补默认值）
      api.ts                   IPC 通道名与窗口 bridge 类型
      ai.ts                    模型调用：designPet / generatePetLine / testModel、DESIGN_SCHEMA
      open-meteo.ts            天气/城市搜索/定位
      solar-terms.ts / character.ts / lunar-javascript.d.ts
    renderer/
      main.tsx / index.html    大厅入口
      pet.tsx / pet.html       桌宠窗口入口
      vite.config.ts           仅浏览器预览用的 Vite 配置（/path → src/renderer）；开发时可直连 /scene/xxx.ts 调试模块
      app/                     React 界面：App.tsx（~1180 行，状态与编排）、SettingsDialog.tsx、Pet.tsx（~1275 行）、
                               PetStudioDialog.tsx、PostcardDialog.tsx、postcard.ts、ambience.ts、letters.ts、lines.ts、
                               garden.ts、useEnvironment.ts、localApi.ts（浏览器替身）、bridge.ts、icons.tsx ...
      scene/
        diorama.ts             3D 大厅总装（~2700 行）：worldRoot、相机姿态、view 切换、热区、voxel 懒建、性能降档、debug
        diorama/materials.ts   材质与 Kun 鳞片着色器、贴图
        diorama/atmosphere.ts  云海 / 近海云 / 远景云堤 / 拖尾 / 粒子池（花瓣、落叶、萤火虫、蝴蝶、雨雪…）
        diorama/character.ts   苔苔骨架动画（挤压拉伸、动作、眼睛/表情、装扮显隐）
        diorama/mossy.ts       苔苔与奶娃的模型选择、GLB 材质和装饰
        diorama/yard.ts        程序化小树、花丛、房门、信箱徽标等
        diorama/interior.ts    屋内场景（程序化）
        diorama/voxel.ts       方块沙盒小世界（含方块鲲鹏）
        diorama/assets.ts      GLB 加载、程序化贴图（grassDetail/plaster/wood/stone/roofTile/straw 等）
        lobby.ts               场景与界面共享类型（LobbyScene / LobbyState / LobbyView 等）
        astronomy.ts / daylight.ts / palette.ts / weather.ts / themeRegistry.ts / theme-*.ts / props.ts  天空、配色、主题、摆设选项
        moss.ts                2D 苔苔画布绘制，由开发环境的 ?sheet=... 帧表按需加载
      styles/                  tokens.css（全部设计令牌）+ lobby / settings / studio / postcard / pet / focus-card /
                               place-card / weather-panel.css
      assets/                  island.glb（9.14 MB，49 节点，32.2 万三角）、mossy.glb（0.74 MB，19 节点，2.7 万三角）
tools/blender/build_assets.py  程序化建模总脚本，生成上面两个 GLB
docs/                          设计、计划、交接文档
```

### 关键机制速记

- **场景总装**：`diorama.ts` 的 `createLobbyScene()` 把 GLB 里所有节点挂进 `worldRoot`（整体做起伏/偏航/侧倾），
  鲲鹏部件按名字取出做动画（`KunEye` 眨眼、`KunBody` 呼吸、`KunWingR/L` 展翼 `wingOpen`、`KunSail/KunCrest` 随
  `wingOpen` 收放、`KunTail`、`KunWhiskers`、`KunGlow*` 夜光）。首页 `wingOpen=0`（收翼不挡院子）；进入
  `'kunpeng'` 全景视角 `wingOpen=1`（展翼），雾距同时拉远。
- **相机姿态**：`poseFor(view)` 返回 `{ target, distance, offsetY, fov, orbit, orbitLimit, zoomMin, zoomMax }`。
  第 46 轮新增 `scene.setStageInset(px)`：捏宠工坊打开时用 `camera.setViewOffset` 把主体挪到左边未被薄片盖住的
  区域正中（`App.tsx` 的 `studioOpen` effect 负责调用，关闭/缩放自动恢复）。
- **渲染与性能**：`qualityFactors = [1, 0.86, 0.72, 0.6]` × `min(devicePixelRatio, 1.5)`；监听 DPR 变化；连续掉帧自动
  降档，`resize()` 重置档位；`buildSlice()` 复用 `THREE.Color`；体素世界 `ensureVoxel()` 只在进沙盒时才创建；
  `debug().gpu` 可看 geometries/textures/calls/triangles/voxelBuilt。
- **减少动态**：`.app.reduce-motion` 关 CSS 动效；场景里 `options.isReducedMotion()` 直接跳镜头、停粒子，按需
  `redraw()`。**减少透明**：`.app.reduce-transparency` 把玻璃令牌换成实色。
- **设置存储**：主进程 `SettingsStore` 读写 `userData/settings.json`；所有写入都过 `mergeSettings`（清洗/校验）。
  浏览器预览（`localApi.ts`）用 `localStorage["mellow.dev.settings"]`，加载时同样过 `mergeSettings`。
- **桌宠**：主进程用 `pet-helper.ts` 以 `HELPER_FLAG` 启动自身为独立进程（`pet-window.ts` 创建 240×300 透明窗口），
  通过 `pet-messages.ts` 传消息；设置变化广播给桌宠窗口。
- **开发钩子**（仅 DEV）：`window.__mellow.scene`（场景 API）、`window.__mellowDiorama`（renderer/scene/camera/debug）、
  `window.__mellowAmbience()`、`window.__mellowPet`（像素计数/状态，冒烟用）。

## 5. 命令与验证

```bash
# 环境
nvm use                                   # Node 22（README 说明）
export npm_config_store_dir=/Users/tal/Library/pnpm/store/v11   # 本机 pnpm store（加 --filter 等命令前导出更稳）
pnpm install

# 开发
pnpm dev                                  # Electron + Vite dev（大厅与桌宠两个页面）
pnpm --filter @pet-pet/desktop exec vite --config src/renderer/vite.config.ts
                                          # 只起浏览器预览 http://127.0.0.1:5173/（不用 Electron）

# 检查
pnpm typecheck                            # tsc --noEmit，必须通过
pnpm build                                # electron-vite build（产 out/）
pnpm --filter @pet-pet/desktop dist:mac   # electron-builder --mac --dir → apps/desktop/release/mac-arm64/pet pet.app
```

### 隐藏冒烟（不弹窗，必跑场景见 AGENTS.md）

```bash
cd apps/desktop
[ -d "$TMPDIR/mellow-smoke" ] && mv "$TMPDIR/mellow-smoke" "$TMPDIR/mellow-smoke-old-$(date +%s)"
MELLOW_SMOKE_OUT=/tmp/mellow-smokeNN MELLOW_SMOKE_HIDDEN=1 ./node_modules/.bin/electron . > /tmp/mellow-smokeNN.log 2>&1
# 打包版
[ -d "$TMPDIR/mellow-smoke" ] && mv "$TMPDIR/mellow-smoke" "$TMPDIR/mellow-smoke-old-$(date +%s)"
MELLOW_SMOKE_OUT=/tmp/mellow-smokeNN MELLOW_SMOKE_HIDDEN=1 "release/mac-arm64/pet pet.app/Contents/MacOS/pet pet"
```

- 输出目录：`report.json`（`saved.problems` 必须 `[]`）、`pet-report.json`（`page.bubble` 应为「我在这儿。」，
  `page.painted` 应大于 0）、`pet.png`、`window.png`。
- `report.json` 的 `launch` 记录原生背景、开屏配色和遮罩退场状态；两者颜色不一致或未退场会记入 `problems`。
- 冒烟把 `userData` 设到 `$TMPDIR/mellow-smoke`（独立于用户真实设置），所以每次跑前把旧目录 `mv` 走；
  `MELLOW_SMOKE_SETTINGS='{"theme":"warm"}'` 可以在启动前种一份设置。
- 什么时候跑：改了 `src/main/**`、`src/preload/**`、`shared/*`、设置存储、桌宠、启动链路、打包配置 → 未打包 +
  打包各一次。只改渲染进程的一般 `typecheck` + `build` + 浏览器验收即可，但每轮收尾建议都跑一次未打包冒烟。

### 浏览器验收（ego-browser）

- 先 `ego-browser skill`（读完使用说明）；脚本通过 `ego-browser nodejs <<'EOF' ... EOF` 跑；一个目标一个
  task space（`createTaskSpace("名字")` / `useTaskSpace("名字")`），做完清 `localStorage` 并 `task.finish({ keep: [] })`。
- 视口：`await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false })`
  —— **每轮都要重新设置**（override 不跨轮保留），设置完最好 `reload()` 再看。
- `localStorage` 键：`mellow.dev.settings`（设置，含 petProfile）、`mellow.garden.v1`（院子成长/信箱）、
  `mellow.welcome.v1`（欢迎引导已看过）。收尾时三个都 `removeItem`。
- 开发 URL 参数（仅 DEV）：`?season=winter&weather=snow&minutes=1080&strength=strong&ui=0`、`?only=grass,clouds`、
  `?sheet=winter`（角色帧表）。设置里有「场景预览」页也可以摆状态。
- 如果独立 Vite 对 `.glb?inline` 报 `Failed to parse source for import analysis`，可用现有 electron-vite 的渲染端口。
  需要隔离 origin 时，在临时 Vite 配置中导入 `apps/desktop/electron.vite.config.ts` 的绝对路径并导出 `config.renderer`，
  以复用其中的 GLB 插件。临时预览端口可用 `--host 127.0.0.1 --port 5194 --strictPort`。
- 测试自定义模型：起一个本地 mock（如 `127.0.0.1:8799` 返回设计 JSON / 文案，允许 CORS），在设置里填 `baseUrl`；
  测失败用未监听端口（如 8798）。测完杀掉 mock。
- 真实链路验证（如天气）：可 `Page.addScriptToEvaluateOnNewDocument` 包一层 `window.fetch` mock Open-Meteo。
- 桌宠页面：`http://localhost:5173/pet.html`（视口 240×300，DPR 2 截图更清楚），页面有 `window.__mellowPet`。

## 6. 本机环境与坑（macOS，2026-12-22）

- **Shell**：本机 Bash 工具里 `cd` 直接跑会报 `GVM_ROOT not set` → 用 `zsh -c 'cd … && …'`；但不要依赖
  `cd` 跨调用（工作目录可能变）。
- **pnpm**：`export npm_config_store_dir=/Users/tal/Library/pnpm/store/v11`。
- **Python**：heredoc 里带中文偶尔 UTF-8 报错 → 用 Write 工具写脚本文件，或脚本只写 ASCII。读生成的 GLB 用
  `python3 -I`。
- **安全审查**：`rm -rf "$TMPDIR/mellow-smoke"` 写在 zsh -c 里会被拦 → 用 `mv` 把旧目录挪开。
- **Blender bpy**：`/tmp/mellow-bpy` 是隔离 venv（`/tmp` 可能被清理）。重建：
  `uv venv --python 3.13 /tmp/mellow-bpy && uv pip install --python /tmp/mellow-bpy/bin/python bpy==5.3.1`。
  导出：`/tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets`；
  加 `--preview /tmp/kun-preview` 另出 Cycles 预览图（约 1–2 分钟）。详见 `modeling.md`。
- **dev 主进程不热重启**：`electron-vite dev` 只会 HMR 渲染进程；改了 `src/shared/**`（主进程也 import）或
  `src/main/**` 后，主进程仍跑旧代码。必须重启 dev，或跑 `dist:mac` 验证。**第 46 轮的 bug 就是这么来的**（见 §7）。
  自己起 dev（不打扰用户、后台脱离终端）可用 Node `spawn("apps/desktop/node_modules/.bin/electron-vite", ["dev"],
  { cwd: "apps/desktop", detached: true, stdio: ["ignore", logFd, logFd] })`，日志追加到 `/tmp/mellow-dev.log`。
  不要随便杀用户正在用的 dev：先确认 5173 在监听、进程是谁起的。
- **Git**：先用 `git status` 找到正在进行的改动；不要误删未跟踪文件、覆盖别人的在途修改或强推共享分支。

## 7. 宠物显示故障修复（第 46 轮，2026-12-22）

- **现象**：用户反馈「宠物在面板不能展示了，桌面展示的时候也有点问题」。
- **根因**：用户正在跑的 dev Electron 主进程是 12:16 启动的旧代码；第 41 轮给 `PetProfile` 新增了
  `size / eyes / bell / bow`，旧的 `mergeSettings` 没清洗这些字段，于是工坊里切到「小奶龙」后落盘的
  `settings.json` 里的 `petProfile` 缺了这四个字段。渲染进程经 HMR 已是新代码，`petLookFromProfile()` 直接把
  `profile.size = undefined` 交给 `Math.min(1.18, Math.max(0.82, undefined))` → `NaN` → `group.scale.setScalar(NaN)`
  → 苔苔在工坊预览（大厅 3D）、首页、桌宠窗口里**整个消失/渲染异常**。浏览器预览的 `localApi` 加载时会过
  `mergeSettings`，所以复现不出来。
- **修复**：
  1. `scene/diorama/mossy.ts`：`petLookFromProfile()` 先 `sanitizePetProfile(profile)` 再取字段；`apply()` 里体型再兜一层
     `Number.isFinite` 缺省 1。
  2. `app/App.tsx`：`profile` 用 `useMemo(() => sanitizePetProfile(settings?.petProfile), [settings?.petProfile])`。
  3. `app/Pet.tsx`：`applySaved` 与启动读取都用 `sanitizePetProfile`。
  4. **顺手修正了工坊里的构图**：新增 `LobbyScene.setStageInset(px)`（`scene/lobby.ts` 接口、`diorama.ts` 实现，
     `lobby.ts` 的旧实现留空方法）；`App.tsx` 在 `studioOpen` 时把右侧 440px 薄片宽度作为 inset 传给场景，
     相机用 `setViewOffset` 让宠物居中在左边露出来的区域，不再被薄片挡掉半个身子；关掉工坊/缩放自动恢复。
- **验证**：ego-browser 1280×820 复现并截图（工坊居中、关掉后首页正常、桌宠页奶龙正常显示笑眼+铃铛）；
  `typecheck`、`build`、`dist:mac`；隐藏冒烟 `/tmp/mellow-smoke46a`（未打包）与 `46b`（打包）`problems: []`、
  桌宠气泡正常。已重启 dev Electron（PID 10780，主进程新代码）让用户真实设置里的档案重新被清洗。
- **教训**：渲染进程从设置里读任何对象字段都要当作「可能缺字段」处理（清洗函数是共享的，别假设上游一定洗过）。

## 8. 待办与已知问题

- **P2-2 Windows 实机验收**：本机只有 macOS，未验证 Windows 实机——托盘图标显示（第 45 轮新增内联小芽 PNG）、
  默认标题栏下首页右上角按钮位置、桌宠窗口置顶/鼠标穿透/不抢焦点、`electron-builder.yml` 的 Windows 目标（当前
  只配了 mac `dir`）。
- **P2-4 方块沙盒雾天远景格线**。核对远处海面方块间的深色格线是否需要柔化。
- **P2-5 台词气泡与城市提示重叠**。空档案下冬至来信气泡会盖到首次城市提示的按钮区。
- **第 63 轮待实机验证的**。macOS 朗读实际听感与 Windows 系统声线。隐藏 Electron 的真实声线检查以静音运行。
- **第 42 轮未在真机验证的**：Electron 桌面里明信片的「复制图片」「拖出到桌面」只完成了 IPC 与编译，浏览器预览里
  无法点真实剪贴板/拖拽。
- **第 43 轮未验证的**：环境音的实际听感（音色、音量平衡、循环痕迹）需要人听；桌宠窗口本身没有环境音。
- **第 44 轮未验证的**：真实多显示器 / 真实睡眠唤醒 / 数小时挂机；GLB 内联成单个大 JS 包（首屏 12 MB）。
- **模型连接**：各使用者在应用里配置自己的服务地址和密钥。不要把本机设置、内部网关地址或密钥写进文档或提交。

## 9. 下一个大方向：建模优化（交给 GPT-6.2sol / ChatGPT）

用户原话：「后面我准备使用 gpt6.2sol 优化建模，然后可能使用 ChatGPT 去迭代，然后需要你给个文档或者其他的，
让 ChatGPT 可以无缝衔接」。建模专项说明见 [`modeling.md`](modeling.md)，里面有：Blender 管线与重建命令、坐标与
命名协议、材质映射、预览/验收方法、鲲鹏/小岛/苔苔的审美约束、已知薄弱点与建议顺序。**改建模前务必先读它。**

## 10. 文档与记忆同步约定

- 权威记忆在 Claude Code 侧：`~/.claude/projects/-Users-tal-workspace-technology-mellow-app/memory/`
  （`MEMORY.md` 索引、`mellow-lobby-prototypes.md` 每轮要点 + 踩坑、`browser-work-uses-ego-browser.md` 用户要求）。
- 仓库内副本：`docs/handoff/memory/`（给读不到 `~/.claude` 的 agent 用；**每轮更新完把要点同步进副本**）。
- 设计记录：`docs/design/mellow-diorama-redesign.md` 末尾追加新节（见文末最后一个编号）。
- 迭代日志：`docs/plans/mellow-iteration-log.md` 每轮一条（选题 → 改动文件 → 改动 → 验证 → 下一轮候选）。
- 待办池：`docs/plans/mellow-product-loop.md`（未完成的 P2 项看 §8；新增项接着编号）。

### 全天陪伴：关心与资讯

「桌宠与形象」负责开关、三档强度、关心方式和资讯订阅。默认只有全天低频本机关心，不默认查看前台应用或联系模型/资讯源。第 111 轮加入 13 个可点选标签、自定义关键词和快讯／报告。调度在主进程，`pet-activity.ts` 接入系统活跃状态和场景路由，`pet-companion-scheduler.ts` 限频去重，`pet-news.ts` 拉固定 RSS，`pet-news-editor.ts` 做本地筛选与简报门槛。桌宠右键各保留一个最近快讯／报告入口，简报窗用专用最小权限 preload。没有全网检索或模型生成资讯；旧三栏自动迁入同组标签。详见[全天陪伴设计](../design/pet-pet-companion.md)，回归用 `node --test tools/test-pet-companion.mjs`。

### 模型与语音：多接口与场景路由

多接口配置、旧档案迁移、模型用途和聊天室切换的使用说明见[模型与语音专项](../design/pet-pet-ai-model-routing.md)。主进程与浏览器预览共用 `src/shared/ai-models.ts` 的场景解析；`src/shared/ai-provider.ts` 只做本地品牌识别，不是协议适配层。回归：`node --test tools/test-ai-models.mjs`。
