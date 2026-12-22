# stickyfeet · 黏脚小岛 · 锚点表
> 2026-12-14 重制（v2）；2026-12-20 氛围扩图 + 细节轮 + 自由岛/昼夜/有机地形重写；2026-12-21 P1 自由岛收集闭环/落点预览/镜头遮挡/夜间/小互动 + 手机横竖屏切换按钮；**2026-12-22 三关模式整个去掉，自由岛成为唯一模式；P2 小菜园 / 栈桥钓鱼 / 高台秘密基地 / 小岛图鉴；P3 随机空投（小飞机→物资箱→开箱得木头/菜/鱼）+ duangduang 弹性手感（角色/物件/空投）**。改这个游戏先读这一份。旧「黏脚走路原型」归档在 games/stickyfeet-old/（也在 git 历史里）。

## 一句话（什么游戏）
3D 小岛：小探险家的脚会黏地，三档黏度（轻快 / 黏脚 / 超黏）决定走得快慢和蓄力跳远近。
- **只有自由岛**（开始界面一个「上岛 · 随便逛逛」按钮，没有选关/关卡/计时/结算/建房子/灯塔）：不赶任务、无计时——左上「小岛小事」6 件清单（砍树/跳岛/看海/摇木马/找猫/烤火）+ 6 颗海星（集齐放烟花、点亮小岛）；看海慢镜头、摇木马、摸猫（会跟着走）、烤火、踩蘑菇/晃路牌；**300 秒走完一轮昼夜**，夜里提灯/篝火/萤火虫/月光带/火星亮起来。
- **P2 小玩法**：**小菜园**（营地旁 4 块地，种 3 种菜：胡萝卜 16s / 草莓 24s / 南瓜 32s，成熟后收获进背包与图鉴）；**钓鱼**（栈桥边钓点，按 E 抛竿 → 等 1.8~3.2s → 浮漂下沉咬钩 → 1.15s 窗口内按 E/点提示条/【收】收竿；4 种鱼，稀有月光鱼）；**秘密基地**（高台 (5.5,-5.2)，3 级：木棚 → 灯串小毯 → 藏宝箱小旗，花木头 + 收获的菜 + 钓到的鱼）；**小岛图鉴**（右上开书面板：菜/鱼/基地/海星/木头/小事/基地进度）。收集与基地进度存本地存档。
- **P3 随机空投**（定位「休闲的鲁宾孙漂流记」，一点能玩的、不做沙盒）：定时 25s 首飞 / 之后 70~110s；小飞机嗡一声横穿小岛、空中投下物资箱（伞降、落地 duang 两下 + 光柱标记）；靠近按 E / 点提示条开箱得随机补给：木头 ×3（35%）/ 菜 ×1（35%）/ 鱼 ×1（30%，按 46/30/17/7 权重）；菜/鱼直接进 P2 库存与图鉴并存档，木头只算本次上岛。箱子没开就一直留在岛上。
- **duangduang 手感**：既然黏脚软腿，角色与物件都有弹性 squash-stretch——角色落地/起跳/蓄力/挥砍/迈步 + 帽子围巾背包呆毛滞后弹（`SF.CHAR_DUANG`）；路牌/木马/猫/树/蘑菇/篝火/花草/落斧各自被碰/砍/摇时先压扁再回弹；空投箱落地/开箱、伞盖软塌、飞机轻浮。全部只动视觉网格，不改碰撞/坐标/逻辑。

能玩：双击 `index.html`（本地 UMD three、全程序化 CanvasTexture / Shader，无外部请求，需 WebGL）。音效、海浪、轻尤克里里 BGM 都是 WebAudio 程序生成，可静音。

