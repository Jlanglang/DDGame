# stickyfeet · 黏脚小岛 · 锚点表
> 2026-12-14 重制（v2）；2026-12-20 氛围扩图 + 细节轮 + 自由岛/昼夜/有机地形重写；2026-12-21 P1 自由岛收集闭环/落点预览/镜头遮挡/夜间/小互动；2026-12-21 手机横竖屏切换按钮（整页旋转强制横/竖屏）。改这个游戏先读这一份。旧「黏脚走路原型」归档在 games/stickyfeet-old/（也在 git 历史里）。

## 一句话（什么游戏）
3D 小岛：小探险家的脚会黏地，三档黏度（轻快 / 黏脚 / 超黏）决定走得快慢和蓄力跳远近。
- **自由岛**（默认入口「随便逛逛」）：不赶任务、无计时——左上「小岛小事」6 件清单（砍树/跳岛/看海/摇木马/找猫/烤火）+ 6 颗海星（集齐放烟花、点亮小岛）；看海慢镜头、摇木马、摸猫（会跟着走）、烤火、踩蘑菇/晃路牌；**300 秒走完一轮昼夜**，夜里提灯/篝火/萤火虫/月光带/火星亮起来。
- **3 个小关卡**（可选）：拿斧子 → 砍树 → 回营地建成；木头需求 4/6/8，关 3 建灯塔；每关 3 颗海星；存最好成绩与解锁进度。

能玩：双击 `index.html`（本地 UMD three、贴图全 CanvasTexture / Shader 程序生成、无外部请求，需 WebGL）。音效、海浪、轻尤克里里 BGM 都是 WebAudio 程序生成，可静音。

## 文件分工
| 文件 | 行数 | 管什么 |
|---|---|---|
| `index.html` | 999 | 页面骨架 + 全部 CSS + HUD/选关/结算/暂停 DOM；自由岛按钮 `#freeRoamBtn` + 小岛小事清单 `#freeCard`；`.free-mode` 隐藏任务卡/计时；`.cinema-mode` 看海收起操作 HUD；手机横屏 HUD 重排 + 左下摇杆 `#joy`；横竖屏切换按钮 `#orientBtn`；窄屏/横屏样式靠 `html.sf-narrow` / `html.sf-landscape` / `html.sf-rot-cw|ccw` class（不是媒体查询）；脚本带 `?v=11` |
| `src/config.js` | 371 | 不依赖 THREE 的纯数据：`PRESETS`、`JUMP`、`SWING`、`CHAR_SCALE`、`LEVELS`（3 关）、`SF.FREE`（自由岛：4 岛/10 树/6 星，worldLimit 26）、`SF.TOD_KEYS`+`SF.timePalette(tod)`（昼夜调色板：太阳/月亮、光色光强、雾、天空三段色、水色、云色、night）、地形查询、跳跃预测、`defaultSave` |
| `src/audio.js` | 431 | `SF.Audio`：程序化 SFX（`swing` 风声/`chop` 随机音高/`squeak` 木马/`boing` 蘑菇/`meow` 猫/`creak` 路牌/`step` 等）+ 海浪底噪 `startHiss` + 涌浪 `startSurf` + 鸟叫 + 尤克里里 BGM；`setMuted` 控 master |
| `src/character.js` | 723 | `SF.createCharacter`：探险家造型、软绳腿（按 `CHAR_SCALE` 缩）、蓄力环、拿斧子、三拍挥砍（起手→劈下→收势）+ `swingFx` 拖尾 + 围巾飘 |
| `src/world.js` | 2169 | `SF.createWorld`：有机岸线岛屿、天空/水面 shader（新增月光带）、营地和猫/篝火/路牌/摇摇马/栈桥、猫跟随 `petCat`、篝火火星 `embers`+`pokeCampfire`、烟花 `burstFirework`、踩蘑菇弹跳、路牌晃、萤火虫跟随+`setLitBoost`；`update()` 返回装饰事件 `events`（`mushroom`/`sign`）；`setPalette` |
| `src/game.js` | 2318 | 玩法与流程：状态机、输入（键盘/画布/摇杆 `bindJoystick`→`inputAxis`、按住砍 `actHold`）、横竖屏 `computeView`/`applyOrient`/`toLogical`（逻辑视口 + 整页旋转）、镜头 `updateCamera`（含地形/树冠遮挡自动收近）、`predictLanding`/`landPreview` 落点预览、小岛小事 `freeTasks`/`markFreeTask`/`updateFreeCardUI`、6 星庆祝 `startFreeStarCelebration`、自由岛互动（栈桥/木马/猫/篝火）、UI、存档、`window.__sticky` |
| `docs/设计.md` | — | 设计一页纸 + 第 8/9/10 节（氛围/细节/自由岛与昼夜）+ 第 11 节自由挥砍 + 第 12 节手机横屏/摇杆 + 第 13 节 P1 自由岛收集/落点/镜头/夜间/小互动 |
| `test-logic.mjs` | — | 59 项纯逻辑（vm 跑 config.js） |
| `test-browser.mjs` | — | 96 项无头浏览器实测：三关通关/跳跃/落水/存档/手机竖屏及自由岛清单布局 + 自由岛自由挥砍/看海/摇木马/小岛小事 6 项/6 星庆祝/落点预览/镜头遮挡/蘑菇路牌 + 手机横屏布局/摇杆/按住连劈/看海点屏起身 + 横竖屏切换按钮（竖屏→强制横屏旋转/点地/摇杆/切回/刷新保留，横屏→强制竖屏） |
| `thumbnail.png` | 900×563 | 首页卡片缩略图 |

