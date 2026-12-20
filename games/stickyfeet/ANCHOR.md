# stickyfeet · 黏脚小岛 · 锚点表
> 2026-12-14 重制（v2）；2026-12-20 氛围扩图 + 细节轮 + 自由岛/昼夜/有机地形重写。改这个游戏先读这一份。源码共约 5300 行（不含 vendor）。旧「黏脚走路原型」归档在 games/stickyfeet-old/（也在 git 历史里）。

## 一句话（什么游戏）
3D 小岛：小探险家的脚会黏地，三档黏度（轻快 / 黏脚 / 超黏）决定走得快慢和蓄力跳远近。
- **自由岛**（默认入口「随便逛逛」）：不赶任务、无计时——砍树、跳岛、捡 6 颗海星、在栈桥看海（慢镜头）、摇摇木马；**300 秒走完一轮昼夜**（白天→黄昏→星夜→清晨），夜里提灯/篝火/萤火虫亮起来。
- **3 个小关卡**（可选）：拿斧子 → 砍树 → 回营地建成；木头需求 4/6/8，关 3 建灯塔；每关 3 颗海星；存最好成绩与解锁进度。

能玩：双击 `index.html`（本地 UMD three、贴图全 CanvasTexture / Shader 程序生成、无外部请求，需 WebGL）。音效、海浪、轻尤克里里 BGM 都是 WebAudio 程序生成，可静音。

## 文件分工
| 文件 | 行数 | 管什么 |
|---|---|---|
| `index.html` | 875 | 页面骨架 + 全部 CSS + HUD/选关/结算/暂停 DOM；自由岛按钮 `#freeRoamBtn`；`.free-mode` 隐藏任务卡/计时；`.cinema-mode` 看海收起操作 HUD；手机横屏 HUD 重排 + 左下摇杆 `#joy`；脚本带 `?v=9` |
| `src/config.js` | 371 | 不依赖 THREE 的纯数据：`PRESETS`、`JUMP`、`SWING`、`CHAR_SCALE`、`LEVELS`（3 关）、`SF.FREE`（自由岛：4 岛/10 树/6 星，worldLimit 26）、`SF.TOD_KEYS`+`SF.timePalette(tod)`（昼夜调色板：太阳/月亮、光色光强、雾、天空三段色、水色、云色、night）、地形查询、跳跃预测、`defaultSave` |
| `src/audio.js` | 419 | `SF.Audio`：程序化 SFX（`swing` 风声/`chop` 随机音高/`squeak` 木马/`step` 等）+ 海浪底噪 `startHiss` + 涌浪 `startSurf` + 鸟叫 + 尤克里里 BGM（`UKE`/`scheduleMusic`/`startMusic`）；`setMuted` 控 master |
| `src/character.js` | 723 | `SF.createCharacter`：探险家造型、软绳腿（按 `CHAR_SCALE` 缩）、蓄力环、拿斧子、三拍挥砍（起手→劈下→收势）+ `swingFx` 拖尾 + 围巾飘 |
| `src/world.js` | 1934 | `SF.createWorld`：有机岸线岛屿（`edgeR` + 自制 disc/strip/wall）、沙滩/湿沙/高台、天空穹顶 shader（渐变+日月+星）、水面 shader（浅水/岸线泡沫/焦散/月光波光/夜晚压暗）、云与低云、海鸥、树/灌木（平滑球团）、营地、提灯、猫、篝火、篝火/窗台花箱小屋、灯塔、木栈道+小船+`pierSeat`、摇摇马+`rockHorse`、路牌、踏脚石、蘑菇、海星、贝壳、蝴蝶、萤火虫、风摆、粒子池、木头掉落、`setPalette` |
| `src/game.js` | 1918 | 玩法与流程：状态机、输入（键盘/画布/摇杆 `bindJoystick`→`inputAxis`、按住砍 `actHold`）、镜头（跟拍/结算/看海慢镜头 `updateCinemaCamera`）、`applyEnvironment(pal)` 把调色板套到 hemi/sun/fog/world、蓄力跳、任务、挥砍命中帧、自由岛互动（`updateFreeInteract`/`doInteract`/`enterCinema`/`exitCinema`）、UI、存档、`window.__sticky` |
| `docs/设计.md` | — | 设计一页纸 + 第 8/9/10 节（氛围/细节/自由岛与昼夜）+ 第 11 节自由挥砍 + 第 12 节手机横屏/摇杆 |
| `test-logic.mjs` | — | 59 项纯逻辑（vm 跑 config.js） |
| `test-browser.mjs` | — | 67 项无头浏览器实测：三关通关/跳跃/落水/存档/手机竖屏布局 + 自由岛进入/自由挥砍（空挥+劈树）/看海（收起 HUD）/摇木马 + 手机横屏布局/摇杆走路/按住连劈 |
| `thumbnail.png` | 900×563 | 首页卡片缩略图 |