## 文件分工
| 文件 | 行数 | 管什么 |
|---|---|---|
| `index.html` | 916 | 页面骨架 + 全部 CSS + HUD/开始/暂停/图鉴 DOM；**无** questCard/overlayWin/timer/levelList/freeRoamBtn/buildBtn/menuReplayBtn；`#startFreeBtn` 唯一入口；`#freeCard`、`#topRight`（`#starCount` ★ 0/6、`#collectBtn` 开书圆钮、`#muteBtn`、`#menuBtn`）、`#overlayMenu`（resume/menuCollect/menuRestart/menuBack/menuMute）、`#overlayCollect`（collectCrops/collectFish/collectBase/collectStats/collectClose）；`.cinema-mode` 看海收起操作 HUD；手机横屏 HUD + 左下摇杆 `#joy`；横竖屏切换 `#orientBtn`；窄屏/横屏靠 `html.sf-narrow / sf-landscape / sf-landscape-sm / sf-rot-cw|ccw` class（不是媒体查询）；**7 个脚本全 `?v=14`**：config/audio/character/world/cozy/airdrop/game（airdrop 在 cozy 之后、game 之前） |
| `src/config.js` | 260 | 不依赖 THREE 的纯数据：`PRESETS`、`JUMP`、`SWING`、`CHAR_SCALE`、**`SF.FREE` 唯一地图**（4 岛/10 树/6 星，worldLimit 26）、`SF.TOD_KEYS`+`SF.timePalette(tod)`、地形查询、跳跃预测 `simJump`/`edgeTakeoff`、`defaultSave()`（`{muted,seenHelp,cozy}`）。**已删 SF.LEVELS / SF.getLevel / SF.woodTotal** |
| `src/audio.js` | 440 | `SF.Audio`：程序化 SFX（swing/chop/squeak/boing/meow/creak/step/plane/…）+ 海浪底噪/涌浪/鸟叫/尤克里里 BGM；`setMuted` |
| `src/character.js` | 968 | `SF.createCharacter`：探险家造型、软绳腿、蓄力环、拿斧子、三拍挥砍 + `swingFx`、围巾飘；**duang**：`DUANG` 弹簧参数表（挂 `SF.CHAR_DUANG`）、身体 squash-stretch 绕脚底（落地/起跳/蓄力/挥砍/迈步/空中）、帽子 `hatRig`/背包 `packRig`/围巾/新呆毛 `ahogeRig`/头/肚子滞后弹；手臂挪到 `armsRoot` 使斧子世界缩放恒 1 |
| `src/world.js` | 2121 | `SF.createWorld(scene, level)`：有机岸线岛、天空/水面 shader（月光带）、营地/猫/篝火/路牌/摇摇马/栈桥、猫跟随 `petCat`、篝火火星 `embers`+`pokeCampfire`、烟花 `burstFirework`、蘑菇/路牌事件、萤火虫、`setLitBoost`/`setPalette`；`update()` 返回 `events`。**已删 makeHouse/makeLighthouse/build/setCampReady/readyRing**（出口 40 键见下）。**duang**：模块级 `DUANG_*` 弹簧 + `duangKick/duangStep/duangScale`，路牌/木马/猫/树/蘑菇/篝火/花草/落斧视觉缩放回弹（坐标/拾取/事件不变） |
| `src/cozy.js` | 1264 | P2 模块。**`SF.CozyLogic`**（纯逻辑，无 THREE）：`CROPS`(3)/`FISH`(4)/`GARDEN_PLOTS`(4)/`BASE_STAGES`(3)、`create/update/gardenPeek/gardenUse/fishStart/fishAction/fishCancel/fishState/baseInfo/baseBuild/grant/collection/serialize/debugGrow/debugBite`；**`SF.createCozy(scene, world, level, saved)`** 视觉层：4 块土圃、浮漂+鱼线、基地 4 档外观，出口 `update/spots/gardenPeek/gardenUse/fishStart/fishAction/fishCancel/fishState/baseInfo/baseBuild/grant/collection/getState/getSave/debugGrow/debugBite/dispose`（`grant(kind,id,n)` 给空投发菜/鱼，记 ever/count） |
| `src/airdrop.js` | 1096 | P3 模块。**`SF.AirdropLogic`**（纯逻辑，无 THREE）：`FIRST_DELAY=25`、`INTERVAL_MIN/MAX=70/110`、`FLIGHT_TIME=6.5`、`DROP_AT=0.55`、`FALL_SPEED=2.4`、`PLANE_ALT=9`、`create/update(events)/open/forceSpawn/cratePos/getState`；事件 `plane-start`/`drop`/`crate-landed`；落点主岛 (0,0) 半径 3.5~12、`heightAt===0`，避开营地/树/菜地/出生点/斧子/高台；奖励 wood3 35% / crop1 35% / fish1 30%（46/30/17/7）。**`SF.createAirdrop(scene, world, level)`** 视觉：小飞机+旋转螺旋桨+浮动、物资箱+降落伞、落地光柱标记、箱体 duang 压缩回弹/弹跳、伞软塌、开箱压缩+星屑 0.3s 后视觉消失、`dispose()`（逻辑开箱立即清空） |
| `src/game.js` | 2461 | 单模式流程与玩法：`boot`→`menu`（自由岛绕岛）→`startLevel('free')`（参数忽略，`state.level=SF.FREE`）；输入（键盘/画布/摇杆 `bindJoystick`/按住砍 `actHold`）、横竖屏 `computeView/applyOrient/toLogical`、镜头 `updateCamera`（遮挡收近）、`predictLanding/landPreview`、小岛小事 `freeTasks`/6 星庆祝、P1 互动（栈桥/木马/猫/篝火，看海起身回栈桥入口岸上）、**P2 接入**：`createCozy`、`updateFreeInteract`（pier/horse/cat/fire/fishing/garden/base/airdrop 取最近）、`doInteract`（钓鱼/种收/搭基地/图鉴/开空投箱）、`startFishing/cancelFishing`、`updateCollectUI/openCollect/closeCollect`、`syncCozySave`、**P3 接入**：`createAirdrop`/`airdrop` 状态、`frame` 里 `airdrop.update` 处理 `plane-start/drop/crate-landed`（plane 音、toast、floater、land 音）、开箱奖励（木+3 到 `state.wood`，菜/鱼 `cozy.grant` + `syncCozySave`）、`window.__sticky`（含 `airdropNow/airdropPos`） |
| `docs/设计.md` | — | 一页纸 + 第 8~16 节（氛围/细节/自由岛与昼夜/自由挥砍/手机横屏摇杆/P1/横竖屏按钮/**第 15 节 去三关 + P2 / 第 16 节 P3 空投 + duang**） |
| `test-logic.mjs` | 284 | 58 项纯逻辑（vm 跑 config.js：PRESETS/JUMP/自由岛 4 岛/沟宽/TOD/defaultSave/断言 LEVELS 已删） |
| `test-cozy.mjs` | 802 | 242 项 P2 纯逻辑（vm 跑 config.js + cozy.js，无 THREE）：坏存档容错/种收/扣料/基地三级/钓鱼状态机/权重/serialize 往返/debugGrow/debugBite/grant 37 项 |
| `test-airdrop.mjs` | 785 | 199 项 P3 纯逻辑（vm 跑 config + cozy + airdrop，无 THREE）：定时 25s 首飞/飞行/投箱落点合法（500 趟）/避开避让/落地/开箱奖励分布（6000 趟）/三种奖励/forceSpawn/getState/兜底/JSON 往返 |
| `test-browser.mjs` | 1256 | 无头浏览器实测（playwright-core + Chrome，找不到会 SKIP）：单入口开始、自由岛基础、P1 互动、P2 种菜/钓鱼/基地/图鉴/持久化、**P3 空投（forceSpawn→落地→teleport→开箱→奖励/存档/刷新）**、手机竖屏/横屏/横竖屏切换；页面 URL 带 `?lowcpu=1`、逐页串行（测完 close）省 CPU；**156/0，约 64s** |
| `thumbnail.png` | 900×563 | 首页卡片缩略图 |

## 状态与主循环
- `state.phase`：`menu`（开始界面，自由岛同款下午绕岛）→ `playing`。**没有 `won_pending` / `won`**；`state.level` 恒为 `SF.FREE`，`state.levelId='free'`。`state.paused` 暂停（菜单/图鉴时暂停）。
- 每帧 `frame()`：`updatePlaying` → `world.update(dt, time, state)`（event `mushroom`→boing、`sign`→creak）→ `cozy.update(dt, time, state)`（event `fish-bite`→boing+「咬钩啦！」、`fish-missed`→locked+「鱼儿跑掉了…」）→ `char.update` → 镜头（`updateCinemaCamera` 或 `updateCamera`）→ `pulseChargeUI`/`refreshHint`/`updateHUD`/`updateLandPreview` → 自由岛 `tod += rawDt/300` → `applyEnvironment(SF.timePalette(state.tod))` → render。`updateMenu` 固定 0.22 调色板。
- 玩家运动：`updatePlaying` 里地面 `tryGroundMove` 按 `terrainHeight` 判水/台阶滑动；空中重力 16、水平 `AIR_SPEED×(0.45+0.55×蓄力)`；落水 `splash` → 0.55s 后回 `lastSafe`（**不再加 2 秒计时**；`state.time` 只用于提示轮换与测试）。
- `state.cinema` 为真时 `updatePlaying` 早退（只走时间/站立提示），镜头 `updateCinemaCamera`，点屏幕/提示条/E/摇杆/移动键都通过 `doInteract()`→`exitCinema()`；进入时 `.cinema-mode` 收起操作 HUD。
- 挥砍：`startSwing(tree, free)`（起手+swing 风声 + 随机姿态 `swingStyle/swingVar`）→ `updatePlaying` 过 `SWING.HIT_AT` 调 `resolveChopHit`；`chopT` 归零后 `swingQueued` 自动接 `freeSwing()`。`pressAct` 持斧时原地 `freeSwing()`（2.2m 内可走到的树自动转身，命中帧 `findTreeInFront(2.3, 0.2)`）；点树仍走 `job` 自动走过去砍（`updateJob`）。
- 跳跃：`startCharge` → `endCharge`；`vy=(4.2+2.8×蓄力)×preset.jumpPow`；蓄力时 `predictLanding()` 预测落点，`landPreview` 圆环（落水变红）；`fishing` 时禁止蓄力。
- P2 互动：`updateFreeInteract()` 按最近点选（栈桥入口/木马/猫/篝火 1.9m；菜地 1.3m；钓点 1.9m；基地 1.9m）。`doInteract()` 分派：pier→cinema、horse/cat/fire、fishing→`startFishing`、garden→`cozy.gardenUse`（种/收/等）、base→`cozy.baseInfo/baseBuild`（木头从 `state.wood` 扣，菜/鱼由 cozy 扣）。`state.fishing` 为真时 `updatePlaying` 跳过 `updateFreeInteract`（`interact=null`），移动/跳跃/收竿/暂停/进图鉴/换关都会取消或结束钓鱼；`refreshHint` 在钓鱼时显示等待/咬钩文案，`#hintBar`/`#actBtn` 可点收竿。
- 图鉴：`openCollect(fromMenu)` 暂停并显示 `#overlayCollect`，`updateCollectUI()` 用 `cozy.collection()` 填 `#collectCrops/#collectFish/#collectBase/#collectStats`；`closeCollect()` 关闭（从暂停菜单进来的关闭后仍停在暂停菜单）。`openCollect` 会取消蓄力/钓鱼。
- 存档：`localStorage['stickyfeet.v2.save']`，形状 `{muted,seenHelp,cozy}`；`cozy` 是 `cozy.getSave()`（`{crops,fish,ever,baseStage,garden}`）。P2 每次状态变化（种/收/钓到/建基地）调 `syncCozySave()`。自由岛重置（`resetFreeTasks`）清小岛小事/星/庆祝/litBoost，但菜/鱼/基地/图鉴进度保留。
- P3 空投：`state.airdrop` 每次 `startLevel` 重建（`SF.createAirdrop(scene, world, level)`，`disposeCozy()` 里一起 dispose），**不存档**（箱子/倒计时每次上岛重置）；`frame()` 里 `airdrop.update` 后处理事件：`plane-start`→`SF.Audio.sfx('plane')`+toast「嗡嗡——有小飞机飞过小岛！」；`drop`→ui 音+floater「空投！」；`crate-landed`→land 音+toast「空投物资落地啦，去看看！」+floater「物资箱」。`updateFreeInteract` 用 `airdrop.cratePos()` 1.9m 内出 `{type:'airdrop', hint:'打开空投箱 · 按 E 或点这里'}`；`doInteract` 调 `airdrop.open()`：wood→`state.wood += n`；crop/fish→`state.cozy.grant(type,id,n)` + `syncCozySave()`；toast「空投补给：<label>」。箱子没开就一直留在岛上，下一个定时器要等开箱后才重新计。
- duang 弹性（纯视觉）：`character.js` 的 `DUANG` 弹簧（挂 `SF.CHAR_DUANG`）驱动身体 squash-stretch（绕脚底，脚不悬空/不陷地）和帽/包/围巾/呆毛/头/肚子滞后；手臂挂 `armsRoot` 不吃 torso 缩放（斧子世界缩放恒 1）。`world.js` 的模块级 `DUANG_*` + `duangKick/duangStep/duangScale` 挂在既有触发点（路牌/木马/猫/树/蘑菇/篝火/花草/落斧）；`airdrop.js` 视觉层箱体子层缩放做落地弹跳/开箱星屑。都不改坐标/碰撞/拾取/逻辑事件。

## 想改什么 → 去哪
| 想改 | 去哪 |
|---|---|
| 三档黏度/步速/跳力 | `config.js` `SF.PRESETS`；跳跃手感 `SF.JUMP` |
| 自由岛地形/树/星/提示 | `config.js` `SF.FREE`（主岛 r15、高台 (7.4,-4.2) r4 y1.5、溪岛 (-12.81,17.08) r4.6 沟 1.75、远岛 (16.88,12.66) r3.8 沟 2.3；worldLimit 26；10 树/6 星；hints） |
| P2 菜/鱼/基地数值与状态机 | `cozy.js` 开头 `CROPS` / `FISH`（权重 46/30/17/7）/ `GARDEN_PLOTS` / `BASE_STAGES`（木2 / 木2+菜2 / 木2+菜3+鱼1）/ 节奏常量 `BITE_WAIT*` `MISS_WAIT*` `BITE_WINDOW=1.15`；纯逻辑 `SF.CozyLogic`；视觉 `SF.createCozy` |
| P2 互动/图鉴/存档接线 | `game.js` `updateFreeInteract`/`doInteract`/`startFishing`/`cancelFishing`/`updateCollectUI`/`openCollect`/`closeCollect`/`syncCozySave`/`frame` 的 cozy 事件处理；`index.html` `#overlayCollect` 结构与 `.collect-*` CSS |
| 图鉴文案/外观 | `game.js` `updateCollectUI`（`.collect-item[.got]` + `<b>×n</b>`；`#collectBase` 纯文本）；`index.html` `.collect-*` CSS |
| 昼夜颜色/节奏 | `config.js` `SF.TOD_KEYS` / `SF.timePalette`；周期在 `game.js` 的 `rawDt / 300`；菜单固定 0.22 |
| 角色外形/配色 | `character.js` 开头 `mat`；`config.js` `SF.CHAR_SCALE=0.72` |
| 挥砍节奏/动作 | `config.js` `SF.SWING`（0.44 / HIT_AT 0.22）；`game.js` `pressAct`→`freeSwing()`、`nearestTreeInReach(2.2)`、`findTreeInFront(2.3,0.2)`、`resolveChopHit`、`updateJob`；`character.js` 挥砍姿态/`swingFx` |
| 角色/镜头参数 | `game.js` `startLevel`（pitch 0.46）、`defaultCamDist`（桌面 7.0 / 手机 8.2）；缩放 clamp 3.0–12；选关绕岛 rad 19.5 h 6.8 |
| 手机横屏布局/摇杆 | `index.html` `html.sf-landscape` / `html.sf-landscape-sm` 规则；`#joy/#joyKnob`；`game.js` `bindJoystick`/`inputAxis`/`resetJoy`（只认第一根 pointer） |
| 横竖屏切换按钮 | `index.html` `#orientBtn` + `html.sf-rot-cw/ccw` CSS；`game.js` `readOrientPref`/`computeView`/`toLogical`/`applyOrient`；`localStorage['stickyfeet.v2.orient']` |
| 按住【砍】连劈 | `game.js` `actHold`（`actBtn` pointerdown，松手/失焦/暂停/换关/开始钓鱼 `resetActHold()`）；钓鱼时点 `actBtn` 是收竿 |
| 看海收起 HUD | `.cinema-mode` CSS（隐藏 `#stickyBar/#actions/#joy/#topRight`）；`enterCinema`/`exitCinema`/`startLevel`/`backToMenu`/`teleport` 同步 body class；`handleTap` cinema 时 `doInteract()` 起身 |
| 自由岛互动 | `game.js` `updateFreeInteract`（栈桥入口=`pierSeat - dir*3.0`；木马；猫 `world.catPos`；篝火 `world.campfirePos`；钓点=`cozy.spots().fishing`；菜地 4 块；基地 `cozy.spots().base`；空投箱 `airdrop.cratePos()` 1.9m 内）、`doInteract`（木马/猫/火/钓鱼/种收/搭基地/看海/开空投箱） |
| 小岛小事清单 / 6 星庆祝 | `index.html` `#freeCard`（6 个 `.fc-item[data-task]`）；`game.js` `FREE_TASK_LABELS`/`updateFreeCardUI`/`resetFreeTasks`/`markFreeTask`/`startFreeStarCelebration`；触发：砍倒树、看海、木马/猫/火、靠近猫 <2.1m、落地岛索引变化（`islandIndexOf` vs `state.lastIsland`）、星收满 |
| 蓄力落点预览 | `game.js` `predictLanding()`（与 `updatePlaying` 空中段物理同步）、`updateLandPreview()`；场景 `landPreview`（`landRing`+`landDot`）；`getState().preview` |
| 镜头遮挡 | `game.js` `updateCamera`：从目标到期望镜头 0.22m 步进，遇地形 `heightAt+0.18 > 线高` 或活树树冠圆柱（半径 0.9、高 0.45~2.65）收近（最小 0.12 倍）；`getState().camActual` |
| 夜间氛围 | `world.js` 水面 `moonBand`、篝火 `embers`/`spawnEmber`、夜空 `fireworks`/`burstFirework`、后 6 只萤火虫跟随、`litBoost`；cozy 基地灯按 `gameState.tod` 调亮 |
| 小互动 | `world.js`：`mushrooms`（0.44m 弹跳+事件 `mushroom`）、`signGroup`（0.72m 晃+事件 `sign`）、`petCat`、`pokeCampfire`、`rockHorse`；`game.js` frame 里播 `boing`/`creak`，`getState().decor`；duang 叠加在这些触发点（见上） |
| 天空/光照/雾 | `game.js` `applyEnvironment`；`world.js` 天空穹顶 shader（`skyUniforms`）、`setPalette` |
| 水面/有机岸线 | `world.js` `waterUniforms`/`waterMat`、`edgeR`（角向起伏）与 `shoreD` 同一套公式；碰撞仍是圆 `d.r` |
| 装饰摆设 | `world.js` 装饰区：栈道+小船+`pierSeat`、贝壳、海星、歪路牌、摇摇马、猫、篝火、踏脚石、蘑菇、蝴蝶、萤火虫；都不进 `pickList`/`groundMeshes`（营地木底座/木桩/木牌除外，保留原样） |
| 音效/海浪/BGM | `audio.js` `SFX`（新增 `plane` 小飞机低鸣）、`startSurf`、`UKE`/`scheduleMusic`/`startMusic`；`setMuted` |
| P3 随机空投 | `airdrop.js`（`FIRST_DELAY/INTERVAL_*/FLIGHT_TIME/DROP_AT/FALL_SPEED/PLANE_ALT/REWARD_*`、`SF.AirdropLogic` 纯逻辑、`SF.createAirdrop` 视觉）；`game.js` `state.airdrop`/`createAirdrop`/`disposeCozy` 里 dispose/`updateFreeInteract` 的 airdrop 分支/`doInteract` 开箱/`frame` 事件/`__sticky.airdropNow/airdropPos`、`getState().airdrop`；`cozy.grant` 发菜/鱼；空投箱视觉 duang 在 `airdrop.js` 的 `LAND_*/OPEN_*` 常量 |
| duang 弹性手感 | 角色：`character.js` 开头 `DUANG`（亦 `SF.CHAR_DUANG`）——`LAND_SQUASH/XZ_COMP/TAKEOFF_STRETCH/CHARGE_SQUASH/CHOP_SQUASH/STEP_*/HAT_*/PACK_*/SCARF_*/AHOGE_*`；物件：`world.js` 模块级 `DUANG_SPRING/DUANG_DAMP/DUANG_AMP{...}` + `duangKick/duangStep/duangScale`；空投：`airdrop.js` `LAND_*/CHUTE_*/OPEN_*/PLANE_BOB*`；全部只改 scale/小位移，不改碰撞/坐标 |
| 测试省 CPU | `game.js` 顶部 `lowCpu`（`?lowcpu=1` → 关抗锯齿/阴影、pixelRatio=1、`drawFrame()` 每 4 帧才 render，逻辑每帧照跑）；`test-browser.mjs` 所有页面 URL 带 `?lowcpu=1` 并逐页串行 close |
| 结算/提示/UI | 已无结算；`game.js` `refreshHint`（钓鱼/看海/互动/持斧/轮换 hints）、`updateHUD`（只刷星数 ★）、`updateFreeCardUI`、`updateCollectUI`；`index.html` 对应 CSS |
| 自由挥砍 | `game.js` `pressAct`、`freeSwing()`、`nearestTreeInReach`、`findTreeInFront`、`resolveChopHit`（`chopFree` 分支）；`character.js` `style===1` 斜抡；`getState().swinging` |
| 存档结构 | `config.js` `SF.defaultSave` + `game.js` `loadSave`/`writeSave`/`syncCozySave`（key `stickyfeet.v2.save`）；`cozy.js` `serialize`/`create` 管 `cozy` 子结构 |

## 数值在哪
| 项 | 值 |
|---|---|
| 轻快/黏脚/超黏 | 步速 2.25/1.85/1.5；跳力 0.85/1.1/1.45；release 0.72/1.25/1.95；蓄力倍速 0.95/1.05/1.2 |
| 满蓄力跳距 | ≈1.49/1.93/2.54 m；跳高 ≈1.11/1.85/3.22 m |
| 自由岛 | main r=15 (0,0)；高台 r=4 y=1.5 (7.4,-4.2)；溪岛 r=4.6 (-12.81,17.08) 沟 1.75；远岛 r=3.8 (16.88,12.66) 沟 2.3；worldLimit 26；10 树 / 6 星 |
| 镜头 | 桌面 7.0 / 手机 8.2，pitch 0.46；缩放 3.0–12；菜单绕岛 rad 19.5 h 6.8 |
| 挥砍 | DUR 0.44s，HIT_AT 0.22s；两斧一棵树 |
| 昼夜 | 300s 一圈，起始 tod=0.24；夜 = night≥0.72（提灯/篝火/萤火虫/星星） |
| 角色/骨架 | BASE_HIP 0.66、SOCKET_DROP 0.18、FOOT_Y 0.06、REST 0.42；整体 ×0.72；水面网格 y=-0.065 |
| P2 菜园 | 4 块地 (-3.95,3.15)/(-2.95,3.15)/(-3.95,4.15)/(-2.95,4.15)；胡萝卜 16s / 草莓 24s / 南瓜 32s；互动半径 1.3m |
| P2 钓鱼 | 钓点=栈桥入口 (pierSeat-dir*3.0) 横向 1.6m；等待 1.8~3.2s（错过 1.6~3.2s）；咬钩窗口 1.15s；鱼权重 46/30/17/7 |
| P2 秘密基地 | 高台 (5.5,-5.2)；三级成本 wood/crops/fish：2/0/0 → 2/2/0 → 2/3/1（总 6 木、5 菜、1 鱼） |
| P2 图鉴 | `SF.CozyLogic` 的 CROPS/FISH/BASE_STAGES；`#overlayCollect` |
| P3 空投 | 首飞 25s；间隔 70~110s；飞行 6.5s（高度 9±1.5，DROP_AT .55）；伞降 2.4m/s；落点主岛 (0,0) 半径 3.5~12、`heightAt===0`，避开营地 2.5m/树 1.2m/菜地 1.5m/出生点+斧子 1.2m/高台；奖励：木 ×3（35%）、菜 ×1（35%）、鱼 ×1（30%；鱼 46/30/17/7）；箱未开一直在 |
| duang 数值 | 角色 `SF.CHAR_DUANG`：BODY_HZ 3.1 / DAMP .36 / LAND_SQUASH .085 / XZ_COMP .62 / TAKEOFF_STRETCH .07 / CHARGE .05 / CHOP .06 / STEP .022；世界 `DUANG_SPRING=220` / `DUANG_DAMP=10` / `DUANG_SQUASH_Y=.55` / `DUANG_BULGE_XZ=.35` / `DUANG_AMP`（sign .7 horse .6 cat .6 tree .55 treeFall .75 mushroom .6 campfire .5 brush .42 axe .5）；空投 `LAND_SQUASH~.68↔1.16`、`OPEN_FX_TIME=.3`、`PLANE_BOB≈±.21m` |

