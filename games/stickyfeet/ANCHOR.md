# stickyfeet · 黏脚小岛 · 锚点表
> 2026-12-14 重制（v2）。改这个游戏先读这一份。源码共约 3900 行（不含 vendor）。旧「黏脚走路原型」归档在 `games/stickyfeet-old/`（也在 git 历史里）。

## 一句话（什么游戏）
3D 小岛闯关：小探险家的脚会黏地，三档黏度（轻快 / 黏脚 / 超黏）决定走得快慢和蓄力跳远近。三关任务链都是「拿斧子 → 砍树（每棵 2 斧掉 2 根）→ 走近自动捡木头 → 回营地建成」，木头需求 4 / 6 / 8，关 3 建成的是灯塔。每关 3 颗海星可选收集；存最好成绩与解锁进度。

能玩：双击 `index.html`（本地 UMD three、贴图全 CanvasTexture / Shader 程序生成、无外部请求，需 WebGL）。音效 WebAudio 程序生成，可静音。

## 文件分工
| 文件 | 行数 | 管什么 |
|---|---|---|
| `index.html` | 681 | 页面骨架 + 全部 CSS + HUD/选关/结算/暂停 DOM；按顺序引入 `vendor/three.min.js`、src 下 5 个脚本（都带 `?v=2`） |
| `src/config.js` | 242 | 不依赖 THREE 的数据与纯逻辑：`PRESETS`、`JUMP`、`LEVELS`、地形查询 `terrainHeight`、`canWalkStraight`、`simJump`、`edgeTakeoff`、`defaultSave` |
| `src/audio.js` | 273 | `SF.Audio`：程序化 SFX + 海浪底噪 + 鸟叫；`chargeStart/Update/End`、`setMuted` |
| `src/character.js` | 640 | `SF.createCharacter`：探险家造型（帽子/围巾/背包/脸/鞋）、软绳腿、迈步与拉伸、蓄力环、拿斧子挂手 |
| `src/world.js` | 928 | `SF.createWorld`：岛屿/沙滩/高台/水面 shader/天空/云/树/斧子/星星/营地/房子/灯塔/花石灌木/粒子池/木头掉落拾取/树倒 |
| `src/game.js` | 1524 | 全部玩法逻辑：状态机、输入（键鼠/触摸/按钮）、镜头、蓄力跳物理、任务自动走近、落水复活、UI 刷新、存档、`window.__sticky` 调试口 |
| `docs/设计.md` | — | 设计一页纸：三档数值表、关卡数据、操作、验收 |
| `test-logic.mjs` | — | 纯逻辑测试（vm 跑 config.js）：跳距公式、关卡数据、门槛可达性 |
| `test-browser.mjs` | — | 无头浏览器实测：三关真实通关、跳沟/跳高台/跳远岛、落水、手机布局与触摸、存档 |
| `thumbnail.png` | 900×563 | 首页卡片缩略图 |

## 状态与主循环
- `state.phase`：`menu`（选关，3D 小岛慢绕作背景）→ `playing` → `won_pending`（建成动画 1.25s，镜头绕建筑）→ `won`（结算）；`state.paused` 是暂停面板。`game.js:80` 状态对象，`startLevel` 196，`frame` 1369。
- 每帧：`updatePlaying`（1067）→ `world.update`（788）→ `char.update`（427）→ 镜头（`updateCamera` 1325 / `updateWinCamera` 1347）→ 蓄力环 / 提示 / HUD → 太阳跟随 → render。
- 玩家运动（`updatePlaying` 1067）：地面 `tryGroundMove`（1236）按 `terrainHeight` 判水/台阶滑动；空中重力 16、水平 `AIR_SPEED×(0.45+0.55×蓄力)`、撞高台侧面挡水平；落水 `splash`（1035）扣 2 秒回 `lastSafe`。
- 任务：`pressAct`（836）/`pressBuild`（868）→ `state.job` → `updateJob`（973）直线自动走近；`canWalkStraight` 过不去就 toast 提示先跳。
- 跳跃：`startCharge`（772）→ `endCharge`（789）；`vy=(4.2+2.8×蓄力)×preset.jumpPow`。

