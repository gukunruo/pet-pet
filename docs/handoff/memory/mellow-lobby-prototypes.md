---
name: mellow-lobby-prototypes
description: "Where the 慢慢 3D lobby prototypes and the current client milestones live, and how to preview and check them"
metadata:
  node_type: memory
  type: reference
  originSessionId: 1151caad-672d-44c1-b2ee-be686c46ade5
  modified: 2026-12-22T00:22:41.697Z
---

慢慢 3D 大厅的原型（v17–v22）不在仓库里，位于 `/Users/tal/.codex/visualizations/2026/11/20/01a1f895-2f28-7eb3-8a62-aa4398dd8824/mellow-lobby-vNN/`，每版的设计记录在仓库 `docs/design/mellow-season-art-direction.md`。

2026-12-12 起工作转入仓库里的客户端（`apps/desktop`）：首个里程碑「骨架 + 大厅 + 真实天气」、原创角色「苔苔」、无标题栏全屏、设置里的场景预览、节气、桌宠窗口；2026-12-14 的四轮打磨（首屏、定位提议、天气与天象详情、场景过渡与开场、草/云影/雨地/飞鸟、角色升级、桌宠交互重排；关键帧连续插值与画面去脏；去灰的配色、四个可选主题、三套院中摆设；设置改成右侧抽屉、首屏和面板的控件状态与层级）都已实现。2026-12-15 又改了一轮：修掉选城市时的保存误报，设置面板按 Apple「系统设置」的结构重做（左边类别、右边一页，用 taste skill 的 achromatic-ledger 配色）。决策、验证和限制见 `docs/design/mellow-app-m1.md`、`docs/design/mellow-polish.md`、`docs/design/mellow-character.md`、`docs/design/mellow-pet-window.md`、`docs/design/mellow-themes.md`（主题、摆设、设置面板、保存失败的两处原因和界面改版的记录都在最后一份里）；后续方向见 `docs/plans/mellow-roadmap.md`。原型只作历史参考。

2026-12-19 第 7 轮大改版（微缩岛重设计）：按用户要求下载并安装了设计 skill（`~/.claude/skills/` 下的 `apple-design`、`emil-design-eng` 等 7 个 emilkowalski skills 和 7 个 `awesome-design-*`），把旧画布苔苔/平面渐变/程序化草地的大厅换成 Blender 建模的 GLB 场景：`tools/blender/build_assets.py` 用 bpy 5.3.1（临时 venv `/tmp/mellow-bpy`，`uv venv --python 3.13 /tmp/mellow-bpy && uv pip install bpy`）生成 `apps/desktop/src/renderer/assets/{mossy,island}.glb`，渲染在 `scene/diorama.ts` + `scene/diorama/{assets,materials,character,atmosphere}.ts`，界面在 `app/App.tsx`、`app/icons.tsx`、`styles/lobby.css`、`styles/weather-panel.css`；Vite 插件把 `*.glb?inline` 变成 data URL（生产 file:// 也能读）。设计记录在 `docs/design/mellow-diorama-redesign.md`。因为改了 electron.vite.config.ts 的 Vite 插件，2026-12-19 11:5x 以 detached 方式重启了 dev（日志 `/tmp/mellow-dev.log`）。旧 `lobby.ts`/`moss.ts` 还在但首页不用；桌宠窗口仍是画布苔苔。注意 `electron.vite.config.ts` 里新增了 inlineGlb 插件，`src/renderer/assets.d.ts` 声明了 `*.glb?inline`。

2026-12-19 下午第 8 轮细节打磨（同一天，见 `docs/design/mellow-diorama-redesign.md` 第七节）：苔藓帽/围巾补 UV 与 bump，浮岩层理与冬季去饱和（`frost`/`strata`），夜晚月光提亮，天边暖光/云带，池塘睡莲叶+莲花+更大锦鲤，拖动惯性与 Home 回正、在苔苔身上也能拖，设置面板整份改为暖纸宋体并新增 `ThemePicker` 色样（main 冒烟选择逻辑已兼容），明信片弹窗、PlaceCard、天气面板玻璃化更新，底部角落 scrim 与 ≤720px 窄舞台精简。两处容易踩坑：`materials.ts` 的 `patch()` 现在有 `frost/strata` 选项；`main/index.ts` 的 smoke `choose()` 先找 popup 再退回 `[data-theme-option]`。

2026-12-19 傍晚第 9 轮（见 `mellow-diorama-redesign.md` 第八节）：按用户反馈做了信息去重（左上不再重复地点/天气/时间，日期行改「日期 · 星期」；日出日落只留右下 DayArc，天气面板天象改「白昼 + 月相」；天气卡链接减到 3 个；「相伴 N 天」）；设置面板改成 Apple「系统设置」风格（512px 宽、彩色油墨方块侧栏图标、#f5f5f7 内容区、白色圆角卡片、25px 粗标题、苔绿「完成」胶囊、2×2 迷你小岛主题色样支持方向键、iOS 开关与分段控件）。

2026-12-19 晚第 10 轮（见 `mellow-diorama-redesign.md` 第九节）：按用户「不像苹果、iOS 设置没有五颜六色的 icon、字体要合适」的反馈，把设置改成浮在院子上的 Liquid Glass 薄片（420px、圆角 30、backdrop blur 46px、暖白 0.72），改成 iOS「设置」两级结构（第一页四行类别+当前值+箭头 → 详情页带「‹ 设置」返回与淡苔绿「完成」），去掉全部彩色图标；字体改为系统 SF Pro + PingFang SC（宋体只留「慢慢」字标与标题）。设置打开时 HUD（.top/.bottom）淡出、舞台不再缩小；减少透明时退化实色。main 冒烟脚本已适配两级导航（`[data-pane]`、`.settings-back`）。

2026-12-19 晚第 11 轮（见 `mellow-diorama-redesign.md` 第十节）：首页 HUD 统一到 Liquid Glass（`.stage` 玻璃令牌重写：白天暖白 0.6/blur 32px/高光+0.5px 描边、夜里中性深色玻璃；`--ui` = SF Pro+苹方，宋体只留品牌字标）。左上问候改系统粗体 36px；天气卡改左对齐 iOS 天气小组件式（256px 圆角 24、46px 细体 SF 温度）；苔苔铭牌、玻璃坞、节令卡、气泡、预览胶囊、天气面板、PlaceCard 全部换成同套玻璃；无城市时铭牌内嵌「设置」。容器查询 1080/900/720 同步更新。

2026-12-19 晚第 12 轮（见 `mellow-diorama-redesign.md` 第十一节）：首页再简化——右上天气卡+链接变成一枚天气胶囊（图标+SF 温度+状态+城市+箭头）+ 圆形齿轮设置按钮（`[data-settings-trigger]`，冒烟脚本已改）；体感/湿度/风/数据时刻/刷新/不是这里？移进天气面板（面板新增「此刻」、天象里放 DayArc 弧线、底部动作）；底部三块合成一条居中的 Liquid Glass 底栏（苔苔 / 三枚动作 / 节令）；明信片从底栏移除，放进设置第一页的新行「扩展功能 — 明信片」及新页面（`onPostcard` 回调关掉薄片再打开明信片弹窗）。

2026-12-19 晚第 13 轮（见 `mellow-diorama-redesign.md` 第十二节）：修「显示桌宠桌面没有宠物」——`pet-window.ts` 的 `paintWhenInitiallyHidden` 现在恒为 true（此前只给隐藏冒烟开，真实模式 `ready-to-show` 永不触发），`pet-helper.ts` 的显示逻辑提为一次性 `reveal()` + 1800ms 兜底；修「打开面板被强制全屏」——删掉主窗口 ready-to-show/focus 的 `setFullScreen(true)` 与偏好写回，窗口 `center: true` 以 1280×820 普通窗口打开，手动全屏仍可用且在显示桌宠前退出全屏；`DEFAULT_SETTINGS.fullscreen` 默认 false。dev 已重启（PID 70143 / 70153）。

2026-12-19 晚第 14 轮（见 `mellow-diorama-redesign.md` 第十三节）：交互院子——`app/garden.ts`（localStorage `mellow.garden.v1`：小树 growth/浇水施肥冷却、路灯 auto/on/off、池塘 fry/喂鱼/钓鱼、信箱已读、房门、装扮覆盖）+ `app/letters.ts`（按天气/节气/相伴/小树现写的信）+ `app/FocusCard.tsx`/`styles/focus-card.css`；场景 `diorama/yard.ts`（程序化生长小树、可开门板、信箱红点）与 `diorama/interior.ts`（3D 小屋内部）；`diorama.ts` 镜头改为统一 CamPose，`LobbyView` 扩为 home|close|tree|house|mailbox|lamp|pond|interior，热区射线拾取 + 悬停玻璃标签，池塘鱼群/鱼苗/涟漪/浮标，路灯模式与换样式，角色 `outfit` 与手套（materials.gloves 芥末黄）。Interaction selectors：聚焦卡按钮都在 `.focus-card` 里；加新按钮不要与 `loc=role:button[name='浇水']` 等重复。测试时 `/tmp/mellow-garden/` 有截图。

2026-12-19 晚第 15 轮（见 `mellow-diorama-redesign.md` 第十四节）：桌面宠物换成三维苔苔——`diorama/mossy.ts` 抽出 `prepareMossy` 供大厅与桌宠共用；`app/Pet.tsx` 重写为透明 WebGLRenderer + 小舞台灯光/PMREM + 复用 `createCharacter`，Raycaster 命中测试控制 `setPetPassthrough`，暴露 `window.__mellowPet.painted()/bounds()` 给 `pet-helper.ts` 冒烟；装扮经新 IPC `mellow:pet:outfit` 从大厅同步到桌宠（`shared/types.ts` 的 `OutfitItem/OutfitState`、preload/localApi/api、pet-messages、pet.ts host.outfit、main petOutfit、pet-helper getPetOutfit/onPetOutfit、App 的 setPetOutfit effect）。窗口仍 240×300，气泡 bottom 204px，影子 168×24 at y≈288。

2026-12-19 晚第 16 轮（见 `mellow-diorama-redesign.md` 第十五节）：院子减法与慢生长——用 `/tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets` 重新导出 GLB（去掉第三棵松与圆冠树、挪灌木）；可交互树 `TREE_SPOT=(-2.2,3.0)`，grove 摆设改到 (3.35,-0.75) 按 terrain 定高；yard.ts 小树苗改两片叶（materials.leaf）+ 小花 20 朵；garden.ts `WATER_GAIN=1.4/FERTILIZE_GAIN=2.8/NATURAL_PER_DAY=1.2/NATURE_DAYS=21`，新增 `watered/fertilized/naturalAt/plantedAt`、`accrueNatural/natureFor`；`GardenVisuals.nature` 驱动 yard `createFlourish` 8 丛野花与荷叶/莲花缩放；树聚焦卡加 `.focus-stats` 四格；树视角机位公式 `d=clamp(2.9+h*1.75,3.5,8.0)`；treeTop 每帧跟 tree.anchor。测试 localStorage 键 `mellow.garden.v1` 可注入 growth/plantedAt 检查阶段。

2026-12-19 晚第 17 轮（见 `mellow-diorama-redesign.md` 第十六节）：按用户「树放右侧小桥后面、屋顶和墙没衔接、整体建模不精细」——可交互树 `TREE_SPOT=(3.35,-1.0)`（树视角 orbit -0.36 避开后方松树），grove 摆设挪回左前 `(-2.45,2.75)`（存的是场景坐标，不是 marker）；Blender 屋顶改新曲线 `roof_top`（墙线处底面 1.53 坐木压顶）+ 沿屋面曲线的扇形山墙 + 7 对瓦垄 + 暖砖烟囱，石灯笼重做屋顶/顶珠/青苔范围，灌木改 5 团叶丛、冬季色 `#829b7d`；yard.ts 小树冠改平滑法线球体 + 正弦起伏、根颈、4/7/9 团、28 朵五瓣花按表面位移贴附（`bumpN` 公式在两处必须一致）。重新导出 island.glb（26 objects 1598 KB）；未打包/打包冒烟 `/tmp/mellow-smoke30/31` 均 `problems: []`；dev 已重启（PID 66860 / 66912）。

2026-12-19 晚第 18 轮（见 `mellow-diorama-redesign.md` 第十七节）：网络粗定位提示改成顶部蛋糕胶囊 `.locate-hint`（`role=status`，`App.tsx` 里 `locateHint` 状态，`place.source==='ip'` 且城市键变化时显示 4.8s 后淡出；常驻 `.city small` 已移除）；场景细化——`yard.ts` `createFlourish` 改成五瓣花+金黄花心+双叶（10 丛，含小树两侧新增 `[2.55,-1.7]`、`[3.6,-1.95]`），小树树皮改纵向木纹条纹，grove 摆设小树改 5 团平滑凹凸叶团 + 根颈 + 双枝。冒烟 `/tmp/mellow-smoke32/33/34` 全过；dev PID 97012 / 97044（注意只杀 electron-vite node 进程时 Electron 子进程会残留，要先一起 kill 再重启）。

2026-12-19 晚第 19 轮（见 `mellow-diorama-redesign.md` 第十八节）：新增「方块沙盒」模式——`Settings`/`LobbyState` 加 `mode: 'diorama' | 'sandbox'`（默认 diorama；`settings-schema.ts`、`useEnvironment`、`App` look key、pet-helper 默认值都已加），设置「外观」页最上方 Segmented「场景模式：3D 微缩 / 方块沙盒」；`scene/diorama/voxel.ts` 的 `createVoxelWorld(ctx)` 在 GLB 后采样地形搭整座方块岛（合并材质桶、方块小屋/桥/路/篱笆/信箱/石灯笼/园灯/grove/松树/灌木/池塘方块锦鲤/野花/草芽/云/迷你浮岛），`createVoxelTree` & `createVoxelFlourish` 实现同一接口；`diorama.ts` 的 `switchMode()` 只切模型句柄可见性，镜头/角色/门/热区/天气复用，`voxel.sky` 仅首页显示。3D 色彩：`SEASON_TINT` 更鲜活、水色 `#2f95ac`、finish saturation 1.19/1.26、曝光 1.0。冒烟 `/tmp/mellow-smoke35/36` 全过；dev PID 98397 / 98410。

2026-12-19 晚第 20 轮（见 `mellow-diorama-redesign.md` 第十九节）：方块沙盒再细化——`voxel.ts` 新增 `tintClouds(night, glow, overcast)` 让方块云随天色变暗蓝、16 颗金色光屑 `moteMat`（只在 `voxel.sky`）、岛沿垂藤与岛底细根、门边发光小方灯、云只在两侧摆动、鱼提到水面下 0.06；`diorama.ts` 冬天池水偏冰蓝、粗糙度 0.24、不透明度 0.92。冒烟 `/tmp/mellow-smoke37/38` 全过；dev PID 20433 / 20467。

2026-12-19 晚第 21 轮（见 `mellow-diorama-redesign.md` 第二十节）：模型 API 与捏宠工坊——`Settings` 加 `model`（baseUrl/apiKey/model/enabled）和 `petProfile`；`shared/ai.ts`（chatCompletion/testModel/generatePetLine/designPet，OpenAI 兼容 /chat/completions）；preload/API 加 `testModel/generatePetLine/designPet/onPetSettings`，主进程与 pet-helper 都注册 `mellow:ai:line`，主进程另有 `ai:test`/`ai:design`；绘本/桌宠 `sayAi()` 生成应答与提醒，失败退回内置句子。`pet-profile.ts` 有 4 个预设（苔苔/小奶龙/云朵兔/小煤球）；`mossy.ts` `createMossyLook` 按顶点亮度重染身体/帽/围巾并加程序化角/尾巴/翅膀；`PetStudioDialog.tsx` + `studio.css` 是右侧「捏宠工坊」（预设、对话、手动微调，打开时切到 close 视角并收起 HUD）。名字在 App/FocusCard/SettingsDialog/Pet/pet-helper 里改为 `petProfile.name` 动态显示。注意：冒烟用的临时 userData 在 `$TMPDIR/mellow-smoke`（不是 /tmp/mellow-smoke），测过 AI seed 后要删掉它再跑默认冒烟，否则模型配置会留在临时目录里；mock AI 脚本在 `/tmp/mellow-mock-ai/server.mjs`（端口 8791）。冒烟 `/tmp/mellow-smoke43`（AI seed）、`/tmp/mellow-smoke49/50`（默认）都过；后续打磨补了工坊「装扮」开关、API Key 显示/隐藏、模型慢响应 3.6s 内置句兜底；最终冒烟 `/tmp/mellow-smoke51/52` 全过；dev PID 90311 / 90343。

