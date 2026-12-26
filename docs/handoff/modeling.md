# 慢慢 · 建模专项交接（给 GPT-6.2sol / ChatGPT）

> 你接手的是**建模与材质**这条线：用程序化 Blender 脚本改 `island.glb` / `mossy.glb` / `naiwa.glb` 的造型、细节与配色，
> 以及在 `materials.ts` / `mossy.ts` 里调整它们在 Three.js 里的材质表现。读完这一页先看 `docs/handoff/README.md`
> 的"命令与验证"和"本机环境与坑"两节，再动手。

## 1. 用户对建模的期待（读这段最重要）

- 项目整体：**微缩暖色治愈院子 + 云海神话感**。用户说"持续迭代不计成本，只追求效果和体验"。
- 用户上一轮对鲲鹏的反馈（原话）：「鲲鹏的建模好像不太好看，不太合适，不神秘，鲲鹏是山海经里面的吧，还是逍遥游，
  你看网上的或者经过记载的都是什么样的，不是单独做一条鱼，而且我理解鲲鹏的颜色可以深一些，能跟小岛衔接自然一些」。
  已据此重做成「墨色鲲化为鹏」（第 37 轮），**方向别回退**：
  - 出处是《庄子·逍遥游》：「北冥有鱼，其名为鲲……化而为鸟，其名为鹏……背若泰山，翼若垂天之云，抟扶摇羊角而上者
    九万里」→ 不是一条可爱蓝鲸，而是**鱼龙之身 + 鹏的巨翼、龙角、长须、凤尾，背上驮着一座山**。
  - 颜色要沉、要神秘：墨蓝背 `#0b1b2d` → 深青侧 `#17414f` → 灰青腹 `#4e6a76/#a2b4ae`，古铜金/幽玉/冰蓝星点。
  - 与岛衔接要自然：岛底直接"长"在鲲鹏背上——背上岩甲/岩峰/苔/草芽/树根复用岛底岩、草地、草、树皮材质；
    鱼身靠近岛根处顶点色渐变成岩色；不要出现"岛下面吊着一条鱼"的分裂感。
- 用户接下来的计划：用 **GPT-6.2sol / ChatGPT 继续优化建模**（可能先从鲲鹏/小岛入手，也可能重做其它资产）。
  可以大胆重构 `build_assets.py` 里的建模函数，但必须保持：**全程序化、可重复（固定随机种子）、不下载外部素材**，
  且应用侧能正确加载（命名协议见 §4）。

## 2. 资产与管线一览

| 资产 | 文件（导出到 `apps/desktop/src/renderer/assets/`） | 规模（2026-12-22） | 加载方 |
| --- | --- | --- | --- |
| 苔苔 | `mossy.glb` | 1.06 MB，25 节点，39,896 三角 | `diorama/mossy.ts`，大厅、工坊与桌宠共用 |
| 奶娃 | `naiwa.glb` | 2.47 MB，15 节点，包含弯臂与双脚的形态键 | 同上，由档案的 `model` 字段选择 |
| 小岛 + 鲲鹏 + 房子/院子 | `island.glb` | 9.15 MB，49 节点，321,790 三角 | `diorama.ts`（`islandUrl`） |