## 状态与主循环
- `state.phase`：`menu`（选关，自由岛同款下午小岛慢绕）→ `playing` →（关卡才有 `won_pending`→`won`）；`state.paused` 暂停。`state.levelId` 可为 1/2/3 或 `'free'`；`state.tod` 昼夜时刻（关卡固定 0.22，自由岛从 0.24 起每帧 +dt/300 循环）。
- 每帧 `frame()`：`updatePlaying` → `world.update(dt, time, state)`（返回 `events`：`mushroom`→`boing`、`sign`→`creak`）→ `char.update` → 镜头（`updateCinemaCamera` / `updateWinCamera` / `updateCamera`）→ `pulseChargeUI`/`refreshHint`/`updateHUD`/`updateLandPreview` → 自由岛 tod 递增 → `applyEnvironment(SF.timePalette(state.tod))` → render。`updateMenu` 里固定 0.22 调色板。
- 玩家运动：`updatePlaying` 里地面 `tryGroundMove` 按 `terrainHeight` 判水/台阶滑动；空中重力 16、水平 `AIR_SPEED×(0.45+0.55×蓄力)`；落水 `splash` 扣 2 秒回 `lastSafe`。`state.cinema` 为真时 updatePlaying 早退（只走时间/互动提示），镜头走 `updateCinemaCamera`，点屏幕/点提示条/按 E/摇杆/移动键都通过 `doInteract()`→`exitCinema()`；进入时 body 加 `.cinema-mode` 收起操作 HUD。
- 任务（仅关卡）：`pressAct`/`pressBuild` → `state.job` → `updateJob` 直线走近。
- 挥砍：`startSwing(tree, free)`（只起手+swing 风声 + 随机姿态 `swingStyle/swingVar`）→ `updatePlaying` 里过了 `SWING.HIT_AT` 调 `resolveChopHit`；`chopT` 归零后若 `swingQueued` 自动接 `freeSwing()`，否则 job 砍树由 `updateJob` 接下一斧。**自由挥砍**：`pressAct`（E / 砍 按钮）持斧时原地 `freeSwing()`，不走路不建 job；2.2m 内可走到的树自动转身，命中帧 `findTreeInFront(2.3, dot≥0.2)` 找到才劈；空挥就是空挥（只有风声）。
- 跳跃：`startCharge` → `endCharge`；`vy=(4.2+2.8×蓄力)×preset.jumpPow`。蓄力时 `predictLanding()` 按同一套物理（方向读 `inputAxis()`，没输入沿角色朝向）预测落点，`landPreview` 圆环显示在落点（落水变红）；`charge` 满/起跳/暂停/换关会收起。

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
| 手机横屏布局/摇杆 | `index.html` `html.sf-landscape` / `html.sf-landscape-sm` 规则（JS 在 `computeView` 里判：触屏 + 物理横屏 + 高 ≤560，宽 ≤640 再压缩）；`#joy`/`#joyKnob` + `game.js` `bindJoystick`/`inputAxis`/`resetJoy`；摇杆相对镜头方向走路（同 `camDirFromKeys`），只认第一根 pointer |
| 横竖屏切换按钮 | `index.html` `#orientBtn`（`on-touch` 才显示，`body.in-game` 时挪到右上状态栏下面）+ `html.sf-rot-cw` / `html.sf-rot-ccw` 整页旋转 CSS（`--sf-vw/--sf-vh` 物理视口）；`game.js` `readOrientPref`/`isHandheld`/`computeView`/`toLogical`/`syncOrientBtn`/`applyOrient`；按钮点击在 `bindButtons`：`orientPref = view.landscape ? 'portrait' : 'landscape'` 存 `localStorage['stickyfeet.v2.orient']` 再 `onResize()`；竖屏按「横屏」→ 物理竖屏 + `landscape` 强制 → `rot='cw'`、逻辑视口 844×390；横屏按「竖屏」→ `rot='ccw'` |
| 按住【砍】连劈 | `game.js` `actHold`：`actBtn` pointerdown 记 id + `on = held==='axe'`，`updatePlaying` 里 `actHold.on && !charging && chopT<=0` 自动 `freeSwing()`；松手/失焦/暂停/换关 `resetActHold()`。只对按住时已持斧生效（按住【拿】不会到斧子后自动砍） |
| 看海收起 HUD | `index.html` `.cinema-mode` CSS（隐藏/禁用 `#stickyBar`/`#actions`/`#joy`/`#topRight`，只留 `#hintBar`）；`game.js` `enterCinema`/`exitCinema`/`startLevel`/`backToMenu`/`teleport` 同步 `body.classList.toggle('cinema-mode')`；`handleTap` 在 cinema 时直接 `doInteract()` 起身 |
| 自由岛互动 | `game.js` `updateFreeInteract`（都按最近 1.9m 选：栈桥入口 = pierSeat - dir*3.0、木马、猫 `world.catPos`、篝火 `world.campfirePos`）、`doInteract`（木马→`rockHorse`+记清单；猫→`petCat`+`meow`；火→`pokeCampfire`+记清单）、`enterCinema`/`exitCinema`/`updateCinemaCamera` |
| 小岛小事清单 / 6 星庆祝 | `index.html` `#freeCard`（6 个 `.fc-item[data-task]`，竖屏/横屏/桌面都有各自布局）；`game.js` `FREE_TASK_LABELS`/`updateFreeCardUI`/`resetFreeTasks`/`markFreeTask`/`startFreeStarCelebration`；触发：砍倒树 `resolveChopHit`、看海 `enterCinema`、木马/猫/火 `doInteract`、靠近猫 <2.1m、落地岛索引变化（`islandIndexOf` vs `state.lastIsland`）、星星收满；`world.setLitBoost(1)`+烟花 |
| 蓄力落点预览 | `game.js` `predictLanding()`（几何/物理与 `updatePlaying` 空中段一致，含 worldLimit 和落水判断）、`updateLandPreview()`；场景 `landPreview` 组（`landRing`+`landDot`）；`getState().preview`；`cancelCharge`/`endCharge`/`splash`/`startLevel`/`teleport` 要收起 |
| 镜头遮挡 | `game.js` `updateCamera`：`camReady=false` 时 `camTarget` 直接贴 `lookAt`（不滑）；从目标到期望镜头沿 0.22m 步进，遇地形 `heightAt+0.18 > 线高` 或活树树冠圆柱（半径 0.9、高 0.45~2.65）就收近到遮挡前（最小 0.12 倍）；`getState().camActual` |
| 夜间氛围 | `world.js` 水面 shader 新增 `moonBand`（月光带，用 `uSunDir`/`uSunCol`/`uNight`）；篝火火星池 `embers` + `spawnEmber`（`campfireBoost` 烤火时更旺）；夜空烟花池 `fireworks`/`burstFirework`（48 颗 4 色）；10 只以后萤火虫 `follow` 绕玩家转；`litBoost` 同步提灯/篝火/萤火虫 |
| 小互动 | `world.js`：`mushrooms` 靠近 0.44m 弹跳 + `burstSparkle` + 事件 `mushroom`；`signGroup` 靠近 0.72m 晃 + 事件 `sign`；`petCat` 让猫跟随（2.3m/s、地形台阶差 >0.6 不跟）；`pokeCampfire` 加旺+火星；事件由 `frame()` 播 `boing`/`creak`，`getState().decor` 计数 |
| 天空/光照/雾 | `game.js:1503` `applyEnvironment`（hemi/sun/fog 颜色与位置→world.setPalette）；`world.js:179` 天空穹顶 shader（`skyUniforms`：三段色/太阳/月亮/星星）；`world.js:1873` `setPalette` |
| 水面 | `world.js:255` `waterUniforms` + `waterMat`（顶点波 waveH / 解析法线 / `shoreD` 有机岸线浅水 / 焦散 / 岸线泡沫线与浪线 / 波光 / `uNight` 夜晚压暗）；`shoreD` 与 `edgeR`（386）同一套角向正弦，改岸线两边一起改 |
| 有机岸线/岛体 | `world.js:386` `edgeR`（角向 ±a 起伏，r15→最多 ±0.4）；`makeDiscGeo`/`makeStripGeo`/`makeWallGeo`；碰撞仍是圆 r（视觉起伏 ≤ 0.4，地标都离边够远） |
| 装饰摆设 | `world.js` 装饰区：木栈道+小船+`pierSeat`、贝壳、海星、歪路牌（`signGroup`/`signPos`，可晃）、摇摇马、猫（`catPos`，可摸会跟）、篝火（`campfirePos`，可烤）、踏脚石、蘑菇（`mushrooms`，可踩）、蝴蝶、萤火虫（后 6 只跟玩家）。都不进 `pickList`/`groundMeshes`；`mushroomSpots`/`decorCounts` 供测试 |
| 音效/海浪/BGM | `audio.js` `SFX`（含 `swing`/`squeak`/`chop`/`boing`/`meow`/`creak`）；涌浪 `startSurf`；BGM `UKE`/`scheduleMusic`/`startMusic`（接 master，静音一起关） |
| 建房子/灯塔 | `world.js` `makeHouse`（窗台花箱/石阶/门把手）、`makeLighthouse`、`build`；`game.js` `placeBuilding` |
| 结算/提示/UI | `game.js` `showWin`/`refreshHint`（自由岛有自己的提示分支+`can-interact` 可点）/`updateHUD`（自由岛只刷星数）/`updateFreeCardUI`；`index.html` `.free-mode` CSS + `#freeCard` |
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
- `node games/stickyfeet/test-browser.mjs` — 96 项（需 playwright-core + Chrome，找不到会 SKIP）：三关通关/跳沟高台远岛/落水存档/手机竖屏布局 + 自由岛进入/隐藏任务卡/三档开放/栈桥看海进入与 HUD 收起（含 freeCard）/点提示条起身/摇木马/回选关 + 5c 小岛小事清单/6 星庆祝/落点预览/猫跟随/蘑菇路牌/镜头遮挡恢复 + 手机竖屏自由岛清单不压提示条 + 手机横屏 844×390 布局/摇杆/自由岛横屏/按住连劈/点屏幕起身 + 第 8 节横竖屏切换按钮。桌面 page 在 5b 后关闭，省得两个 WebGL 页面抢软件渲染 CPU 导致后面超时。**已知旧用例失败（2026-12-21 在未改动 HEAD worktree 同样失败）：「超黏满蓄力跳到远岛」落点差 0.02m 落水、「6 颗星集齐触发庆祝」超时；「猫跟随」偶发超时——待查，与横竖屏改动无关。**
调试口 `window.__sticky` 新增：`interact`（触发当前互动）、`freeSpots()`（pier/horse/cat/fire/mushrooms/sign）、`setTod(t)`、`viewInfo()`（逻辑宽高/rot/landscape/narrow/orient/物理宽高）、`logicalToClient(x,y)`、`setOrient(pref)`；`getState()` 带 `free/cinema/interact/tod/cam/joy/preview/freeTasks/freeStarDone/camActual/decor`。