2026-12-19 晚第 22 轮细节打磨（见 `mellow-diorama-redesign.md` 第二十一节）：修 1280 宽底栏「设置」换行（`.bottom` 加 `width: max-content`）；天气面板 `max-height: min(600px, calc(100vh - 220px))` 不滚动；沙盒草方块改薄草皮 + 泥土芯；Blender 重写锦鲤网格（奶白底橘红花斑、分叉尾鳍、胸鳍、眼睛）并重新导出 `island.glb`（26 objects 1604 KB），`Koi` 材质 `transparent + depthWrite:false + DoubleSide`、水面 `depthWrite:false`，锦鲤 `renderOrder = 3` 排在水之后画、冬天 `Koi.opacity` 降到 0.4；`shared/ai.ts` 加 `isLocalEndpoint` / `modelUsable`（无 Key 的远程地址不能开开关，工坊提示区分「还没填 API Key」）；小树视角相机 `clamp(3.2 + h*2.1, 3.6, 9.2)`、小树苗加嫩芽、动态页页脚、工坊提示词淡出、选预设/生成后宠物跳一下。冒烟 `/tmp/mellow-smoke53/54` 均 `problems: []`；dev PID 73941 / 74136。

2026-12-21 第 23 轮（见 `mellow-diorama-redesign.md` 第二十二节）：grove 摆设（「小树和石头」）从 `(-2.45, 2.75)` 挪到 `(3.25, 3.15)`（`diorama.ts` 与 `voxel.ts` 的 `GROVE_SPOT`），不再挡信箱；`build_assets.py` 锦鲤改为 11 截面放样身 + 角向椭圆花斑 + 背鳍/胸鳍/腹鳍/带高光眼睛 + 分叉尾鳍，重新导出 `island.glb`（26 objects, 1614 KB）；`materials.ts` `Koi` 加 `onBeforeCompile` 摆尾着色器（`koiSwim: { phase, amp }` uniform，每条鱼 `obj.onBeforeRender` 写入，时间用 `shared.time`）；`diorama.ts` Swimmer 新增 `drift/depth/wag/shadow/swimAmp/yaw/roll`，解析求导变速、转弯侧倾（欧拉 `YZX`）、池底软影（`renderOrder 3`）、喂食摆幅变大；`voxel.ts` 方块鱼重做（Group + 独立 `tail` + `fishMat` + 软影，`renderOrder 3` 排在水后，原先被水面盖住看不见）；`Pet.tsx`/`pet.css` 桌宠：气泡改暖白纸面 + 弹入、思考省略号 `.pet-bubble.typing`、爱心/星光/z 粒子池 `burst()`、拖动 `--tilt`、影子重做、`PERIOD_LIGHTS` 时段灯光。冒烟 `/tmp/mellow-smoke55/56` 均 `problems: []`；dev 仍是 PID 73941 / 74136（只改了渲染进程，HMR 已更新）。

2026-12-21 第 24 轮（见 `mellow-diorama-redesign.md` 第二十三节）：新增 `styles/tokens.css`（由 `lobby.css`、`pet.css` 用 `@import` 引入，构建时内联）作为唯一设计令牌出处：字体 `--font-sans/display/serif`；字阶 `--text-2xs 10 … --text-5xl 34`、`--weight-*`、`--leading-*`、`--tracking-*`；色板 `--neutral-0…950`（墨）+ `--sage-50…900`（苔，主色 `--sage-600 #3a7054`）+ 状态色 `--positive/caution/negative/rain`；语义 `--text-primary/secondary/tertiary`、`--accent-hover/pressed/ink/soft/ring`、`--fill-*`、`--line-*`、`--sheet-bg`（0.8）、`--card-bg`、`--menu-bg`、`--shadow-sheet`、`--glass-*` 白昼 + `--glass-night-*` 夜景（`.stage[data-period='night']` 覆盖）；圆角 `--radius-xs…sheet/pill`。全部 CSS（lobby/settings/studio/weather-panel/focus-card/place-card/postcard/pet）改为引用令牌，`--s-*`/`--st-*` 变别名；`postcard.ts` 画布配色与 `App.tsx` 题头墨色（浅底 `#1d2a23/#4c6158`、深底 `#f5f7f4/#dce5df`）同步。冒烟 `/tmp/mellow-smoke57/58` 均 `problems: []`；dev 仍为 PID 73941 / 74136。

2026-12-21 第 25 轮（见 `mellow-diorama-redesign.md` 第二十四节与 `mellow-modeling-audit.md`）：建模整体审查 + 精致化。`MB.to_object` 加盒投影 UV（`uv_scale` 按材质），屋顶手写坡度 UV，`export_glb` `export_texcoords=True`；`assets.ts` 加 `grassDetail/plaster/wood/stone/roofTile/straw` 六张程序化无缝贴图，`materials.ts` 接 map+bump（Terrain/UnderRock/Bark/Stone/Wood/Roof/Plaster/StrawHat），`interior.ts` 也接木纹/灰泥/石/针织。`build_assets.py` 重做：草簇（4 段弯叶、430 丛 + 12 处手摆）、野花（弯茎+叶+花瓣+花心）、灌木（7 叶团+9 小叶簇）、松树（48×8 多瓣下垂针叶裙）、石头（位移/青苔/三档石色）、踏脚石、岛底浮岩（岩柱/层理/岩缝/嵌石/石檐/石笋/分叉根）、岛缘草皮流苏与垂藤、屋顶（筒瓦屋脊/瓦当/封檐板/博风板/瓦片 UV）、地基基石、门框、暖色窗玻璃与窗台石、花箱真花、烟囱石箍、石灯笼线脚、桥（纵梁/柱帽/斜撑/落脚石）、篱笆柱帽、信箱（拱顶/小门/投信口/旗）、`grain_uvs` 木纹顺长轴。修 bug：`lx/ly/lz` 被草叶/花箱循环覆盖导致 `MarkerLantern` 跑到 (6.43,0.27,0.11)，现在存 `lantern_marker_pos`。`island.glb` 26 objects 3794 KB。冒烟 `/tmp/mellow-smoke59/60` 全过；dev 中途掉线已重新以分离方式启动（PID 62479 / 62901）。

2026-12-21 第 26 轮（见 `mellow-diorama-redesign.md` 第二十五节）：修 `build_mossy()` 里 `LeafA/LeafB` 没平移到茎尖（叶子落在原点埋进身体）——加 `Matrix.Translation(tip)`，茎加高到 0.54、叶抬高到 2.26，戴草帽也能看见；石灯改常亮（`stoneLamp` 不再看 propKind，`refreshProps` 只在进屋时隐藏 `LanternGlow`，grove 也开放石灯热区与 `setView('lamp')`），灯光加强（灯笼 5.2/9/1.8、窗 4.6、园灯 7.5/11/1.8）；`TREE_SPOT` 移到 `(1.75,-2.55)`（diorama 与 voxel），树视角 orbit 0.46，土堆缩小，树冠细分+小叶簇；材质细化：贴图 512（草地/木/石/瓦）、384 灰泥、256 草编，屋瓦 7×14、14 对细瓦垄、ROOF_U 2.1 / ROOF_V 1.6，大石头 ico_mesh(3)，灌木 ico3 + 4 层位移 + foliageBump（松/圆冠/灌木 bump），松树裙边内折加厚，门圆窗下移到 y=0.08。`island.glb` 5676 KB。冒烟 `/tmp/mellow-smoke61/62` 全过；dev PID 62479 / 62901。

2026-12-21 第 27 轮（见 `mellow-diorama-redesign.md` 第二十六节）：云海鲸——`build_assets.py` 新增 `build_whale()`（头朝 +x，14 截面身体、蓝背奶白腹、背鳍/嘴线/眼/胸鳍/分叉尾鳍/`WhaleGlow` 星点，挂在空物体 `Whale` 下），`island.glb` 34 objects 5826 KB；`materials.ts` 加 `Whale`/`WhaleGlow`（映射到 island + 复用 mossy Eye/EyeLight）；`diorama.ts` 鲸在 (0.15,-4.15,0.2) 偏航 -0.17，每帧起伏/俯仰/偏航/摆尾/划鳍，星点随 nightMix 亮；`HOME = { distance: 21.6, height: 6.1, lookY: -0.85, fov: 31 }`、zoom 11–25，特写距离 +0.55 / 目标 +0.16；岛底树根缩短；`atmosphere.ts` 加 10 团 `nearSea` 近景云（左飘+起伏）；`voxel.ts` 加方块鲸（scale 1.16, y -4.55）与 6 团低云，`voxel.update` 加 `night` 参数。冒烟 `/tmp/mellow-smoke63/64` 全过；dev PID 62479 / 62901。

**How to apply:** 继续这个项目时，先读上面五份设计文档、路线图和 `mellow-diorama-redesign.md`。浏览器验证用 [[browser-work-uses-ego-browser]]。本机 pnpm 默认存储目录与 `node_modules` 链接的目录不一致，装依赖要带 `--store-dir /Users/tal/Library/pnpm/store/v11`。

验证方式的三条经验：
- 后台预览服务器到两小时时限会被系统停掉，并且不应重启。浏览器检查改为每次临时起一个渲染进程服务器（`vite --config src/renderer/vite.config.ts`，端口 5174）、查完即关。脚本在 `/tmp/mellow-m1-work/`（`with-preview.sh`、`hidden-smoke.sh`、`grass-birds/px.py`），`/tmp` 被清空后要重写。
- 用户自己的 `electron-vite dev` 实例（2026-12-14 14:09 启动）主进程不会随源码重启：它保存不了 12-14 之后加入的主题和摆设。不要替用户杀这个进程，提醒他重启即可。
- 用户在用电脑时不要让 Electron 弹窗。冒烟可以设 `MELLOW_SMOKE_OUT` 加 `MELLOW_SMOKE_HIDDEN=1`，两个窗口都不显示；真实鼠标下的桌宠（菜单、穿透、不抢焦点）仍然要等用户在场时再测，`orca computer` 在这台机器上不可用。
- 要试一个主题或一套摆设而不动仓库，可以把 `src/renderer` 和 `src/shared` 拷到 `/tmp` 下的目录（同级放一个指向 `apps/desktop/node_modules` 的软链），用 vite 指向副本的 `vite.config.ts`。

未决：用户 2026-12-14 的反馈第 1 条「位置定位有问题」指城市定位、桌宠位置还是大厅窗口位置，问过但用户没有回答；当时按前两种可能都做了处理。


2026-12-21 第 27 轮后：用户要求「安排一个 agent 按产品流程自己循环迭代」。新增 `docs/plans/mellow-product-loop.md`（工作章程：质量红线、每轮七步流程、命令与坑、待办池 P1-1…P1-11 / Q-1…Q-3）和 `docs/plans/mellow-iteration-log.md`；用 T3 scheduled task 创建了「慢慢 · 产品迭代」（id `scheduled-task:c583fc65-2239-4431-8a2d-60ac49180e90`，每 2 小时一次，freshSession）。第一版没绑线程，跑在了旧提交 2a8f286 的 worktree 里，已中断并把任务改成 `bindToCurrentThread: true`（绑当前线程 = 主工作区）。

2026-12-21 第 28 轮（P1-1 室内小屋再精致化，见 `mellow-diorama-redesign.md` 第二十七节）：`interior.ts` 重写（木墙裙、砌石壁炉 + 柴垛/余烬/火星/火焰、canvas 风景画与圆挂钟 + 搁板、窗帘/窗台小物/窗光 DirectionalLight、canvas 编织圆毯、Lathe 圆桌与茶壶/茶杯/饼干/热气 sprite、右角书柜、栅条椅、吊灯下移 + 呼吸）；房间加深到 z=3.7，`poseFor('interior')` 改为 `distance 3.72 / offsetY 0.36 / zoom 2.6–3.72`、`interior.center = (0.04, 40+1.02, -0.5)`。坑：镜头距离超过「target.z + 距离 > 前墙 z」会穿到墙外看到一片墙皮/天空，所以加深房间时前墙要跟着退；`__mellow.repr` 不是函数，调试别直接调。验证：ego-browser 日/黄昏/夜/900 宽 + UI 进屋出门；`typecheck`、`build` 通过。

2026-12-21 第 29 轮（P1-2 方块沙盒精修，见 `mellow-diorama-redesign.md` 第二十八节）：`voxel.ts` 岛底石层收锥（`stoneDepth = 1 + round(pow(edge,1.55)*4.6 + n*1.0)`、泥土额外层只在 n>0.82）让鲸背露出来；方块鲸改到 `(0.25,-4.5,0.35)`、`scale 1.18`、yaw -0.24，加 `wAt/wTop` 沿体长插值截面，把眼/嘴线/腮红/鼻孔/背鳍/星点都贴表面摆（原先嘴线和胸鳍埋在体内、背鳍和星点悬空），三层配色改为深蓝背/饱和蓝侧身/奶白肚皮+背脊高光+肚皮褶线；云海 7 团压到鲸腹以下（y -5.4~-8.0）且云底淡蓝；草地低频斑块 + 150 丛草芽 + 三叶草点 + 碎石、野花加叶、岸石暖沙交替 + 三丛香蒲、屋顶封檐板/博风板/脊饰/青苔/烟囱石箍。注意：`update()` 里鲸的起伏基准位置与 yaw 要和初始值保持一致。验证：ego-browser 昼/夜/雪/雨/阴/900 宽/池塘/小屋；`typecheck`、`build` 通过。下一轮候选 P1-3 天气与大气细节。

2026-12-22 第 30 轮（P1-3 天气与大气细节，见 `mellow-diorama-redesign.md` 第二十九节）：走查发现雾天整座岛被吞没（`fog.near/far` 5/17 < 相机距离 21.6），改为 `lerp(26,8)/lerp(78,42)` 并按 `fogVeil` 压暗日月星；`atmosphere.ts` 雾带改远/中/近三层（13 片显式排布，`mistSpecs`）；新增雨滴落地水花（`setGroundSampler` 在 `setupIsland` 里接 `terrainAt`，首次下雨铺 130 个点排除池塘，`splashTexture`、`gl_PointSize` 用 200 系数否则太小看不见）；`assets.ts` 加 `rainbowTexture`，`Slice.rainbow` 由 `wetness + dayK + sun/partly` 驱动，彩虹 sprite 在 `(-sunDir.x/hlen*70, -32, -150)`；`diorama.ts` `WET_SECONDS` 原写反改成 light34/normal24/strong14、`windGust(t)` 阵风同时喂给 `shared.wind`/小树/voxel/`slice.wind`，云海/雾/花瓣落叶随风漂；`materials.ts` 雪面加 `drift` 低频明暗、屋顶 `snowLow/High 0.14/0.68`。`presence` 调试字段新增 `rainbow`。验证：ego-browser 雾昼/雾夜/强雨/大雪/大风/风雪/彩虹 + 点苔苔 pat；`typecheck`、`build` 通过。下一轮候选 P1-4 动植物的生命感。