## 测试
- `node games/stickyfeet/test-logic.mjs` — **58/0**（config.js 纯逻辑：自由岛 4 岛/沟宽/跳距/TOD/defaultSave，并断言 LEVELS/getLevel/woodTotal 不存在）。
- `node games/stickyfeet/test-cozy.mjs` — **242/0**（cozy 纯逻辑：坏存档/种收/扣料/基地三级/钓鱼 wait→bite→catch/miss/权重/serialize 往返/debugGrow/debugBite + `grant` 37 项）。
- `node games/stickyfeet/test-airdrop.mjs` — **199/0**（airdrop 纯逻辑：定时首飞/飞行/投箱落点合法/避让/落地/开箱奖励分布/三种奖励/forceSpawn/getState/JSON 往返/兜底）。
- `node games/stickyfeet/test-browser.mjs` — 无头浏览器实测（需 playwright-core + Chrome，找不到会 SKIP；本机用 `PLAYWRIGHT_CORE='D:/DP/tmp/bili-browser/node_modules/playwright-core/index.mjs'` 跑）。覆盖见该文件（2026-12-22 重写 + P3 空投：单入口开始/自由岛基础/P1 互动/看海起身回岸/P2 种菜钓鱼基地图鉴持久化/**P3 空投 15 条（forceSpawn→落地→teleport→开箱→奖励/存档/刷新）**/手机竖屏横屏/横竖屏切换）。**结果：156 passed / 0 failed，exit 0，约 64s（主控独立复跑 66.4s，0 页面错误）**。省 CPU：页面 URL 一律加 `?lowcpu=1`（关抗锯齿/阴影、pixelRatio=1、每 4 帧 render 一次，逻辑仍每帧），并且**桌面→竖屏→横屏→旋转逐页串行、每页测完立刻 close**；别同时开多个 WebGL 页面，也别和其他会话/队友同时跑浏览器测试（跑前看有无 headless chrome，跑完清理）。
- 调试口 `window.__sticky`：`startLevel('free')`（参数忽略）/`restart`/`backToMenu`/`setPreset`/`pressAct`/`interact`/`pressDrop`/`startCharge`/`endCharge`/`teleport(x,z)`/`setYaw`/`setTod`/`setCamera`/`getState`/`getSave`/`freeSpots`（含 P2：`garden`/`fishing`/`base`）/`cozySpots`/`cozyGrow`/`cozyBite`/`giveWood(n)`/`airdropNow`/`airdropPos`/`openCollect`/`closeCollect`/`terrainHeight`/`worldToScreen`/`viewInfo`/`logicalToClient`/`setOrient`/`charState`/`rendererInfo`。`getState()` 带 `phase/paused/level/pos/feetY/floorY/grounded/yaw/preset/charging/charge/wood/stars/held/time/job/dying/free:true/cinema/fishing/collectOpen/interact/interactIndex/swinging/tod/cam/joy/preview/freeTasks/freeStarDone/camActual/decor/terrain/cozy/airdrop`（`cozy` = `{garden[4], fishing:{phase}, base:{stage,maxStage}, crops, fish}`；`airdrop` = `{phase, timer, crate, plane}`；**已无 need/built/unlocked**）。