## 雷区
- `index.html` 里 5 个脚本都带 `?v=11`，改完要 bump。
- 窄屏/横屏样式不再是媒体查询，而是 `html.sf-narrow` / `html.sf-landscape` / `html.sf-landscape-sm`（`applyOrient()` 在 `boot`/`onResize`/按钮点击时加）；**别把 class 选择器改回媒体查询**（整页旋转时物理宽高和逻辑宽高相反，媒体查询会判错）。横屏 HUD/摇杆位置改完跑 `test-browser.mjs` 第 6/7/8 节的重叠与 44px 检查。横屏触屏的默认镜头距离不能只看 `innerWidth < 760`（横屏宽度 > 760，会误判桌面）。
- 强制旋转（`sf-rot-cw`/`sf-rot-ccw`）时：`window.innerWidth/innerHeight` 是物理视口，**游戏里所有视口尺寸用 `view.w/view.h`**，指针/摇杆坐标先用 `toLogical(e.clientX, e.clientY)` 换算；新加任何用 `clientX/Y` 或 `getBoundingClientRect` 算游戏逻辑坐标的输入都要走 `toLogical`（DOM 按钮/摇杆圆心的 bbox 中心再用 `toLogical` 换）。`renderer.setSize`/`camera.aspect` 必须走 `view`。`#orientBtn` 在 `body.in-game` 时挂在右上状态栏下面，改 `#topRight`/`#hintBar` 位置别压到它。
- `cinema-mode` 类在 `enterCinema` 加、`exitCinema`/`startLevel`/`backToMenu`/`teleport` 去（同时收起 `#freeCard`）；`actHold` 在 `startLevel`/`backToMenu`/`openMenu`/blur 都要 `resetActHold()`，别留吸住的连劈。
- **自由挥砍**：`pressAct` 持斧时不再建 chop job/自动走过去；`freeSwing` 命中帧按当前位置/朝向判定（防止隔水砍：`canWalkStraight` 必须为真），别改回「按一下自动找远处的树」。`state.chopFree/swingQueued/swingStyle/swingVar` 在 startLevel/teleport/splash/pressDrop/enterCinema 都要清。测试的 `chopTree` 已改成连按 `pressAct` 接力（0.44s 一刀），别改回只按一次。
- 自由岛 `state.levelId='free'`，`level.id` 是字符串 `'free'`：`world.js` 里种子/海鸥半径/踏脚石相位用 `seedBase = level.free ? 31 : level.id`，蝴蝶数量单独判断——**别再直接拿 `level.id` 算数**（会 NaN）。`level.id === 1/2/3` 的分支不受影响。
- 水面/天空 shader 是 ShaderMaterial：颜色 uniform 用 `Color.setRGB(r,g,b, THREE.SRGBColorSpace)` 送线性色；结尾必须保留 `#include <tonemapping_fragment>` + `#include <colorspace_fragment>`（现在 NoToneMapping，改色调映射时一起看）。
- 天空穹顶（半径 240，相机 far 300）取代 `scene.background`；`scene.background = null`。天空颜色只在 `setPalette` 更新，关卡里每帧也走 `applyEnvironment(0.22)`。
- 有机岸线只改**视觉**（gr/沙/湿沙/侧壁用 `edgeR(θ)`），碰撞仍是圆 `d.r`；水面 `shoreD` 用同一套公式（半径传 d.r 不是 d.r+0.72）。改 `edgeR` 系数要同步 GLSL 的 `shoreD`。
- 自由岛看海（cinema）：`state.cinema` 为真时 updatePlaying 早退，点屏幕/键盘/移动/提示条/摇杆都通过 `doInteract()` 退出；`startCharge/pressAct/pressDrop` 都带 `state.cinema` 守卫；`pressBuild` 在 `lv.free` 直接 return（自由岛不盖房、不写存档）。
- 自由岛互动点：栈桥互动判断在「入口」（`pierSeat - dir*3.0`），因为桥尽头在海里（碰撞是水）；`enterCinema` 才把角色放到桥尽头并重置 feet/相机。
- 挥砍伤害在 `resolveChopHit` 里结算，别在 `strike` 直接 damageTree；`state.chopT/chopDur/chopTree/chopHit` 在 startLevel/teleport/splash/pressDrop 都要清；姿态依赖 `charState.chop`（0~1，-1 没砍），`idleCharState` 带 `chop:-1`。
- `src/config.js` 不依赖 THREE；关卡门槛和 `PRESETS`/`JUMP` 绑定，动一边跑 `test-logic.mjs`。
- 木头掉落落水回树脚；`need ≤ 树数×2`；改树位置跑测试。
- 锁住的黏度按钮不能 `disabled`（用 `.locked` + applyPreset toast）。
- 角色 `rig` 只是身体；脚/绳/光环是场景独立 mesh，显隐走 `char.setVisible()`。
- 换关先 `world.dispose()`；斧子挂手上要先摘。
- 装饰/猫/篝火/蝴蝶等纯装饰不要进 `pickList`/`groundMeshes`；散布用 `reserved` 避让。
- 扩关卡地形保持沟宽 1.75 / 2.30；测试写死的是相对坐标。
- 手机 HUD：自由模式竖屏 `#freeCard` 在左上（168 宽，两列 6 项），`.free-mode #hintBar` 挪到 112px 躲清单；关卡里 hintBar top 192px 躲任务卡；横屏 `#freeCard` 和 `#questCard` 共用位置几何（190/158 宽）、hintBar 仍夹在中间。改卡片/提示条高度要看 test-browser 第 6/7 节重叠检查。
- P1 雷区：`world.update()` 现在返回 `events` 数组，**别把它当无返回值**；`predictLanding` 与 `updatePlaying` 空中段物理必须同步改；`resetFreeTasks()` 在 `startLevel` 里调（会清 `freeTasks/freeStarDone/celebrate/lastIsland` 和 `world.setLitBoost(0)`）；`markFreeTask` 只在 `state.level.free` 生效；`test-browser` 5c 跳高台用满蓄力（`charge>=0.95`）否则在台阶边缘数值会差一点。