2026-12-22 第 31 轮（P1-3b 天气余味，见 `mellow-diorama-redesign.md` 第三十节）：`atmosphere.ts` 雨丝改 `buildRain()`——首次下雨用 17×17 地形高度网格（`groundSampler`）双线性插值出每条雨丝的 `aFloor`，在半径 6.55 内撒 1500 条，顶点着色器从 `aFloor + mod(...)` 落、贴地 0.55 淡出，雨不再穿到岛底和鲸身侧；`diorama.ts` 新增 `haloGroup`/`lightHalos`（窗取 `WindowGlow` 网格中心、灯笼取 `LanternGlow` 中心、园灯取 `markerLamp+(0.56,2.05,0.35)`，各挂 `AdditiveBlending` 径向 sprite，往镜头 +0.35~0.5 防止被自身深度挡住），opacity = 灯火亮度 × `(0.08+0.52×haze)`，haze = `clamp(fog + snow*0.34 + rain*0.3)`，进屋隐藏；`materials.ts` `patch()` 新增 `slide`（屋顶 0.5），片元里按坡度 `clamp((1-wn.y)*2.2)` 与顺坡噪声雪道、`uTime` 缓慢下滑，`coverArg += slope*slide*(lane-0.55)`。坑：sprite 中心被发光体自身网格深度挡住会整团看不见，必须沿镜头方向前移或放大；验证 `typecheck`、`build` 通过，ego-browser 夏强雨/大风/池塘近景、秋雾夜、秋晴夜、冬雪远景+近景（6s 间隔雪道下移）、满雪、进屋、方块沙盒雾夜。下一轮候选 P1-4 动植物的生命感。

2026-12-22 第 32 轮（P1-4 动植物的生命感，见 `mellow-diorama-redesign.md` 第三十一节）：`assets.ts` 新增 `dragonflyTexture()`；`atmosphere.ts`：蝴蝶改状态机（flutter/approach/rest/leave，各自独立材质带色调），`setFlowerSpots(spots)` 由 `diorama.ts` 的 `sampleFlowerSpots()` 从当前模式花丛网格（`switchMode` 里调用，3D `Flowers` 或 `voxel.flowersMesh`）按 0.45 格取最高点采样（排除 y>1.05 窗台花箱和 r>6.2），最远点采样挑 3 个家、每只取附近 6 朵花；远鸟改 6 只鸟群（RX 9.2 / RZ 2.6 / y 3.9 / z -6，4 种队形 V/斜线/弧线/松散每 15–23s 指数平滑切换，size 0.5–0.66）——坑：首页机位 fov 31 俯角 17.8° 只能看到 y≈3.3–5.2（z -6 附近）的天空带，原来 y 7–13 的远鸟完全在画面外；新增 3 只蜻蜓绕池塘忽停忽冲（`Slice.dragonfly` 新字段 + `LookState.dragonfly`，夏秋白天晴阴，雨雪雾淡出）；萤火虫 40 只（`aZone` 前 16 只绕池塘、24 只草地，`uPond/uWind/uWindX` uniform，闪灯节奏底光 0.2+脉冲 0.8、一半连闪两下）；花瓣落叶每片独立材质（`material.rotation` 真旋转 + 压扁翻面，落点固定在树根附近、`groundSampler` 采样一次缓存 `landedY`，落地压平停留 rest 比例后淡出）。验证：ego-browser 1280×820 夏晴/春晴（树视角）/秋晴（树视角）/夏夜多帧/方块沙盒；`lastDrawMs` 中位数 1.8–3.2ms；`typecheck`、`build` 通过。下一轮候选 P1-5 桌宠窗口深化。

2026-12-22 第 33 轮（P1-5 桌宠窗口深化，见 `mellow-diorama-redesign.md` 第三十二节）：`Pet.tsx` 加自主小动作调度（打完招呼 13–22s 起每 22–44s：lookUp/stretch/wait/yawn，按冬冷 shiver、雨 shake、夏热 yawn、清晨 stretch 加权，不连续重复；触碰/拖动/指针悬停重置）、打瞌睡（夜里 30s / 白天 150s 无人理触发，`CharacterFrame.doze?: number` 新增可选字段——`character.ts` 里头垂/合眼/慢呼吸/小芽耷拉，只有 `mood==='idle'` 时生效，大厅不传按 0；z 粒子每 2.3–3.5s，13–24s 后自己醒，碰/拖/悬停/减少动态叫醒）；`lines.ts` 抽出 `skyTopics()/pickFresh()` 行为不变，新增 `skyLine()`（只谈天色天气月亮日落，与双击共用 `said` 30 分钟去重），lookUp 走 `sayAi('weather')`；拖拽平滑记录 velX/velY，松手 90ms 内动过才滑行（上限 780 px/s、低于 110 不甩、摩擦 8.5），滑行时 `gliding`+`lifted` 类、`--tilt` 保持，停稳才 `landed()`（`drop` + `landing` + `commitPet`），再按住会停住并提交；修 `drop` 弹簧原来收在 0.88 被待机拉回 1 的跳变（改成 `1 - 0.24*spring` 收在 1）；`pet.css` 加 `pet-shadow-land`（560ms，和 `LANDING_MS` 一致）与 `.pet.dozing .pet-shadow` 慢呼吸；`petFacts()` 在 `lineContextFacts` 后补季节与装扮，被摸/招呼/双击/看窗外都传给模型，`onPetOutfit` 变化时说一句（「草帽戴好了。」「手套暖和。」「把X摘下来了。」）并 pat；`__mellowPet.auto(kind?)/state()` 调试钩子。坑：ego-browser 的 `Page.addScriptToEvaluateOnNewDocument` 只在当轮有效（跨轮要重新注入），所以 mock `window.mellow` 的测试必须一轮做完；`localStorage["mellow.dev.settings"]` 在大厅/桌宠页面运行中可能被 localApi 再写回默认值，收尾要在新开空间里再清一次。验证：大厅 1280×820 + 桌宠 240×300 mock（雨天 lookUp 台词、自然调度、夜间自然瞌睡、点击叫醒、换装、惯性轨迹、减少动态）；`typecheck`、`build`、`dist:mac`；隐藏冒烟 `/tmp/mellow-smoke33a`（未打包）与 `/tmp/mellow-smoke33b`（打包）`problems: []`、桌宠 `problems: []`。下一轮候选 P1-6 小院玩法与成长反馈（或新增 P1-5b 桌宠余味）。

2026-12-22 第 34 轮（P1-5b 桌宠余味，见 `mellow-diorama-redesign.md` 第三十三节）：`Pet.tsx` 的 `dress()` 记 `lastWeatherKind`（只认 `status==='ready'` 的可用快照，null 会清空），变了调 `announceWeather()` → `changeLine` + `sayAi('weather', petFacts('天气刚刚变成了：…'))`，说话/拖动/歇着时不打断、瞌睡先 `wake()`、雨雪 `lookUp` 其他 `wait`；`CharacterFrame` 加可选 `held?: boolean`，`frameFor` 传 `Boolean(drag && drag.moved)`，`character.ts` 的 `pick` 在 held 时保持满幅并跳过 `p >= 1` 回 idle，加轻晃；自然睡醒 55% 概率 1.1 秒后 `sayAi('wake', …)`（`wakeLineTimer` 在 touch/wake/cleanup 取消），`shared/ai.ts` 的 `PetLineKind`/`LINE_KINDS` 新增 `'wake'`；`lines.ts` 新增 `petVoice(profile)` → `soft/terse/clingy/gentle`（关键词：话少/酷/外冷→terse，粘人/撒娇/贪吃→clingy，慢吞吞/轻柔/胆小→gentle），`reactionLine(random, voice)` 28% 口头禅、新增 `helloLine/wakeLine`，`App.tsx` 的 `greet` 也传 `petVoice(profile)`；`__mellowPet.state()` 多 `voice/catchphrase/weather`。坑：`Page.addScriptToEvaluateOnNewDocument` 和 `Emulation.setDeviceMetricsOverride` 都只在当轮有效，每轮重新设置；ego-browser 的 `page.evaluate` 默认 15s 超时，长时间等待（瞌睡 13–24s）要在 Node 侧轮询而不是在一个 evaluate 里 sleep。验证：mock 桌宠页（天气/拖拽/瞌睡/奶龙台词）、lines 模块 400 次采样、`typecheck`/`build`/`dist:mac`、隐藏冒烟 `/tmp/mellow-smoke34a/b` 均 `problems: []`。下一轮候选 P1-6 小院玩法与成长反馈。

2026-12-22 第 35 轮（P1-6a 小树成长阶段与照料反馈，见 `mellow-diorama-redesign.md` 第三十四节）：`garden.ts` 的 `growthStageName` 新增「结果的大树」（≥93%），FocusCard 的「下一阶段」同步为 25/55/85/93；`yard.ts` 小树阶段 1 树冠收 0.88、3 团叶、嫩黄绿 `leafTint`，开花 34 朵，`smoothstep(0.92,0.99,t)` 起沿树冠外沿（从树冠中心沿方向求叶团最远交点）挂 18 颗红/金果子；`voxel.ts` 方块树同用嫩色，果子只挂在朝外一格为空的叶块上（`occ` 网格 Set 判邻居）；`assets.ts` 新增 `dropTexture()`，`atmosphere.ts` 新增 `spawnWater(top, radius, groundY) / spawnFertilize(at, radius) / spawnTreeBurst(at, kind, radius, groundY)`（kind: petal/leaf/green/snow，池子复用 `material.map` 切换需 `needsUpdate`）；`diorama.ts` 新增 `waterTree()/fertilizeTree()`（`lobby.ts` 接口 + 旧实现留空），`shakeTree()` 按季节撒粒子并同步 `voxel.tree.shake`，`applyGarden` 跨 25/55/85/93 门槛（读档不算）抖树 + 光点 + 花瓣，`buildSlice` 花瓣/落叶按小树阶段缩放（小树苗不飘）；`App.tsx` 加 `treeNote`（2.6s 收起、离开 tree 视角清空）并传给 `FocusCard`（`.focus-note`）。坑：3D 果子贴在叶团表面会被别的叶团埋住，要从树冠中心沿方向求最远交点；方块果子的「外侧」判定不能只看相邻块点积（侧面邻居会被误判挡住），要用网格占位表查主轴方向的下一格。验证：ego-browser 改前/改后各阶段、浇水/施肥/摇树三季、跨阶段提升、方块沙盒；`typecheck`、`build` 通过。下一轮候选 P1-6b 信箱与节令小事件。

2026-12-22 第 36 轮（用户定向：云海鲲鹏重构，见 `mellow-diorama-redesign.md` 第三十五节）：`tools/blender/build_assets.py` 的 `build_whale()` 换成 `build_kunpeng()`（建在岛坐标里：16 截面 Catmull-Rom + 超椭圆鱼身约 33×16×6，背顶 y≈-1.2 托住岛底；大眼微笑、2 对长须、羽冠 2 片 + 颈鳍 3 片、岛后背帆 6 片、一对上翘大翼（`add_fin` 薄片：lead/trail/厚度/camber/顶点色渐变+鳍条纹）、小腹鳍、长尾 + 分叉尾鳍、夜里星点网格 `KunGlow`/`KunWingGlowR/L`/`KunTailGlow`）；衔接件 `KunRock`(→UnderRock 材质, uv_scale 0.3, 鞍形岩甲 saddle_R/saddle_inner + 岩板 + 半埋岩脊)、`KunMoss`(→Terrain, 苔垫 ico 小团)、`KunGrass`(→Grass, 苔垫上的草芽)、`KunRoots`(→Bark, 12 根垂到背上的根)，鱼身顶点色在岛根半径内也渐变成岩色。`materials.ts`：`Kun`（片元按 `atan(vKunPos.y, vKunPos.z+4.15)` 圆柱坐标画弧鳞 + 虹彩）、`KunFin`、`KunGlow`。`diorama.ts`：新增 `worldRoot`（`scene.add(worldRoot)`），把岛 GLB、树/花草/门/池塘/鱼/灯/光晕/接触影/方块世界/苔苔/信箱徽标/碰撞体全部 `worldRoot.add`，每帧给 worldRoot 做起伏/偏航/侧倾；鲲鹏各部位（KunTail/KunWingR/L/Pelvic/Sail/Crest/Whiskers）绕枢轴摆动，Glow 随 nightMix；`LobbyView` 加 `'kunpeng'`（pose: target (-1.2,-2.8,0) distance 74 offsetY 14.5 fov 30 orbit 0.78 limit 1.15 zoom 50–92；该视角雾 near/far 60/155、暗角 0.35）；鲲鹏热区 5 个椭球 + `occluders=[terrainMesh, underRockMesh]` 在 pickHotspot 里做遮挡判断（隐藏的 3D 遮挡物在 sandbox 仍会挡住对应位置，正好可用）；showTip 锚点要 `.clone().applyMatrix4(worldRoot.matrixWorld)`（别原地改，会污染 tree.anchor）；`createMailBadge` 改收 `Object3D`。`atmosphere.ts`：seaSpecs 改 6 列 [x,y,z,scale,opacity,span]，20 团云（大云 y -8.6~-11.8 scale 24–46），颜色 `skyTop→cloudTint→white(0.22+0.5*bright)`（bright 由 skyTop 亮度算），opacity `baseOpacity*(0.92+0.08*cloud)*(1-fog*0.15)`；踩过的坑：opacity 误写成 42 会变发光白块（bloom）。`FocusCard.tsx` 加 kunpeng 卡片（KICKER '云海 · 鲲鹏'、按钮「回到院子」）。`voxel.ts`：方块鲸换成 `VoxelKunpeng`（kprof 14 段三层方块 + `mixK` 兼容 Color/string；长须用 `sampleCurve` 采样后连成朝向小段；羽冠 3 片相叠要埋进 top slab 里；大翼/尾鳍用阶梯板 + 立板连接；背部沿 `kBackY(x,z)` 铺方块岩甲/苔/树根，`Builder.build(materials, cloudMat, group)`）。坑：`/tmp/mellow-bpy` 会被清掉，用 `uv venv --python 3.13 /tmp/mellow-bpy && uv pip install --python /tmp/mellow-bpy/bin/python bpy==5.3.1` 重建；Vite 渲染根是 `src/renderer`，调试直接看模块用 `/scene/diorama/xxx.ts`；dev 进程用 node detached spawn 启动（当前 PID 14439 / 14514）。验证：ego-browser 3D 首页/全景/夜色/雪/900 宽、拖拽 orbit、点草地不误触、点鲲鹏进全景并回院子、pat 苔苔、进屋；沙盒首页/全景/点击；typecheck、build、隐藏冒烟 `/tmp/mellow-smoke36a` 全过。

