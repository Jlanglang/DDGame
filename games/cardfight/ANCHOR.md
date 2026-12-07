# 卡牌战斗 · 锚点表
> 改这个游戏先读这一份。约 6600 行（含测试 1331 行）、4 个页面、6 个测试。通用规则见根 AGENTS.md。
## 一句话
横屏 1280×720 卡牌养成：主页选关/布阵 → 战斗页按 1–5 号位自动普攻，怒气满后手动排队（或开自动）→ 赢了解锁下一关；金币只用来升英雄等级。玩法设计详见 `games/cardfight/docs/单机卡牌养成-玩法.md`，本目录细节详见 README.md。
## 页面与文件
| 页面/模块 | 文件 | 行数 | 管什么 |
|---|---|---|---|
| 主页 | index.html | 959 | 20 关列表/进度/出战队伍/布阵层 + 章节场景底图；内联脚本从 :383 起 |
| 战斗 | battle.html | 1001 | 场景层 + 舞台 SVG（回退）+ HUD + 立牌/怒气条/cut-in/音效按钮 |
| 名册 | heroes.html | 315 | 12 英雄卡片、解锁态、键盘、光尘；内联脚本从 :228 起 |
| 详情 | hero.html | 498 | `?id=xxx`、双缓冲立绘/光柱光尘/装备/升级；内联脚本从 :300 起 |
| 模块 | battle.js | 1054 | 战斗编排 + `applyScene` + 立牌放大 + cut-in + 特效 + 音效挂点 |
| 模块 | combat.js | 310 | 纯规则（Node 可 require）：选目标、strike、出手顺序、怒气队列 |
| 模块 | formation.js | 207 | 站位几何 + 英雄/怪物战斗数值 + 阵容/进度存档（sanitize 在 :112） |
| 模块 | levels.js | 84 | 20 关敌人排布、成长倍率、章节 `SCENES`/`scene` |
| 模块 | economy.js | 94 | 金币、英雄等级、通关奖励 |
| 模块 | heroes.js | 187 | 12 英雄展示数据（品质/等级/脸/装备/解锁），不进战斗 |
| 模块 | ui-qol.js | 69 | 四页通用：横屏提示 / 减少动效 / 页面淡入 |
| 模块 | sfx.js | 389 | 程序化 WebAudio 音效 + `#btnMute` + 静音持久化 |
| 样式 | theme.css | 124 | 品质色 + focus-visible / 横屏遮罩 / reduced-motion |
| 素材 | assets/scenes + assets/cutins | — | 4 场景 1280×720、3 技能 cut-in 1600×900；说明见 `assets/README.md` |
| 测试 | test-combat / test-pages / test-formation / test-economy / test-scenes / test-sfx | 1331 | 规则 / 四页静态 / 站位存档 / 金币等级 / 场景素材 / 音效 |
## 状态机与主循环
没有 `state` 字符串、也没有 `requestAnimationFrame`；状态是 `fighting` / `ended` / `round` / `timer`，渲染在每次 step 后 `render()`（缓存 `unitNodes` + `lastUnitRender` / `lastHud`），动画由 CSS keyframes 播。
- 主循环 `step`（:870）顺序：`outcome` 早退 → `pullReady` 满怒入队 → 有队列先 `resolveRage` → 否则 `nextActor` 取号位最前未行动者 → 全动完清 `acted`、`round+1` → `applyStrike({type:'auto'})`。
- 未开战 `fighting=false`：点单位只选中并提示（`onUnitClick` :475）。
- 交战：`startBattle`（:886）→ `startLoop`（:841-849）`setInterval(step, 700/speed)`，默认 700ms 一手；入场横幅 1s/speed（:548 附近）。
- 结束：`finish`（:935）置 `ended=true`、停表、累计 `battleStats`、弹 `#endcard`；`again`（:902）复原快照重开。
- 页面隐藏：`visibilitychange`（:851）暂停/恢复，`resumeLoop` 防止重复开表。
- 速度：`setSpeed`（:1005）把动画时长按 `--spd` 缩放，×3 时动作不互相压。
- 键盘：Space/Enter 开战、1/2/3 倍速、A 自动、R 再打一次、Esc 回关卡（battle.js:1014-1032）。
- 场景：`applyScene`（:181）按 `LEVEL.scene` 设置 `#sceneBg`，失败回退 `#bg` SVG；入场 `runUnitEnter`。
- 立牌：`BATTLE_SCALE=1.7`（远格再乘 `depthScale`，盒子高度=立牌高度，名牌贴头顶）、`BATTLE_SLOT_SCALE=2.2`（只按「有人的格子」的立牌宽度放大横排步进，空格子保持默认宽度，前排 1/2 列不会挤在一起）；`buildScene`（:226）建节点并加 `.rage-bar`。接地影是 `.unit::after`，呼吸动画只做 `scaleY`（不带 translateY，否则整个人会上下漂）。
- 技能：`playCutin`（:572）在读条/结算前叠 16:9 cut-in，`prefers-reduced-motion` 跳过。
## 想改什么 → 去哪
| 想改 | 动这里 |
|---|---|
| 伤害公式 | 普攻 `atk - def - guard`、最低 1（combat.js:166、:55）；技能倍率在 strike 各分支：狙击 ×3（:178）、横扫（:115/:128）、斩杀追击（:139） |
| 怒气 | 上限/获得/受伤换怒 combat.js:221-231；排队、自动、满怒提示 battle.js:673-703；同刻同号先我后敌（combat.js:257） |
| 队形/站位 | formation.js:14-27 常量 + `computeSlots`；布阵拖拽+点选落位 index.html:722-840 |
| 角色数值 | 战斗认 formation.js:35 `HEROES`（可上阵仅 3 人，HERO_ORDER:54）；展示认 heroes.js:8 `HERO_DB`；加人要两处都写 |
| 关卡/敌人 | levels.js:10 `RAW`（怪物 + 号位 1–5）、:43 倍率、:7 章节名、:8 场景；入口 `battle.html?level=N`（battle.js:45） |
| 经济/升级 | economy.js:9-10 初始金币/上限、:56 升级价、:79 奖励；按钮 hero.html:209；主页显示 index.html:532-533 |
| 自动/倍速 | battle.js:988 自动怒气开关、:993 倍速 1→2→3；敌方永远自动（combat.js:257-274），我方只在开自动时（battle.js:682-692） |
| 加怒气技能 | combat.js:79 加 kind + formation.js:35-53 的 `rageSkill` + battle.js:706/716 文案 + :666 技能图 |
| 战斗 UI/特效 | battle.html:22 `#stage`、:122 格位、:143 `.unit`、:502 按钮、:533 日志；场景/cut-in battle.html:800/933；特效 battle.js:505-660；品质色 theme.css:16-42（详见 README.md） |
## 数值都在哪
| 常量 | 位置 | 当前值 |
|---|---|---|
| 怒气/防御/治疗 | combat.js:47-48、:221-223 | 上限 1000、普攻 +150、击杀 +300、受伤按掉血比例（:226）；`GUARD_DEF` 18、`HEAL_RATIO` 0.25 |
| 英雄 | formation.js:35-53 | 紫垣 20/200（攻/血）`guard`、极光 30/100 `back`（×3）、银翎 15/95 `execute` |
| 怪物 | formation.js:58-62 | 傀儡 14/160 `front-sweep`、史莱姆 10/90 `execute`、蝙蝠 12/80 `row-sweep` |
| 关卡成长 | levels.js:41 | 生命 ×(1+0.10×(id−1))、攻击 ×(1+0.06×(id−1))；20 关 4 章 |
| 经济 | economy.js:9-10、:56、:79 | 初始 500 金、上限 30 级；升级 30+lv×12；奖励 40+id×12 |
| 站位几何 | formation.js:14-27 | `BODY_H` 120 等常量都在这里；算法与数值表详见 README.md「站位规则」 |
## 存档
| 键 | 内容 | 默认/校验 |
|---|---|---|
| `cf.formation.v1` | `[{hero, slot}]`，slot 1–5 | 缺省紫垣2/极光3/银翎5；旧 `chixing` 并回 `yueguang`（formation.js:56、:119） |
| `cf.progress.v1` | `{cleared:[1..20]}` | 第 1 关默认开，过 N 关解锁 N+1（formation.js:157、:174、:179） |
| `cf.gold.v1` | 金币（数字符串） | 缺省 500（economy.js:9、:12） |
| `cf.heroLv.v1` | `{heroId: lv}` 覆盖值 | 没记录时取 `HERO_DB[id].lv`（economy.js:37） |
## 测试
- `node games/cardfight/test-combat.js` → `RESULT pass=47 fail=0`（纯 Node require combat.js）。
- `node games/cardfight/test-pages.js` → `RESULT pass=247 fail=0`：四页脚本顺序/id/残留/样式表/语法静态检查。
- `node games/cardfight/test-formation.js` → `RESULT pass=86 fail=0`（站位几何/存档 sanitize/进度）。
- `node games/cardfight/test-economy.js` → `RESULT pass=79 fail=0`（金币/等级/升级/账号等级）。
- `node games/cardfight/test-scenes.js` → `RESULT pass=35 fail=0`（章节 scene / 4 场景 / 3 cut-in / 大小预算 / 页面挂点）。
- `node games/cardfight/test-sfx.js` → `RESULT pass=68 fail=0`（API/静音持久化/无 AudioContext 降级）。
## 雷区
- 战斗数值只认 formation.js 的 `HEROES`；`ECO.levelOf` 只影响显示，升级不涨 atk/hp（economy.js:56）。
- `heal-row`（月华治愈）有实现也有测试，但 `HEROES` 里没人带它，月光 `chixing` 不在可上阵表，游戏内触发不了。