## 状态与主循环
- `state.phase`：`menu`（选关，自由岛同款下午小岛慢绕）→ `playing` →（关卡才有 `won_pending`→`won`）；`state.paused` 暂停。`state.levelId` 可为 1/2/3 或 `'free'`；`state.tod` 昼夜时刻（关卡固定 0.22，自由岛从 0.24 起每帧 +dt/300 循环）。
- 每帧 `frame()`：`updatePlaying` → `world.update(dt, time, state)` → `char.update` → 镜头（`updateCinemaCamera` / `updateWinCamera` / `updateCamera`）→ `pulseChargeUI`/`refreshHint`/`updateHUD` → 自由岛 tod 递增 → `applyEnvironment(SF.timePalette(state.tod))` → render。`updateMenu` 里固定 0.22 调色板。
- 玩家运动：`updatePlaying` 里地面 `tryGroundMove` 按 `terrainHeight` 判水/台阶滑动；空中重力 16、水平 `AIR_SPEED×(0.45+0.55×蓄力)`；落水 `splash` 扣 2 秒回 `lastSafe`。`state.cinema` 为真时 updatePlaying 早退（只走时间/互动提示），镜头走 `updateCinemaCamera`，点屏幕/点提示条/按 E/摇杆/移动键都通过 `doInteract()`→`exitCinema()`；进入时 body 加 `.cinema-mode` 收起操作 HUD。
- 任务（仅关卡）：`pressAct`/`pressBuild` → `state.job` → `updateJob` 直线走近。
- 挥砍：`startSwing(tree, free)`（只起手+swing 风声 + 随机姿态 `swingStyle/swingVar`）→ `updatePlaying` 里过了 `SWING.HIT_AT` 调 `resolveChopHit`；`chopT` 归零后若 `swingQueued` 自动接 `freeSwing()`，否则 job 砍树由 `updateJob` 接下一斧。**自由挥砍**：`pressAct`（E / 砍 按钮）持斧时原地 `freeSwing()`，不走路不建 job；2.2m 内可走到的树自动转身，命中帧 `findTreeInFront(2.3, dot≥0.2)` 找到才劈；空挥就是空挥（只有风声）。
- 跳跃：`startCharge` → `endCharge`；`vy=(4.2+2.8×蓄力)×preset.jumpPow`。