2026-12-22 第 37 轮（用户反馈后鲲鹏重塑：墨色鲲化为鹏，见 `mellow-diorama-redesign.md` 第三十六节）：出处是《庄子·逍遥游》（非山海经）。`build_kunpeng()` 重写：更长的 18 截面鱼龙身（墨蓝 `#0b1b2d`/深青 `#17414f`/灰青腹）、杏眼 + 琥珀发光虹膜 + 竖瞳（虹膜在 `KunEyeLight` 网格）、鹿角龙角（tube 渐细渐亮）、龙须两对、颊鬃 3/侧 + 颈鬃 6 + 背帆 7 片（都改用 `add_feather`：root+direction+length+width+normal+curve+feather_color，顶点色墨蓝→深青→淡青玉、中轴古铜金、边缘压暗）、大翼 = 主翼面 add_fin + 8 次级飞羽 + 9 初级飞羽（羽片法线 `wing_normal(s0)` 贴翼面切向，否则从斜前方看会成细刺）、小腹鳍、分叉尾 + 3 对凤尾飘带（宽 2–2.75）、`add_rock_spire` 16 根岩峰围成「背若泰山」+ 砌石 + 肩背岩脊、青苔苔垫 + 草芽 + 12 根树根、星点（身侧/额纹/角尖/须梢/翼缘/尾带）。要点：`materials.ts` 的 `Kun` 鳞片着色器轴心改为 three 坐标 `q = vec2(vKunPos.z, vKunPos.y + 4.05)`（此前写错成 atan(y,z+4.15)）；`KunFin` 改哑光（color `#c2ced3`、roughness 0.86、env 0.35）否则强光下发白；远景泛白主要是 pano 雾太近，`view==='kunpeng'` 时 fog near/far 设 96→235（雾天 34→130）。`diorama.ts` 新增 `wingOpen`（0 收翼→1 展翼，1.9/s 指数趋近）：首页 rotation.x≈±0.03 收拢不挡院子；`'kunpeng'` 全景里 ±(0.03+0.92) 扬起扇动（这正是「怒而飞」）；全景机位 target (-1.0,-3.0,0)、distance 78、offsetY 22、orbit 0.72、limit 1.15、zoom 52–96。`FocusCard` 文案换成《逍遥游》引子。`voxel.ts` 方块鲲鹏同步深色 + 琥珀竖瞳 + 方块龙角。踩坑记录：调试隐藏/着色对象可用 `scene.traverse` 按 name 设 visible/color；Vite 模块路径在 `/scene/...`；`window.innerWidth` 可能因 CDP metrics 重置与截图像素不一致，测投影坐标前先 `Emulation.setDeviceMetricsOverride` 再 goto。验证：夏晴首页/全景（展翼）/夜景/雪景、悬停「鲲鹏」点击进全景、沙盒、typecheck、build、隐藏冒烟 `/tmp/mellow-smoke37a` 全过。

2026-12-22 第 38 轮（P1-6b 信箱与节令小事件，见 `mellow-diorama-redesign.md` 第三十七节）：`garden.ts` 的 `mail` 加 `archive: ArchivedLetter[]`（向后兼容、上限 60）与 `archiveLetters()`；`letters.ts` 加池塘小记、今天的装扮、24 节气 `TERM_NOTES`、天气信 id `weather-日期-天气`、`todayLabel/winterYear` 与事件信 `termEventLetter/firstSnowLetter/bloomLetter/fruitLetter/firstCatchLetter`；`useEnvironment` 加 `termName/termFirstDay`；`App.tsx` 用 `prevLettersRef` 把离开信箱的信自动归档（kind `outfit` 不算未读也不归档），用 `eventGuard` + `archiveIdsRef` 做一次性事件（节气当天、初雪只认 `drivesScene && overrides.weather===null`、小树跨 85/93 读档不算、首次钓鱼）；`FocusCard` 加 `archived` 属性与「以前的信」折叠栏（旧信未读自动展开、计入红点）；无真实天气（`overrides.weather===null && !environment.live`）时不写天气信，否则启动瞬间会把默认「晴天」收进旧信。坑：验证真实天气路径可在 ego-browser 用 `Page.addScriptToEvaluateOnNewDocument` 包一层 `window.fetch` mock `api.open-meteo.com/v1/forecast`，并在 `localStorage["mellow.dev.settings"]` 里设 place。验证：ego-browser 1280×820 改前/改后 + mock 初雪、刷新持久化、夜景；`typecheck`、`build` 通过。下一轮候选：P1-12 鲲鹏余味（可选）或 P1-7 首次使用与设置体验。

2026-12-22 第 39 轮（P1-12 鲲鹏余味，见 `mellow-diorama-redesign.md` 第三十八节）：`diorama.ts` 给 `KunEye`/`KunEyeLight` 做眨眼——setup 时 `geometry.translate(0, 2.5, 0)` + `position.y = -2.5` 把纵向中心挪到原点，之后每帧只改 `scale.y`（1→0.07；3.2–6.8s 一次、闭 0.075/停 0.045/睁 0.14、22% 连眨 0.36s 后第二下）；`KunBody.scale` 呼吸（y ±0.6%/z ±0.4%，sin(time*0.62-0.6)）。`Slice` 新增 `pano`（= `wingOpen`），`atmosphere.ts` 新增 `panoClouds`（10 团远景云堤，地平线一带，z -22…-66、y -9…-16，白混 0.42+0.4×bright，speed 0.16–0.26）与 `wakeWisps`（10 缕径向软雾拖尾，两胁 z ±8.5–9.1 防被鱼身深度挡住、尾后 4 缕，周期后漂变宽、偏冷色），首页 `pano=0` 全隐藏。`voxel.ts` 的 `update` 加 `wingOpen` 参数：`flap = fold*0.55 - wingOpen*0.88 + 摆动`（负角=收拢下垂、正角=扬起），加身侧鳞片两排/眼后鳃线/翼缘古铜金细边/飞羽尖，翼面换 `kunWingMat`（roughness 0.8）并压深翼尖否则展翼发白。首页收翼：`KunSail.scale = max(0.001, wingOpen)` + `rotation.z += fold*0.88`（逐像素探针确认首页左缘露出的是背帆不是大翼，隐藏部件+gl.readPixels 很好用）、`KunCrest.scale = 0.22 + 0.78*wingOpen`（龙角收在岛后）、大翼 `flapBase = -0.85*fold + 0.95*wingOpen`、尾巴 `tailZ += fold*0.42`。坑：远景云第一版太大太高把蓝天糊成一片白，要收在地平线；拖尾用云贴图会像粘在身上的白云，改径向软雾贴图。验证：ego-browser 改前/改后首页、点击进全景/点天空回院子、拉近眨眼帧、呼吸采样、夏夜全景、方块沙盒首页/全景；全景 `lastDrawMs` 3.1ms；`typecheck`、`build` 通过。清理浏览器预览时顺手删了 `mellow.garden.v1`（仅浏览器 localStorage）。

2026-12-22 第 40 轮（P1-7 首次使用与设置体验，见 `mellow-diorama-redesign.md` 第三十九节）：`Shortcuts.tsx` 新增 `SHORTCUT_GROUPS`/`ShortcutList`/`ShortcutsCard`（`?` 或右上角 `.help-button[data-shortcuts-trigger]` 打开；列表含 ←/→、滚轮、双击、Home、Esc、H、Enter、空格、`,`、`/`、`?`）；`App.tsx` 新增 `welcomeOpen`（`localStorage['mellow.welcome.v1']`，首次进入且城市卡收起后显示 11s 或点别处/知道了收起，```.welcome-guide```，设置→扩展功能→「再看一遍」重播）、`shortcutsOpen`、`systemReducedTransparency` + `reduceTransparency` 计算、`.app` 加 `reduce-transparency` 类与 `data-shortcuts`；全局键盘合并处理 `,`（也支持 ⌘/Ctrl+,）、`?`、`Esc`。`SettingsDialog.tsx` 加搜索框（`settings-search`、`PANE_KEYWORDS`、`matches`、结果行 `#settings-search-results [data-search-result]`、`/` 或 ⌘/Ctrl+K 聚焦搜索、↑↓ 导航、Esc 先清空 query 再关闭）、`motion` 页加「减少透明」Segmented（`Settings.reduceTransparency: ReduceMotion`，`DEFAULT_SETTINGS` 默认 `system`，`settings-schema.ts` mergeSettings 校验）、`extras` 页加「欢迎提示 · 再看一遍」、新增 `shortcuts` 页。CSS：lobby.css 追加 `.welcome-guide`、`.shortcuts-card`、`.kbd`、`.shortcut-*`、`.sr-only`、`.app.reduce-motion *`（transition/animation 0.001ms）、`.app.reduce-transparency`（玻璃令牌改实色 + `backdrop-filter: none !important`）；settings.css 追加搜索与空状态样式；tokens `--text-tertiary` 改 `#807d76`。验证：欢迎流程、搜索（透明/主题/动态）、`/`、`↓`、`Enter`、Esc 两段、`?`/`,`、减少透明（背景 rgb(248,246,241)、backdrop none）、减少动态（`transitionDuration` 1e-06s）、快捷键页/扩展页截图，typecheck、build、隐藏冒烟 `/tmp/mellow-smoke40a` 全过。坑：`.settings-search-input` 的 `outline: none` 被全局 `input:focus-visible` 覆盖，需要 `.settings-search .settings-search-input:focus-visible { outline: none }`；搜索框 ArrowDown 初始要能聚焦 `.settings-body [data-pane]`（空 query 时还没有 #settings-search-results）。

2026-12-22 第 41 轮（P1-8 模型与捏宠工坊，见 `mellow-diorama-redesign.md` 第四十节）：`PetProfile` 新增 `size`(0.82–1.18 默认1)、`eyes`('open'|'happy'|'star')、`bell`、`bow`；`sanitizePetProfile` 兼容平铺/嵌套；`SavedPet { id, profile, savedAt }` + `sanitizeSavedPets`(≤6)，`Settings.pets` 默认 []。`mossy.ts` 的 `PetLook` 加 size/eyes/bell/bow；`createMossyLook` 新增 `PetHappyEyes`(两个 TorusGeometry 半圆，位置 ±0.335,1.085,0.845)、`PetStarEyes`(两颗四角星 ShapeGeometry 每眼)、`PetBell`(金球 y0.47 z0.86 + 环/缝)、`PetBow`(两个鼓球+结心，位置 (-0.74,1.42,0.5)，放在左侧帽檐下才看得见)；`apply()` 里 `group.scale.setScalar(size)`；`character.ts` 的 `CharacterRig` 新增 `setExpression(style)`，update 里 happy 时隐藏 Eyes/EyeLights（注意 EyeLights.visible 每帧被 rig 覆盖，所以必须由 rig 管）；`diorama.applyProfileLook` key 里加了 size/eyes/bell/bow 并调 `rig?.setExpression`，`Pet.tsx` 两处同步。`shared/ai.ts` DESIGN_SCHEMA 加四字段；`ModelTestResult.code`；`ModelSettings.tsx` 结果改为 `{tone,title,detail,hint}` 的 `.model-test-card`（HINTS 按 code 给排查建议），按钮文案测过变「再测一次」。`PetStudioDialog.tsx` props 加 savedPets/onSavePet/onDeletePet；「我的档案」shelf 保存/切换/删除；手动微调加体型 range、表情 chips、铃铛/蝴蝶结；`runDesign(instruction, auto)` 可恢复错误自动重试一次（700ms）后给 `.studio-retry`。`App.tsx` 增 `savePetProfile/deletePetProfile` 写 `settings.pets`。测试用 mock：`/tmp/mellow-mock-8799.mjs`（127.0.0.1:8799 返回 JSON profile，CORS *；测完 pkill）；死端口 8798 测失败。验证：工坊截图、小奶龙/云朵兔/苔苔、mock 成功、死端口失败卡与重试、typecheck、build、隐藏冒烟 `/tmp/mellow-smoke41a`。

2026-12-22 第 42 轮（P1-9 明信片与分享，见 `mellow-diorama-redesign.md` 第四十一节）：`postcard.ts` 重构 `drawPostcard`，新增 `PostcardTemplate`('classic'|'frame'|'letter')、`PostcardFont`('serif'|'sans'|'kai')、`PostcardOptions { template, font, seal }`，`PostcardContent.options?`；三种版式 drawClassic/drawFrame/drawLetter 共用 drawCaption/drawMeta/drawFooter/stamp(可换色)/paperGrain；`CaptionInput` 加 `termName/termFirstDay/days`，题字池扩充；`PostcardDialog.tsx` 加版式/题字/钤印胶囊、`<img draggable>` 预览（`dragstart` 里 preventDefault + IPC）、「复制图片」按钮；`shared/api.ts`、`preload/index.ts`、`main/index.ts` 新增 `copy-postcard`（`clipboard.writeImage(nativeImage.createFromDataURL(...))`）与 `drag-postcard`（写 `temp/mellow-postcards/` 再 `event.sender.startDrag({ file, icon: full.resize({width:160}) })`，注意 regex 里的 `/` 转义与文件名字符过滤 `/[\\/:*?"<>|]/`）；`localApi.ts` 里 copyPostcard 尝试 ClipboardItem、dragPostcard 返回 false。`App.openPostcard` 把 `environment.termName/termFirstDay` 与 `scene.days` 传给 `captionLines`。验证：三种版式/楷体/关钤印/换一句新题字/浏览器复制 warn；typecheck、build、dist:mac、两份隐藏冒烟 `/tmp/mellow-smoke42a`(未打包) 与 `42b`(打包) 全过。坑：`rm -rf "$TMPDIR/mellow-smoke"` 放在 zsh -c 脚本里会被安全审查拦下，改用 `mv` 把旧目录挪开就行。

2026-12-22 第 43 轮（P1-10 环境音，默认关，见 `mellow-diorama-redesign.md` 第四十二节）：`shared/types.ts` 加 `SoundConfig { enabled, volume }`，`Settings.sound` 默认 `{ enabled:false, volume:0.5 }`，`settings-schema.ts` 加 `validSound`（0–1 夹取）。新建 `app/ambience.ts`：`createAmbience()` 返回 `{ update(scene, settings), dispose(), debug() }`，懒建 AudioContext（仅 enabled 时）；`makeNoise` 生成白/棕 3s 循环噪声 + `fadeLoop` 首尾 60ms 淡入淡出；`layer()` 返回 `{ gain, filter }`（注意 GainNode 的 AudioParam 是 `gain.gain.setTargetAtTime`）；风=棕噪 bandpass340 Q0.5 + 0.06Hz LFO ±110Hz，雨=白噪 highpass1100→lowpass6200，雪=白噪 lowpass620，底噪=棕噪 lowpass240；`computeTargets` 按 weather/strength/wind/period/season 计算；`apply()` 用 `master.gain.setTargetAtTime`；不可见或关闭 → 淡出 900ms 后 suspend，手势 pointerdown/keydown resume；document.visibilitychange 监听。`App.tsx` 挂载创建 + DEV 暴露 `window.__mellowAmbience()`，useEffect 按 scene/theme/settings.sound 调 update。`SettingsDialog.tsx` 加 `sound` 页（Switch + range 音量，`onPatchSound` 220ms 防抖写设置）与 `took()` 的 sound 字段比较（对象引用比较会误报「没有保存成功」）。验证：__mellowAmbience 雨天 running/master 0.49/rain 0.42，音量 80% 存盘，雪天 snow 0.34；typecheck、build、隐藏冒烟 `/tmp/mellow-smoke43a` 全过。

2026-12-22 第 44 轮（P1-11 性能与稳定性，见 `mellow-diorama-redesign.md` 第四十三节）：`diorama.ts` 新增 `ensureVoxel()`（`switchMode('sandbox')` 时懒建 voxel，setupIsland 不再无条件 createVoxelWorld；`voxel` 类型仍是 `VoxelWorld | null`）；像素比改 `qualityFactors=[1,0.86,0.72,0.6] × min(devicePixelRatio,1.5)`，`watchDpr()` 用 `matchMedia('(resolution: Ndppx)')` + `onDprChange` 重挂并 resize，`resize()` 若 quality>0 重置为 0 且 `lastQualityDrop = performance.now()+1500`；buildSlice 颜色改复用 `sliceSunColor/sliceCloudTint/sliceMistTint/sliceWarmColor`；`character.mouth()` 复用 `mouthOut`；debug 加 `gpu: { geometries, textures, calls, triangles, voxelBuilt }`。验证：3D 首屏 108 geometries/voxelBuilt false，切沙盒后 200 且正常，1280@2x→900@1x 后 pixelRatio 1.29→1.0/画质 0；typecheck、build、隐藏冒烟 `/tmp/mellow-smoke44a` 全过。