## 雷区
- `index.html` 里 7 个游戏脚本（config/audio/character/world/cozy/airdrop/game）现在都带 `?v=14`，改完要 bump；加载顺序：cozy.js 与 airdrop.js 都在 world.js 之后、game.js 之前。
- **三关相关全部删干净**：`SF.LEVELS/getLevel/woodTotal` 不再存在；`world.js` 不再导出 `build/setCampReady/buildingRef`；`game.js` 没有 `pressBuild/placeBuilding/showWin/updateWinCamera`；`index.html` 没有 questCard/overlayWin/timer/levelList/freeRoamBtn/buildBtn/menuReplayBtn。以后加东西不要再引这些。
- 窄屏/横屏样式靠 `html.sf-narrow / sf-landscape / sf-landscape-sm`（`applyOrient()` 加），**别改回媒体查询**；`.free-mode` 类已删除（body 只加 `in-game`），自由岛布局是默认样式。横屏触屏默认镜头不能只看 `innerWidth<760`（横屏宽度 >760 会误判）。
- 强制旋转时 `window.innerWidth/innerHeight` 是物理视口，**游戏里所有视口尺寸用 `view.w/view.h`**；新加任何用 `clientX/Y` 或 `getBoundingClientRect` 算逻辑坐标的输入都要走 `toLogical`；`renderer.setSize`/`camera.aspect` 走 `view`。
- `cinema-mode` 在 `enterCinema` 加、`exitCinema`/`startLevel`/`backToMenu`/`teleport` 去（同时收起 `#freeCard`——现在由 CSS `.cinema-mode` 管）；`actHold` 在 `startLevel`/`backToMenu`/`openMenu`/blur/开始钓鱼/取消钓鱼 都要 `resetActHold()`。
- 自由挥砍：`pressAct` 持斧时不再建 chop job/自动走过去；`freeSwing` 命中帧按当前位置/朝向（`canWalkStraight` 必须为真，防隔水砍）；`state.chopFree/swingQueued/swingStyle/swingVar` 在 startLevel/teleport/splash/pressDrop/enterCinema 都清。
- `state.levelId='free'`，`level` 是 SF.FREE（`id:'free'` 字符串）：world/cozy 里别拿 `level.id` 做算术；`seedBase=31` 已写死。
- 水面/天空 shader：颜色 uniform 用 `Color.setRGB(r,g,b, THREE.SRGBColorSpace)`；结尾保留 `#include <tonemapping_fragment>` + `#include <colorspace_fragment>`。天空穹顶半径 240，相机 far 300；`scene.background = null`。
- 有机岸线只改视觉：`edgeR(θ)` 与水面 `shoreD` 同一套公式（半径传 `d.r`）；改系数两边一起改。
- 自由岛看海（cinema）：`updatePlaying` 早退，点屏幕/键盘/移动/提示条/摇杆都通过 `doInteract()` 退出；`startCharge/pressAct/pressDrop` 带 `state.cinema` 守卫。
- 自由岛互动点：栈桥互动在「入口」（`pierSeat - dir*3.0`），因为桥尽头在海里；`enterCinema` 才把角色放到桥尽头。P2 钓点=入口横向 1.6m，两者相距 1.6m 靠最近距离（1.9m 内）区分——改偏移/半径会改变谁被选中，测试要跟。
- P2 雷区：`cozy.update()` 返回事件数组 `{type:'fish-bite'|'fish-missed'}`，别当无返回值；`startFishing` 只设 `state.fishing=true`+yaw，移动/跳跃/点地/暂停/图鉴/换关/`teleport` 都要 `cancelFishing` 或清 state.fishing；`cozy.baseInfo(wood)` 只读，`baseBuild(wood)` 成功后由 game.js 扣 `state.wood -= cost.wood`（cozy 扣自己的 crops/fish）；`syncCozySave()` 在每次 P2 状态变化后调；`cozy.getSave()` 不含钓鱼临时状态；`createCozy` 需要 world.pierSeat（没有时 fishing spot 为 null）；`cozy.js` 顶层不能直接用 THREE（CozyLogic 需要 node vm 单测）。
- 图鉴：`openCollect(fromMenu)` 会 `state.paused=true` 并取消蓄力/钓鱼；`closeCollect` 从菜单进来时保持暂停、从 HUD 进来时恢复；`frame()` 在 paused 时直接渲染返回（图鉴内容更新靠打开时 `updateCollectUI`）。`#collectBtn` 只在 playing && !paused 生效；`#menuCollectBtn` 走暂停菜单。
- 存档：旧存档里的 `unlocked/best` 被忽略；`loadSave` 只读 `muted/seenHelp/cozy`；`SF.defaultSave()` 必须带 `cozy:null`。重置小岛（`resetFreeTasks`）**不**清 `save.cozy`（种菜/钓鱼/基地/图鉴跨局保留），但 `wood/stars/小岛小事` 每次回到岛上重置。
- 落水不再加 2 秒（`state.time` 只做提示轮换）；别恢复 `state.time += SF.RESPAWN_PENALTY`。
- 三档黏度始终开放：`refreshPresetButtons` 不加 locked/disabled；`#stickyBar` 没有未解锁文案。
- 手机 HUD：窄屏 `#freeCard` 左上（宽 `min(168px, calc(100vw - 218px))`），`#hintBar` 窄屏 top ≥112px，`#topRight` 含 starCount+collectBtn+muteBtn+menuBtn；横屏 `#freeCard` 与 hintBar 夹在 topRight/orientBtn 中间；图鉴面板 `.collect-panel` 可滚动。改卡片/提示条高度跑 `test-browser.mjs` 第 6/7/8 节重叠与 44px 检查。已知 320px 窄屏不支持（UI 队友只验到 360+）。
- `world.update()` 返回 `events` 数组（`mushroom`/`sign`），别丢；`predictLanding` 与 `updatePlaying` 空中段物理必须同步改；`resetFreeTasks()` 在 `startLevel` 里调；`markFreeTask` 只认自由岛；`test-browser` 5c 跳高台用满蓄力（`charge>=0.95`）否则边缘会差一点。
- P3 空投雷区：`SF.AirdropLogic` 不依赖 THREE（vm 单测）；`createAirdrop` 在 `startLevel` 之后创建，`disposeCozy()` 里一并 dispose（包含在 menu/backToMenu 路径）；`state.airdrop` **不进存档**（每次上岛从 idle+25s 重新开始，木箱/倒计时不保留）；开箱奖励的菜/鱼必须走 `cozy.grant` 再 `syncCozySave`，木头只加 `state.wood`（不持久化）；`airdrop.open()` 逻辑立刻置 `crate=null/phase='idle'`，视觉开箱动画 0.3s 还在场景里——交互判断只看 `cratePos()/getState()`，别按 mesh 可见性；箱子落点只用主岛 `heightAt===0` 半径 3.5~12，避让营地/树/菜地/出生点/斧子（`AVOID_*`），改地图/菜地/营地要复看落点测试；`airdropNow()` 在 `flying` 时返回 false（不重复触发）；视觉箱体是 `airdrop-crate` 下的 `airdrop-crate-body` 子层缩放，别把缩放加到逻辑坐标上。
- duang 雷区：character 的 `DUANG`/`SF.CHAR_DUANG` 只动视觉：torso 非均匀缩放绕脚底，手臂在 `armsRoot`（不吃 torso 缩放，斧子世界缩放必须恒 1）；新增 `ahogeRig` 呆毛是外形变化（不想要就删两行）；world 的 `DUANG_*` 只改物件 scale（树倒地/拾取表/坐标/事件不变）；`setLitBoost(1)` 0→1 会轻 kick 篝火一次；所有弹簧参数有名字；`reset()` 清 spring 抑制传送后落地脉冲。别把 duang 写进碰撞/世界坐标。
- 测试省 CPU：`game.js` 只在 `?lowcpu=1`（或 `?lowcpu=1&...`）时进低功耗（无抗锯齿/阴影、pixelRatio 1、`drawFrame()` 每 4 帧 render 一次，逻辑每帧）；`test-browser.mjs` 所有页面 URL 带 `?lowcpu=1` 且桌面→竖屏→横屏→旋转逐页串行、每页测完 close；不要同时开多个 WebGL 页面或与其他会话/队友并行跑浏览器测试（跑前查 headless chrome 进程）。