## 想改什么 → 去哪
| 想改 | 去哪 |
|---|---|
| 三档黏度/步速/跳力 | `config.js` `SF.PRESETS`；测试按公式校跳距 |
| 跳跃手感 | `config.js` `SF.JUMP` |
| 关卡地形/树/星坐标 | `config.js` `LEVELS`；改完跑 `test-logic.mjs` |
| 自由岛地形/树/星/提示 | `config.js:156` `SF.FREE`（main r=15 + 高台 r=4 + 溪岛 r=4.6 沟 1.75 + 远岛 r=3.8 沟 2.3；6 星/10 树/全 3 档） |
| 昼夜颜色/节奏 | `config.js:298` `SF.TOD_KEYS`（关键帧：t=0 白天/0.30 金黄昏/0.44 日落/0.54 暮/0.64~0.84 夜/0.93 清晨/1.0 白天）；插值 `SF.timePalette`（349）；周期时长在 `game.js` 的 `rawDt / 300` |
| 角色外形/配色 | `character.js` 开头 `mat`；身体/头/帽/背包/软绳/脚 |
| 角色大小 | `config.js:13` `SF.CHAR_SCALE = 0.72`（rig/脚/绳/光环/拖尾/REST/释放距离按 K 缩；手持斧头 ×1/K 保持世界大小） |
| 挥砍节奏/动作 | `config.js:45` `SF.SWING`（DUR 0.44 / HIT_AT 0.22）；`game.js` `pressAct`→`freeSwing()`（原地自由挥：`nearestTreeInReach(2.2)` 自动转身、`findTreeInFront(2.3, 0.2)` 命中帧判定、连按 `swingQueued` 接刀；点树/`updateJob` 仍走 `strike(tree)` job 砍）；姿态 `character.js`「挥砍姿态」段（直劈/斜抡两种 + `swingVar` 随机偏摆）；拖尾 `swingFx`；命中 `resolveChopHit` |
| 角色/镜头参数 | `game.js:204` `startLevel`（pitch 0.46）；`defaultCamDist`（桌面 7.0 / 手机 8.2；横屏触屏也按手机，靠 `detectTouchUI()` + 视口高度判）；捏合/滚轮 clamp 3.0–12 |
| 手机横屏布局/摇杆 | `index.html`「手机横屏」media query（`(orientation: landscape) and (max-height: 560px) and (hover: none) and (pointer: coarse)`，含 640px 以下再压缩）；`#joy`/`#joyKnob` + `game.js` `bindJoystick`/`inputAxis`/`resetJoy`；摇杆相对镜头方向走路（同 `camDirFromKeys`），只认第一根 pointer |
| 按住【砍】连劈 | `game.js` `actHold`：`actBtn` pointerdown 记 id + `on = held==='axe'`，`updatePlaying` 里 `actHold.on && !charging && chopT<=0` 自动 `freeSwing()`；松手/失焦/暂停/换关 `resetActHold()`。只对按住时已持斧生效（按住【拿】不会到斧子后自动砍） |
| 看海收起 HUD | `index.html` `.cinema-mode` CSS（隐藏/禁用 `#stickyBar`/`#actions`/`#joy`/`#topRight`，只留 `#hintBar`）；`game.js` `enterCinema`/`exitCinema`/`startLevel`/`backToMenu`/`teleport` 同步 `body.classList.toggle('cinema-mode')`；`handleTap` 在 cinema 时直接 `doInteract()` 起身 |
| 自由岛互动 | `game.js:1135` `updateFreeInteract`（栈桥入口 = pierSeat - dir*3.0 起 1.9m；木马 1.9m）、`1167` `enterCinema`/`1199` `exitCinema`/`1209` `updateCinemaCamera`；木马摇晃在 `world.js` `rockHorse` + update 里的 `horseRock` |
| 天空/光照/雾 | `game.js:1503` `applyEnvironment`（hemi/sun/fog 颜色与位置→world.setPalette）；`world.js:179` 天空穹顶 shader（`skyUniforms`：三段色/太阳/月亮/星星）；`world.js:1873` `setPalette` |
| 水面 | `world.js:255` `waterUniforms` + `waterMat`（顶点波 waveH / 解析法线 / `shoreD` 有机岸线浅水 / 焦散 / 岸线泡沫线与浪线 / 波光 / `uNight` 夜晚压暗）；`shoreD` 与 `edgeR`（386）同一套角向正弦，改岸线两边一起改 |
| 有机岸线/岛体 | `world.js:386` `edgeR`（角向 ±a 起伏，r15→最多 ±0.4）；`makeDiscGeo`/`makeStripGeo`/`makeWallGeo`；碰撞仍是圆 r（视觉起伏 ≤ 0.4，地标都离边够远） |
| 装饰摆设 | `world.js` 装饰区（`reserved`/`scatter`）：木栈道+小船+`pierSeat`（1081）、贝壳、海星、歪路牌、摇摇马、猫（1214）、篝火（1278）、踏脚石、蘑菇、蝴蝶、萤火虫（1522）。都不进 `pickList`/`groundMeshes` |
| 音效/海浪/BGM | `audio.js` `SFX`（74 起，含 `swing`/`squeak`/`chop`）；涌浪 `startSurf`（188 附近）；BGM `UKE`（260 起）/`scheduleMusic`/`startMusic`（接 master，静音一起关） |
| 建房子/灯塔 | `world.js` `makeHouse`（窗台花箱/石阶/门把手）、`makeLighthouse`、`build`；`game.js` `placeBuilding` |
| 结算/提示/UI | `game.js` `showWin`/`refreshHint`（自由岛有自己的提示分支+`can-interact` 可点）/`updateHUD`（自由岛只刷星数）；`index.html` `.free-mode` CSS |
| 自由挥砍 | `game.js` `pressAct`（持斧时 `job=null` → `freeSwing()`）、`freeSwing()`、`nearestTreeInReach`、`findTreeInFront`、`resolveChopHit` 里 `state.chopFree` 分支；`character.js` 的 `style === 1` 斜抡姿态；`getState().swinging` 给测试用 |
| 存档结构 | `config.js` `SF.defaultSave` + `game.js` `loadSave`/`writeSave`（localStorage key `stickyfeet.v2.save`） |