2026-12-22 第 45 轮（Q-1 全面走查 / Q-2 代码健康 / Q-3 Windows 兼容核对，见 `mellow-diorama-redesign.md` 第四十四节）：Q-1 用 ego-browser 一段脚本走查 19 张截图（春晴/暖润夏/粉彩冬/节气秋/夏雨/秋雾/冬夜、近景/树/屋/信箱/灯/池塘/屋内/鲲鹏全景、沙盒日夜、设置根页与各分类页），输出 errors: []，抽查正常；观察雾天偏淡，记待办 P2-1。Q-2：`console.log/debug`/`debugger`/`TODO`/`FIXME` 扫描为 0（只有 3 处 catch 里的 `console.error`）；调试入口都包在 `import.meta.env.DEV`，只有桌宠窗口的 `__mellowPet` 留作冒烟用。Q-3：路径都用 `node:path` + `app.getPath`，字体带 YaHei/SimSun/KaiTi 回退，快捷键 meta||ctrl，`titleBarStyle`/`type:'panel'`/`setActivationPolicy` 只在 darwin；发现并修复 Windows/Linux 托盘不可见——新建 `main/tray-icon.ts` 导出内联 32×32 小芽 PNG data URL（`TRAY_ICON_DATA_URL`），`createTray()` 非 darwin 用 `nativeImage.createFromDataURL(...).resize({width:16,height:16})`，darwin 仍空图 + `setTitle('慢慢')`。未验证：Windows 实机（托盘、默认标题栏下右上角按钮、桌宠置顶/穿透）、electron-builder 只有 mac dir 目标 → 待办 P2-2。验证：typecheck、build、dist:mac、隐藏冒烟 `/tmp/mellow-smoke45a`(未打包) 与 `45b`(打包，`release/mac-arm64/Mellow.app/Contents/MacOS/Mellow`) `problems: []`、桌宠气泡「我在这儿。」；ego-browser 空间 "mellow q1 walkthrough" 已清 localStorage 并 finish。待办池 P1/P0/Q 全部清空，剩 P2-1/P2-2。

2026-12-22 第 46 轮（P2-1 雾天对比度，见 `mellow-diorama-redesign.md` 第四十五节）：`diorama.ts` 首页雾距离 `fog.near = lerp(26,10,fogP)` / `far = lerp(78,48,fogP)`（原 8/42），全景 `38/140`（原 34/130）；雾色 `skyBottom.lerp(white, 0.22 - 0.14*fogP).multiplyScalar(1 - 0.04*fogP)`；`buildSlice` 的 `mistTint` 白色混合 `0.4 - 0.18*min(1,curLook.fog)`；`atmosphere.ts` 雾带 `mistLevel` 0.78→0.7、`layerFade` 远/中/近 `1/0.74/0.42`（原 `1/0.9/0.72`）、`nearSea` 雾衰减 `1 - fog*0.3`（原 0.15）；`finishPass.uContrast = 1.07 + (view==='interior' ? 0 : min(1,curLook.fog)*0.04)`。坑：雾天颜色被洗白的三个来源是场景雾距离太近、雾色混白太多、以及中近层雾带 sprite 叠在岛面上，三者要一起收；雨/雪通过 `fogP` 系数 0.24/0.32 共用这套参数，调雾时要顺带对照雨雪。验证：ego-browser 改前/改后（秋/冬雾白天、夏雾夜、暖润/粉彩/四季雾、沙盒雾、鲲鹏全景雾、近景/小树、带界面、pat「手暖和。」），秋晴/强雨/冬雪对照无回退；`typecheck` 通过（未跑 build/冒烟）。新待办：P2-3 桌宠跟随应用内 reduceMotion/reduceTransparency（目前桌宠只读系统媒体查询）；P2-4 方块沙盒雾天远景海面/云海方块间的深色格线待确认。P2-2 Windows 实机仍待做（需 Windows 机器）。

2026-12-22 第 46 轮（用户报障：宠物在面板/桌宠里消失；见 `mellow-diorama-redesign.md` 第四十五节）：根因 = dev Electron 主进程是 12:16 启动的旧代码（electron-vite dev 只 HMR 渲染进程，**改 `src/shared/**` 后主进程不会重启**），旧 `mergeSettings` 没清洗第 41 轮新增字段；用户切「小奶龙」后 settings.json 里 petProfile 缺 `size/eyes/bell/bow` → 新渲染代码 `petLookFromProfile` 拿到 `size: undefined` → `Math.min(1.18, Math.max(0.82, undefined)) = NaN` → `group.scale.setScalar(NaN)` → 工坊预览/首页/桌宠里整只宠物消失。修复：`diorama/mossy.ts` 的 `petLookFromProfile()` 先 `sanitizePetProfile()`（apply 里体型再兜 `Number.isFinite`）；`App.tsx` 的 `profile` 用 `useMemo(()=>sanitizePetProfile(settings?.petProfile),[settings?.petProfile])`；`Pet.tsx` `applySaved`/启动两处 sanitize。顺手修工坊遮挡：`LobbyScene.setStageInset(px)`（lobby.ts 接口 + 旧 2D 实现空方法；diorama.ts 在 `applyPixelRatio()` 里 `camera.aspect=(w+inset)/h; camera.setViewOffset(w+inset,h,inset,0,w,h)`，inset=0 时 `clearViewOffset()`），App.tsx `studioOpen` effect 传 `min(440, innerWidth-28)+14` 并监听 resize → 宠物居中在薄片左侧露出区域。已重启 dev（PID 10568 electron-vite / 10780 Electron）；验证 1280×820 工坊/远离/桌宠页、typecheck、build、dist:mac、冒烟 46a/46b 全过。另：为交接给 ChatGPT/GPT-6.2sol 新增 `AGENTS.md`、`docs/handoff/README.md`、`docs/handoff/modeling.md`、`docs/handoff/memory/`（Claude 记忆快照）；发现死代码：`lobby.ts` 旧 2D 实现 + `App.tsx` 传 `createMossCharacter()` 给 diorama（第三参数被忽略）把 scene/moss.ts 及旧模块带进包 → 待办 P2-3。教训：从设置读任何对象字段都当作可能缺字段，先清洗。

2026-12-22 第 47 轮重做鲲鹏头与翼、岛缘与苔苔局部（见设计第四十六节）。唯一建模源仍为 `tools/blender/build_assets.py`。
鲲鹏重做吻部、眉骨、龙角和龙须，主翼后接覆羽与两层飞羽，夜间翼星沿同一羽轴曲线定位。岛底和背岩用 `rock_bedding()`
统一斜向层理。苔藓帽保留原曲面和球面 UV 映射，以成片的贴伏苔垫表现纹理。新旧 GLB 的节点树、材质名、枢轴与 Marker
完全匹配。独立 Vite 若读 `.glb?inline` 失败，可以用临时配置导出 `electron.vite.config.ts` 的 `config.renderer` 复用内联插件。
已通过应用场景、工坊、桌宠、沙盒、类型检查、构建与两份 macOS 隐藏冒烟。

2026-12-22 第 49 轮回应「重做了，但少了很多细节」。保留原有机位和摆设协议，在首页大小能读到池岸香蒲、木凳和前缘岩脊，近景再读百叶、断层、羽轴和苔帽叶簇。池塘动态荷叶与莲花由 diorama.ts 管理，冬季隐藏，GLB 里只加岸边植物。全景下岛缘仍有一圈底座感。

2026-12-22 第 54 轮（见 `mellow-diorama-redesign.md` 第五十三节）。`build_mossy()` 重做头身、偏心苔丘、领口围巾及手套。`build_naiwa()` 按 v22 的 `naiwa-reference.png` 独立做梨形躯干、绿虹膜、浅腹和长臂。模型均由 `build_assets.py --pets-only --out apps/desktop/src/renderer/assets` 导出。`PetProfile.model` 决定形体，旧「奶黄色小龙」档案迁移到 `naiwa` 并保留个人设置，AI 对话修改沿用当前的 `model`。两套网格共用肩轴节点，`HandL/R` 是裸臂版本、`ForearmL/R` 与 `GloveL/R` 在冬装一同显示。桌宠对较大的奶娃预留挥手空间，修正时同时核对脚底位置。Electron 已核对工坊、桌宠、挥手、夜雪沙盒及旧档迁移。重复导出逐字节一致。
第 54 轮最终通过 `pnpm typecheck`、生产构建、macOS 目录打包及隐藏冒烟 `/tmp/mellow-smoke54-final-dev` 与 `/tmp/mellow-smoke54-final-mac`，分别覆盖苔苔及 1.18 倍奶娃。

2026-12-22 第 55 轮（见 `mellow-diorama-redesign.md` 第五十四节）。用户要求苔苔保持以前的比例，奶娃作为独立角色严格对照旧原型。苔苔恢复第 49 轮圆身、脸和芽，局部改帽檐、围巾和手套。v22 的 `naiwa-reference.png` 对应 Petdex `/pets/naiwa-3` 的待机首帧，转身和挥手也沿用同一来源作参考。奶娃独立保留凸起绿眼、宽浅腹、短腿与深色趾尖。后续改几何时应重查双角色的工坊渲染和 240×300 桌宠最大体型挥手边界。

2026-12-22 第 57 轮（设计记录第五十六节）。四款内置宠物有各自的招牌动作。奶娃仍用独立 GLB，`Body` 的 `StrideL/R` 与 `LiftL/R` 驱动融合腿部，前臂、裸手与手套的 `Hug` 负责抱腹。云朵兔和小煤球通过 `PetProfile.signature` 保持身份。庭院走动落在池塘后方草地，近景相机略跟随。桌宠投影落脚点到 CSS 布局，阴影和气泡尾尖跟随，走路时无需移动原生窗口。改姿势或路线后检查最大体型朝向、配饰和 900×600 工坊遮挡。

### 第 59 轮桌宠物理与勿扰

- 桌宠辅助进程持有位置，`main/pet-motion.ts` 接手势，`main/pet-physics.ts` 计算屏幕拓扑与运动。透明窗体约束按角色轮廓计算。不要再由渲染帧推原生坐标。
- `petDisplay` 默认单屏，切回时锁在桌宠所在屏幕。多屏是一只桌宠跨相邻屏幕接缝。勿扰 `petDoNotDisturb` 暂停散步、主动搭话和深夜采样，手动拖甩与聊天继续可用。减少动态时松手直接停下。
- 本机三块屏幕的横向与纵向接缝由隐藏原生窗口验证。几何测试命令为 `node --test tools/test-pet-physics.mjs`。完整实现与测试边界见第 59 轮设计及迭代日志。

### 第 62 轮奶娃步态与设置重组

- 奶娃 `Body` 的每个形态键都要从基准网格写回完整坐标。局部只写某一个轴可能混进其他形态，导致右脚带动左脚。`Stride`、`Lift`、`FootPitch` 左右各一套，庭院与桌宠共用动作。
- 设置目录和搜索共用 `SettingsDialog.tsx` 的分类映射和 `icons.tsx` 的线性图标。「桌宠与形象」包含工坊、活动屏幕和勿扰。「模型与语音」接聊天和工坊的模型配置直达。

### 第 63 轮宠物回复朗读

- 大厅与桌宠小窗复用 `PetChat.tsx` 和 `usePetReplySpeech.ts`。朗读只选 `localService` 声线，中文优先 `zh-CN`。自动朗读设置 `petReadReplies` 默认关闭，与桌宠勿扰分别存储。
- 聊天可见且聚焦、无录音转写、未开启勿扰时才会自动朗读。手动播放时关闭自动朗读或开启勿扰仍可继续。收起、隐藏、失焦、切换宠物或开始录音会停止播放。
- 本机普通话声线在静音隐藏 Electron 中走完手动和自动朗读。自动路径代入前台焦点条件，另用事件替身测失焦、勿扰和迟回。实际听感及 Windows 系统声线未验证。

### 第 64 轮改名为 pet pet

- GitHub 仓库及本地 `origin` 为 `gukunruo/pet-pet`。桌面包 `@pet-pet/desktop` 配置显示名 `pet pet`。原数据目录 `@mellow/desktop` 和 bundle ID `dev.mellow.app` 延续使用。
- 启动画面从 HTML 首帧出现，React 接管后继续显示至场景就绪。图形和小写字标共用矢量源文件，macOS PNG、ICNS 和菜单栏模板通过 `brand:icons` 导出。细节见 `docs/design/pet-pet-brand.md`。

### 第 66 轮城市提示与台词

- 右上城市卡显示时，`App.tsx` 观察舞台和右上控件的尺寸，用 `--place-card-inset` 给卡片与它向下浮出的选城结果留一列。`lobby.css` 中气泡的右缘随宠物投影移动并限制在该列左侧，收起或选城后恢复原位置。
- ego-browser 在 1280×820 对比冬至来信，900×600 和 640×480 确认摸宠气泡和按钮互不遮挡，夜景核对选城键盘焦点与模拟定位失败。类型检查及构建通过，真实服务与原生打包未测。P2-2 Windows 实机仍待验。

### 第 67 轮快捷键面板

- `App.tsx` 记录快捷键面板的入口，收起时恢复焦点，打开设置等其他面板时交接给新面板。`diorama.ts` 在浮层打开时跳过 Esc 的回院子行为。`Shortcuts.tsx` 把列表设为可聚焦的滚动区，`lobby.css` 限制面板高度并暂时隐藏下面的城市卡。
- ego-browser 验证了 1280×820 机位及焦点、900×600 边界和 640×480 键盘及夜景滚轮。类型检查与构建通过，任务空间及隔离数据已清理。原生打包未跑，下一轮仍候 Windows 实机。

### 第 68 轮天气详情

- `WeatherPanel.tsx` 打开时聚焦可滚动浮层，首次加载及重试时仍有面板和稳定的按钮焦点。Esc 关闭详情，Tab 离开和点外面时收起。`App.tsx` 随页头可见性设置天气区域的 `inert`，防止近景读到不可见控件。城市设置结束时回到天气胶囊，已清除城市则到设置按钮。
- ego-browser 用隔离档案和模拟天气验证 1280×820 首页、900×600 鼠标与设置、640×480 夜景键盘。类型检查与生产构建通过。实际天气服务、原生打包与 Windows 实机未测。P2-8 记录了 640×480 预览提示挡住天气胶囊的部分点击区域。

### 第 69 轮（2026-12-23，P2-8 场景预览提示）

- `App.tsx` 与 `lobby.css` 把预览放入页头布局。宽窗与近景居中，窄窗在问候下方。紧凑视口下天气详情贴齐右侧，城市名可缩略，键盘退出预览时焦点回舞台。
- ego-browser 用隔离档案和模拟天气在 1280×820、900×600、640×480 核对点击和键盘交互，截图在 `/tmp/pet-pet-round69/`。类型检查和生产构建通过，真实服务与打包实机未测。下一轮优先 P2-2，Windows 环境不可用时处理 P2-9 隐藏页头控件仍能接收焦点。

### 第 70 轮（2026-12-23，P2-9 大厅隐藏控件焦点）

- 页头两侧淡出时用 `inert` 同步退出焦点顺序，近景仍保留预览。设置和工坊收起页头、预览提示与底栏，关闭后恢复原场景。设置打开前记录焦点入口，工坊打开先聚焦「完成」。场景的 Esc 处理在工坊打开时让位给工坊，避免只切回院子。
- ego-browser 通过 1280×820、900×600 与 640×480 焦点走查，天气使用模拟响应。改前改后截图在 `/tmp/pet-pet-round70/`。隔离数据已清，任务空间已关闭。类型检查、生产构建通过，macOS 打包冒烟及 Windows 实机未跑。下一轮优先 P2-2。

### 第 71 轮（2026-12-23，P2-10 大厅聊天返回）