第 49 轮将细节集中在池岸、围栏根和岛沿，新增香蒲、石脚木凳、小屋侧窗与岛壁断层。鲲鹏翼腕补覆羽，飞羽有凸起羽轴和斜向羽枝纹。苔帽保留平缓的顶部，叶簇沿帽檐分布。
三盏路径矮灯沿用 `MarkerPathLamp1..3`。池塘的动态荷叶与莲花由渲染端管理，冬天隐藏，避免在 GLB 里重复建模。
机位验收见[设计记录第四十八节](../design/mellow-diorama-redesign.md#四十八第-49-轮恢复庭院与生物的细节)。

第 50 轮扩大池塘。调整 `pond_outline` / `pond_point` 时一并看 `terrain_height` 的池底和 `KunRock` 的净空。水面边缘伸到陆地下面，渲染端直接用水网格接点击，地形遮挡岸下的重叠区。夜景若出现突兀蓝块，可先单独隐藏 `KunRock` 确认是否穿过水面。详见[设计记录第四十九节](../design/mellow-diorama-redesign.md#四十九第-50-轮扩大池塘与修复岩甲穿模)。

**唯一建模源文件**：`tools/blender/build_assets.py`（纯 bpy + bmesh + mathutils，无外部文件）。
三份 GLB 都由脚本生成，修改后重新导出。

### 2.1 环境与导出命令

`/tmp/mellow-bpy` 是本机的隔离 venv（`/tmp` 可能被清）。重建：

```bash
uv venv --python 3.13 /tmp/mellow-bpy
uv pip install --python /tmp/mellow-bpy/bin/python bpy==5.3.1
```

运行（在仓库根目录）：

```bash
# 只导出（约几十秒）
/tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets
# 只导出两只宠物
/tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets --pets-only
# 只导出小岛、鲲鹏和盆栽小园，不重导两只宠物
/tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets --island-only
# 导出 + Cycles 预览图到 /tmp/kun-preview（约 1–2 分钟）
/tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets --preview /tmp/kun-preview
```

`--preview` 会渲染 `mossy.png`、`naiwa.png`、`island.png`、`island-front.png`、`kun-home.png`、`kun-panorama.png`、
`kun-side.png`、`kun-head.png`、`kun-wing.png`（相机位置写在 `main()` 里，可自己加/改视角）。
**注意**：预览世界把所有材质粗糙度强制 0.85、用固定蓝天与太阳——只适合看**轮廓/比例/顶点色**，光泽与最终观感以
应用内实际渲染为准（`diorama/materials.ts` 里 `Kun` 有自定义鳞片着色器，`KunFin` 是哑光等）。

导出用 `export_glb()`，包含顶点色 `COLOR_0` 和纹理坐标，省略相机、灯光与动画片段。奶娃保留形态键并启用稀疏导出，
由渲染端逐帧驱动。材质按名字导出，应用里按材质名替换成自己的 PBR 材质。

导出后：`apps/desktop/src/renderer/assets/*.glb` 变了 → 渲染进程打包时 GLB 被 `?inline` 插件内联成 base64 data URL
（`diorama.ts` 里 `import islandUrl from '../assets/island.glb?inline'`）。**GLB 变大 = JS 包以 1.33 倍变大**，
`pnpm build` 现在 vendor 包约 12 MB，请把 island.glb 尽量控制在 ~10 MB 以内（或和用户确认是否改成分文件加载）。

### 2.2 坐标系与单位

- 单位：米；**Blender 里 Z 向上、正面朝 -Y**（`build_assets.py` 顶部 docstring）。导出 `export_yup=True` 后
  three.js 里 Y 向上（Blender Z → three Y，Blender Y → three -Z），正面朝 +Z（初始相机在 +Z 看原点）。
- 小岛原点在岛心地面附近；`boundary_radius(theta)` / `terrain_height(x, y)` 定义岛的地表轮廓与高度（`build_island()`
  开头）。
- 鲲鹏建在同一套岛坐标里：头朝 +x（头到 x≈+19.6、尾到 x≈-17.2），背顶 Z≈-1.1（Blender 里岛底坐在它背上），
  体宽 ~15、厚 ~6。**改鲲鹏时背部的鞍形（`saddle_R / saddle_inner / saddle_xy`、`KunRock` 岩甲、`KunMoss` 苔垫、
  `KunGrass` 草芽、`KunRoots` 树根）必须继续贴合岛的底面**，否则会露缝或穿模。
- 两只宠物的原点在脚底，含苔苔顶部的嫩芽约高 2.4，奶娃约高 2.28。大厅用 `CHAR_SCALE = 1.12`，两处都乘档案中的 `size`（0.82–1.18）。

### 2.3 脚本结构（找函数用）

- 小工具：`srgb / mix / clamp / smoothstep / vnoise / fbm / shade / M / look_at`。
- 网格构建：`class MB`（顶点/面/顶点色累加，`MB.to_object(name, material, pivot=…, recalc=…, uv_scale=…)` 生成物体，
  自动盒投影 UV；`recalc=True` 重算法线；`pivot` 是旋转/摆动的轴心）；基本体：`lathe_mesh / sphere_mesh / ico_mesh /
  tube_mesh / rounded_box_mesh / torus_mesh / grid_faces`；`get_material()`。
- `build_mossy()` 沿用第 49 轮的圆身、眼距、短臂和嫩芽，帽檐内卷，围巾从双肩跨过，胸前留出笑嘴的位置。
  `build_naiwa()` 由独立截面放样塑造肩腹，用体素融合连起腿与脚趾，并从躯干曲面取样定位浅腹和凸起的绿眼。
  两只角色共享肩轴、手套和围巾的生成部件，模型各有自己的比例与面部。桌宠和大厅的 `createPetModels` 根据 `PetProfile.model` 选择网格。
  小角、尾巴、小翅膀、笑眼、亮眼、铃铛和蝴蝶结仍在 `diorama/mossy.ts` 生成。
- `build_island()`：Terrain（地表：`terrain_height/terrain_color`）、UnderRock（岛底浮岩：`under_xy/under_z` +
  岩柱/层理/嵌石/石笋/垂根）、KoiA/KoiB（锦鲤，pivot 可游动）、Pines / Bushes / Flowers / Grass（草簇+岛缘垂挂
  `add_fringe_blade`）、Mushrooms、Water、Stone（踏脚石）、Bark（树/根/篱笆）、Wood（房子/桥/信箱/篱笆）、Roof、
  Plaster、Metal、LanternGlow、WindowGlow，以及 `add_pine / add_round_tree / add_bush / add_flower / add_grass_tuft /
  add_rock_spire / stone_path / hbox` 等 helper；`marker()` 放空物体。
- `build_potting()`：桌面局部 Z=0。保留 `MarkerHerbGarden` 的原变换和 `Potting*` 模板名；
  `scene/diorama/potting.ts` 负责落地、安放四盆、三阶段切换和蜗牛路径。方块与普通模式用同一组几何，
  每盆只挂载当前阶段的植株，进屋时隐藏。改板面尺寸须同步检查盆位中缝、台面热区和矮窗投影。
- `build_kunpeng()`：体形放样 `kun_at(x)`（Catmull-Rom 截面）、`super_ring / ring_point / kun_top_at / kun_surface_y`、
  鞍形 `saddle_R / saddle_inner / saddle_xy`、`rock_radial`、肤色 `kun_skin_color`；羽/鳍通用生成器 `add_fin(...)`、
  `add_feather(root, direction, length, width, normal, color_fn, curve=…)`、`feather_color(...)`；**翼面与羽片法线必须
  用翼面切向（之前踩坑：法线朝边缘时从斜前方看会成一根细刺）**；眼睛 `KunEye` + `KunEyeLight`（虹膜/竖瞳发光贴片）；
  鹿角龙角、长须 `KunWhiskers`、颊鬃/颈鬃/背帆 `KunSail`、大翼 `KunWingL/R` + 星点 `KunWingGlowL/R`、
  小腹鳍 `KunPelvicL/R`、尾 `KunTail` + `KunTailGlow`（含三对凤尾飘带）、背若泰山的岩甲/岩峰 `KunRock`、苔
  `KunMoss`、草 `KunGrass`、树根 `KunRoots`、全身星点 `KunGlow`。
- 导出/预览：`export_glb / setup_preview_world / render_preview / main`。

### 2.4 命名协议（应用依赖这些名字，改名前先改代码）

GLB 节点名在 `diorama.ts` 里被 `getObjectByName` 按名取用（改名/删除会让动画、热区或材质失效）：

- 鲲鹏：`Kun`（总组）、`KunBody`、`KunEye`、`KunEyeLight`、`KunTail`、`KunTailGlow`、`KunWingR`、`KunWingL`、
  `KunWingGlowR`、`KunWingGlowL`、`KunPelvicR`、`KunPelvicL`、`KunSail`、`KunCrest`、`KunWhiskers`、`KunRock`、
  `KunMoss`、`KunGrass`、`KunRoots`、`KunGlow`。**旋转/摆动的轴心**通过 `to_object(..., pivot=...)` 设在物体原点，
  所以改造型时保留 pivot 位置（例如大翼 pivot 在翼根、尾巴 pivot 在尾柄关节、眼睛 pivot 在眼球中心——`KunEye`/
  `KunEyeLight` 的眨眼逻辑把纵向中心挪到原点后每帧改 `scale.y`，所以眼睛网格的轴心/朝向不要随意改）。
- 岛与院子：`Terrain`、`UnderRock`、`Water`、`Flowers`、`KoiA`、`KoiB`、`LanternGlow`、`WindowGlow`、`Roof`、
  `Plaster`、`Wood`、`Stone`、`Bark`、`Metal`、`Pines`、`Bushes`、`Grass`、`Mushrooms` 等（部分节点在
  `yard.ts` / `atmosphere.ts` / `diorama.ts` 按名查找或做碰撞/遮挡/热区）。
- 标记空物体：`MarkerCharacter`（苔苔站位）、`MarkerWindow`、`MarkerChimney`、`MarkerLantern`（石灯笼）、
  `MarkerWater`（池塘）、`MarkerHouseDoor`、`MarkerLamp`、`MarkerGrove`，以及三个矮灯 `MarkerPathLamp1..3`。它们带 `house_M` 等矩阵时是相对房子
  局部坐标——**改房子布局要同步改 marker**（第 25 轮踩过坑：循环变量覆盖了 lantern marker 坐标，导致「石灯」视角
  跑到岛外）。
- 茶座：`MarkerTeaTerrace` 是布局矩阵，`MarkerTeaDeck`/`MarkerTeaSeat` 是微缩版平台与软席表面高度。
  `TeaPot` 和 `TeaCup` 独立于 `Plaster`；`TeaLiquid` 是活动杯的子节点，杯碟保持固定。茶座直接使用庭院的宠物比例，禁止为适配家具再缩放；方块版共用 `TEA_LAYOUT`。
  第 121 轮以后，`TEA_DECK_SECTIONS` 与 `TEA_LAYOUT.deck` 表示同一组分段（导出时 Blender y 转成 Three -z，区间端点反序）。
  移动或收台面时，把方块版、草木避让和点击盒一起更新；不要挪动桥侧踏步、等待站位和茶壶杯原点。
  奶娃的 `Body.Sit` 是茶座专用形态键，由膝心、脚踝各自的局部旋转生成；保留迈步键和原枢轴，不是全身腿骨。
  `scene/diorama/tea.ts` 用壶嘴坐标对齐水柱，并用杯沿坐标瞄准嘴。取杯和放回之间，杯身位置从真实掌心反算；改壶嘴、杯沿或杯底轴心后同步更新。
  沙盒共用可动青瓷壶杯、以方块平台高度对齐。室内的 `CottageRoomDoor` 以右侧铰链为原点，
  载入时会移入室内，不应作为岛上的摆设显示。
- 菜畦使用 `MarkerHerbGarden`，在小屋左侧围栏内；微缩与方块版分别用现有材质合批。没有农场交互或专用存档。
- 两只宠物都提供 `Body`、`Eyes`、`EyeLights`、`Smile`、`ArmL/R` 与 `Scarf`。眼和嘴有各自的局部轴心，分别供眨眼和说话粒子定位。
  每个 `ArmL/R` 是肩轴空节点，子节点 `HandL/R` 是裸臂，`ForearmL/R` 与 `GloveL/R` 由冬装同时显示。
  同一侧的三块网格共用 `TeaAnchor → TeaUpper → TeaLower → TeaGrip` 蒙皮与掌心定位；保留肩轴和奶娃的 `Hug` 形态键。
  `arm-articulation.ts` 只在茶座按目标决定手掌和肘位置，其它动作仍由原肩轴与形态键驱动。动肩时 `TeaAnchor` 的根部权重防止短臂和身体断开。
  苔苔有 `FootL/R`、`Ears`、`Blush`、`MossCap`、嫩芽、季节花叶与草帽。奶娃的腿和趾融合在 `Body`，另有 `Belly`。
  腮红 UV 随模型导出，`prepareMossy()` 补算 `MossCap` 与 `Scarf` 的纹理坐标。移动脸、头顶或配件后同步核对 `mossy.ts` 的表情和装饰定位。

### 2.5 材质名 → Three.js 材质映射（`scene/diorama/materials.ts`）

GLB 里的材质只是占位（名字 + 顶点色），进入应用后按**材质名**替换：

- 岛：`Terrain`（地表）、`UnderRock`（岛底岩）、`Roof`、`Plaster`、`Wood`、`Stone`、`Bark`、`Metal`、`Water`、
  `Grass`、`FoliagePine`、`FoliageBush`、`Flowers`、`Mushroom`、`Koi`、`LanternGlow`、`WindowGlow`、`StrawHat`…
  细节贴图由 `scene/diorama/assets.ts` 的程序化贴图（`grassDetail / plaster / wood / stone / roofTile / straw` 等
  无缝 canvas 贴图）提供。第 48 轮室外的大面用顶点色，木纹、草帽、苔帽和织物保留细凹凸。
- 鲲鹏：`Kun`（自定义 `onBeforeCompile` 鳞片着色器：three 坐标里轴心 y≈-4.05、`vec2 q = vec2(vKunPos.z, vKunPos.y + 4.05)`；
  肩侧轻纹按屏幕像素宽度淡出，粗糙度 0.4 / 金属度 0.025 / env 0.77）、`KunFin`（以顶点色着色、roughness 0.61、env 0.6）、`KunEye`、
  `KunEyeLight`（自发光）、`KunGlow`（夜间星点发光）、`KunRock→UnderRock`、`KunMoss→Terrain`、`KunGrass→Grass`、
  `KunRoots→Bark`。
- 苔苔：`MossyBody`、`MossCap`、`Scarf`、`Glove`、`Eye`、`EyeLight`、`Blush`、`Smile`、`Sprout`、`Leaf`、`StrawHat`、
  `Flower`、`FlowerCore`、`AutumnLeaf`（`materials.mossy[name]`）；配色由 `mossy.ts` 的 `PetLook` 重着色
  （顶点色保留明暗，材质本身设为白色再乘顶点色）。**顶点色（COLOR_0）是主要颜色来源**，改颜色改 `build_assets.py`
  里的顶点色函数（srgb 输入），应用里再按宠物档案调色。
- 奶娃的 `NaiwaBody` 使用软胶质感，档案改色时基于原有 RGB 调整，保留浅腹与深色指、趾尖。默认预设直接沿用原始顶点色。
- 奶娃大笑由独立的 `NaiwaLaughMouth` 和臂部 `Hug` 形态键完成。裸手、冬装前臂和手套共享抱腹中心线。
- 第 74 轮以旧大厅 v22 的 `naiwa-reference.png` 校准奶娃正面。窄头到肩部连续拓宽，宽浅腹斑靠上，手垂至腹部下缘，脚踝收细。如果再调整眼距，须同步检查 `mossy.ts` 的笑眼和亮眼位置。身形和冬装的比对记录见[设计记录第七十三节](../design/mellow-diorama-redesign.md#七十三第-74-轮按-ios-27-重排设置与重塑奶娃)。
  两脚与身体融合。`Body` 的 `StrideL/R` 控制前后，`LiftL/R` 控制抬脚，`FootPitchL/R` 控制抬脚跟和脚尖。每个形态键从基准网格写入完整坐标，防止左右脚及不同轴的位移混在一起。`diorama/character.ts` 的支撑期占每个周期 62%，同一时刻至少一只脚支撑，近景和桌宠共用这套步态。
- 工坊的招牌动作由 `PetProfile.model` 和 `signature` 选定。云朵兔和小煤球复用苔苔网格，身份随档案保留。
  走动中断时保留当前落脚点。修改路线后检查近景两端是否受桥、灯、草地坡度和窄窗口遮挡。

## 3. 应用侧与建模相关的行为（改模型前要知道）

- **首页收翼 / 全景展翼**：`wingOpen` 0（首页）→ 1（鲲鹏全景）。收翼时 `KunWingR/L` 旋转贴到身侧、`KunSail`/
  `KunCrest` 缩小压到岛后，首页画面上方基本只看到小岛与山的背（鲲鹏的背和一点翼角）。所以首页的构图基本由
  `island` 的地表/房子/树/背甲决定；鲲鹏的完整造型主要在全景视角展示。
- **视角**（`poseFor` in `diorama.ts`）：首页 `target (0,-0.65,0) distance 24 offsetY 11.05 fov 31 orbit 0.10`；鲲鹏全景
  `target (-3.2,-3.0,0) distance 68 offsetY 20 fov 30 orbit 0.57 zoom 52–96`；近景、小树、小屋、信箱、灯、池塘、
  屋内各有机位（改造型/位置时注意别让主体跑出画面或挡镜头）。
- **热区**：`pickHotspot` 用隐形的椭球/球体热区 + 遮挡体（`Terrain`、`UnderRock`）判断点击；鲲鹏热区 5 个椭球
  覆盖身体、头颈、双翼、尾巴（改鲲鹏比例时可在 `diorama.ts` 里调整热区椭球位置/半径）；小树/信箱/石灯/池塘也
  各有锚点。
- **动画**：`worldRoot` 整体起伏/偏航/侧倾；`KunBody` 呼吸（±0.6% y / ±0.4% z）、`KunEye` 眨眼、`KunWingR/L`
  ±扇动、`KunTail` 摆动 + 轻拍、`KunWhiskers`/`KunCrest`/`KunSail`/`KunPelvicL/R` 轻摆、`KunGlow*` 随 `nightMix`
  亮度变化。这些都在 `diorama.ts` 的逐帧更新里，按物体名取节点，所以**别改节点名，别把 pivot 乱挪**。
- **天气与四季**：雪会盖在朝上的表面（共享 uniform `snow` / 顶点色/世界法线驱动的材质）；雨天地面会湿（`wet`）；
  夜晚星点/窗光/路灯亮起。所以建模的 `castShadow`/法线方向要正确（`recalc=True` 或保证面朝向），否则雪/光/遮挡会错。
- **方块沙盒**（`scene/diorama/voxel.ts`）是另一套体素风格，和 GLB 无关；但布局、热区与 3D 院子一致，是"同一座岛
  的方块版"。改岛的整体布局（房子/池塘/树的位置）要留意 voxel 里也有对应位置常量。

## 4. 已知薄弱点与建议的优化顺序

（来自建模审查 `docs/design/mellow-modeling-audit.md`（第 25 轮已全部完成）和之后的观察；仅供参考，可自行判断）

1. **鲲鹏的完整度**（最值得投入，用户最在意）：
   - 头/脸：杏眼+竖瞳已有，但鼻吻、下颌、眉骨的立体感、嘴线是否耐看还可以再打磨；两侧龙须粗细过渡与动态。
   - 羽翼：现在每侧大翼 = 主翼面 + 8 次级飞羽 + 8 覆羽 + 10 初级飞羽；羽片重叠顺序、翼尖弧度、展开后从全景斜前方看的剪影、
     扇动时不穿模/不穿插身体。
   - 鳞片：目前靠 `Kun` 材质的片元弧鳞（圆柱坐标）+ 顶点色侧线/云纹；可以加强背脊/腹部的真实体积感或着色的
     层次（注意别回到"卡通蓝鲸"的观感）。
   - 尾巴/凤尾飘带、背帆/鬃毛的层次与风感；展翼/收翼两种姿态都好看。
   - 岩甲/岩峰与岛底的过渡（避免硬边或缝隙）；首页从背面看过去的主轮廓。
2. **小岛与院子**：
   - 岛底浮岩的结构层次（层理、嵌石、垂根）与影子/受光；岛缘草皮垂挂与藤蔓的密度。
   - 屋顶瓦片、烟囱、门窗、石灯笼、桥、信箱、篱笆的近景质感（第 25 轮已做过一轮，近景仍可更精致）。
   - 草地/花/灌木/松树的密度与阴影层次；路径、水流（`Water` 的水面在应用里还有动画/波纹）。
3. **苔苔**：身体与苔藓帽的轮廓已经成熟；可以再提升眼睛高光、腮红、围巾织纹、帽子编织/草帽细节、表情配件
   （注意配件是 `mossy.ts` 里 Three.js 几何拼的，改 GLB 时保持 `mossy.ts` 的 UV/位置假设）。
4. **性能预算**：`island.glb` 现在约 32.2 万三角、9.14 MB；应用有画质降档与 DPR 管理。大幅增加三角数前想清楚收益，
   尽量把细节放在玩家看得到的近景（首页 + 全景 + 几个特写机位）。

## 5. 改完怎么验收（一个建模改动的完整闭环）

1. **Blender 预览**：`--preview /tmp/kun-preview`，先看 `kun-home.png`、`kun-panorama.png`、`kun-side.png`、
   `kun-head.png`、`kun-wing.png`、`island.png`、`mossy.png`（看轮廓/比例/配色）。
2. **重新导出 GLB** 到 `apps/desktop/src/renderer/assets/`。
3. **跑起来在真场景里看**（GLB 是 `?inline` 引入，dev 的 Vite 监听文件变化会自动刷新；更稳的是重启）：
   - `pnpm --filter @pet-pet/desktop exec vite --config src/renderer/vite.config.ts` 起浏览器预览（或用已开的
     `pnpm dev` 的 `http://localhost:5173/`），用 **ego-browser** 打开。
   - 1280×820 截图：**首页**（夏晴、夏夜、冬雪）、点鲲鹏进 **全景**（带 FocusCard、拖拽到侧/后方）、**近景**
     （靠近看看/点苔苔）、每个热区视角（小屋/小树/信箱/园灯/池塘/屋内）、**方块沙盒**。
   - 用 `?season=summer&weather=sun&minutes=720&ui=0` 这类参数可以摆状态；诚实地看截图，不要只信编译通过。
   - 用 `window.__mellowDiorama.debug()` 看 `gpu.geometries/triangles/calls` 有没有暴涨；看 `lastDrawMs`。
4. **检查交互没坏**：点鲲鹏能进全景、点天空/空地能回院子、点草地不误触鲲鹏、摸摸苔苔有反应、各热区视角还在、
   进屋正常、雪/夜/湿效果正常。
5. **编译与冒烟**：`pnpm typecheck`、`pnpm build`；改了 `shared/` 或 `main/`（建模通常不会）还要跑隐藏冒烟
   （见 `README.md` §5），`problems: []`。
6. **更新文档**：在 `docs/design/mellow-diorama-redesign.md` 末尾追加一节（中文、写清改了什么/为什么/验证了哪些
   视角/还有什么没验证），`docs/plans/mellow-iteration-log.md` 加一条，`docs/handoff/memory/` 同步要点。

## 6. 容易踩的坑

- **预览材质 ≠ 应用材质**：Blender 预览把粗糙度都改成 0.85，且没有 `Kun` 鳞片着色器、夜空星点、雾、Bloom。看上去
  发白/发灰的羽翼在应用里可能刚好（或反之）。最终一定以应用截图为准。
- **法线朝向**：薄片（羽片、叶子、草叶、瓦片）法线写错会导致单面消失或光照发黑/发白（第 36–37 轮踩过翼羽法线朝
  边缘变细刺、翼面发白的坑）。`to_object(..., recalc=True)` 只适合封闭实体，薄片靠手写法线/双面材质。
- **材质名拼写**：GLB 材质名要和 `materials.ts` 的映射对上，否则会退回占位材质（灰白/塑料感）。
- **尺寸与 GLB 体积**：内联 base64 会让 JS 包增大 1.33 倍；导出后看一眼 `ls -la apps/desktop/src/renderer/assets/`。
- **`KunEye` / `KunEyeLight` 眨眼**：应用里把眼睛纵向中心移到原点再用 `scale.y` 眨眼——眼睛网格的纵向轴要在
  Blender 的 Z（导出后 three 的 Y），别旋转 90°。
- **Python 脚本里写中文注释没问题**（文件 UTF-8），但通过 heredoc 跑带中文的 Python 有时会编码报错，改完保存文件后
  直接跑文件最稳。
- **Marker 坐标**：放/移房子、信箱、石灯、池塘等记得同步 `marker()` 位置（以及 `voxel.ts` 里的对应常量）。
- 目前没有自动化建模测试；验收靠 Blender 预览 + ego-browser 截图 + 隐藏冒烟。永远把"用户看到的画面"放在第一位。

## 7. 独立比例与岛背接缝

- `shared/island-proportions.ts` 定义滑杆范围和档案清洗；百分比指新默认构图，不指 GLB 原始尺寸。岛默认是旧版 89%，滑杆 90–105%；鲲鹏保持旧版默认，滑杆 95–110%。
- `WorldRoot` 同时带动岛、宠物、灯光和庭院热区；鲲鹏本体、方块鲲鹏与鲲鹏热区在其中抵消岛的倍率，再施加自身倍率。室内仍用独立坐标。
- 微缩的 `KunRock/KunMoss/KunGrass/KunRoots` 和方块岩甲在渲染端随岛缩放，而非跟鱼身缩放。这样第 50 轮预留的池底空间、茶台下的草坪和贴边根须不会因改倍率而错位；导出节点名和鱼翼、鱼尾的枢轴仍保留。香草畦这次主动移位，方块版从 `MarkerHerbGarden` 读取。
- 调整范围或岛底造型后，优先查两组交叉端点（岛 90%＋鲲鹏 110%、岛 105%＋鲲鹏 95%）。不能只看全景：切回首页看茶座右侧、池面以及岩甲接缝，再转向侧面复核搭接。

## 8. 三维育苗桌的照料道具

- 第 149 轮在 `build_potting()` 扩展四把独立水壶、三个施肥容器及 `PottingSnailBed`。壶口朝 Blender 局部 +X，肥料正标朝 Blender -Y（Three +Z）；底面在 Blender Z=0。铁／银／金壶使用原顶点色与 `PottingToolMetal` 金属参数，塑料与肥料有哑光、釉面之分。
- `scene/diorama/potting.ts` 仅在小园近景显示当前预览件，普通与方块场景共用这张桌；真实点击区域是 `PottingToolHotspot`。悬停／键盘聚焦切换桌上模型。照料结算成功后才翘壶或倾倒肥料，归位时恢复当前预览；不要把经济逻辑塞进场景步进。
- 夜间蜗牛缩在双叶窝，白天空闲时只在走道口探一小段；工作路线仍用台面中缝。工作权限、休息截止和事务重检查在 `app/potting.ts`。重导用 `--island-only`，不改宠物 GLB。