## 数值在哪
| 项 | 值 |
|---|---|
| 轻快/黏脚/超黏 | 步速 2.25/1.85/1.5；跳力 0.85/1.1/1.45；release 0.72/1.25/1.95；蓄力倍速 0.95/1.05/1.2 |
| 满蓄力跳距 | ≈1.49/1.93/2.54 m；跳高 ≈1.11/1.85/3.22 m |
| 关卡地形 | 关 1 单岛 r=14；关 2 8.2+5.8（沟 1.75）；关 3 9.4+3.4+4.2（远岛沟 2.30）；worldLimit 20/19/20 |
| 自由岛 | main r=15 (0,0)；高台 r=4 y=1.5 (7.4,-4.2)；溪岛 r=4.6 (-12.81,17.08) 沟 1.75；远岛 r=3.8 (16.88,12.66) 沟 2.3；worldLimit 26；6 星/10 树 |
| 镜头 | 桌面 7.0 / 手机 8.2，pitch 0.46；缩放 3.0–12；选关绕岛 rad 19.5 h 6.8；结算 7.6（灯塔 10.5） |
| 挥砍 | DUR 0.44s，HIT_AT 0.22s；两斧一棵树 |
| 昼夜 | 自由岛 300s 一圈，起始 tod=0.24；关卡固定 tod=0.22；夜 = night≥0.72（提灯/篝火/萤火虫/星星） |
| 角色/骨架 | BASE_HIP 0.66、SOCKET_DROP 0.18、FOOT_Y 0.06、REST 0.42；整体 ×0.72；水面网格 y=-0.065 |

## 测试
- `node games/stickyfeet/test-logic.mjs` — 59/0。
- `node games/stickyfeet/test-browser.mjs` — 67/0（需 playwright-core + Chrome，找不到会 SKIP）：三关通关/跳沟高台远岛/落水存档/手机竖屏布局 + 自由岛进入/隐藏任务卡/三档开放/栈桥看海进入与 HUD 收起/点提示条起身/摇木马/回选关 + 手机横屏 844×390 布局/摇杆走路/自由岛横屏/按住连劈/点屏幕起身。桌面 page 在 5b 后关闭，省得两个 WebGL 页面抢软件渲染 CPU 导致后面超时。
调试口 `window.__sticky` 新增：`interact`（触发当前互动）、`freeSpots()`（pier/horse 坐标）、`setTod(t)`；`getState()` 带 `free/cinema/interact/tod/cam/joy`。