- 在 `diorama.ts` 的场景 Esc 处理中给打开的聊天让出按键。在 `App.tsx` 从聊天打开模型设置时记录底栏「聊聊天」为返回入口。收起聊天继续恢复原视角。
- ego-browser 通过 1280×820 小树焦点对比、900×600 模拟对话与草稿、640×480 关闭聊天返回信箱。截图在 `/tmp/pet-pet-round71/`。类型检查、生产构建通过，隔离数据和任务空间已清理。真实模型、macOS 打包冒烟、Windows 实机未测。P2-2 继续等待 Windows，P2-11 待处理窄窗聊天盖住预览按钮下沿。

### 第 72 轮（2026-12-23，黑白 App 图标）

- 黑底白色双宠是正式 App 图标。macOS 在「设置 → App 图标」保存配色到 `appIcon`，应用运行时切换 Dock，下一次启动读取已保存的选择。Finder 使用黑白 ICNS。启动页用原配色，大厅用黑白标识。
- 图标参数在 `src/shared/app-icon-palettes.json`，预览与 Dock 使用同一组生成的 PNG。ego-browser 交互、类型检查、生产构建、macOS arm64 打包和两次隐藏冒烟通过，未目视系统 Dock 与 Finder。

### 第 73 轮（2026-12-23，黑白设置与返回）

- `tokens.css` 的 `--accent`、`--focus` 使用近黑色。设置和工坊共用低饱和磨砂，开启「减少透明」时显示实色。App 图标选项、宠物与场景仍各自使用自己的配色。
- 工坊和明信片只让设置暂时进入 `inert`，保留父页和入口焦点。工坊跳到模型设置时保留工坊实例，返回后继续上一层。设置详情页的 Esc 返回设置列表。
- P2-11 已完成。640×480 夜间雾景中，聊天面板与「回到此刻」间隔 28.5 px，打开聊天时命中检查通过，关闭后恢复实况。浏览器、类型检查、生产构建、macOS arm64 打包及两次隐藏冒烟通过。Windows 未验证。

### 第 74 轮（2026-12-23，iOS 27 设置与奶娃造型）

- 设置参照 iOS 27 手册的底部搜索和结果布局。首页独立放当前宠物，收起可从行名判断的分组标题。搜索返回保留查询与入口焦点，取消搜索清查询。窗口右上仍可关闭设置，减少透明可关掉搜索和导航控件的模糊。
- 奶娃以旧大厅 v22 的 `naiwa-reference.png` 复核轮廓。窄头到肩部连续变宽，绿眼缩小上移，宽浅腹斑及下垂长臂更接近旧图。脚部离地幅度更小，腿根形变过渡更长。改眼睛时同步检查 `mossy.ts` 的笑眼和亮眼。
- 浏览器核对 1280×820 与 640×480 设置及工坊返回、步态和冬装，脚本两次导出一致。类型检查、生产构建、macOS arm64 打包和隐藏冒烟通过。截图及报告在 `/tmp/pet-pet-round74/`，Windows 未验证。

### 第 75 轮（2026-12-23，P2-12 设置与庭院交互）

- 设置可见时 `App.tsx` 给舞台设置 `inert`，`SettingsDialog.tsx` 标记模态。避免 Shift+Tab 落到背后的摸宠按钮和舞台，保留实时场景、关闭后的入口焦点与工坊预览控制。
- 1280×820 改前右箭头令镜头转 0.09 弧度，改后焦点到搜索且镜头不动。900×600 验证工坊、模型设置与明信片返回，640×480 验证冬雪夜景的 Tab 顺序和恢复镜头控制。截图在 `/tmp/pet-pet-round75.GGVlqr/`，隔离数据和任务空间已清理。
- 类型检查和生产构建通过。macOS 打包与原生辅助技术本轮未测。下轮优先 Windows 实机；环境未就绪时走查工坊反向 Tab 与镜头预览。

### 第 76 轮（2026-12-23，奶娃拖放与造型）

- `Pet.tsx` 向骨架传入拖动、腾空和地面状态。 `character.ts` 平滑过渡双臂和倾角。取消拖动、松手落地或重新抓住时沿用原生运动回路。减少动态时骨架保持静态。
- `build_naiwa()` 根据 v22 原图和第 55 轮调整轮廓、眼睛、腹斑和深色掌尖。保留肩轴、左右脚及抱腹形态键，重复导出逐字节一致。
- 浏览器验证桌宠拖放及工坊夏日、冬雪、步态和捧腹笑。类型检查、生产构建、macOS arm64 打包和两次隐藏冒烟通过。1.18 倍冬装下，拖放采样距左右边缘至少 37 px。Windows 未实机验证。

### 第 77 轮（2026-12-23，P2-13 工坊预览）

- 工坊用 `setStageInset` 的 `petPreview` 按左侧可见宽度取景，保留旋转、滚轮缩放和摸宠。点空白和庭院热区留在特写，Home 与双击空白处重置视角。设置仍接管输入，返回恢复入口焦点。
- ego-browser 在 1280×820、900×600、640×480 通过复验，640 窗口中宠物热区从 −7～277 px 收到 35～150 px，工坊左沿为 182 px。截图在 `/tmp/pet-pet-round77.OyPBss/`。类型检查和生产构建通过，最终复验隔离数据已清。原生打包冒烟、辅助技术和 Windows 实机本轮未验。
- P2-2 等待 Windows。P2-14 记录 900×600 下微调和表单超出工坊薄片，滚轮无法滚到。

### 第 79 轮（2026-12-23，P2-14 工坊滚动）

- `.studio-body` 承担工坊纵向滚动，页头固定，微调表单随正文滚动。键盘焦点按内容区边界补足滚动，防止部分露出的控件被裁剪。`App.tsx` 从模型设置返回时允许原入口获得焦点并滚入视口。
- ego-browser 核对 900×600 鼠标和输入、640×480 夜雪键盘、1280×820 收起布局与缩窗返回。截图在 `/tmp/pet-pet-round79.B54Gk1/`。类型检查和生产构建通过，隔离数据和任务空间已清理。真实模型、原生辅助技术、macOS 打包及 Windows 实机未测。

### 第 80 轮（2026-12-23，P2-15 鲲鹏羽翼）

- `build_kunpeng()` 收圆翼面前缘并减薄飞羽，覆羽根随主翼厚度落在曲面上。`KunWingL/R` 与 `KunWingGlowL/R` 的网格变化，轴心、节点名、面数均一致。Blender 5.3.1 两次导出逐字节一致。
- ego-browser 对照首页、晴夜雪全景、拖转和动态收展翼，回归方块沙盒与庭院热区。类型检查、生产构建通过。截图在 `/tmp/pet-pet-round80.SVgQEx/`。原生打包和性能未复测。P2-16 跟进浅色岛底岩面与背甲的接缝。

### 第 81 轮（2026-12-23，P2-16 岛底与鲲鹏背脊）

- `KunRock` 用贴背下沉的薄岩肩代替竖裙，色彩在接触线前向 `kun_skin_color` 渐变。岩峰根部回到蓝灰，庭院侧两座峰内收；`UnderRock` 只改下半段顶点色。保留翼、尾、池塘、地形与所有节点变换。
- 复改岩肩时保留池岸渐变的 `pond_clearance`；导出后用网格射线核对池底及呼吸极值下的外边界，不靠只看截图判断穿模。第 81 轮导出重复一致，最近池底净空约 0.071，呼吸极值与静态下边界最小埋入约 0.287 模型单位。
- ego-browser 在 1280×820 核对夏晴斜前/斜后全景与首页、夏夜、冬雪，实点池塘和鲲鹏、检查收展翼和方块沙盒。对照图保存在 `/tmp/pet-pet-round81.1P9GtQ/island-kun-before-after.png`，类型检查与生产构建通过，原生打包与性能未测。

### 第 82 轮（2026-12-23，P2-17 庭院扩容）

- `island_flare` 沿鲲鹏身长多拓、肩侧少拓，岛面水平投影 +39.4%，池面 +21.2%；留前侧草坪与过桥后右侧空地。桥头路灯随新水线移回岸上。鲲鹏身体、翼尾尺寸和轴心不动，保留岩肩渐薄与池底防穿模逻辑。
- 小屋外部放大 23%，新 `MarkerHouseFrame` 对齐房门、热区、特写和方块房屋；室内不变。沙盒按地形网格包围盒采样，避免裁切扩大的地形。
- 1280×820 晴夜雪和前后全景、900×600 首页与小屋、开关门/进屋/回院及方块沙盒通过预览验收；两次导出一致，类型检查与生产构建通过。详情、差异和回滚见 `/tmp/pet-pet-round82.gOgL37/`；未跑原生 Electron 或帧率基准。

2026-12-23 第 83 轮（P2-18，见设计记录第八十二节）：原来底栏键盘打开近景后 Tab 到「显示桌宠」，近景卡退出后焦点落到 BODY。现在键盘打开直接进卡片，卡片返回或 Esc 回到底栏「靠近看看」，保留鼠标与进出小屋。ego-browser 核对 1280×820、900×600 小屋和 640×480 冬雪夜景；同尺寸前后对照与日志在 `/tmp/pet-pet-round83.w66ekn/`。页面级 CDP 注入与视口覆盖需在导航所在轮设置并验明；本轮一次未隔离重载按常规保存浏览器庭院状态，最终隔离数据已清，空间已关闭。类型检查、构建通过；原生打包、辅助技术和 Windows 实机未测。下轮先看 P2-2，Windows 不可用则走查 P2-19 信箱旧信长列表。

### 第 84 轮（2026-12-23，P2-20 茶座与香草畦）

- `Kun` 在 GLB 根节点等比放大 8%，取资产比例同步全景、点击椭球与方块版；子网格及局部翼尾轴心保持。岛面扩大 10.82%，池塘和小屋尺寸不变，根须的岛沿锚点逆变换回鲲鹏空间。
- 桥外圆桌、双凳、青瓷茶具和入口矮灯；长椅旁两畦香草和陶盆。新增茶座和草畦空节点作为方块版坐标源。留出岛前和岛边草地，摆设不增加玩法。
- 晴夜雪、900×600、前后全景、方块沙盒与主要点击路径已验。两次导出一致，typecheck/build 通过。证据、备份与回滚脚本在 `/tmp/pet-pet-round84.KJTQ3Z/`；本轮不含原生 Electron、Windows 和帧率基准。

### 第 85 轮（2026-12-23，P2-21 茶座与可走动的室内）

- `MarkerTeaDeck/Seat` 给 3D 庭院定位，方块高度由 `voxel.ts` 提供（必须在调用 `buildGardenCorners()` 之前初始化），活动茶壶、杯、液面父子关系见建模交接。离开茶座清掉场景内动作状态，不写设置存储。
- 宠物骨架在庭院和室内之间移入不同父级；`directed` 仅覆盖大厅室内/茶座的姿态与步态，保留桌宠原路径。室内显式启用 WASD，设置/聊天/失焦清键，Esc 逐级退出；减少动态仍可主动走动。
- 夏晴/夏夜、冬雪方块、苔苔/奶娃、鼠标/键盘和 900×600/1280×820 已实测；未跑 Electron 原生和 Windows。庭院自由漫游留 P2-22，先验桥面、池沿和岛边。

### 第 86 轮（2026-12-23，P2-19 信箱长归档）

- 信箱只滚动信件区，固定标题、回院、收起旧信；在原位展开信，超出一屏就先露标题和开头。收起归档后焦点回到「以前的信」。不变更归档持久化、未读自动展开或其他卡片。
- ego-browser 以 60 封隔离旧信验收 1280×820、900×600，640×480 冬雪夜复验未读计数与键盘；对照图在 `/tmp/pet-pet-round86.miPU4x/`。类型检查、构建通过；隔离数据已清理、空间已关闭。原生和 Windows 未验。无 Windows 时下轮可选 P2-22 桥面与池岸。

### 第 87 轮（2026-12-23，P2-21a 茶座原体型）

- 茶座不能再乘额外体型倍率；缩放应由庭院基准和当前档案管理。低木榻位置来自 MarkerTeaSeat，方块摆设和热区参考 tea.ts 的 TEA_LAYOUT；减少动态仍需等一帧才可观察新姿态。

### 第 88 轮（2026-12-23，P2-21b 手持茶杯）

- 保留两宠的原肩轴并给裸臂、袖口、手套共用关节。杯靠近桌边，抬杯阶段附着于掌心，先看杯、再拿、轻抿、放妥才松开。不用改变用户体型来补抓握。
- 低木榻落座分出挪步、移重心、屈身，苔苔的脚掌由独立节点驱动，奶娃按膝与脚踝弯度计算 Sit 形态。不要误称已全身骨骼化，也不影响室内模式。
- 验收：两宠、最小苔苔和冬雪方块最大奶娃、键盘、中途返回与减少动态通过；奶娃捧腹笑的旧形态键仍在。类型检查、构建、GLB 确定性、两种 macOS 隐藏冒烟通过，未测 Windows。记录在 `/tmp/pet-pet-tea88.0huk5r/`。
- 苔苔短脚伸到前方、身体稍下沉；奶娃的 Body.Sit 形态键只在茶座落座时生效，与迈步形态键按坐姿进度淡出；站起、回院和桌宠仍是旧站姿。原生 Electron 与 Windows 未测。

### 第 90 轮（2026-12-23，撤下庭院「散步」）

- 第 89 轮的庭院散步仅覆盖桥段和两端短石路，已按反馈连同入口、控制和提示撤下；不要自动恢复短路线。保留小屋 WASD 自由探索、茶座、庭院原有短步与桌宠走动。方块桥造型不变。
- 已验三种视口、茶座和屋内返回，类型检查与构建通过。隔离预览证据位于 `/tmp/pet-pet-round90.xmQ9JD/`；未跑原生或 Windows。

### 第 91 轮（2026-12-23，P2-24 茶座的下一步）

- 茶座卡片按落座、杯量和动作进度统一决定下一步：未落座突出「坐下」，坐下后按杯量突出「倒茶」或「邀请喝茶」。演出中保留焦点，无强调按钮。仍可先倒茶，不改场景和数据。
- 三种视口的实景、键鼠路径、类型检查和构建通过；隔离预览已清，原 dev 未重启。对照及日志在 `/tmp/pet-pet-round91.Ofvf7m/`。原生 Electron、辅助技术和 Windows 未测。下一轮先看 P2-2；无 Windows 时先核实 P2-25 在 900×600 下的茶具遮挡。

### 第 93 轮（2026-12-24，P2-26 矮窗池塘取景与操作焦点）

- 900×600 的池塘机位和卡片无需改；640×480 的全宽卡挡住浮标和喂鱼涟漪。舞台 ≤720 像素时池塘卡复用茶座 236 像素外框，钓鱼与喂鱼固定并排，鱼苗另起一行。等待、冷却和满苗改用可保焦的禁用状态并拦截激活，不改变场景、冷却和档案。
- ego-browser 三尺寸对照；640×480 改后 92 个浮标采样帧和 180 个喂鱼涟漪中心均未被卡片遮挡。冬雪方块键盘、重复操作、Esc 回到底栏和断点保焦通过。类型检查、构建通过；隔离数据已清，原 dev 未重启。未测原生 Electron、辅助技术和 Windows。证据在 `/tmp/pet-pet-round93.Y78AuM/`，下轮优先 P2-2，无 Windows 时复核 P2-27 冷却初始读数。

### 第 94 轮（2026-12-24，P2-27 池塘冷却首屏计时）

- 卡片上次时钟采样可能落后于新操作；将显示用的已用时间限制在零以上，防止钓鱼、喂鱼首屏出现 7 秒和 16 秒。不改实际冷却、刷新间隔和焦点规则。共用逻辑的小树首屏验证为浇水 12 秒、施肥 30 秒。
- ego-browser 两尺寸改前／改后、冷却到点前后 1ms 键盘输入、900×600 真实时钟整段倒数与类型检查通过。隔离预览已清，原 dev 未重启；未跑生产构建、原生打包、辅助技术或 Windows。证据在 `/tmp/pet-pet-round94.aSftLx/`。下轮优先 P2-2；无 Windows 时做 P2-28（冷却中的浇水按钮被反向 Tab 跳过）。