## 想改什么 → 去哪
| 想改 | 去哪 |
|---|---|
| 三档黏度/步速/跳力 | `config.js:22-31`（PRESETS）；测试会按公式校跳距 |
| 跳跃手感 | `config.js:32-41`（JUMP：BASE/GAIN/GRAVITY/AIR_SPEED/CHARGE_TIME） |
| 关卡地形/树/星/营地/斧子坐标 | `config.js:42-146`（LEVELS）；改完跑 `test-logic.mjs`，水沟/高台宽度要对得上 |
| 落水罚时 | `config.js` `SF.RESPAWN_PENALTY`；`game.js:1035` splash |
| 角色外形/配色 | `character.js` 开头 `mat` 配色表（12-39 行）+ 身体/头/帽子/背包（60-160） |
| 腿软绳外观 | `character.js:309` radiusAt、`316` updateRope、`427` update 里的脚逻辑 |
| 角色/镜头参数 | `game.js:196` startLevel（默认 pitch 0.46 / dist 4.9，手机 5.6）；`bindCanvas` 641 拖拽转视角 |
| 砍树/掉木头/拾取 | `game.js:914` strike、`world.js:724` spawnLog、`749` updateLogs、`872` damageTree |
| 建房子/灯塔 | `world.js:471` makeHouse、`508` makeLighthouse、`550` build；`game.js:930` placeBuilding |
| 结算面板/镜头 | `game.js:1282` showWin、`1347` updateWinCamera；`index.html` #overlayWin |
| 提示文案 | `game.js:422` refreshHint + `config.js` 各关 `hints` |
| 音效 | `audio.js` 的 `SFX` 表（约 70-135 行） |
| 存档结构 | `config.js:241` defaultSave + `game.js:60` loadSave / 73 writeSave（localStorage key `stickyfeet.v2.save`） |

## 数值在哪
| 项 | 值 |
|---|---|
| 轻快/黏脚/超黏 | 步速 2.25 / 1.85 / 1.5；跳力 0.85 / 1.1 / 1.45；release 0.72 / 1.25 / 1.95；蓄力倍速 0.95 / 1.05 / 1.2 |
| 满蓄力跳距 | ≈1.49 / 1.93 / 2.54 m；跳高 ≈1.11 / 1.85 / 3.22 m |
| 关卡门槛 | 关 2 水沟 1.75 m（黏脚）；关 3 高台 1.5 m（黏脚）、远岛水沟 2.3 m（超黏） |
| 木头需求 | 4 / 6 / 8；树每棵 2 斧 → 6 / 8 / 10 根可用 |
| 走路/骨架 | BASE_HIP 0.66、SOCKET_DROP 0.18、FOOT_Y 0.06、REST 0.42；水哨兵 `WATER=-999`、水面 -0.05、MAX_STEP 0.35 |

## 测试
仓库根跑：
- `node games/stickyfeet/test-logic.mjs` — 59 项，纯逻辑（跳距/跳高公式、关卡数据、关卡门槛）。
- `node games/stickyfeet/test-browser.mjs` — 40 项，需要 playwright-core（`PLAYWRIGHT_CORE` 环境变量或常见路径）+ 本机 Chrome（`CHROME_PATH`）；无头实测三关通关、跳沟/高台/远岛、落水复活、手机竖屏布局与触摸、刷新后存档还在。找不到依赖会打印 SKIP 并 exit 0。

调试口：`window.__sticky`（`startLevel/restart/backToMenu/teleport/setPreset/pressAct/pressDrop/pressBuild/startCharge/endCharge/setYaw/setCamera/getState/getSave/terrainHeight/worldToScreen`）。
`window.SF` 是全部模块与关卡数据（`SF.LEVELS`、`SF.simJump`、`SF.edgeTakeoff` 等）。

## 雷区
- `index.html` 里 5 个脚本都带 `?v=2`，改完要 bump 版本号（本地 file:// 一般不吃缓存，线上会）。
- `src/config.js` 必须保持不依赖 THREE（`test-logic.mjs` 用 vm 直接加载）；纯逻辑改动先跑它。
- 关卡门槛（水沟宽度/高台高度）和 `PRESETS`/`JUMP` 是算在一起的：动任何一边都要重跑 `test-logic.mjs`，别只靠手感。
- 木头掉落落水会回到树脚（`world.js:749` 附近），`need` 必须 ≤ 树总数×2；改树的数量/位置记得跑测试（检查树都在陆地、营地可达）。
- 锁住的黏度档按钮**不能设 `disabled`**（否则点了没提示）；用 `.locked` + `applyPreset` 里 toast。
- 角色 `rig` 只是身体；脚、绳、光环是场景里的独立 mesh，显隐要通过 `char.setVisible()`，别只改 `rig.visible`。
- 换关时先 `world.dispose()`；若斧子正挂在角色手上，`game.js` 会先把它从手上摘掉再加入新世界。
- 存档只在 `placeBuilding` 时写（最好成绩取最小、星星取最大、解锁下一关）。
- HUD 里苹果/安卓安全区已留 `env(safe-area-inset-*)`；手机断点 760px，`#hintBar` 的 top 是躲开 #questCard 的，改 quest 高度要一起看 `test-browser.mjs` 的重叠检查。