## 雷区
- `index.html` 里 5 个脚本都带 `?v=9`，改完要 bump。
- 手机横屏样式只对触屏横屏生效（media query 带 `(hover: none) and (pointer: coarse)`，不要删）；横屏 HUD/摇杆位置改完跑 `test-browser.mjs` 第 6/7 节的重叠与 44px 检查。横屏触屏的默认镜头距离不能只看 `innerWidth < 760`（横屏宽度 > 760，会误判桌面）。
- `cinema-mode` 类在 `enterCinema` 加、`exitCinema`/`startLevel`/`backToMenu`/`teleport` 去；`actHold` 在 `startLevel`/`backToMenu`/`openMenu`/blur 都要 `resetActHold()`，别留吸住的连劈。
- **自由挥砍**：`pressAct` 持斧时不再建 chop job/自动走过去；`freeSwing` 命中帧按当前位置/朝向判定（防止隔水砍：`canWalkStraight` 必须为真），别改回「按一下自动找远处的树」。`state.chopFree/swingQueued/swingStyle/swingVar` 在 startLevel/teleport/splash/pressDrop/enterCinema 都要清。测试的 `chopTree` 已改成连按 `pressAct` 接力（0.44s 一刀），别改回只按一次。
- 自由岛 `state.levelId='free'`，`level.id` 是字符串 `'free'`：`world.js` 里种子/海鸥半径/踏脚石相位用 `seedBase = level.free ? 31 : level.id`，蝴蝶数量单独判断——**别再直接拿 `level.id` 算数**（会 NaN）。`level.id === 1/2/3` 的分支不受影响。
- 水面/天空 shader 是 ShaderMaterial：颜色 uniform 用 `Color.setRGB(r,g,b, THREE.SRGBColorSpace)` 送线性色；结尾必须保留 `#include <tonemapping_fragment>` + `#include <colorspace_fragment>`（现在 NoToneMapping，改色调映射时一起看）。
- 天空穹顶（半径 240，相机 far 300）取代 `scene.background`；`scene.background = null`。天空颜色只在 `setPalette` 更新，关卡里每帧也走 `applyEnvironment(0.22)`。
- 有机岸线只改**视觉**（gr/沙/湿沙/侧壁用 `edgeR(θ)`），碰撞仍是圆 `d.r`；水面 `shoreD` 用同一套公式（半径传 d.r 不是 d.r+0.72）。改 `edgeR` 系数要同步 GLSL 的 `shoreD`。
- 自由岛看海（cinema）：`state.cinema` 为真时 updatePlaying 早退，键盘/移动/提示条都通过 `doInteract()` 退出；`startCharge/pressAct/pressDrop` 都带 `state.cinema` 守卫；`pressBuild` 在 `lv.free` 直接 return（自由岛不盖房、不写存档）。
- 自由岛互动点：栈桥互动判断在「入口」（`pierSeat - dir*3.0`），因为桥尽头在海里（碰撞是水）；`enterCinema` 才把角色放到桥尽头并重置 feet/相机。
- 挥砍伤害在 `resolveChopHit` 里结算，别在 `strike` 直接 damageTree；`state.chopT/chopDur/chopTree/chopHit` 在 startLevel/teleport/splash/pressDrop 都要清；姿态依赖 `charState.chop`（0~1，-1 没砍），`idleCharState` 带 `chop:-1`。
- `src/config.js` 不依赖 THREE；关卡门槛和 `PRESETS`/`JUMP` 绑定，动一边跑 `test-logic.mjs`。
- 木头掉落落水回树脚；`need ≤ 树数×2`；改树位置跑测试。
- 锁住的黏度按钮不能 `disabled`（用 `.locked` + applyPreset toast）。
- 角色 `rig` 只是身体；脚/绳/光环是场景独立 mesh，显隐走 `char.setVisible()`。
- 换关先 `world.dispose()`；斧子挂手上要先摘。
- 装饰/猫/篝火/蝴蝶等纯装饰不要进 `pickList`/`groundMeshes`；散布用 `reserved` 避让。
- 扩关卡地形保持沟宽 1.75 / 2.30；测试写死的是相对坐标。
- 手机 HUD：自由模式 `.free-mode #hintBar` 在 66px（没有任务卡）；关卡里 hintBar top 192px 躲任务卡，改 quest 高度要看 test-browser 重叠检查。