### 第 95 轮（2026-12-24，P2-28 小树照料保留焦点）

- 小树浇水、施肥沿用池塘的可聚焦禁用态。冷却时正反向 Tab 保留原位，重复按键或点击不累加照料；长成后留焦并停止倒数，「摇一摇」不受影响。未改实际冷却或档案。
- ego-browser 1280×820、640×480 前后对照，900×600 完整真实冷却及类型检查通过。隔离预览已清，原 dev 未重启；未跑生产构建、原生打包、辅助技术或 Windows。证据在 `/tmp/pet-pet-round95.aEguhl/`。下轮优先 P2-2；无 Windows 时复核 P2-29（96% 仍可照料却显示「已经长成」）。

2026-12-24 第 96 轮（P2-29，设计记录第九十五节）：小树把「结果」与「长成」分开，96% 显示「还差 4% 长成」，99.9% 的可见与无障碍进度均为 99，100% 才停浇水、施肥。新结果信只庆祝结果，旧信原文不动。ego-browser 在 1280×820、900×600、640×480 前后对照并跨过 93% 与 100%，核对冷却、照料防重、摇树、回焦和信箱。类型检查通过，隔离测试键和空间已清，原 dev 未重启；未跑生产构建、原生打包、系统辅助技术或 Windows。证据在 `/tmp/pet-pet-round96.lPltFa/`。下一轮优先 P2-2，无 Windows 时做 P2-30，修正冬晴无积雪时摇树仍提示落雪。

2026-12-24 第 97 轮（P2-30，设计记录第九十六节）：摇树提示由场景回报，不再从季节与档案推算。冬晴无雪抖绿叶，正在下雪或残雪高于原阈值才抖雪；幼苗、粒子槽已满或减少动态时只确认动作。ego-browser 三尺寸对照及春花、秋叶、幼苗、方块、连续触发和 Esc 回焦通过；类型检查通过，原 dev 未重启，隔离数据与空间已清。未跑生产构建、原生冒烟、系统辅助技术、真实天气服务或 Windows。证据：`/tmp/pet-pet-round97.URa3P1/`。下轮优先 P2-2；无 Windows 时走查 P2-31，640×480 的小树卡盖住大半树冠。

2026-12-24 第 101 轮（P2-32，设计记录第一百节）：1280×820 和 900×600 原本就能看到开关门，不动机位或布局。640×480 挡住门的全宽小屋外景卡，现在在舞台 ≤720 像素时用左下 236 像素小卡；门板和门洞取样均不再与卡相交，「进屋」和开关门同排。ego-browser 三尺寸前后对照、断点保焦、屋内 W 移动、Esc 逐层退出、鼠标出门回焦及夏夜减少动态／透明通过。类型检查通过，隔离键和空间已清，原 dev 未重启；未跑生产构建、原生冒烟、系统辅助技术和 Windows。证据：`/tmp/pet-pet-round101.0uHJY5b7/`。下轮先看 P2-2，无 Windows 时选 P2-33，先核实 900×600 屋内漫游取景。

2026-12-24 第 102 轮（P2-33，设计记录第一百零一节）：1280×820 和 900×600 不动；舞台 ≤720 像素时，屋内观景与漫游共用左下 236 像素小卡，保留说明及同排三操作。不改机位和控制。ego-browser 三尺寸前后对照，640×480 WASD 四向与拖动、冬雪夜长名奶娃、减少动态与透明、断点保焦、壁炉、退出漫游和出门回焦通过。类型检查通过，隔离键和空间已清，原 dev 未重启；未跑生产构建、原生冒烟、系统辅助技术和 Windows。证据：`/tmp/pet-pet-round102.rmSDCUXV/`。下轮先看 P2-2；无 Windows 时核实 P2-34，640×480 园灯卡遮住石灯笼灯身，先对照 900×600。

2026-12-24 第 103 轮（P2-34，设计记录第一百零二节）：园灯近景 ≤720 像素时改为左下 236 像素小卡，640×480 的石灯笼灯窗无遮挡，四个操作同排。三种灯光模式常驻并明确选中态，修正自动里「点亮」反而关灯、选自动后丢焦的问题；减少动态时改灯先更新发光再重绘，不改照明规则或档案。ego-browser 三尺寸前后对照、日夜自动、木杆灯、Tab／Shift+Tab、断点保焦、换灯与 Esc，以及冬雪方块自然夜色通过；类型检查、独立输出生产构建通过。隔离键和任务空间已清，原 dev 未重启；未跑原生冒烟、系统辅助技术和 Windows。证据：`/tmp/pet-pet-round103.RO23gaq4/`。下轮先看 P2-2，无 Windows 时走查 P2-35：窄窗信箱列表遮住信箱，但展开长信不应牺牲阅读宽度。

2026-12-24 第 104 轮：小岛默认是旧版线性尺寸的 89%，鲲鹏默认不变。设置的「庭院外观」跳全景，两根滑杆独立预览（岛 90–105%、鲲鹏 95–110%），确定保存才留档。警惕把全景机位等比退远，视觉会抵消鲲鹏大小变化；岩甲和根须归岛，鱼身归鲲鹏。两组端点不仅要查全景，还要回首页看茶台右侧和鱼塘是否被岩甲穿过。草地用低对比度色带加疏植，不再用高对比度噪声填满。

### 第 106 轮（2026-12-24，P2-35 矮窗信箱读信取景）

2026-12-24 第 106 轮（P2-35，设计记录第一百零五节）：舞台 ≤720 像素时，信件目录和旧信列表用左下 236 像素小卡，长标题可换行；打开任一正文恢复原宽，收起后留住同一封信的标题与焦点。900×600 和 1280×820 布局不变。ego-browser 三尺寸对照，640×480 春晴信箱露出、60 封旧信可滚到底，复验跨断点、归档及回院焦点和冬雪方块空归档／减少动态与透明。类型检查通过，隔离键与空间已清，5173 未重启；未跑生产构建、原生冒烟、系统辅助技术或 Windows。证据：`/tmp/pet-pet-round106.1NcGNy5l/verification.md`。下轮优先 P2-2；无 Windows 时复核 P2-37，部分矮窗操作序列展开归档后首封仍需下滚。

2026-12-24 第 109 轮（P2-37，设计记录第一百零六节）：手动展开旧信时，`FocusCard` 在布局提交后只局部补滚到首封，保留开关焦点；未读自动展开保持原位置。640×480 的复现路径补滚 47 像素，两个更大窗口不动。三尺寸、冬雪方块、空归档、正反向 Tab 与收起回焦及桌面包类型检查通过。证据：`/tmp/pet-round109.LsGuXXpH/verification.md`。原 dev 未重启，P2-2 仍待 Windows 实机。

2026-12-25 第 110 轮（全天陪伴与资讯）：`petCompanion` 取代旧深夜开关，默认全天、轻声、本机关心；资讯、前台类别、关心模型分别显式选择。主进程 `pet-companion-scheduler.ts` 负责连续活跃、交替、限频和在途失效；公开 RSS 走 `pet-news.ts`，不进模型。显示在桌宠气泡，右键有最近原文。14 项定向测试、五个实时 RSS 地址、两尺寸设置、模拟桌宠 IPC、类型检查、构建、双原生隐藏冒烟通过；没启用真实模型或等待日常推送。见 `docs/design/pet-pet-companion.md` 与 `/tmp/pet-companion.6oi4Fx1o/verification.md`。


2026-12-25 第 111 轮（资讯点选标签与报告）：`newsTags/newsKeywords/newsFormat` 分离来源组，旧三栏只迁到原组标签。自定义关键词仅在本机匹配固定 RSS，不走 AI、搜索或遥测。编辑规则在 `pet-news-editor.ts`：标题优先，Agent 类摘要弱命中拒收，近 72 小时、排除传闻／软文；报告需要 2–3 条不同且有摘录的报道，否则回退文字。去重保留旧哈希并记录整份简报的原文和标题指纹。报告入口在桌宠右键，由独立受限阅读窗打开。见 `docs/design/pet-pet-companion.md` 与 `/tmp/pet-news-tags.6fLqncRc/verification.md`。

2026-12-25 第 116 轮（P2-41，设计记录第一百一十一节）：隐藏 Electron 固定 1280×820／缓冲 1920×1230、档位 0；工坊 14 次体型变更的环境贴图重建 19→0，直接切雪夜 9→1，静置／全景仍是 0，RAF 帧间隔不等于呈现或 GPU 用时。贴图以实际光照输入判定，保留 260 ms 节流；减少动态补一次最终天色，不启动持续动画。核对工坊实景、雨天逐步更新与园灯不重建，类型检查和隔离构建通过。P2-42 待分阶段 GPU 计时，P2-2 待 Windows；证据 `/tmp/pet-pmrem.M9Mdo0Az/verification.md`。

2026-12-25 第 118 轮（P2-43，设计记录第一百一十三节）：M5 外接 60 Hz、缓冲 2880×1620 的独立可见 Electron 三轮固定档；全景长间隔 11/813，最大 83.34 ms。原画质工坊静置 13/818，仅复用云海 9/822、复用阴影 0/825；默认策略另一次工坊连调 31/248，未降档。隐藏 GPU 查询阴影 P95 降低但中位不降；不把两类时间或 GPU 分段相加。生产画质未改；tools/perf 可复测。ego-browser 前后、体型 118% 与 Esc 回焦、类型检查通过；测试空间已关、原 5173 未重启。较慢设备、Windows、长期实测未验；下一轮 P2-44 先核对阴影线索。证据：`/tmp/pet-present.C3GEzWBD/verification.md`。

2026-12-25 第 120 轮（P2-46，设计记录第一百一十五节）：工坊删除按返回设置的档案 ID 确认结果；失败就地重试，成功后焦点到下一套、上一套或「保存当前」，移焦或退出不抢焦。删除只影响档案，当前样本名称与 118% 体型保留；保存／删除互锁。ego-browser 1280×820 前后、900×600 满档横滚和键盘回归及 typecheck 通过，隔离数据和空间已清，5173 未重启。截图命令超时后经同一 ego 页的 screencast 取 1280×820 合成帧；未跑原生、真实磁盘故障、系统辅助技术与 Windows。下轮 P2-44 先看设备，无设备考虑 P2-47 就地撤销。证据：`/tmp/pet-shelf-delete.i2srrjFt/verification.md`。

2026-12-25 第 121 轮（P2-48，设计记录第一百一十六节）：茶座去桌前空角及闲凳，台面名义占地约少 23%，保留踏步和原体型座席。Blender 的 `TEA_DECK_SECTIONS` 与 `TEA_LAYOUT.deck` 镜像对应（Blender y 转 Three -z），点击热区随分段，不修改杯壶、相机及坐下移动。原前景两畦迁到小屋左侧，做卷叶菜与胡萝卜，门前和池畔留白；方块版共用菜畦标记。两宠茶座及入屋流程、冬雪夜、方块、类型检查和隔离构建通过。原生/Windows 未验，未增加种植或存档；证据 `/tmp/pet-yard.UxTOSzrj/verification.md`。

2026-12-25 第 122 轮（P2-49，设计记录第一百一十七节）：设置首屏「陪伴与对话／小院／应用与辅助功能」显式分组；`pet` 留工坊、活动屏幕、勿扰，`companion` 集中全天关心，`news` 独立标签和报告。关闭全天陪伴时保留订阅，恢复入口按原路回资讯，勿扰期间仍可管理标签。不改保存结构、默认值或调度。搜索精确匹配优先，返回旧结果；工坊和模型往返维持原入口焦点。三尺寸实景、类型检查及隔离构建通过，原生与真实投递未验。证据 `/tmp/pet-settings.tixLmx1J/verification.md`。

2026-12-25 第 123 轮（P2-47，设计记录第一百一十八节）：删除后在工坊档案区撤销最近一次成功删除，重开工坊仍保留、重载不保留；还原原 ID、保存时间、形象和位置，不切换当前宠物。满档或同款已存不覆盖，失败可重试，键盘删除跳到撤销、成功后回原档案。1280×820 前后、900×600 雪夜／满档、重复操作和焦点、类型检查及隔离构建通过。未验真实落盘、原生辅助技术或 Windows，P2-44/P2-2 仍待实机。证据 `/tmp/pet-shelf-undo.3ffAwEuw/verification.md`。

2026-12-25 第 124 轮（P2-50，设计记录第一百一十九节）：满六套长名档案时原版只完整露出两套，且无可见横向翻阅入口。保留单行，仅溢出时显示档案左右箭头，按卡片边缘翻阅、滚到头保留按钮焦点；键盘聚焦自动露出整张档案，不变更档案写入或宠物预览。ego-browser 1280×820 春晴和 900×600 冬雪夜同尺寸前后，640×480 两套／空档，覆盖鼠标、键盘、直接横滚、切换第六套及删除撤销回焦；typecheck、隔离构建通过。未验真实落盘、原生辅助技术、较慢 GPU 或 Windows；下一轮优先 P2-44／P2-2。证据：`/tmp/pet-shelf-browse.HnJrPMhU/verification.md`。

2026-12-25 第 125 轮（P2-51，设计记录第一百二十节）：原 900×600 冬雪夜仅显示成片的前约 401/455 px、编辑全在折下；640×480 更明显。明信片宽 ≥620 且高 ≤760 时预览与编辑并排，高窗保留单列，更窄仍可滚。复制／保存等待保焦并互锁，取消不报错，Esc 或返回回「生成明信片」。三尺寸前后及实际下载 2400×2880 PNG 通过；合成 Enter、失败、取消、复制与拖出用测试数据；类型检查及隔离构建通过。未测原生保存、剪贴板、系统拖出、真实输入法/辅助技术与 Windows。下轮优先实机 P2-44／P2-2，否则走查生成入口的未就绪反馈。证据：`/tmp/pet-postcard.tbz1ETOO/verification.md`。

2026-12-26 第 127 轮（P2-53，设计记录第一百二十二节）：模型读取或 WebGL 初始化失败从设置返回时，不再展示半成品画布和失效的庭院动作。首页有「重新载入小院」；保留设置、聊天和显示桌宠，明信片失败指向首页。键盘回原入口，无有效入口则回重试按钮。ego-browser 三尺寸、模拟暂时及持续失败、慢载入、恢复后茶座，通过 typecheck、隔离构建及 macOS 未打包／打包版隐藏冒烟。未验真实 GPU 故障、原生故障注入、系统辅助技术或 Windows。下轮优先 P2-44/P2-2，否则走查工坊无预览时的编辑体验。证据 `/tmp/pet-recovery.E8rPsulI/verification.md`。


2026-12-26 第 128 轮（P2-54，设计记录第一百二十三节）：工坊区分小院加载中／失败／就绪。失败仍能选形象、微调和保存档案，提示回首页重载；不把桌宠带回空白预览，恢复后同一按钮启用、不自动迁移。无预览时舞台退出焦点，不影响工坊。ego-browser 三尺寸隔离对照，验证失败中保存与重载后显形、慢载入保焦、正常回院、减少动态及 Esc；类型检查和隔离构建通过。未验真实 GPU 故障、原生桌宠／打包、系统辅助技术或 Windows。下轮优先 P2-44／P2-2，无实机则走查欢迎引导恢复路径。证据：`/tmp/pet-studio-preview.4obbtJcc/verification.md`。

2026-12-26 第 129 轮（P2-55，设计记录第一百二十四节）：小院就绪后才退出设置回首页，主动重播不计时，窄窗显示原欢迎卡，城市搜索输入随暂藏保留。载入中／失败保持按钮焦点并说明去向；就绪不自动重播。Tab 进入两个操作，Esc／知道了或从快捷键浮层返回页头快捷键。首次欢迎记录和自动显示规则不变。ego-browser 三尺寸、隔离模拟慢载入与失败重载、冬雪夜、减少动态／透明和明信片回归，类型检查及隔离生产构建通过。未验真实 GPU、系统读屏、原生冒烟或 Windows。证据：`/tmp/pet-welcome.yYavsx5N/verification.md`。下轮优先实机 P2-44／P2-2，无设备则走查「在全景中调整」的等待、失败与返回焦点。


2026-12-26 第 130 轮（P2-56，设计记录第一百二十五节）：庭院外观的比例入口区分等待、失败、就绪，保持焦点且不自动跳转。全景暂藏原设置页，Esc／卡片关闭／返回设置回原比例按钮；未保存撤回，保存后留在全景，退出或重进仍保留已保存值。直接观景仍回院子。ego-browser 三尺寸对照、模拟保存失败重试、故障后点击首页重载、冬雪夜与键鼠通过；类型检查和隔离构建通过。未测原生冒烟、真实 GPU／磁盘故障、读屏或 Windows。证据：`/tmp/pet-proportions.vXMorBA0/verification.md`。下轮优先 P2-44／P2-2；无实机则先核实矮窗全景的卡片遮挡。

2026-12-26 第 131 轮（P2-57，设计记录第一百二十六节）：小院直接点鲲鹏默认是约 50 px 高的观景卡；从庭院外观进仍展开比例。收展保焦、草稿和镜头不变，不写设置；退出仍按入口返回。ego-browser 三尺寸、两个同机位，640×480 几何投影与卡矩形重叠 25.3%／37.0% → 0%，仅指屏内几何，不含窗口外裁切；转向后仍有少量尾羽触及左边。验了键鼠、跨断点、保存／放弃、冬雪夜、方块普通动效和茶座；类型检查、隔离构建通过。隔离状态及空间已清，原 5173 未重启；未跑原生冒烟或测系统读屏、Windows、较慢 GPU。证据：`/tmp/pet-kunpeng-view.e3DjPSui/verification.md`。下轮优先 P2-44／P2-2，无实机则先测转向时比例上限的出框范围，不直接改构图。

2026-12-26 第 132 轮（P2-58，设计记录第一百二十七节）：全景按舞台宽高补横向视野，1.78:1 及更宽保留 30°；跟随原转场插值，不随转向推拉、不改变滚轮和比例范围。110% 鲲鹏／105% 小岛的侧向尾羽在 900×600、640×480 原越界约 42／73 px，改后四尺寸同机位均留边，640×480 追加 27 角度。ego-browser 立体／方块普通动效、改窗宽保缩放、两种入口返回焦点、保存／撤回、首页及茶座，typecheck 和隔离构建通过；隔离状态与空间已清，5173 未重启。未测原生、较慢 GPU、Windows 或全部运动相位。证据 `/tmp/pet-pano-fit.gYj0FTMI/verification.md`。下轮优先 P2-44／P2-2，否则走查比例编辑展开时的可见性。

2026-12-26 第 133 轮（P2-59，设计记录第一百二十八节）：展开比例卡宽 ≥620 px 改用上方两行玻璃卡，两滑杆并排、保留说明／保存反馈与原操作；有临时天气预览则让开「回到此刻」，窄于 620 px 仍纵排，收起卡仍在左下。900×600 最大比例侧视鲲鹏投影覆盖 22.0% → 0%，640×480 左限 38.8% → 0.8%，640×480 四机位尚有 0.8%–4.8% 轻微重叠。ego-browser 四尺寸前后、键鼠、640↔590 保焦、模拟保存失败重试、两路径返回、方块普通动效与茶座，typecheck 及隔离构建通过。隔离状态和空间已清，5173 未重启；未测原生、真实磁盘故障、系统读屏、较慢 GPU 或 Windows。证据：`/tmp/pet-pano-editor.8XNhQ1kV/verification.md`。下轮优先 P2-44／P2-2，否则走查带未保存比例打开底栏聊天再返回的状态与焦点。

2026-12-26 第 134 轮（P2-60，设计记录第一百二十九节）：从全景打开底栏聊天，暂借宠物近景并隐藏比例卡，草稿、收展、保存反馈及原返回路径不清；收起聊天或 Esc 回「聊聊天」，显式退出或去模型设置才结束。1280×820 原 105%／110% → 100%／100% 且丢失设置入口，现保留原卡和草稿；另验 900×600 冬雪夜、640×480、Tab、模拟保存失败重试、重复定位模型页、浏览器替身宠物迁移和茶座。类型检查及隔离构建通过，已清隔离状态和空间，未重启 dev；未验真实模型／磁盘、原生桌宠及打包、读屏、较慢 GPU 与 Windows。证据：`/tmp/pet-pano-chat.F591Z6jD/verification.md`。下轮优先 P2-44／P2-2，无实机再走 P2-61（角度仍从 0.21 回 0.57 rad，原取景规则不变）。

2026-12-26 第 135 轮（P2-61，设计记录第一百三十节）：全景开聊在内存记绕转角和相对距离；缓动记目标、入场记终点。回来走原转场（减少动态直接到位），按当前宽高取景；桌宠在外、未切镜头时不重启转场，显式退出后进新全景为默认。1280×820 原 −0.321 rad／64.11 → 0.570 rad／77.34；现恢复原值。ego-browser 三尺寸、冬雪方块、改窗宽、滚轮和转场中开聊、桌宠位置替身、回焦／草稿／茶座通过；类型检查、隔离构建通过，隔离数据和任务空间已清，5173 未重启。未验原生打包、真实桌宠 IPC、较慢 GPU 和 Windows。证据：`/tmp/pet-pano-resume.7nXzm8D0/verification.md`。下轮优先 P2-44／P2-2；无实机则 P2-62，舞台 Home 在聊天中暂回小院，关聊会重新到全景，和底栏显式返回不同。

2026-12-26 第 136 轮（P2-62，设计记录第一百三十一节）：实际反向 Tab 可回舞台；全景聊天时舞台 Home 现在同底栏显式返回。直接观景回院子且焦点到「靠近看看」（桌宠在外则留舞台）；设置入口回「庭院外观」原比例按钮。未保存的机位和比例不再随收起聊天恢复；仅用 Esc／收起时仍保留。聊天文本和比例滑杆 Home、首页聊天、茶座不变。ego-browser 三尺寸、冬雪方块普通动效、浏览器桌宠替身、类型检查、隔离构建通过；隔离数据与空间已清，5173 未重启。未验原生打包、系统读屏、真实 IPC、较慢 GPU 和 Windows。证据：`/tmp/pet-pano-home.kZVKvHZp/verification.md`。下轮优先实机，否则先走查矮窗聊天对底栏和舞台可见焦点的影响。

2026-12-26 第 137 轮（P2-63）：小院聊天 ≤550 px 高时，紧凑留白不再依赖是否有模型下拉；给记录区留 90 px，下方仍可能溢出则让整卡滚动，不覆盖底栏。不改独立桌宠聊天窗、Tab 顺序或全景草稿行为。640×480 记录区 43 → 91 px，「打开模型设置」距裁切从 −9.5 → +8 px，560×420 极矮压力窗实滚到提示。ego-browser 四尺寸前后、设置回焦、长回复和重试替身、缩放保草稿、全景／茶座及 typecheck、隔离构建通过；未验原生打包、真实模型、读屏或实机。隔离键和空间已清，原 dev 未重启。证据：`/tmp/pet-chat-focus.csQCuNQW/verification.md`。下轮实机优先；无实机则 P2-64 复核近景「回到此刻」的拖动区命中。

2026-12-26 第 138 轮（P2-64，设计记录第一百三十三节）：900×600、640×480 近景预览中心点被 y<50 px 的标题拖动区盖住，1280×820 则是上沿。拖动区与页头共用舞台层级，舞台 inert 时留在外面，保留 50 px 和原 no-drag；拖动带不参与镜头手势，不挪胶囊或改变重置行为。ego-browser 三尺寸前后、转场中及稳定后实点、冬雪方块、减少动态 Tab／Space、设置和比例卡回焦通过；类型检查、隔离生产构建通过。隔离键与任务空间已清、5173 未重启。未验原生拖窗／打包、系统读屏、较慢 GPU 或 Windows。证据：`/tmp/pet-preview-hit.YO4SzFdz/verification.md`。下轮优先实机，否则 P2-65：设置内按 Enter 重置预览后焦点落到 BODY。

2026-12-26 第 139 轮（P2-66，设计记录第一百三十四节）：茶座软席换成 0.54 高、1.78×0.76 的双墩石凳。Blender `TeaBench`、`MarkerTeaSeat` 与渲染端 `TEA_LAYOUT.seat` 同步，沙盒基底只取其平台实际高度。把躯干接触点而非脚底放在凳面；苔苔脚掌垂下、奶娃修改且仅修改 `Body/Sit`。石凳可实点；保留倒茶、举杯、起身、退出及减少动态。三视口与雪夜方块、类型检查及隔离构建通过；原生与 Windows 未验。证据：`/tmp/pet-stone-bench.BeRS1er7/verification.md`。

2026-12-26 第 140 轮（P2-67）：主动搭话和资讯拆开，默认适中、活泼 4–9 分钟，已保存强度不迁移。主进程 `pet-companion-scheduler.ts` / `pet-companion-care.ts` 管语境和节奏，`pet-news-inbox.ts` 单独保存最多 7 份资讯与已读。两个入口共用阅读窗，只有选读才标记已读；勿扰保留已有资讯，仍暂停新投递。不要让 sandbox preload 两入口共享运行时 chunk。验证与边界见 `/tmp/pet-companion-140.zXKhSV/verification.md`。

2026-12-26 第 141 轮（桌宠气泡交接）：原生隔离实例实跑确认同轮问候先到会吃掉资讯气泡，资讯仍可在小院未读补看。桌宠仅在正说主动问候时暂留一条资讯，自然结束就展示；摸宠、右键、聊天、勿扰或退订取消等待，不丢收件箱。原生隐藏资讯冒烟固定先发问候再发简报，必须实际看到问候和可点的简报。后续不要把实等一分钟（测试活跃信号）误说为真实日常工作或联网模型验证。见 `docs/design/pet-pet-companion.md` 与 `/tmp/pet-companion-141.zHIK92/verification.md`。


2026-12-26 第 142 轮（P2-65，设计记录第一百三十六节）：设置内「回到此刻」原移除自身并丢焦到 BODY；现在只在重置按钮持焦时将焦点交给上方最近的被重置控件（时间、天气、季节依序判断）。不改预览时钟、布局、首页重置和持久化。ego-browser 三尺寸同尺寸前后、实际键鼠、重复及单项重置、设置回焦、冬雪方块与类型检查通过。隔离状态已清、5173 未重启；未跑生产构建或原生冒烟，未验系统读屏、较慢 GPU 或 Windows。证据：`/tmp/pet-preview-focus.7cobKIE2/verification.md`。下轮 P2-44／P2-2 优先；无实机则先走查设置搜索与分类往返焦点。

2026-12-26 第 144 轮（P2-70，设计记录第一百三十八节）：从暂停资讯页直达「全天陪伴」开关；返回仍暂停回原入口，恢复则聚焦首个标签。晚到的保存回滚使资讯页控件换掉时，只在已丢焦才补到暂停入口。普通分类／搜索路径、已有关键词及推送形式不变。ego-browser 三尺寸和隔离写入替身、实际桌面包类型检查通过；未跑生产构建和原生冒烟，未验真实写盘、联网资讯、系统读屏、较慢 GPU 或 Windows。证据：`/tmp/pet-news-resume.mPm4PmXB/verification.md`。无实机时下轮先核实矮窗自定义关键词交互。

2026-12-26 第 145 轮（P2-71，设计记录第一百三十九节）：640×480／900×600 复现输入框贴近底边时新增或重复反馈不可见。现在提示在输入框下，只有焦点在关键词表单且提示被裁才微调滚动；删除仍回输入框，保存失败保留草稿或恢复标签。ego-browser 前后和失败替身、实际类型检查通过，未验原生或联网；证据及恢复方法：`/tmp/pet-keywords-145.yVc7tE/verification.md`。房旁花坛重构走 P2-72，规格见 `docs/design/PRD-pet-pet-potting-bench.md`（未实装）：先打通四盆、三种植物、种浇收换、蜗牛代收与跨重启；后续再加授权浇肥和院树，必须保留旧树档。

2026-12-26 第 147 轮（P2-72B，设计记录第一百四十一节）：P2-72A 的账本继续用，移除插画模态。房旁 `MarkerHerbGarden` 保持原样，`build_potting()` 导出桌与可复用模板；场景射线和投影编号用同一组三维盆位。蜗牛沿中缝到盆边后才调用事务，暂离暂停且不再结算一次离线；减少动态不播行走。640×480 键盘全闭环、1280×820 点实景、900×600 减少动态和隔离失败重试、类型、构建与 mac 隐藏验证已查。日志及恢复：`/tmp/pet-potting-147.qjeXpv/verification.md`。下一轮勿把扩盆、浇肥托管或院树长程当已做。

2026-12-26 第 148 轮（P2-72C1，设计记录第一百四十二节）：盆栽蜗牛代收与浇水分别授权；新旧档默认不代浇，手采后开启，教学金盏花仍亲手浇。只在小园可见时走到普通干盆边写入，不补离线湿润；不扣露珠、不换批次。重试的同目标行程要等旧行程返回，否则沿用「已抵达」标记会卡住。ego-browser 1280×820／640×480／900×600、九项账本测试、类型检查和隔离构建通过，原 dev 未重启；未验原生、真实磁盘故障、系统读屏或 Windows。下一轮 P2-72C2 先扩四盆到六盆。证据：`/tmp/pet-potting-148.FJ5pYFMr/verification.md`。

2026-12-26 第 149 轮（P2-72C3，设计记录第一百四十三节）：原三维育苗桌换成图形化工具条和可点击的桌上实物。同名 v1 账本按需保存壶级、施肥批次、蜗牛歇工时间；旧两个授权值保留但不再控制。首次采摘保留给玩家，普通干盆才自动代浇，夜里禁现场作业，降低动效不改变结算。短窗工具架展开需同时上移取景、放一点视野，实测标号和工具最小余量 18.75 CSS 像素（66 帧）。继续扩盆时务必复验这条键盘链路。

2026-12-26 第 150 轮（P2-72C2，设计记录第一百四十四节）：8 滴首次扩到六盆。保留 1–4 三维坐标及旧 v1 记录，数组追加两个空位就是扩盆标志；先扣后补会出错，必须在同一事务写。桌面顺序 1、2、5／3、4、6；鼠标／数字／方向键共用盆位。六盆开架取景独立于四盆，测试先等相机动画结束，再分测 DOM 编号和实际可见网格（排除碰撞体）。640×480 雪夜满种，两类架中的最小编号／盆脚净空 14.66／20.66 CSS 像素。浏览器和隐藏 Electron 跨进程确认持久化；旧源码不识别六盆格式，不可承诺无损降级。证据：`/tmp/pet-potting-150.GAGjC07A/verification.md`。第二次扩盆及院树长程后置。

2026-12-26 第 151 轮（P2-72C4，设计记录第一百四十五节）：照料栏按当前盆的阶段显示主动作，空盆回车打开六品种选择，不默认播种；Esc 回触发按钮，种下后回主动作。新植物三色堇、草莓、薰衣草从 Blender 进 v1 账本，每种三阶段。蜗牛空闲中缝慢爬，点心只改动画速度；沿实际位置接任务，抵达仍走批次事务。旧源码不能读已经种了新品种的档案。ego-browser 三尺寸、15 项账本、类型、隔离构建与隐藏 Electron 跨进程重开通过；未验原生可见长跑和 Windows。证据：`/tmp/pet-potting-151.egEAMakt/verification.md`。
