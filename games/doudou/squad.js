/* ============================================================
   守护豆豆 · 小队模式（v0.8 · 竖屏 2/3 战场 + 1/3 准备区）
   ------------------------------------------------------------
   准备（时间冻结）→ 点/拖人进格 / 两个一样的合成 → 开战 →
   清场 → 自动回准备 → 下一波。每关 15 波；**漏一个怪就输**（没有基地血量）。
   2026-12-16：3 种普通敌人 + 4 种 BOSS；击杀攒能量、点右下「潮汐炮」主动清场。

   2026-11-20 竖屏定版（对齐《Survival Shelter》结构）：
     上 2/3（0..960） 一整块战场，留给背景图；格子区只占宽 1/3，街道 2/3。
     下 1/3（960..1440）3 个待命位（和战场同一套绘制，不是卡片）+ 刷新/开战 + 金币。
     5×5 格全开（原版也是这样，前期没金币刷，卡的是钱不是格子）。
   ============================================================ */

(() => {
  'use strict';

  const W = 720;                  // 竖屏舞台 720×1440（1:2）：手机竖着拿基本铺满
  const H = 1440;
  const SPLIT_Y = 960;            // 上 2/3 战场 / 下 1/3 准备区（960 = 1440 × 2/3）

  /* ----------------------------------------------------------
     布局（2026-11-20：上 2/3 战场 + 下 1/3 准备区）
     ---------------------------------------------------------- */

  // 5 列 × 7 行（2026-11-20 主人定：9 行太简单改 7 行）；初始 3×3 在前排（靠敌人来的右侧）。
  // 格子区占宽 40%、街道 60%；格子卡拖到边上解锁。
  const CELL = 56;
  const BATTLE_SPRITE_MUL = 1.4;  // 战场立牌放大；待命/面板/详情仍传固定 spriteSc
  const GRID = { cols: 5, rows: 7, cell: CELL };
  GRID.w = GRID.cols * CELL;       // 280
  GRID.x = 16;
  GRID.y = 284;                    // 战场 0..960 里垂直居中（284..676）
  GRID.h = GRID.rows * CELL;       // 392
  GRID.bottom = GRID.y + GRID.h;   // 676

  /* 刷新区：不是卡片，是 3 个「待命位」。单位按和战场完全一样的画法站进去
     （稀有度框 + 角标 + 枪管），一眼认兵种；占格看框的形状，等级看框色/角标。 */
  const BENCH_N = 3;
  const BENCH = {
    n: BENCH_N,
    cardW: 190, cardH: 200, gap: 16,
    y: 1028,
  };
  BENCH.w = BENCH_N * BENCH.cardW + (BENCH_N - 1) * BENCH.gap;
  BENCH.x0 = (W - BENCH.w) / 2;
  const BENCH_FIT = 160;           // 待命位里单位框的最长边适配到 160（1×1 和 2×2 看着一样饱满）

  // 金币总额放在下半区（2026-11-20 主人定），准备区和按钮同一条动线
  const COIN = { x: 26, y: 968, w: 250, h: 52 };

  const BTN = {
    refresh: { x: 26, y: 1248, w: 330, h: 110 },
    fight: { x: 364, y: 1248, w: 330, h: 110 },
  };

  // 敌人从右侧街道进来，向左压；漏到基地线就直接输
  const SPAWN_X = W - 8;
  const BASE_X = GRID.x - 12;
  const ENEMY_MIN_Y = GRID.y + 14;
  const ENEMY_MAX_Y = GRID.y + GRID.h - 14;

  // 2026-12-16：敌人固定走中间 3 行街面 lanes（和开局 3×3 居中行对齐）。
  // 短射程 + 站位：前排 3 个位置站人能挡住每条 lane；解锁上下行只是多出后排/支援格，不会突然多出 lanes。
  function enemyLaneBand() {
    const laneRows = Math.min(GRID.rows, 3);
    const r0 = Math.floor((GRID.rows - laneRows) / 2);
    return [GRID.y + r0 * CELL + 8, GRID.y + (r0 + laneRows) * CELL - 8];
  }

  /* ----------------------------------------------------------
     数据层：兵种 / 稀有度 / 数值 / BOSS 全在 squad-data.js
     （改数值去那个文件；本文件只读）
     ---------------------------------------------------------- */

  const DATA = globalThis.__SQUAD_DATA;
  if (!DATA) throw new Error('squad-data.js 没加载（squad.html 里必须排在 squad.js 前面）');

  const KINDS = DATA.KINDS;
  const RARITY = DATA.RARITY;
  const ENEMIES = DATA.ENEMIES;
  const BOSS = DATA.BOSS;
  const MASTERY = DATA.MASTERY;
  const AFFIX = DATA.AFFIX;
  const MAX_STAR = 5;
  const rarityOf = (star) => RARITY[Math.max(1, Math.min(MAX_STAR, star | 0)) - 1];

  const IDX = {};
  KINDS.forEach((k, i) => { IDX[k.id] = i; });

  // 可覆盖的数值：headless 里用 --tune / __SQUAD_TUNE 改，不改文件
  const TUNE = Object.assign({}, DATA.TUNE,
    (typeof globalThis !== 'undefined' && globalThis.__SQUAD_TUNE) || {});

  const starMul = (s) => Math.pow(TUNE.starGrowth, s - 1);

  /* Q 版立牌 / 敌人 / 战场背景：懒加载，路径相对 squad.html；无 Image 或失败则 null，绘制回退圆球 */
  const artCache = Object.create(null);
  function loadArt(url) {
    if (typeof Image === 'undefined') return null;
    if (!(url in artCache)) {
      artCache[url] = { img: null, ok: false };
      const im = new Image();
      im.onload = () => { artCache[url].img = im; artCache[url].ok = true; };
      im.onerror = () => { artCache[url].ok = false; };
      im.src = url;
    }
    const ent = artCache[url];
    const im = ent.img;
    if (!ent.ok || !im || !im.complete || im.naturalWidth < 1) return null;
    return im;
  }
  function unitArtTier(id, star) {
    const s = star || 1;
    if (s >= 5 && loadArt('assets/units/' + id + '-awakened.png')) return 'awakened';
    if (s >= 3 && loadArt('assets/units/' + id + '-elite.png')) return 'elite';
    return 'base';
  }
  function unitArt(id, star) {
    const tier = unitArtTier(id, star || 1);
    if (tier === 'awakened') return loadArt('assets/units/' + id + '-awakened.png');
    if (tier === 'elite') return loadArt('assets/units/' + id + '-elite.png');
    return loadArt('assets/units/' + id + '.png');
  }
  function enemyArt(key) { return loadArt('assets/enemies/' + key + '.png'); }
  function bgArt() { return loadArt('assets/squad-bg.jpg'); }

  function drawArtSprite(c, img, cx, footY, dh, flash, tint) {
    const dw = dh * (img.naturalWidth / img.naturalHeight);
    const top = footY - dh;
    const left = cx - dw / 2;
    const k = flash ? Math.max(0, Math.min(1, flash)) : 0;
    if (k > 0 || tint) {
      c.save();
      try {
        if ('filter' in c) {
          let f = tint || '';
          if (k > 0) {
            const br = 'brightness(' + (1 + 1.8 * k).toFixed(2) + ')';
            f = f ? (f + ' ' + br) : br;
          }
          if (f) c.filter = f;
        }
        if (k > 0) c.globalAlpha = 0.35 + 0.65 * k;
        c.drawImage(img, left, top, dw, dh);
      } finally {
        try { c.filter = 'none'; } catch (_) { /* 老设备没有 filter */ }
        c.restore();
      }
    } else {
      c.drawImage(img, left, top, dw, dh);
    }
    return dw;
  }

  const STAR_TINT_5 = 'sepia(0.8) saturate(2.4) brightness(1.12) contrast(1.04)';
  const STAR_RIM_FILTER = 'sepia(1) saturate(4) brightness(1.5)';

  /* ----------------------------------------------------------
     存档（2026-11-20 v0.14）
     ----------------------------------------------------------
     单机不是手游：不搞军功 / 抽奖 / 商店。
     - 局内金币：每局赚、当局花，不存档。
     - 兵种等级：每个兵种独立 Lv3..Lv10，用「强化点」往上点。
     - 强化点：每关首通发（6/8/10/12/14，共 50），花在哪个兵种自己定。
     - 等级上限：按已通关数放（3/5/6/7/9/10），点数再多也不能越过。
       两套门槛一起卡：点数卡「能不能全养」，上限卡「能不能攒点堆一个」。
     - 兵种解锁：KINDS[].unlock（第几关起可抽），第一世界 5 关全解锁。
     - 存档：v3 JSON；v2 / v1 / 更旧 key 自动迁移。
     ---------------------------------------------------------- */

  const SAVE_KEY = 'doudou.squad.save.v4';
  const OLD_SAVE_KEYS = ['doudou.squad.save.v3', 'doudou.squad.save.v2', 'doudou.squad.save.v1'];
  const LV_KEY = 'doudou.squad.lv';       // 更旧，迁移用
  const STAGE_KEY = 'doudou.squad.stage'; // 更旧，迁移用

  // 2026-11-20 v0.16：取消角色卡固定等级，改成「1 点 = 1 级」的属性加点。
  // 等级只是「已加点数」的展示名，底子全由玩家自己选：攻击 / 血量 / 防御。
  const PTS = TUNE.pointsPerStage || [6, 8, 10, 12, 14];
  const ATTR_CAP_TABLE = TUNE.attrCapByCleared || [4, 8, 12, 16, 20];
  const ATTR_PCT = TUNE.attrPct || { dmg: 0.08, hp: 0.08 };
  const DEF_PCT = TUNE.defPct || 0.01;
  const ATTR_CAP_EACH = TUNE.attrCapEach || { dmg: 10, hp: 10, def: 10 };
  const ATTR_KEYS = ['dmg', 'hp', 'def'];
  const ATTR_NAME = { dmg: '攻击', hp: '血量', def: '防御' };
  const SKILL_COST = TUNE.skillCost || [2, 3, 4, 5];
  const SKILL_MAX = 4;
  const CELL_SHAPES = DATA.CELL_SHAPES || [];
  const CELL_START = Math.max(1, TUNE.cellStart || 3);   // 开局中心 N×N
  const openColsForStage = (stage) => (TUNE.openColsByStage || [3, 4, 5, 5, 5])[Math.max(0, Math.min(4, (stage | 0) - 1))];

  const defaultStats = () => ({ runs: 0, wins: 0, kills: 0, bestStage: 0 });
  const defaultSave = () => ({
    v: 4,
    highest: 1,
    cleared: new Array(TUNE.stages).fill(false),
    pts: 0,                                   // 没花的强化点
    attrs: KINDS.map(() => ({ dmg: 0, hp: 0, def: 0 })),  // 每个兵种三项已加点数
    mastery: new Array(KINDS.length).fill(0),  // 每个兵种已解锁的技能节点数（0-4）
    stats: defaultStats(),
  });

  const clearedCountOf = (s) => (s.cleared || []).filter(Boolean).length;

  function ensureSave(s) {
    if (!s || typeof s !== 'object') s = defaultSave();
    const isOld = Number(s.v) !== 4;
    s.v = 4;
    s.highest = Math.max(1, Math.min(TUNE.stages, Number(s.highest) || 1));
    s.stats = Object.assign(defaultStats(), s.stats || {});

    // cleared 对齐到当前世界的关数；旧档靠 bestStage 补
    let cleared = Array.isArray(s.cleared) ? s.cleared.slice(0, TUNE.stages) : [];
    if (!cleared.length && Number(s.stats.bestStage) > 0) {
      cleared = new Array(TUNE.stages).fill(false);
      for (let i = 0; i < Math.min(TUNE.stages, s.stats.bestStage); i++) cleared[i] = true;
    }
    while (cleared.length < TUNE.stages) cleared.push(false);
    s.cleared = cleared.map(Boolean);

    // attrs：每个兵种三项加点。v3 老档只有 spent（等级点数）→ 全折算成攻击，不吞进度。
    const oldSpent = Array.isArray(s.spent) && s.spent.length === KINDS.length
      ? s.spent.map((x) => Math.max(0, Number(x) || 0))
      : null;
    const src = Array.isArray(s.attrs) && s.attrs.length === KINDS.length ? s.attrs : null;
    s.attrs = KINDS.map((_, i) => {
      const a = (src && src[i]) || {};
      const out = {
        dmg: Math.max(0, Math.min(ATTR_CAP_EACH.dmg, Number(a.dmg) || 0)),
        hp: Math.max(0, Math.min(ATTR_CAP_EACH.hp, Number(a.hp) || 0)),
        def: Math.max(0, Math.min(ATTR_CAP_EACH.def, Number(a.def) || 0)),
      };
      if (isOld && !src && oldSpent) out.dmg = Math.max(0, Math.min(ATTR_CAP_EACH.dmg, oldSpent[i]));
      return out;
    });
    delete s.spent;

    // mastery：每个兵种已解锁几个技能节点（老存档没有就 0）
    s.mastery = Array.isArray(s.mastery) && s.mastery.length === KINDS.length
      ? s.mastery.map((x) => Math.max(0, Math.min(SKILL_MAX, Number(x) || 0)))
      : new Array(KINDS.length).fill(0);

    // 老档没有 pts：按已通关数把该发的点补上，扣掉已花的属性点和技能点
    const earned = s.cleared.reduce((a, on, i) => a + (on ? (PTS[i] || 0) : 0), 0);
    const spentTotal = s.attrs.reduce((a, v) => a + v.dmg + v.hp + v.def, 0)
      + s.mastery.reduce((a, n) => a + SKILL_COST.slice(0, n).reduce((x, y) => x + y, 0), 0);
    if (isOld || typeof s.pts !== 'number') s.pts = Math.max(0, earned - spentTotal);
    s.pts = Math.max(0, Math.floor(s.pts));
    return s;
  }

  function readSave() {
    for (const key of [SAVE_KEY, ...OLD_SAVE_KEYS]) {
      try {
        const raw = JSON.parse(localStorage.getItem(key) || 'null');
        if (raw) return ensureSave(raw);
      } catch { /* ignore */ }
    }
    // 更旧的 key：lv 数组 + stage（已解锁到第几关）
    const s = defaultSave();
    try {
      const olds = JSON.parse(localStorage.getItem(LV_KEY) || 'null');
      if (Array.isArray(olds)) {
        for (let i = 0; i < s.attrs.length && i < olds.length; i++) {
          s.attrs[i].dmg = Math.max(0, Math.min(ATTR_CAP_EACH.dmg, (Number(olds[i]) || 3) - 3));
        }
      }
      const stage = Number(localStorage.getItem(STAGE_KEY)) || 1;
      s.highest = Math.max(1, Math.min(TUNE.stages, stage));
      s.stats.bestStage = Math.max(0, s.highest - 1);
      for (let i = 0; i < s.stats.bestStage && i < s.cleared.length; i++) s.cleared[i] = true;
    } catch { /* ignore */ }
    const earned = s.cleared.reduce((a, on, i) => a + (on ? (PTS[i] || 0) : 0), 0);
    const used = s.attrs.reduce((a, v) => a + v.dmg + v.hp + v.def, 0);
    s.pts = Math.max(0, earned - used);
    return ensureSave(s);
  }

  let SAVE = (typeof globalThis !== 'undefined' && globalThis.__SQUAD_SAVE)
    ? ensureSave(globalThis.__SQUAD_SAVE)
    : readSave();

  if (typeof globalThis !== 'undefined' && typeof globalThis.__SQUAD_STAGE === 'number') {
    SAVE.highest = Math.max(1, Math.min(TUNE.stages, globalThis.__SQUAD_STAGE));
  }

  let HIGHEST = SAVE.highest;

  // 属性点：每个兵种三项加点；「等级」= 1 + 总点数，只是面板上的展示名
  const attrsOf = (kind) => SAVE.attrs[kind] || { dmg: 0, hp: 0, def: 0 };
  const totalPointsOf = (kind) => {
    const a = attrsOf(kind);
    return (a.dmg | 0) + (a.hp | 0) + (a.def | 0);
  };

  // 本世界单兵加点上限：只跟已通关数走
  function attrCap() {
    // 5 关全通后 clearedCountOf=5，表只有 5 项（0..4 关），封顶取最后一项，不能再返回 undefined
    const idx = Math.max(0, Math.min(ATTR_CAP_TABLE.length - 1, clearedCountOf(SAVE)));
    return ATTR_CAP_TABLE[idx];
  }

  // 刷新属性点（读存档/导档后调）；不会自动把点数拉满
  function refreshAttrs() {
    for (let i = 0; i < SAVE.attrs.length; i++) {
      const a = SAVE.attrs[i] || (SAVE.attrs[i] = { dmg: 0, hp: 0, def: 0 });
      a.dmg = Math.max(0, Math.min(ATTR_CAP_EACH.dmg, a.dmg | 0));
      a.hp = Math.max(0, Math.min(ATTR_CAP_EACH.hp, a.hp | 0));
      a.def = Math.max(0, Math.min(ATTR_CAP_EACH.def, a.def | 0));
    }
    return attrCap();
  }
  refreshAttrs();

  // 1 点 = 1 级：花 1 点给一个兵种加一项属性（攻击 / 血量 / 防御）
  function spendAttr(kind, stat) {
    if (!ATTR_KEYS.includes(stat)) return false;
    const cap = attrCap();
    const total = totalPointsOf(kind);
    if (total >= cap) { toast(`本世界单兵加点上限 ${cap} 点`); return false; }
    const a = attrsOf(kind);
    const cur = a[stat] | 0;
    if (cur >= ATTR_CAP_EACH[stat]) { toast(`${ATTR_NAME[stat]}已点满（${cur}/${ATTR_CAP_EACH[stat]}）`); return false; }
    if (SAVE.pts < 1) { toast('强化点不够（要 1）'); return false; }
    SAVE.pts -= 1;
    a[stat] = cur + 1;
    for (const u of G.slots) if (u && u.kind === kind) refreshUnitHp(u);
    saveGame();
    SFX.merge(1 + cur);
    return true;
  }

  // 花点解锁下一个技能节点：技能不再绑等级，独立花钱（2026-11-20 主人：「强化强的是技能」）
  function spendSkill(kind) {
    const n = skillCount(kind);
    const nodes = MASTERY[KINDS[kind].id] || [];
    if (n >= nodes.length) { toast('技能已满'); return false; }
    const cost = SKILL_COST[n];
    if (SAVE.pts < cost) { toast(`强化点不够（要 ${cost}）`); return false; }
    SAVE.pts -= cost;
    SAVE.mastery[kind] = n + 1;
    for (const u of G.slots) if (u && u.kind === kind) refreshUnitHp(u);
    saveGame();
    SFX.merge(2 + n);
    return true;
  }

  // 重置：属性点和技能全部退回，强化点全额返还（单机，免费）
  function resetPoints() {
    let back = 0;
    for (const a of SAVE.attrs) back += (a.dmg | 0) + (a.hp | 0) + (a.def | 0);
    for (let i = 0; i < KINDS.length; i++) {
      for (let n = 0; n < skillCount(i); n++) back += SKILL_COST[n];
    }
    SAVE.pts += back;
    for (const a of SAVE.attrs) { a.dmg = 0; a.hp = 0; a.def = 0; }
    SAVE.mastery.fill(0);
    for (const u of G.slots) if (u) refreshUnitHp(u);
    saveGame();
    toast(`已重置 · 退回 ${back} 点`);
    return back;
  }

  const skillCount = (kind) => Math.max(0, Math.min(SKILL_MAX, SAVE.mastery[kind] | 0));

  function saveGame() {
    SAVE.highest = HIGHEST;
    if (typeof globalThis !== 'undefined') globalThis.__SQUAD_STAGE = HIGHEST;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE)); } catch { /* ignore */ }
  }

  // 属性乘数：攻击 / 血量按兵种基数百分比加，防御是固定减伤（和工程师光环合计封顶 45%）
  const dmgMul = (kind) => 1 + (attrsOf(kind).dmg | 0) * ATTR_PCT.dmg;
  const hpMul = (kind) => 1 + (attrsOf(kind).hp | 0) * ATTR_PCT.hp;
  // 防御点上限 = 单项上限 × 每点减伤（10 × 2% = 20%）；和工程师光环合计在 damageUnit 里封顶 45%。
  // 旧版这里写死 0.15，导致第 8~10 点防御点了没收益，已修（2026-12-16）。
  const defMul = (kind) => Math.min(ATTR_CAP_EACH.def, attrsOf(kind).def | 0) * DEF_PCT;
  // 合成上限跟「总加点」走：门槛 TUNE.starBreak（默认 [2,4,6]）→ 2 / 3 / 4 / 5 星
  // 2026-12-16：0 点只能合到 2 星（原来 0 点就能 3 星，第一关两个兵种随便一堆 3 星）
  const maxStarOf = (kind) => {
    const p = totalPointsOf(kind);
    const br = TUNE.starBreak || [2, 4, 6];
    return Math.min(MAX_STAR, p >= br[2] ? 5 : p >= br[1] ? 4 : p >= br[0] ? 3 : 2);
  };

  /* 本关升级：杀怪攒经验，每关最多 TUNE.levelCap（10）次；升级才弹三选一。
     2026-11-20 主人纠正：原版不是按波数给三选一，是按等级；20 级弹得太烦，降成 10 级。 */
  const xpNeed = (lv) => TUNE.xpBase + lv * TUNE.xpPerLevel;

  function startChoice(from) {
    G.levelFrom = from || 'battle';
    G.choices = rollUpgrades();
    G.phase = 'choose';
    G.pick = null;
    G.drag = null;
    SFX.battle();
    layoutStage(false);
  }

  function gainXP(n) {
    if (G.level >= TUNE.levelCap) return;
    G.xp += n;
    while (G.level < TUNE.levelCap && G.xp >= xpNeed(G.level)) {
      G.xp -= xpNeed(G.level);
      G.level++;
      G.pendingLevels++;
    }
    // 战斗中升级立刻暂停弹选择；一次跨多级就排队逐个选
    if (G.pendingLevels > 0 && G.phase === 'battle') startChoice('battle');
  }

  function chooseUpgrade(i) {
    if (G.phase !== 'choose' || !G.choices || !G.choices[i]) return false;
    applyUpgrade(G.choices[i]);
    G.choices = null;
    G.pendingLevels = Math.max(0, G.pendingLevels - 1);
    if (G.pendingLevels > 0) G.choices = rollUpgrades();
    else G.phase = G.levelFrom || 'prep';
    layoutStage(G.phase === 'battle');
    return true;
  }

  function saveStage() { saveGame(); }

  /* ----------------------------------------------------------
     状态
     ---------------------------------------------------------- */

  const G = {
    phase: 'prep',        // prep | battle | choose | win | over
    stage: HIGHEST,       // 当前关卡 1..TUNE.stages
    wave: 1,              // 当前（或即将开始的）波数，1..DATA.wavesFor(G.stage)
    coins: TUNE.startCoins,
    slots: new Array(GRID.cols * GRID.rows).fill(null),
    open: new Array(GRID.cols * GRID.rows).fill(false),   // 已解锁格子：开局只有中心 3×3，靠格子卡扩
    bench: new Array(BENCH_N).fill(null),
    buff: KINDS.map(() => ({ dmg: 1, rate: 1, range: 1, pellets: 0, hp: 1, heal: 1, armor: 1, coin: 1, haste: 1 })),  // 升级三选一攒下来的加成
    choices: null,                                         // 当前这三张卡
    level: 1,                                              // 本关等级：杀怪升级，每关最多 20 级
    xp: 0,                                                 // 当前等级已攒经验
    pendingLevels: 0,                                      // 还没选完的升级次数
    levelFrom: 'battle',                                   // 选完强化回哪个阶段（battle / prep）
    panelDetail: null,                                     // 养成面板里展开的兵种索引
    coinAcc: 0,
    refreshCount: 0,                                       // 本波刷新了几次（价格递增）
    panel: false,                                          // 养成面板开着没有
    speed: 1,                                              // 战斗倍速：1 / 2 / 3（准备阶段不生效）
    aux: { medic: 0, engineer: 0, advisor: 0, drum: 0 },   // 场上辅助英雄数量
    enemies: [], bullets: [], bits: [], floats: [], rings: [], flashes: [], shells: [],
    pick: null,                                            // 点选中的单位（点按合成用）
    spawnLeft: 0,
    spawnTimer: 0,
    spawnInterval: 0.6,
    bossKind: null,                                        // 本波还没出场的 BOSS（'minor'/'assassin'/'giant'/'major'/null）
    battleT: 0,                                            // 本波已经打了多久（超时兜底用）
    drag: null,
    shake: 0,
    flash: 0,
    flashColor: '255,255,255',
    time: 0,
    baseHit: 0,                                            // 漏怪时基地线红脉冲（不抖屏）
    tide: 0,                                               // 潮汐炮充能 0..tideMax（跨波保留、每关重置）
    tideFx: 0,                                             // 潮汐炮冲击波演出剩余时间
    spawnPlan: [],                                         // 本波出怪顺序（类型数组，不含 BOSS）
    planIdx: 0,
    seenTypes: {},                                         // 本关已提示过的特殊敌人（只提示一次）
    toast: '',
    toastT: 0,
    stats: { kills: 0, merges: 0, best: 1, deaths: 0, tides: 0 },
    finished: false,                                   // 本局是否已结算过
    firstClear: false,                                 // 本局是不是该关首通
    pointsGained: 0,                                   // 本局首通拿了多少强化点（结算页显示）
  };

  /* ----------------------------------------------------------
     工具
     ---------------------------------------------------------- */

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));

  // 点到线段的距离：子弹一帧可能飞很远（掉帧 / 倍速 / 小怪），必须用扫掠判定，不能只看落点
  function distPointSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    if (l2 < 0.0001) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }

  function rr(c, x, y, w, h, r) {
    const k = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + k, y);
    c.arcTo(x + w, y, x + w, y + h, k);
    c.arcTo(x + w, y + h, x, y + h, k);
    c.arcTo(x, y + h, x, y, k);
    c.arcTo(x, y, x + w, y, k);
    c.closePath();
  }

  function toast(text) {
    G.toast = text;
    G.toastT = 2.2;
  }

  /* ----------------------------------------------------------
     音效：全部程序化（WebAudio），不加载任何文件
     ----------------------------------------------------------
     浏览器要求先有用户手势才能出声，所以第一次 pointerdown 时再建
     AudioContext。射击每秒十几次，加了 70ms 冷却，不然会糊成一片。 */

  const AC = window.AudioContext || window.webkitAudioContext;
  let actx = null;
  let muted = false;
  let lastShootSfx = 0;
  try { muted = localStorage.getItem('doudou.squad.muted') === '1'; } catch { /* 无痕模式 */ }

  function audioOn() {
    if (muted || !AC) return false;
    if (!actx) {
      try { actx = new AC(); } catch { return false; }
    }
    if (actx.state === 'suspended') actx.resume();
    return true;
  }

  function tone(freq, dur, type, gain, slideTo) {
    if (!audioOn()) return;
    const t = actx.currentTime;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(actx.destination);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function noise(dur, gain, hz) {
    if (!audioOn()) return;
    const t = actx.currentTime;
    const n = Math.max(1, Math.floor(actx.sampleRate * dur));
    const buf = actx.createBuffer(1, n, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = actx.createBufferSource();
    src.buffer = buf;
    const f = actx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = hz || 1200;
    const g = actx.createGain();
    g.gain.value = gain;
    src.connect(f);
    f.connect(g);
    g.connect(actx.destination);
    src.start(t);
  }

  const SFX = {
    shoot(kind) {
      const now = performance.now();
      if (now - lastShootSfx < 70) return;
      lastShootSfx = now;
      tone(kind === 2 ? 720 : 520, 0.05, 'square', 0.022, 260);
    },
    merge(star) {
      tone(420 + star * 60, 0.16, 'triangle', 0.15, 880 + star * 90);
      setTimeout(() => tone(880 + star * 90, 0.12, 'triangle', 0.09, 1240), 70);
      noise(0.12, 0.05, 3200);
    },
    kill() {
      noise(0.07, 0.05, 900);
      tone(150, 0.08, 'sawtooth', 0.03, 70);
    },
    hurt() {
      tone(200, 0.2, 'sawtooth', 0.09, 80);
      noise(0.15, 0.06, 500);
    },
    battle() {
      tone(330, 0.1, 'square', 0.06);
      setTimeout(() => tone(440, 0.12, 'square', 0.06), 90);
    },
    clear() {
      [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'triangle', 0.07), i * 90));
    },
    unitHit() {
      tone(120, 0.06, 'triangle', 0.035, 80);
    },
    unitDown() {
      tone(240, 0.22, 'sawtooth', 0.07, 70);
      noise(0.18, 0.05, 600);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.09), i * 130));
    },
    lose() {
      [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'sawtooth', 0.07), i * 150));
    },
    tide() {
      noise(0.35, 0.09, 2400);
      tone(660, 0.32, 'sine', 0.11, 180);
      setTimeout(() => tone(990, 0.22, 'triangle', 0.06, 330), 70);
    },
  };

  const MUTE_BTN = { x: 592, y: 12, w: 104, h: 84 };
  const PANEL_BTN = { x: 470, y: 12, w: 110, h: 84 };
  const SPEED_BTN = { x: 350, y: 12, w: 104, h: 84 };   // 战斗倍速 ×1 / ×2 / ×3
  const TIDE_BTN = { x: 612, y: 842, r: 58 };            // 战斗主动技能「潮汐炮」圆形按钮（在战场右下，桌面战斗镜头可见；别压到右下角的 HTML 入口）
  const SAVE_BTN = { x: 24, y: 20, w: 76, h: 44 };      // 养成面板：导出存档
  const LOAD_BTN = { x: 108, y: 20, w: 76, h: 44 };     // 养成面板：导入存档
  const RESET_BTN = { x: 250, y: 1362, w: 220, h: 44 }; // 养成面板：重置强化点（全额退回）

  function slotCenter(i) {
    const c = i % GRID.cols;
    const r = Math.floor(i / GRID.cols);
    return {
      x: GRID.x + c * CELL + CELL / 2,
      y: GRID.y + r * CELL + CELL / 2,
    };
  }

  /* 待命位：3 个格子，整块都是命中区（点/拖都在这里），单位按战场的 w×h 站进去。
     点一个待命位 → 再点战场格子/另一个待命位 → 移动或合成；拖拽同理。 */
  function benchRects() {
    return [0, 1, 2].map((i) => ({
      x: BENCH.x0 + i * (BENCH.cardW + BENCH.gap),
      y: BENCH.y,
      w: BENCH.cardW,
      h: BENCH.cardH,
    }));
  }

  // 待命位中心：单位和战场用同一套绘制，按占格把框的最长边适配到 BENCH_FIT
  function benchCenter(i) {
    const r = benchRects()[i];
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }

  function benchUnitScale(u) {
    const span = Math.max(u.w || 1, u.h || 1) * CELL * 0.95;
    return BENCH_FIT / span;
  }

  /* ----------------------------------------------------------
     单位
     ---------------------------------------------------------- */

  function unitMaxHp(kind, star) {
    const k = KINDS[kind];
    const b = G.buff[kind];
    return Math.round(k.hp * (1 + (star - 1) * TUNE.unitHpStar) * hpMul(kind) * (b ? b.hp : 1));
  }

  function makeUnit(kind, star) {
    const k = KINDS[kind];
    const maxHp = unitMaxHp(kind, star);
    return { kind, star, cd: 0, w: k.w, h: k.h, cell: -1, hp: maxHp, maxHp };
  }

  // 合成升星后回满血（新单位是新战力，不是残血续命）
  function refreshUnitHp(u) {
    u.maxHp = unitMaxHp(u.kind, u.star);
    u.hp = u.maxHp;
  }

  /* 技能节点（面板要能看到）：每个兵种自己一张表（squad-data.js 的 MASTERY）。
     2026-11-20 主人定：技能不再绑等级，改成花强化点独立解锁；
     等级管底子（属性 / 合成上限），技能管质变，同一份点数抢着用。
     同 key 的倍率连乘、加数相加；返回统一形状，战斗公式和面板都只读这一份汇总。 */
  function masteryOf(kind) {
    const n = skillCount(kind);
    const out = {
      rate: 1, range: 1, dmg: 1, hp: 1,
      splash: 1, heal: 1, armor: 1, coin: 1, haste: 1,
      pellets: 0, pierce: 0,
    };
    const nodes = MASTERY[KINDS[kind].id] || [];
    for (let i = 0; i < n && i < nodes.length; i++) {
      const node = nodes[i];
      if (node.add) out[node.key] += node.add;
      else out[node.key] *= node.mul;
    }
    return out;
  }

  function unitDmg(u) {
    const b = G.buff[u.kind];
    return KINDS[u.kind].dmg * starMul(u.star) * (b ? b.dmg : 1) * dmgMul(u.kind) * masteryOf(u.kind).dmg;
  }

  function unitRate(u) {
    const b = G.buff[u.kind];
    const haste = 1 + (KINDS[IDX.drum].haste || 0) * (G.aux ? G.aux.drum : 0)
      * masteryOf(IDX.drum).haste * (G.buff[IDX.drum].haste || 1);
    return KINDS[u.kind].rate * (1 + (u.star - 1) * 0.08) * (b ? b.rate : 1) * haste * masteryOf(u.kind).rate;
  }

  function unitRange(u) {
    const b = G.buff[u.kind];
    return (KINDS[u.kind].range + (u.star - 1) * 40) * (b ? b.range : 1) * masteryOf(u.kind).range;
  }

  function randomKind() {
    const pool = [];
    for (let i = 0; i < KINDS.length; i++) if (KINDS[i].unlock <= G.stage) pool.push(i);
    const total = pool.reduce((a, i) => a + KINDS[i].weight, 0);
    let r = Math.random() * total;
    for (const i of pool) {
      r -= KINDS[i].weight;
      if (r <= 0) return i;
    }
    return pool[pool.length - 1];
  }

  /* 格子卡（2026-11-20 主人定，原版设计）：格子本身也是一种抽到的拼图块。
     开局只有中心 3×3；刷新可能出 1~4 格的形状，拖到棋盘边上摆好就解锁。 */
  function makeCellCard() {
    let total = 0;
    for (const s of CELL_SHAPES) total += s.weight || 1;
    let r = Math.random() * total;
    let shape = CELL_SHAPES[0];
    for (const s of CELL_SHAPES) {
      r -= s.weight || 1;
      if (r <= 0) { shape = s; break; }
    }
    const w = Math.max(...shape.cells.map((p) => p[1])) + 1;
    const h = Math.max(...shape.cells.map((p) => p[0])) + 1;
    return { type: 'cell', shape, w, h, kind: -1, star: 0, cell: -1 };
  }

  function cellOpenRatio() {
    let n = 0;
    for (let i = 0; i < G.open.length; i++) if (G.open[i]) n++;
    return n / G.open.length;
  }

  // 待命位抽的东西：格子卡 or 单位。格子越满，格子卡越少
  function makeBenchItem() {
    const closed = 1 - cellOpenRatio();
    const p = Math.min(1, (TUNE.cellCardChance || 0.3) * (closed / 0.64));
    if (Math.random() < p) return makeCellCard();
    return makeUnit(randomKind(), maxBenchStar());
  }

  /* ----------------------------------------------------------
     占格：一个大单位同时占 w×h 个格子（每个格子都指向同一个对象）
     ---------------------------------------------------------- */

  function resetOpen() {
    const n = CELL_START;
    // 前排 = 靠敌人来的右侧（2026-11-20 主人定：初始 3×3 放前排，不居中）
    const c0 = Math.max(0, GRID.cols - n);
    const r0 = Math.max(0, Math.floor((GRID.rows - n) / 2));
    for (let i = 0; i < G.open.length; i++) G.open[i] = false;
    for (let r = r0; r < r0 + n; r++) {
      for (let c = c0; c < c0 + n; c++) G.open[r * GRID.cols + c] = true;
    }
  }

  function canPlace(cell, w, h, except) {
    const c0 = cell % GRID.cols;
    const r0 = Math.floor(cell / GRID.cols);
    if (c0 + w > GRID.cols || r0 + h > GRID.rows) return false;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const idx = (r0 + dy) * GRID.cols + c0 + dx;
        if (!G.open[idx]) return false;          // 还没解锁的格子不能放（2026-11-20 加回格子解锁）
        const u = G.slots[idx];
        if (u && u !== except) return false;
      }
    }
    return true;
  }

  /* 格子卡：形状全在盘内、全是未解锁格、且至少有一格挨着已解锁区（保证连通） */
  function cellAnchorOk(shape, cell) {
    const c0 = cell % GRID.cols;
    const r0 = Math.floor(cell / GRID.cols);
    for (const [dr, dc] of shape.cells) {
      const r = r0 + dr, c = c0 + dc;
      if (r < 0 || r >= GRID.rows || c < 0 || c >= GRID.cols) return false;
      if (G.open[r * GRID.cols + c]) return false;
    }
    for (const [dr, dc] of shape.cells) {
      const r = r0 + dr, c = c0 + dc;
      for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        if (nr < 0 || nr >= GRID.rows || nc < 0 || nc >= GRID.cols) continue;
        if (G.open[nr * GRID.cols + nc]) return true;
      }
    }
    return false;
  }

  function placeCell(shape, cell) {
    if (!cellAnchorOk(shape, cell)) return false;
    const c0 = cell % GRID.cols;
    const r0 = Math.floor(cell / GRID.cols);
    for (const [dr, dc] of shape.cells) G.open[(r0 + dr) * GRID.cols + c0 + dc] = true;
    return true;
  }

  // 拖到锁格附近：找最近的合法锚点（手感别太挑）
  function findCellAnchor(shape, cell, radius) {
    const c0 = cell % GRID.cols, r0 = Math.floor(cell / GRID.cols);
    let best = -1, bestD = 1e9;
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= GRID.rows || c >= GRID.cols) continue;
        const idx = r * GRID.cols + c;
        if (!cellAnchorOk(shape, idx)) continue;
        const d = Math.abs(dr) + Math.abs(dc);
        if (d < bestD) { bestD = d; best = idx; }
      }
    }
    return best;
  }

  const isCellCard = (u) => !!(u && u.type === 'cell');


  function occupy(cell, u) {
    u.cell = cell;
    u.w = KINDS[u.kind].w;
    u.h = KINDS[u.kind].h;
    const c0 = cell % GRID.cols;
    const r0 = Math.floor(cell / GRID.cols);
    for (let dy = 0; dy < u.h; dy++) {
      for (let dx = 0; dx < u.w; dx++) {
        G.slots[(r0 + dy) * GRID.cols + c0 + dx] = u;
      }
    }
  }

  function vacate(u) {
    for (let i = 0; i < G.slots.length; i++) if (G.slots[i] === u) G.slots[i] = null;
    u.cell = -1;
  }

  function fitsAnywhere(u) {
    for (let r = 0; r <= GRID.rows - u.h; r++) {
      for (let c = 0; c <= GRID.cols - u.w; c++) {
        if (canPlace(r * GRID.cols + c, u.w, u.h)) return true;
      }
    }
    return false;
  }

  function unitCenter(u) {
    const c0 = u.cell % GRID.cols;
    const r0 = Math.floor(u.cell / GRID.cols);
    return {
      x: GRID.x + c0 * CELL + u.w * CELL / 2,
      y: GRID.y + r0 * CELL + u.h * CELL / 2,
    };
  }

  // 单位占的矩形（敌人贴身判定的依据）
  function unitRect(u) {
    const c0 = u.cell % GRID.cols;
    const r0 = Math.floor(u.cell / GRID.cols);
    return { x: GRID.x + c0 * CELL, y: GRID.y + r0 * CELL, w: u.w * CELL, h: u.h * CELL };
  }

  /* 敌人从右侧压过来，碰到哪个单位就停下来打它（不是闷头走基地）。
     只认「正挡在面前」的：y 在单位高度内、x 已经贴到格子右边缘。
     units 由 updateEnemies 每帧算一次，别每个敌人重扫一遍格子。 */
  function blockingUnit(e, units) {
    let best = null;
    let bestD = Infinity;
    for (const u of units) {
      const r = unitRect(u);
      if (e.y < r.y - e.r * 0.6 || e.y > r.y + r.h + e.r * 0.6) continue;
      const touch = r.x + r.w + e.r - 6;                 // 敌人边缘刚碰到格子右边缘
      const deep = r.x + r.w * (1 - TUNE.enemyReach);    // 压进格子太深就不算挡
      if (e.x > touch || e.x < deep) continue;
      const d = Math.abs(e.x - touch);
      if (d < bestD) { bestD = d; best = u; }
    }
    return best;
  }

  function activeUnits() {
    const out = [];
    const seen = new Set();
    for (const u of G.slots) {
      if (!u || seen.has(u)) continue;
      seen.add(u);
      out.push(u);
    }
    return out;
  }


  /* ----------------------------------------------------------
     波次
     ---------------------------------------------------------- */

  const stageMul = (base) => Math.pow(base, G.stage - 1);

  function waveCount(n) {
    return Math.round(TUNE.countBase + n * TUNE.countPerWave);
  }

  function waveHp(n) {
    return TUNE.hpBase * Math.pow(TUNE.hpGrowth, n - 1) * stageMul(TUNE.stageHpMul);
  }

  function waveSpeed(n) {
    return (TUNE.speedBase + n * TUNE.speedPerWave) * stageMul(TUNE.stageSpeedMul);
  }

  function waveEnemyAtk(n) {
    return TUNE.enemyAtkBase * Math.pow(TUNE.enemyAtkGrowth, n - 1) * stageMul(TUNE.stageAtkMul);
  }

  function startBattle() {
    if (G.phase !== 'prep') return;
    const filled = G.slots.filter(Boolean).length;
    if (filled === 0) { toast('先拖一个队员上场'); return; }

    G.phase = 'battle';
    G.toast = '';
    G.toastT = 0;                       // 清掉「拖进格子」的准备提示，战斗中不再显示
    G.refreshCount = 0;                 // 每波刷新价格重置
    // 待命区不保留：开战就清掉（只当合成中转站用）
    G.bench.fill(null);
    G.pick = null;
    // BOSS 波按关卡查表（BOSS_SCHEDULE）；BOSS 最后出场，不占小兵名额
    G.bossKind = DATA.bossForWave(G.wave, G.stage);
    G.spawnPlan = DATA.wavePlan(G.wave, G.stage);
    G.planIdx = 0;
    G.spawnLeft = G.spawnPlan.length + (G.bossKind ? 1 : 0);
    G.spawnInterval = Math.max(0.15, TUNE.spawnBase - G.wave * TUNE.spawnDrop);
    G.spawnTimer = 0.25;
    G.battleT = 0;
    G.bullets.length = 0;
    G.enemies.length = 0;
    G.bits.length = 0;
    G.floats.length = 0;
    G.rings.length = 0;
    G.flashes.length = 0;
    G.shells.length = 0;
    for (const u of G.slots) if (u) u.cd = 0;
    SFX.battle();
    toast(G.bossKind ? `第 ${G.wave} 波 · ${BOSS[G.bossKind].name} 来了` : `第 ${G.wave} 波`);
    layoutStage(true);
  }

  // bossKind：不传 = 普通敌人；'minor'/'assassin'/'giant'/'major' = BOSS
  // type：普通敌人种类（'grunt' / 'runner' / 'brute'），默认小兵；BOSS 忽略 type
  function spawnEnemy(bossKind, type) {
    const boss = bossKind ? BOSS[bossKind] : null;
    const def = boss || ENEMIES[type] || ENEMIES.grunt;
    const hp = waveHp(G.wave) * (boss ? boss.hpMul : def.hpMul);
    const band = enemyLaneBand();
    // 敌人防御：波数/关卡越高压得越硬；难度靠血+防，不靠数量（2026-11-20 主人定）
    const armor = Math.min(TUNE.enemyArmorMax,
      (def.armor || 0) + TUNE.enemyArmorPerWave * (G.wave - 1) + TUNE.enemyArmorPerStage * (G.stage - 1));
    G.enemies.push({
      type: boss ? null : def.id,
      x: SPAWN_X - rand(0, 24),      // 从右侧街道边进来（不跑出屏幕外）
      y: boss ? band[0] + (band[1] - band[0]) * rand(0.2, 0.8)
              : rand(band[0], band[1]),
      hp, maxHp: hp,
      speed: waveSpeed(G.wave) * rand(0.9, 1.1) * (boss ? boss.speedMul : def.speedMul),
      atk: waveEnemyAtk(G.wave) * (boss ? boss.atkMul : def.atkMul),
      atkCd: rand(0.2, 0.9),
      atkTarget: null,
      r: boss ? boss.r : def.r,
      armor,
      boss: bossKind || null,
      leap: !!def.leap,              // 疾行者：不被单位阻挡（直冲基地）
      xp: def.xp || 1,
      slowT: 0,                      // 潮汐炮减速剩余时间
      t: rand(0, 6.28),
      runT: rand(0, 6.28),
      dustT: rand(0, 0.12),
      hitT: 0,                        // 受击闪白（割草反馈）
      dead: false,
    });
    G.spawnLeft--;
  }

  /* ----------------------------------------------------------
     每波三选一：清完一波，从池子里抽三张，选一张
     ---------------------------------------------------------- */

  /* 三选一：按玩家等级解锁稀有度，权重抽取且不重复（词条见 squad-data.js 的 AFFIX）。
     Lv1 只有普通；Lv4 开稀有；Lv7 开史诗（本关上限 Lv10，后 4 级能摸到史诗）。
     前期不会直接刷出「伤害 +60%」这种超模卡。 */
  function upgradeTierWeights() {
    const w = { 1: 70, 2: 0, 3: 0 };
    if (G.level >= 4) { w[1] = 62; w[2] = 38; }
    if (G.level >= 7) { w[1] = 45; w[2] = 38; w[3] = 17; }
    return w;
  }

  const affixKey = (a) => `${a.kind === undefined ? 'g' : a.kind}:${a.stat || 'flat'}`;

  function rollUpgrades() {
    const rows = [];
    for (let i = 0; i < KINDS.length; i++) {
      if (KINDS[i].unlock > G.stage) continue;      // 没解锁的英雄不会出现在三选一
      for (const a of AFFIX) {
        if (a.minLv > G.level) continue;
        if (a.only && !KINDS[i][a.only]) continue;
        if (a.stat === 'pellets' && KINDS[i].pellets !== 1) continue;
        rows.push({ ...a, kind: i, label: `${KINDS[i].name} · ${a.name}` });
      }
    }
    // 金币是通用条目，不绑兵种
    for (const a of AFFIX) if (a.flat && a.minLv <= G.level) rows.push({ ...a, label: a.name });

    const pool = rows.slice();
    const picks = [];
    const used = new Set();
    const weights = upgradeTierWeights();
    while (picks.length < 3 && pool.length) {
      const tiers = [1, 2, 3].filter((t) => weights[t] > 0 && pool.some((a) => a.tier === t && !used.has(affixKey(a))));
      if (!tiers.length) break;
      let total = tiers.reduce((s, t) => s + weights[t], 0);
      let r = Math.random() * total;
      let tier = tiers[tiers.length - 1];
      for (const t of tiers) { r -= weights[t]; if (r <= 0) { tier = t; break; } }

      const bag = pool.filter((a) => a.tier === tier && !used.has(affixKey(a)));
      if (!bag.length) break;
      const pick = bag[Math.floor(Math.random() * bag.length)];
      used.add(affixKey(pick));
      picks.push(pick);
    }
    return picks;
  }

  function applyUpgrade(u) {
    if (u.flat) {
      G.coins += u.flat;
    } else {
      const b = G.buff[u.kind];
      if (b[u.stat] === undefined) b[u.stat] = 1;
      if (u.add) b[u.stat] += u.add;
      else b[u.stat] *= u.mul;
    }
    G.flash = 0.2;
    SFX.battle();
  }

  function settleWave() {
    // 一波结束：把上一波残留的子弹 / 爆汁 / 飘字 / 冲击环 / 尸体清干净，
    // 回准备时画面不留垃圾（2026-11-20 主人反馈）。
    G.bullets.length = 0;
    G.bits.length = 0;
    G.floats.length = 0;
    G.rings.length = 0;
    G.flashes.length = 0;
    G.shells.length = 0;
    G.enemies.length = 0;

    const gain = TUNE.waveBonusBase + G.wave * TUNE.waveBonusPer;
    G.coins += gain;
    if (G.wave >= DATA.wavesFor(G.stage)) {
      G.phase = 'win';
      G.flash = 0.6;
      SFX.win();
      // 通关后解锁下一关，进度落盘
      if (G.stage < TUNE.stages) {
        HIGHEST = Math.max(HIGHEST, G.stage + 1);
        saveStage();
      }
      finishRun(true);
      layoutStage(false);
      return;
    }
    G.wave++;
    G.refreshCount = 0;                 // 每波结束付费刷新从基础价重新起价
    // 2026-12-16：白送候选改成每 freeBenchEvery 波一次（默认 2），第一关不再每波塞一个人
    if (G.wave % Math.max(1, TUNE.freeBenchEvery || 1) === 0) rollBenchFree();
    SFX.clear();
    G.phase = 'prep';                   // 三选一只在升级时弹，清波直接回准备
    toast(`第 ${G.wave - 1} 波清除  +${gain} 金币`);
    layoutStage(true);
  }

  function lose() {
    G.phase = 'over';
    G.baseHit = 0.6;
    finishRun(false);
    layoutStage(false);
    SFX.lose();
  }

  /* 一局结束只记进度：通关标记 + 首通发强化点；没有货币、没有商店。 */
  function finishRun(win) {
    if (G.finished) return;
    G.finished = true;
    G.firstClear = win && !SAVE.cleared[G.stage - 1];
    if (win) SAVE.cleared[G.stage - 1] = true;
    SAVE.stats.runs++;
    if (win) SAVE.stats.wins++;
    SAVE.stats.kills += G.stats.kills;
    if (win) SAVE.stats.bestStage = Math.max(SAVE.stats.bestStage, G.stage);
    // 首通发强化点，重复通关不再发（单机不做刷子）
    G.pointsGained = 0;
    if (G.firstClear) {
      G.pointsGained = PTS[G.stage - 1] || 0;
      SAVE.pts += G.pointsGained;
    }
    refreshAttrs();
    saveGame();
  }

  function restart() {
    G.phase = 'prep';
    G.wave = 1;
    G.coins = TUNE.startCoins;
    G.slots.fill(null);
    resetOpen();                              // 格子摆放解锁：每关重新从中心 3×3 开始扩
    G.bench.fill(null);
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.bits.length = 0;
    G.floats.length = 0;
    G.rings.length = 0;
    G.flashes.length = 0;
    G.shells.length = 0;
    G.spawnLeft = 0;
    G.spawnPlan = [];
    G.planIdx = 0;
    G.seenTypes = {};
    G.tide = 0;
    G.tideFx = 0;
    G.stats = { kills: 0, merges: 0, best: 1, deaths: 0, tides: 0 };
    G.finished = false;
    G.firstClear = false;
    G.pointsGained = 0;
    G.buff = KINDS.map(() => ({ dmg: 1, rate: 1, range: 1, pellets: 0, hp: 1, heal: 1, armor: 1, coin: 1, haste: 1 }));
    G.choices = null;
    G.level = 1;
    G.xp = 0;
    G.pendingLevels = 0;
    G.levelFrom = 'battle';
    G.panelDetail = null;
    G.coinAcc = 0;
    G.refreshCount = 0;
    G.pick = null;
    G.panel = false;
    G.bossKind = null;
    G.shake = 0;
    G.flash = 0;
    seedBench();
    toast('点一下选中，点另一个同款合成');
    layoutStage(false);
  }

  // 通一关 → 下一关（重置局内，保留跨局等级和关卡进度）
  function nextStage() {
    if (G.stage < TUNE.stages) {
      G.stage++;
      HIGHEST = Math.max(HIGHEST, G.stage);
      saveStage();
    }
    restart();
    toast(`${TUNE.worldName || '第一世界'} · 第 ${G.stage} 关`);
  }

  // 开局送 3 个：按已解锁英雄轮流给，尽量不重复（自动合成留给刷新和拖回）
  function seedBench() {
    const pool = [];
    for (let i = 0; i < KINDS.length; i++) if (KINDS[i].unlock <= G.stage) pool.push(i);
    for (let i = 0; i < BENCH_N; i++) G.bench[i] = makeUnit(pool[i % pool.length], 1);
  }

  /* ----------------------------------------------------------
     刷新（抽人）
     ---------------------------------------------------------- */

  function emptyBench() {
    return G.bench.indexOf(null);
  }

  function refreshPrice() {
    return TUNE.refreshCost + G.refreshCount * TUNE.refreshStep;
  }

  /* 候选数量：前期 2 个，第 3 关或本关 Lv6 起 3 个。
     星级：前 2 关只出 1 星；第 3 关起才可能出 2 星，第 7 关起才可能出 3 星。
     这样「前期直接刷出高星」的送分局面不会出现。 */
  function benchCandidateCount() {
    return (G.stage >= 3 || G.level >= 6) ? 3 : 2;
  }

  function maxBenchStar() {
    if (G.stage < TUNE.star2FromStage) return 1;
    const s3 = G.stage - TUNE.star3FromStage;
    if (s3 >= 0) {
      const p3 = Math.min(0.18, 0.04 + s3 * 0.02 + (G.level >= 12 ? 0.03 : 0));
      if (Math.random() < p3) return 3;
    }
    const s2 = G.stage - TUNE.star2FromStage;
    const p2 = Math.min(0.5, 0.15 + s2 * 0.04 + (G.level >= 8 ? 0.05 : 0));
    return Math.random() < p2 ? 2 : 1;
  }

  // 抽候选：付费刷新、开局都走这里
  function rollBench() {
    for (let i = 0; i < BENCH_N; i++) G.bench[i] = null;
    const n = benchCandidateCount();
    for (let i = 0; i < n; i++) G.bench[i] = makeBenchItem();
    autoMergeBench();
  }

  // 清波白送：只补待命区的空位（默认 1 个），不覆盖已有候选。
  // 2026-11-20 主人反馈「刷新给的太强」——原来每波整批免费刷 3 个，等于白送一波经济。
  function rollBenchFree() {
    let added = 0;
    const max = TUNE.freeBenchPerClear || 1;
    for (let i = 0; i < BENCH_N && added < max; i++) {
      if (G.bench[i]) continue;
      G.bench[i] = makeUnit(randomKind(), maxBenchStar());   // 白送只给单位，格子卡得自己刷新抽
      added++;
    }
    autoMergeBench();
  }

  // 刷新 = 换一批候选：待命区原来的直接丢掉重抽（原版就是这样，满了也能刷）
  function refresh() {
    if (G.phase !== 'prep') { toast('开战中不能刷新'); return; }
    const price = refreshPrice();
    if (G.coins < price) { toast('金币不够'); return; }
    G.coins -= price;
    G.refreshCount++;
    rollBench();
    G.pick = null;
    SFX.battle();
    toast(`刷新 -${price} 金币`);
  }

  /* ----------------------------------------------------------
     合成
     ---------------------------------------------------------- */

  function mergeFx(u) {
    // 在场上按格子中心放特效；在待命位就按待命位中心放（不会跌到屏幕外）
    let p;
    if (u.cell >= 0) {
      p = unitCenter(u);
    } else {
      const bi = G.bench.indexOf(u);
      p = bi >= 0 ? benchCenter(bi) : { x: W / 2, y: BENCH.y + BENCH.cardH / 2 };
    }
    G.stats.merges++;
    G.stats.best = Math.max(G.stats.best, u.star);
    // 局部反馈：本体闪一下 + 扩散环 + 粒子 + 飘字；不整屏抖/闪（主人反感）
    u.fxT = 0.45;
    G.rings.push({
      x: p.x, y: p.y, r: 6, life: 0.55, maxLife: 0.55,
      color: u.star >= 4 ? '255,224,138' : '255,209,102',
    });
    for (let n = 0; n < 22; n++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(70, 260);
      G.bits.push({
        x: p.x, y: p.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50,
        life: rand(0.35, 0.75), max: 0.75,
        color: u.star >= 4 ? '#ffe08a' : '#ffd166',
        size: rand(1.5, 3.5),
      });
    }
    G.floats.push({
      x: p.x, y: p.y - 24, vy: -70, life: 1.1, max: 1.1,
      text: `${u.star} 星`, color: '#ffe08a', size: 22,
    });
    SFX.merge(u.star);
  }

  // 待命区自动合成：同兵种同星会自己往上合（原版待命区就是自动合）
  function autoMergeBench() {
    let guard = 0;
    while (guard++ < 20) {
      let merged = false;
      for (let i = 0; i < BENCH_N && !merged; i++) {
        const a = G.bench[i];
        if (!a || isCellCard(a) || a.star >= maxStarOf(a.kind)) continue;
        for (let j = i + 1; j < BENCH_N; j++) {
          const b = G.bench[j];
          if (b && !isCellCard(b) && b.kind === a.kind && b.star === a.star) {
            G.bench[j] = null;
            a.star++;
            refreshUnitHp(a);
            mergeFx(a);
            merged = true;
            break;
          }
        }
      }
      if (!merged) break;
    }
  }

  /* ----------------------------------------------------------
     HUD 上的小提示
     ---------------------------------------------------------- */

  function addFloat(x, y, text, color, size, vy) {
    G.floats.push({ x, y, vy: vy || -60, life: 0.8, max: 0.8, text, color, size: size || 22 });
  }

  /* ----------------------------------------------------------
     输入
     ---------------------------------------------------------- */

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  let rect = null;
  function measure() {
    rect = canvas.getBoundingClientRect();
  }

  function toLogic(e) {
    const r = rect || canvas.getBoundingClientRect();
    if (r.width <= 0) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
    };
  }

  const hitRect = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

  function slotIndexAt(p) {
    const c = Math.floor((p.x - GRID.x) / CELL);
    const r = Math.floor((p.y - GRID.y) / CELL);
    if (c < 0 || c >= GRID.cols || r < 0 || r >= GRID.rows) return -1;
    return r * GRID.cols + c;
  }

  function benchIndexAt(p) {
    const rects = benchRects();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return i;
    }
    return -1;
  }

  let dragId = null;
  let press = null;   // 按下时的落点：移动超过阈值算拖拽，否则算点击

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragId !== null) return;
    dragId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    measure();
    const p = toLogic(e);
    audioOn();

    if (hitRect(MUTE_BTN, p)) {
      muted = !muted;
      try { localStorage.setItem('doudou.squad.muted', muted ? '1' : '0'); } catch { /* ignore */ }
      if (!muted) audioOn();
      return;
    }

    // 战斗倍速：×1 → ×2 → ×3 → ×1（准备阶段点了也记住，开战生效）
    if (hitRect(SPEED_BTN, p)) {
      G.speed = G.speed === 1 ? 2 : G.speed === 2 ? 3 : 1;
      toast(`战斗速度 ×${G.speed}${G.phase === 'battle' ? '' : '（开战后生效）'}`);
      return;
    }

    if (G.panel) {
      if (hitRect(PANEL_BTN, p)) { G.panel = false; G.panelDetail = null; return; }
      if (G.panelDetail !== null) {
        const d = detailRects();
        if (hitRect(d.back, p)) { G.panelDetail = null; return; }
        for (const stat of ATTR_KEYS) {
          if (hitRect(d.attrs[stat], p)) { spendAttr(G.panelDetail, stat); return; }
        }
        for (let n = 0; n < d.skills.length; n++) {
          if (hitRect(d.skills[n], p)) { spendSkill(G.panelDetail); return; }
        }
        return;                                     // 详情页里点别处不误关
      }
      if (hitRect(SAVE_BTN, p)) { exportSave(); return; }
      if (hitRect(LOAD_BTN, p)) { importSave(); return; }
      if (hitRect(RESET_BTN, p)) { resetPoints(); return; }
      const rows = panelRows();
      for (let i = 0; i < rows.length; i++) {
        if (hitRect(rows[i], p)) { G.panelDetail = i; return; }
      }
      G.panel = false;
      return;
    }

    if (hitRect(PANEL_BTN, p)) {
      if (G.phase !== 'prep') { toast('战斗中不能看养成'); return; }   // 面板盖战场但不暂停，战斗中禁开
      G.panel = true;
      G.panelDetail = null;
      return;
    }

    // 潮汐炮：战斗中点战场右下的圆形按钮（准备阶段不显示、不触发）
    if (G.phase === 'battle' && Math.hypot(p.x - TIDE_BTN.x, p.y - TIDE_BTN.y) <= TIDE_BTN.r + 10) {
      useTide();
      return;
    }

    if (G.phase === 'choose') {
      const rects = choiceRects();
      for (let i = 0; i < rects.length; i++) {
        if (hitRect(rects[i], p) && G.choices && G.choices[i]) {
          chooseUpgrade(i);
          return;
        }
      }
      return;
    }

    if (G.phase === 'win') { nextStage(); return; }
    if (G.phase === 'over') { restart(); return; }
    if (hitRect(BTN.refresh, p)) { refresh(); return; }
    if (hitRect(BTN.fight, p)) { startBattle(); return; }
    if (G.phase !== 'prep') return;

    const si = slotIndexAt(p);
    if (si >= 0) {
      // 点格子：有单位 → 选中/换位；空格 → 留着 press，让 tap 把手上选中的单位放进来
      press = { x: p.x, y: p.y, from: 'slot', i: si, unit: G.slots[si] || null, moved: false };
      return;
    }
    const bi = benchIndexAt(p);
    if (bi >= 0) {
      press = { x: p.x, y: p.y, from: 'bench', i: bi, unit: G.bench[bi], moved: false };
      return;
    }
    // 点到战场 / 待命区以外：取消选中
    G.pick = null;
    press = { x: p.x, y: p.y, from: 'none', i: -1, unit: null, moved: false };
  }

  function onMove(e) {
    if (e.pointerId !== dragId) return;
    const p = toLogic(e);
    if (!press) return;
    // 点击/拖拽阈值按 CSS px 算（10 CSS ≈ 手指抖动），别用逻辑 px 写死 6
    const slop = 10 * (W / ((rect && rect.width) || W));
    if (!press.moved && Math.hypot(p.x - press.x, p.y - press.y) > slop) {
      press.moved = true;
      if (press.unit) {
        G.drag = { from: press.from, i: press.i, unit: press.unit, x: p.x, y: p.y };
        G.pick = null;
      }
    }
    if (press.moved && G.drag) {
      G.drag.x = p.x;
      G.drag.y = p.y;
    }
    if (e.cancelable) e.preventDefault();
  }

  function onUp(e) {
    if (e.pointerId === dragId) {
      const p = toLogic(e);
      if (press && press.moved && G.drag) drop(G.drag, p);
      else if (press) tap(press, p);
      G.drag = null;
      press = null;
    }
    if (e.pointerId === dragId) dragId = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  // 点按操作：点一个单位选中，再点同兵种同星 → 合成；点空地 → 把选中的放过去
  function tap(pr, p) {
    if (G.phase !== 'prep') return;
    const unit = pr.unit;
    const pick = G.pick;

    if (unit) {
      if (!pick) { G.pick = { unit, from: pr.from, i: pr.i }; SFX.battle(); return; }
      if (pick.unit === unit) { G.pick = null; return; }
      if (!pick.unit || !unit || isCellCard(pick.unit) || isCellCard(unit)) {
        // 格子卡不能合：重新选中
        G.pick = { unit, from: pr.from, i: pr.i };
        SFX.battle();
        return;
      }
      if (pick.unit.kind === unit.kind && pick.unit.star === unit.star && unit.star < maxStarOf(unit.kind)) {
        mergeInto(pick, pr);
        G.pick = null;
        return;
      }
      G.pick = { unit, from: pr.from, i: pr.i };
      return;
    }

    if (!pick) return;
    // 点按和拖拽走同一条落点逻辑：格子吸附、最近可放位置、合成、放回待命区全一致
    const src = pick.unit;
    const oldCell = src.cell;
    const oldBench = pick.from === 'bench' ? pick.i : -1;
    drop({ from: pick.from, i: pick.i, unit: src }, p);
    // 放不下就保留选中，别让玩家白点一次
    const moved = pick.from === 'slot' ? src.cell !== oldCell : G.bench[oldBench] !== src;
    if (moved) G.pick = null;
  }

  // 把 a 合到 b 身上（点按合成）
  function mergeInto(a, b) {
    const src = a.unit;
    const tgt = b.unit;
    if (!src || !tgt || src === tgt) return;
    if (isCellCard(src) || isCellCard(tgt)) return;   // 格子卡不合成
    if (a.from === 'slot') vacate(src); else G.bench[a.i] = null;
    tgt.star++;
    refreshUnitHp(tgt);
    mergeFx(tgt);
    autoMergeBench();
  }

  function drop(d, p) {
    const u = d.unit;
    if (!u) return;
    const c = Math.floor((p.x - GRID.x) / CELL);
    const r = Math.floor((p.y - GRID.y) / CELL);
    if (c >= 0 && c < GRID.cols && r >= 0 && r < GRID.rows) {
      // 格子卡：拖到棋盘边上，按形状解锁
      if (isCellCard(u)) {
        const at = findCellAnchor(u.shape, r * GRID.cols + c, 2);
        if (at < 0) return;
        if (placeCell(u.shape, at)) {
          if (d.from === 'bench') G.bench[d.i] = null;
          G.pick = null;
          SFX.merge(2);
          toast(`解锁 ${u.shape.cells.length} 个格子`);
          autoMergeBench();
        }
        return;
      }
      const c0 = clamp(c - Math.floor((u.w - 1) / 2), 0, GRID.cols - u.w);
      const r0 = clamp(r - Math.floor((u.h - 1) / 2), 0, GRID.rows - u.h);
      const cell = r0 * GRID.cols + c0;
      const tgt = G.slots[cell];
      const canMerge = tgt && tgt !== u && tgt.kind === u.kind && tgt.star === u.star && tgt.star < MAX_STAR;
      let at = cell;
      if (!canMerge) {
        const near = findNearestPlacement(cell, u.w, u.h, u, 2);
        if (near < 0) return;          // 附近实在没地方，不动
        at = near;
      }
      dropToSlot(d, at);
      return;
    }
    const bi = benchIndexAt(p);
    if (bi >= 0) dropToBench(d, bi);
  }

  function dropToSlot(d, cell) {
    const src = d.unit;
    if (!src) return;

    // 格子卡：按形状解锁（点按放置也走这里）
    if (isCellCard(src)) {
      const at = findCellAnchor(src.shape, cell, 2);
      if (at < 0) return;
      if (placeCell(src.shape, at)) {
        if (d.from === 'bench') G.bench[d.i] = null;
        G.pick = null;
        SFX.merge(2);
        toast(`解锁 ${src.shape.cells.length} 个格子`);
        autoMergeBench();
      }
      return;
    }

    if (src.cell === cell) return;

    const tgt = G.slots[cell];
    if (tgt && tgt !== src && tgt.kind === src.kind && tgt.star === src.star && tgt.star < maxStarOf(tgt.kind)) {
      // 合成：目标升一星，源整个消失
      if (d.from === 'slot') vacate(src); else G.bench[d.i] = null;
      tgt.star++;
      refreshUnitHp(tgt);
      mergeFx(tgt);
      return;
    }

    if (d.from === 'slot') {
      const old = src.cell;
      vacate(src);
      if (canPlace(cell, src.w, src.h)) { occupy(cell, src); return; }
      occupy(old, src);       // 放不下就回原位
      return;
    }

    if (!canPlace(cell, src.w, src.h)) return;
    G.bench[d.i] = null;
    occupy(cell, src);
  }

  function dropToBench(d, bi) {
    const src = d.unit;
    if (!src) return;
    if (d.from === 'bench' && d.i === bi) return;
    const tgt = G.bench[bi];

    // 同兵种同星 → 待命区里直接合成（格子卡不参与合成）
    if (!isCellCard(src) && !isCellCard(tgt) && tgt && tgt !== src && tgt.kind === src.kind && tgt.star === src.star && tgt.star < maxStarOf(tgt.kind)) {
      if (d.from === 'slot') vacate(src); else G.bench[d.i] = null;
      tgt.star++;
      refreshUnitHp(tgt);
      mergeFx(tgt);
      autoMergeBench();
      return;
    }

    // 槽被占且不能合：挪到任意空槽（场上拖回来的也接）
    let dest = bi;
    if (tgt) {
      dest = emptyBench();
      if (dest < 0) { toast('待命区满了'); return; }
    }
    if (d.from === 'slot') vacate(src); else G.bench[d.i] = null;
    G.bench[dest] = src;
  }

  /* ----------------------------------------------------------
     更新
     ---------------------------------------------------------- */

  function update(dt) {
    G.time += dt;
    if (G.toastT > 0) G.toastT -= dt;
    if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 60);
    if (G.flash > 0) G.flash = Math.max(0, G.flash - dt * 2.4);
    if (G.baseHit > 0) G.baseHit = Math.max(0, G.baseHit - dt);
    if (G.tideFx > 0) G.tideFx = Math.max(0, G.tideFx - dt);

    countAux();

    // 金币只有三源（2026-11-20 主人定）：①战争顾问上场后每秒产 ②清一波奖励 ③三选一的补给
    // 准备阶段时间冻结，不产金币——之前「不开始也一直加钱」就是这里没 gate 住。
    if (G.phase === 'battle') {
      const perSec = (KINDS[IDX.advisor].coin || 0) * G.aux.advisor
        * masteryOf(IDX.advisor).coin * (G.buff[IDX.advisor].coin || 1);
      if (perSec > 0) {
        G.coinAcc += dt * perSec;
        const n = Math.floor(G.coinAcc);
        if (n > 0) { G.coins += n; G.coinAcc -= n; }
      }

      // 医务兵：全队回血（医生不自奶，否则会互相回成打不死的铁王八）
      if (G.aux.medic > 0) {
        const heal = (KINDS[IDX.medic].heal || 0) * G.aux.medic
          * masteryOf(IDX.medic).heal * (G.buff[IDX.medic].heal || 1) * dt;
        const seen = new Set();
        for (const u of G.slots) {
          if (!u || seen.has(u)) continue;
          seen.add(u);
          if (KINDS[u.kind].id === 'medic') continue;
          if (u.hp >= u.maxHp) continue;
          u.hp = Math.min(u.maxHp, u.hp + u.maxHp * heal);
        }
      }
    }

    if (G.phase === 'battle') {
      G.battleT += dt;
      updateSpawn(dt);
      updateEnemies(dt);
      // 漏一个怪就直接结束：不再继续开火 / 结算这一波
      if (G.phase === 'battle') {
        updateUnits(dt);
        updateBullets(dt);
        // 最后一发打死怪可能触发升级弹窗；这时先别结算波次，等选完再继续
        if (G.phase !== 'battle') return;
        if (G.spawnLeft <= 0 && !G.enemies.some((e) => !e.dead)) {
          G.battleT = 0;
          settleWave();
        } else if (G.battleT > 90) {
          // 兜底：一波超过 90 秒一定是有东西卡住了（弹道打空 / 医护回血打不死 / 单位全灭）
          G.battleT = 0;
          G.enemies.length = 0;
          G.spawnLeft = 0;
          toast('清场超时，直接结算');
          settleWave();
        }
      }
    }

    updateBits(dt);
    updateFlashes(dt);
    updateShells(dt);
    updateFloats(dt);
    updateRings(dt);
    // 合成闪白的局部计时 / 开火后座衰减
    for (const u of G.slots) {
      if (!u) continue;
      if (u.fxT > 0) u.fxT -= dt;
    }
    for (const u of G.bench) if (u && u.fxT > 0) u.fxT -= dt;
  }

  function updateRings(dt) {
    for (const r of G.rings) {
      r.life -= dt;
      r.r += dt * 160;
    }
    G.rings = G.rings.filter((r) => r.life > 0);
  }

  // 场上辅助英雄数量（医务兵 / 工程师 / 战争顾问 / 鼓号手）
  function countAux() {
    const c = { medic: 0, engineer: 0, advisor: 0, drum: 0 };
    const seen = new Set();
    for (const u of G.slots) {
      if (!u || seen.has(u)) continue;
      seen.add(u);
      const id = KINDS[u.kind].id;
      if (c[id] !== undefined) c[id]++;
    }
    G.aux = c;
  }

  function updateSpawn(dt) {
    if (G.spawnLeft <= 0) return;
    G.spawnTimer -= dt;
    if (G.spawnTimer <= 0) {
      // 本波最后一只 = BOSS（BOSS 压轴）
      if (G.bossKind && G.spawnLeft === 1) {
        const boss = G.bossKind;
        G.bossKind = null;
        spawnEnemy(boss);
      } else {
        const type = G.spawnPlan[G.planIdx++] || 'grunt';
        if (type !== 'grunt' && !G.seenTypes[type] && ENEMIES[type]) {
          G.seenTypes[type] = true;
          toast(type === 'runner' ? '疾行者出现：不会被阻挡，直冲基地' : '铁甲兵出现：血厚甲硬，慢慢啃前排');
        }
        spawnEnemy(null, type);
      }
      G.spawnTimer = G.spawnInterval;
    }
  }

  function updateEnemies(dt) {
    const units = activeUnits();
    for (const e of G.enemies) {
      if (e.dead) continue;
      e.t += dt * 6;
      if (e.hitT > 0) e.hitT = Math.max(0, e.hitT - dt);
      if (e.slowT > 0) e.slowT = Math.max(0, e.slowT - dt);

      // 面前有单位：停下来打它（原版的僵尸围人）
      // 疾行者（leap）不啃单位：从防线缝隙直冲基地 —— 漏了直接输，必须优先打死
      const blocker = e.leap ? null : blockingUnit(e, units);
      if (blocker) {
        e.atkTarget = blocker;
        e.atkCd -= dt;
        if (e.atkCd <= 0) {
          e.atkCd = TUNE.enemyAtkCd;
          damageUnit(blocker, e.atk);
        }
        continue;
      }
      e.atkTarget = null;

      e.runT += dt * (6 + e.speed * 0.06);
      e.dustT -= dt;
      if (e.dustT <= 0 && G.bits.length < 200) {
        e.dustT = e.boss ? 0.2 : 0.12;
        G.bits.push({
          x: e.x + e.r * 0.7,
          y: e.y + e.r * 0.85,
          vx: rand(40, 90),
          vy: rand(-70, -20),
          grav: 90,
          drag: 0.9,
          color: '#b9a48c',
          alpha: 0.45,
          size: rand(5, 9),
          life: 0.45,
          max: 0.45,
        });
      }

      const slowMul = e.slowT > 0 ? (1 - (TUNE.tideSlow || 0)) : 1;
      e.x -= e.speed * slowMul * dt;       // 从右往左压
      if (e.x <= BASE_X + 10) {
        // 漏一个怪就输：没有基地血条，这条底线就是「家」，破了当场结束
        e.dead = true;
        G.baseHit = 0.6;                   // 基地线局部红脉冲，不抖屏不闪屏
        SFX.hurt();
        for (let n = 0; n < 10; n++) {
          const a = rand(0, Math.PI * 2);
          G.bits.push({
            x: BASE_X, y: e.y, vx: Math.cos(a) * rand(60, 220), vy: Math.sin(a) * rand(60, 220),
            life: 0.5, max: 0.5, color: '#ff6a55', size: rand(2, 5),
          });
        }
        lose();
        return;
      }
    }
    G.enemies = G.enemies.filter((e) => !e.dead);
  }

  function damageUnit(u, dmg) {
    // 减伤 = 工程师光环（每个 -6%，专精和词条再乘）+ 该兵种自己点的防御；合计封顶 45%
    const aura = 0.06 * (G.aux ? G.aux.engineer : 0)
      * masteryOf(IDX.engineer).armor * (G.buff[IDX.engineer].armor || 1);
    const armor = Math.min(0.45, aura + defMul(u.kind));
    dmg *= (1 - armor);
    u.hp -= dmg;
    const c = unitCenter(u);
    addFloat(c.x + rand(-10, 10), c.y - u.h * CELL * 0.18, `-${Math.round(dmg)}`, '#ff9a8a', 20);
    G.bits.push({
      x: c.x, y: c.y, vx: rand(-50, 50), vy: rand(-70, -10),
      life: 0.3, max: 0.3, color: '#ff6a55', size: rand(2, 4),
    });
    SFX.unitHit();
    if (u.hp <= 0) killUnit(u);
  }

  function killUnit(u) {
    const c = unitCenter(u);
    vacate(u);
    G.stats.deaths++;
    SFX.unitDown();
    for (let n = 0; n < 14; n++) {
      const a = rand(0, Math.PI * 2);
      G.bits.push({
        x: c.x, y: c.y, vx: Math.cos(a) * rand(60, 240), vy: Math.sin(a) * rand(60, 240),
        life: rand(0.3, 0.6), max: 0.6, color: n % 2 ? KINDS[u.kind].color : '#9fb4c8', size: rand(2, 5),
      });
    }
    addFloat(c.x, c.y - 30, '阵亡', '#ffb0a0', 24);
    G.toast = `${KINDS[u.kind].name} 阵亡`;
    G.toastT = 1.1;
  }

  function updateUnits(dt) {
    const seen = new Set();
    for (let i = 0; i < G.slots.length; i++) {
      const u = G.slots[i];
      if (!u || seen.has(u)) continue;      // 大单位占多格，只处理一次
      seen.add(u);
      if (unitDmg(u) <= 0) continue;        // 辅助位不开火，靠 update 里的光环
      const c = unitCenter(u);
      const range = unitRange(u);
      u.cd -= dt;
      if (u.cd > 0) continue;

      // 射程内、最靠近基地的敌人（横屏后基地在左，x 越小越近）
      let best = null;
      let bestX = Infinity;
      for (const e of G.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - c.x, e.y - c.y);
        if (d > range) continue;
        if (e.x < bestX) { bestX = e.x; best = e; }
      }
      if (!best) continue;

      u.cd = 1 / unitRate(u);
      fire(u, c, best);
    }
  }

  function fire(u, c, target) {
    const k = KINDS[u.kind];
    const m = masteryOf(u.kind);
    const dmg = unitDmg(u);
    // 星级质变：3 星多一条弹道，5 星再多一条
    let n = k.pellets || 1;
    if (k.id !== 'shot') {
      if (u.star >= 3) n += 1;
      if (u.star >= 5) n += 1;
    } else if (u.star >= 5) {
      n += 1;                          // 霰弹 5 星也 +1 弹丸，别让 5 星反而掉队
    }
    n += (G.buff[u.kind] && G.buff[u.kind].pellets) || 0;
    n += m.pellets;                         // 专精：该兵种的弹道/弹丸节点
    const baseSize = k.id === 'snipe' ? 5 : 4;
    const sizeScale = Math.sqrt(u.w * u.h);
    const spriteH = CELL * 1.15 * BATTLE_SPRITE_MUL * (1 + (u.star - 1) * 0.045);
    const art = unitArt(k.id, u.star);
    const muzzle = art
      ? spriteH * (art.naturalWidth / art.naturalHeight) * 0.46
      : CELL * 0.4 * sizeScale;
    let mainAng = 0;
    let muzzleX = c.x + muzzle;
    let muzzleY = c.y;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * CELL * 0.18 * sizeScale;
      // 瞄准角必须从「子弹出生点」算：旧版从单位中心算，枪口一偏移就打空
      const sx = c.x + muzzle;
      const sy = c.y + off;
      // 只有霰弹兵是真扇形散射；其他兵种的多弹道都瞄准同一个目标
      const ang = Math.atan2(target.y - sy, target.x - sx) + (k.id === 'shot' ? off * 0.01 : 0);
      if (i === 0) { mainAng = ang; muzzleX = sx; muzzleY = sy; }
      const sp = k.id === 'snipe' ? 1500 : 1050;
      G.bullets.push({
        x: sx,                             // 枪口在身体右侧
        y: sy,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        dmg,
        color: k.color,
        pierce: (k.pierce || 0) + m.pierce,
        splash: (k.splash || 0) * m.splash,
        hit: [],
        life: 1.4,
        size: (baseSize + (u.star - 1) * 0.9) * (sizeScale > 1.4 ? 1.3 : 1),
        glow: u.star >= 4,
        star: u.star,
      });
    }
    SFX.shoot(u.kind);
    G.bits.push({
      x: muzzleX, y: muzzleY + rand(-6, 6), vx: rand(60, 140), vy: rand(-40, 40),
      life: 0.18, max: 0.18, color: k.color, size: 6,
    });
    if (G.flashes.length < 32) {
      const flashSize = k.id === 'cannon' || k.id === 'mortar' ? 24
        : k.id === 'snipe' ? 18 : 14;
      G.flashes.push({
        x: muzzleX, y: muzzleY, ang: mainAng, life: 0.09, max: 0.09,
        color: k.color, size: flashSize + (u.star - 1) * 0.8,
      });
    }
    const heavyGun = k.id === 'cannon' || k.id === 'mortar';
    if (k.id !== 'mortar' && G.shells.length < 48) {
      G.shells.push({
        x: muzzleX - Math.cos(mainAng) * 10,
        y: muzzleY - Math.sin(mainAng) * 10,
        vx: -rand(40, 90),
        vy: -rand(80, 140),
        rot: rand(0, Math.PI * 2),
        rotV: rand(-14, 14),
        life: 0.6,
        max: 0.6,
        big: heavyGun,
      });
    }
    for (let s = 0; s < 3 && G.bits.length < 200; s++) {
      G.bits.push({
        x: muzzleX - Math.cos(mainAng) * rand(4, 12),
        y: muzzleY - Math.sin(mainAng) * rand(4, 12),
        vx: rand(-30, 40) - Math.cos(mainAng) * 20,
        vy: rand(-20, 30) - Math.sin(mainAng) * 10,
        grav: -30,
        drag: 0.94,
        color: '#9aa3ad',
        alpha: 0.28,
        size: 9,
        life: 0.45,
        max: 0.45,
      });
    }
  }

  function updateBullets(dt) {
    for (const b of G.bullets) {
      if (b.life <= 0) continue;
      const ox = b.x, oy = b.y;          // 上一帧位置：扫掠判定的起点
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      for (const e of G.enemies) {
        if (e.dead || b.hit.includes(e)) continue;
        // 用「上一帧 → 这一帧」的线段判定，子弹再快也不会从小怪身上穿过去
        if (distPointSeg(e.x, e.y, ox, oy, b.x, b.y) > e.r + b.size) continue;

        const dealt = b.dmg * (1 - (e.armor || 0));
        e.hp -= dealt;
        e.hitT = 0.1;              // 受击闪白：割草的手感
        b.hit.push(e);
        // 伤害数字：命中就飘一下（总数限流，别刷屏）；3 星起金色、5 星更大
        if (G.floats.length < 48) {
          addFloat(b.x + rand(-24, 24), e.y - e.r - 6 + rand(-10, 10), String(Math.round(dealt)),
            b.star >= 3 ? '#ffe08a' : '#fff6d0', b.star >= 5 ? 30 : b.star >= 3 ? 24 : 20,
            rand(-110, -55));
        }
        G.bits.push({
          x: b.x, y: b.y, vx: rand(-40, 40), vy: rand(-40, 40),
          life: 0.22, max: 0.22, color: b.color, size: 3,
        });
        if (b.splash) splashDamage(e, b.dmg * 0.55, b.splash);
        if (e.hp <= 0) killEnemy(e);
        if (b.pierce > 0) b.pierce--;
        else { b.life = 0; }
        break;
      }
      // 出界放在命中判定之后：一帧飞出屏幕的子弹，路上该打中的也要打中
      if (b.life > 0 && (b.x < -40 || b.x > W + 40 || b.y < -40 || b.y > H + 40)) b.life = 0;
    }
    G.bullets = G.bullets.filter((b) => b.life > 0);
  }

  function splashDamage(src, dmg, r) {
    for (const o of G.enemies) {
      if (o === src || o.dead) continue;
      if (Math.hypot(o.x - src.x, o.y - src.y) > r) continue;
      const dealt = dmg * (1 - (o.armor || 0));
      o.hp -= dealt;
      if (G.floats.length < 48) {
        addFloat(o.x + rand(-16, 16), o.y - o.r - 4, String(Math.round(dealt)), '#ffb37a', 16, rand(-95, -50));
      }
      if (o.hp <= 0) killEnemy(o);
    }
    for (let n = 0; n < 10; n++) {
      const a = rand(0, Math.PI * 2);
      G.bits.push({
        x: src.x + Math.cos(a) * r * 0.6,
        y: src.y + Math.sin(a) * r * 0.6,
        vx: Math.cos(a) * rand(40, 160),
        vy: Math.sin(a) * rand(40, 160),
        life: 0.3, max: 0.3, color: '#ffb37a', size: rand(2, 5),
      });
    }
  }

  function killEnemy(e) {
    e.dead = true;
    G.stats.kills++;
    gainXP(e.boss ? TUNE.xpBoss : (e.xp || 1));
    // 潮汐炮充能：击杀攒能量（铁甲兵 xp=2 多给，BOSS 额外多给）
    const gain = e.boss ? (TUNE.tideBossKill || 8) : (TUNE.tideKill || 0.35) * (e.xp || 1);
    const beforeTide = G.tide;
    G.tide = Math.min(TUNE.tideMax || 100, G.tide + gain);
    if (beforeTide < tideMax() && G.tide >= tideMax()) toast('潮汐炮就绪！点右下角按钮释放');
    SFX.kill();
    // 割草：爆汁多给一点，但仍是局部粒子，不整屏闪
    for (let n = 0; n < 14; n++) {
      const a = rand(0, Math.PI * 2);
      G.bits.push({
        x: e.x, y: e.y, vx: Math.cos(a) * rand(60, 260), vy: Math.sin(a) * rand(60, 260),
        life: rand(0.25, 0.55), max: 0.55, color: n % 3 ? '#ff8a70' : '#ffd0a0', size: rand(2, 5),
      });
    }
  }

  /* ----------------------------------------------------------
     主动技能：潮汐炮（2026-12-16）
     ----------------------------------------------------------
     击杀攒能量 → 满了点战场右下的圆形按钮 → 全屏伤害 + 减速。
     跨波保留、每关重置；不点也能通关，给关键波次（BOSS 波 / 快漏怪时）一个爆发手段。
     */

  function tideMax() { return TUNE.tideMax || 100; }
  function tideReady() { return G.tide >= tideMax(); }

  function useTide() {
    if (G.phase !== 'battle') return false;
    if (!tideReady()) { toast('潮汐炮还在充能'); return false; }
    if (!G.enemies.some((e) => !e.dead)) return false;
    G.tide = 0;
    G.tideFx = 0.55;
    G.stats.tides = (G.stats.tides || 0) + 1;
    const dmg = waveHp(G.wave) * (TUNE.tideDmgMul || 5);
    const slowDur = TUNE.tideSlowDur || 2.2;
    const cx = W * 0.62;
    const cy = GRID.y + GRID.h / 2;
    G.rings.push({ x: cx, y: cy, r: 40, life: 0.62, maxLife: 0.62, color: '120,220,255' });
    G.rings.push({ x: cx, y: cy, r: 8, life: 0.5, maxLife: 0.5, color: '220,248,255' });
    for (let n = 0; n < 42 && G.bits.length < 240; n++) {
      const a = rand(0, Math.PI * 2);
      const rr2 = rand(50, 320);
      G.bits.push({
        x: cx + Math.cos(a) * rr2 * 0.8, y: cy + Math.sin(a) * rr2 * 0.55,
        vx: rand(-180, -40), vy: rand(-150, -30),
        life: rand(0.35, 0.75), max: 0.75,
        color: n % 3 ? '#7fe9ff' : '#d6f7ff', size: rand(2, 6),
      });
    }
    for (const e of G.enemies) {
      if (e.dead) continue;
      const dealt = dmg * (1 - (e.armor || 0));
      e.hp -= dealt;
      e.hitT = 0.16;
      e.slowT = Math.max(e.slowT || 0, slowDur);
      if (G.floats.length < 56) {
        addFloat(e.x + rand(-16, 16), e.y - e.r - 10, String(Math.round(dealt)),
          '#9fe9ff', e.boss ? 28 : 22, rand(-110, -60));
      }
      if (e.hp <= 0) killEnemy(e);
    }
    SFX.tide();
    toast('潮汐炮！');
    return true;
  }

  function updateBits(dt) {
    for (const p of G.bits) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.grav === undefined ? 420 : p.grav) * dt;
      p.vx *= (p.drag === undefined ? 0.98 : p.drag);
    }
    G.bits = G.bits.filter((p) => p.life > 0);
  }

  function updateFlashes(dt) {
    for (const f of G.flashes) f.life -= dt;
    G.flashes = G.flashes.filter((f) => f.life > 0);
  }

  function updateShells(dt) {
    for (const s of G.shells) {
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 300 * dt;
      s.vx *= 0.94;
      s.rot += s.rotV * dt;
    }
    G.shells = G.shells.filter((s) => s.life > 0);
  }

  function updateFloats(dt) {
    for (const f of G.floats) {
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= 0.96;
    }
    G.floats = G.floats.filter((f) => f.life > 0);
  }

  /* ----------------------------------------------------------
     渲染
     ---------------------------------------------------------- */

  function render() {
    if (typeof globalThis !== 'undefined' && globalThis.__SQUAD_NO_RENDER) return;   // headless 模拟提速
    const c = ctx;
    c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);

    const sh = G.shake > 0 ? G.shake : 0;
    if (sh > 0) {
      c.translate(rand(-sh, sh) * 0.5, rand(-sh, sh) * 0.5);
    }
    // 震屏时画布会偏移，先铺一层更大的底色，别露黑边
    c.fillStyle = '#05080e';
    c.fillRect(-60, -60, W + 120, H + 120);

    drawBackground(c);
    if (G.phase === 'prep') drawGrid(c);   // 开战后收起摆盘，只留背景和战场
    drawBench(c);

    for (const e of G.enemies) drawEnemy(c, e);
    const seen = new Set();
    for (let i = 0; i < G.slots.length; i++) {
      const u = G.slots[i];
      if (!u || seen.has(u)) continue;          // 大单位占多格，只画一次
      if (G.drag && G.drag.unit === u) continue;
      seen.add(u);
      const p = unitCenter(u);
      drawUnit(c, p.x, p.y, u, 1);
    }
    for (let i = 0; i < BENCH_N; i++) {
      const u = G.bench[i];
      if (!u) continue;
      if (G.drag && G.drag.from === 'bench' && G.drag.i === i) continue;
      const p = benchCenter(i);
      if (isCellCard(u)) { drawCellCard(c, p.x, p.y, u.shape, 0.85); continue; }
      drawUnit(c, p.x, p.y, u, benchUnitScale(u), false, 2.6);   // 和战场同一套画法（框 + 角标 + 枪管）
    }

    drawShells(c);
    drawFlashes(c);
    drawBits(c);
    drawBullets(c);
    drawRings(c);
    drawTideFx(c);
    drawFloats(c);

    if (G.drag) {
      const dragUnit = G.drag.unit;
      if (isCellCard(dragUnit)) {
        drawCellCard(c, G.drag.x, G.drag.y - 10, dragUnit.shape, 1);
      } else {
        const pv = dragPreview();
        if (pv) {
          // 单位跟着吸附后的位置走，别画在手指上
          drawUnit(c, GRID.x + (pv.c0 + pv.w / 2) * CELL,
                      GRID.y + (pv.r0 + pv.h / 2) * CELL, G.drag.unit, 1.02);
        } else {
          drawUnit(c, G.drag.x, G.drag.y - 10, G.drag.unit, 1.06);
        }
      }
    }

    drawHud(c);

    if (G.flash > 0) {
      c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
      c.fillStyle = `rgba(${G.flashColor},${G.flash * 0.55})`;
      c.fillRect(0, 0, W, H);
    }

    if (G.panel) drawPanel(c);
    else if (G.phase === 'choose') drawChoose(c);

    if (G.phase === 'over' || G.phase === 'win') drawEnd(c);
  }

  function drawBackground(c) {
    const bg = bgArt();

    if (!bg) {
      // 整屏底色
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#0a1220');
      g.addColorStop(0.55, '#0d1626');
      g.addColorStop(1, '#080c14');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);

      /* ---- 上 2/3：战场。以后贴背景图只换这一块（0..SPLIT_Y） ---- */
      const battle = c.createLinearGradient(0, 0, 0, SPLIT_Y);
      battle.addColorStop(0, '#0c1a2e');
      battle.addColorStop(0.55, '#102034');
      battle.addColorStop(1, '#0b1726');
      c.fillStyle = battle;
      c.fillRect(0, 0, W, SPLIT_Y);

      // 街道：一整条横向路面（战场中段），格子区就压在路上；上下是背景景深
      const roadTop = GRID.y - 90;
      const roadBot = GRID.bottom + 90;
      const road = c.createLinearGradient(0, roadTop, 0, roadBot);
      road.addColorStop(0, 'rgba(120,160,220,0.02)');
      road.addColorStop(0.5, 'rgba(120,160,220,0.075)');
      road.addColorStop(1, 'rgba(120,160,220,0.02)');
      c.fillStyle = road;
      c.fillRect(0, roadTop, W, roadBot - roadTop);

      // 路缘：上下两条淡线，给街道一个边界
      c.strokeStyle = 'rgba(130,170,230,0.12)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, roadTop);
      c.lineTo(W, roadTop);
      c.stroke();
      c.beginPath();
      c.moveTo(0, roadBot);
      c.lineTo(W, roadBot);
      c.stroke();

      // 车道线：只画在格子区右边（敌人走的街面），给纵深
      const roadX = GRID.x + GRID.w;
      c.strokeStyle = 'rgba(120,160,220,0.08)';
      c.lineWidth = 2;
      c.setLineDash([26, 26]);
      for (let y = roadTop + CELL; y < roadBot; y += CELL) {
        c.beginPath();
        c.moveTo(roadX + 12, y);
        c.lineTo(W - 10, y);
        c.stroke();
      }
      c.setLineDash([]);
    } else {
      c.drawImage(bg, 0, 0, W, SPLIT_Y);
      c.fillStyle = 'rgba(4,8,16,0.28)';
      c.fillRect(0, 0, W, SPLIT_Y);
      const hudTop = c.createLinearGradient(0, 0, 0, 140);
      hudTop.addColorStop(0, 'rgba(0,0,0,0.45)');
      hudTop.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = hudTop;
      c.fillRect(0, 0, W, 140);
    }

    // 棋盘地面：格子紧挨着画，不留缝
    c.fillStyle = bg ? 'rgba(10,18,32,0.18)' : 'rgba(18,28,44,0.55)';
    c.fillRect(GRID.x - 8, GRID.y - 8, GRID.w + 16, GRID.h + 16);

    // 左侧基地线：漏怪就输，这条线就是「家」的边界
    const base = c.createLinearGradient(BASE_X - 26, 0, BASE_X + 12, 0);
    base.addColorStop(0, 'rgba(120,200,255,0)');
    base.addColorStop(0.55, 'rgba(120,200,255,0.32)');
    base.addColorStop(1, 'rgba(120,200,255,0.05)');
    c.fillStyle = base;
    c.fillRect(BASE_X - 26, GRID.y - 18, 38, GRID.h + 36);

    // 漏怪：基地线自己红一下（局部反馈，不整屏闪）
    if (G.baseHit > 0) {
      const a = Math.min(1, G.baseHit / 0.4);
      c.fillStyle = `rgba(255,80,60,${0.4 * a})`;
      c.fillRect(BASE_X - 26, GRID.y - 18, 38, GRID.h + 36);
    }

    // 战场底部暗角，和下半区拉开层次
    const fade = c.createLinearGradient(0, SPLIT_Y - 120, 0, SPLIT_Y);
    fade.addColorStop(0, 'rgba(4,8,14,0)');
    fade.addColorStop(1, 'rgba(4,8,14,0.55)');
    c.fillStyle = fade;
    c.fillRect(0, SPLIT_Y - 120, W, 120);

    /* ---- 下 1/3：准备区（刷新区 / 按钮 / 金币） ---- */
    const panel = c.createLinearGradient(0, SPLIT_Y, 0, H);
    panel.addColorStop(0, '#111c2e');
    panel.addColorStop(1, '#0a121e');
    c.fillStyle = panel;
    c.fillRect(0, SPLIT_Y, W, H - SPLIT_Y);

    // 2/3 分界：一条亮线，背景图和准备区从此分开
    c.fillStyle = 'rgba(120,180,255,0.35)';
    c.fillRect(0, SPLIT_Y - 1, W, 2);
    c.fillStyle = 'rgba(120,180,255,0.10)';
    c.fillRect(0, SPLIT_Y + 2, W, 10);
  }

  /* 拖大单位时手指很难正好压在允许的锚点上：
     当前锚点放不下，就在附近 2 格内找最近能放的位置，省得一直吃红框 */
  function findNearestPlacement(cell, w, h, except, maxD) {
    if (canPlace(cell, w, h, except)) return cell;
    const c0 = cell % GRID.cols;
    const r0 = Math.floor(cell / GRID.cols);
    let best = -1;
    let bestD = 1e9;
    for (let r = 0; r <= GRID.rows - h; r++) {
      for (let c = 0; c <= GRID.cols - w; c++) {
        const idx = r * GRID.cols + c;
        if (!canPlace(idx, w, h, except)) continue;
        const d = Math.abs(c - c0) + Math.abs(r - r0);
        if (d < bestD) { bestD = d; best = idx; }
      }
    }
    return bestD <= maxD ? best : -1;
  }

  function dragPreview() {
    const d = G.drag;
    if (!d) return null;
    const u = d.unit;
    if (isCellCard(u)) return null;    // 格子卡不按单格预览，拖到位置直接按形状解锁
    const c = Math.floor((d.x - GRID.x) / CELL);
    const r = Math.floor((d.y - GRID.y) / CELL);
    if (c < 0 || c >= GRID.cols || r < 0 || r >= GRID.rows) return null;   // 手指不在格子阵里
    let c0 = c - Math.floor((u.w - 1) / 2);
    let r0 = r - Math.floor((u.h - 1) / 2);
    c0 = clamp(c0, 0, GRID.cols - u.w);
    r0 = clamp(r0, 0, GRID.rows - u.h);

    let cell = r0 * GRID.cols + c0;
    const tgt = G.slots[cell];
    const merge = !!(tgt && tgt !== u && tgt.kind === u.kind && tgt.star === u.star && tgt.star < maxStarOf(tgt.kind));
    let ok = merge || canPlace(cell, u.w, u.h, u);

    if (!ok) {
      const near = findNearestPlacement(cell, u.w, u.h, u, 2);
      if (near >= 0) {
        cell = near;
        c0 = cell % GRID.cols;
        r0 = Math.floor(cell / GRID.cols);
        ok = true;
      }
    }
    return { c0, r0, w: u.w, h: u.h, cell, merge, ok };
  }

  function drawGrid(c) {
    // 整块底板：格子紧挨着画，中间不留缝（省空间，单位也显得更大）
    rr(c, GRID.x - 3, GRID.y - 3, GRID.w + 6, GRID.h + 6, 16);
    c.fillStyle = 'rgba(112,160,230,0.045)';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(110,150,210,0.22)';
    c.stroke();

    for (let i = 0; i < G.slots.length; i++) {
      const col = i % GRID.cols;
      const row = Math.floor(i / GRID.cols);
      const x = GRID.x + col * CELL;
      const y = GRID.y + row * CELL;

      // 未解锁的格子：压暗 + 打斜线，一眼看出「这里还不能放」
      if (!G.open[i]) {
        c.fillStyle = 'rgba(6,10,18,0.62)';
        c.fillRect(x, y, CELL, CELL);
        c.strokeStyle = 'rgba(90,120,160,0.16)';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x + 6, y + CELL - 6);
        c.lineTo(x + CELL - 6, y + 6);
        c.stroke();
        continue;
      }

      if (G.slots[i]) continue;      // 有单位的格子：底让给单位自己的稀有度框

      // 空格：棋盘格一样深浅交替，靠色差分格，不靠留缝
      c.fillStyle = (col + row) % 2 ? 'rgba(110,160,230,0.13)' : 'rgba(110,160,230,0.07)';
      c.fillRect(x, y, CELL, CELL);
    }

    // 分格线：细线压在格子上，不留空隙
    c.strokeStyle = 'rgba(110,150,210,0.16)';
    c.lineWidth = 1;
    for (let col = 1; col < GRID.cols; col++) {
      c.beginPath();
      c.moveTo(GRID.x + col * CELL, GRID.y);
      c.lineTo(GRID.x + col * CELL, GRID.y + GRID.h);
      c.stroke();
    }
    for (let row = 1; row < GRID.rows; row++) {
      c.beginPath();
      c.moveTo(GRID.x, GRID.y + row * CELL);
      c.lineTo(GRID.x + GRID.w, GRID.y + row * CELL);
      c.stroke();
    }

    // 拖拽高亮：整个 w×h 区域，绿=能放 / 金=能合 / 红=放不下
    const pv = dragPreview();
    if (pv) {
      rr(c, GRID.x + pv.c0 * CELL + 2, GRID.y + pv.r0 * CELL + 2,
         pv.w * CELL - 4, pv.h * CELL - 4, 16);
      c.lineWidth = 3;
      c.strokeStyle = pv.merge ? 'rgba(255,214,102,0.95)'
        : pv.ok ? 'rgba(120,230,160,0.8)' : 'rgba(255,110,90,0.8)';
      c.stroke();
      c.fillStyle = pv.merge ? 'rgba(255,214,102,0.12)'
        : pv.ok ? 'rgba(120,230,160,0.06)' : 'rgba(255,110,90,0.06)';
      c.fill();
    }
  }

  /* 待命区不是卡片，是 3 个「待命位」：
     底板只画一层很淡的格子（和战场同一种语言），单位由 render 用**和战场完全相同的
     drawUnit** 画进去（稀有度框 + 角标 + 枪管）。一眼就知道是什么兵种，不再用卡片包装。 */
  /* 格子卡：画成绿色拼图块 + 形状名，拖到棋盘边就解锁 */
  function drawCellCard(c, x, y, shape, scale) {
    const s = scale || 1;
    const cell = CELL * 0.62 * s;
    const cells = shape.cells;
    const w = (Math.max(...cells.map((p) => p[1])) + 1) * cell;
    const h = (Math.max(...cells.map((p) => p[0])) + 1) * cell;
    const x0 = x - w / 2, y0 = y - h / 2;
    for (const [dr, dc] of cells) {
      rr(c, x0 + dc * cell + 1, y0 + dr * cell + 1, cell - 2, cell - 2, 6);
      c.fillStyle = 'rgba(126,232,162,0.26)';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(126,232,162,0.9)';
      c.stroke();
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `800 ${Math.round(13 * s)}px "PingFang SC",system-ui,sans-serif`;
    c.fillStyle = 'rgba(190,255,210,0.95)';
    c.fillText(shape.name, x, y0 + h + 15 * s);
    c.textBaseline = 'alphabetic';
  }

  function drawBench(c) {
    const rects = benchRects();

    // 交战中：待命位换一条状态带
    if (G.phase === 'battle') {
      const y = BENCH.y, h = BENCH.cardH;
      rr(c, BENCH.x0, y, BENCH.w, h, 20);
      c.fillStyle = 'rgba(14,20,32,0.72)';
      c.fill();
      c.setLineDash([8, 8]);
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(110,150,210,0.16)';
      rr(c, BENCH.x0 + 1, y + 1, BENCH.w - 2, h - 2, 19);
      c.stroke();
      c.setLineDash([]);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = '900 34px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
      c.fillStyle = 'rgba(200,220,255,0.85)';
      c.fillText('交战中', BENCH.x0 + BENCH.w / 2, y + 70);
      c.font = '800 24px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = 'rgba(255,170,130,0.95)';
      c.fillText(`第 ${G.wave} 波 · 场上 ${G.enemies.length} 敌`, BENCH.x0 + BENCH.w / 2, y + 112);
      c.font = '600 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#adb9cc';
      c.fillText('漏怪即输 · 清波自动回准备', BENCH.x0 + BENCH.w / 2, y + 152);
      return;
    }

    let hot = -1;
    if (G.drag) {
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (G.drag.x >= r.x && G.drag.x <= r.x + r.w && G.drag.y >= r.y && G.drag.y <= r.y + r.h) { hot = i; break; }
      }
    }

    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      // 点按选中待命位：金色高亮，不然玩家看不出「已经选上了」
      const picked = !!(G.pick && G.pick.unit && G.pick.unit === G.bench[i]);

      // 待命位底板：很淡的棋盘格 + 细虚线，只表示「可以站人」，不抢单位
      rr(c, r.x, r.y, r.w, r.h, 16);
      c.fillStyle = picked ? 'rgba(255,230,140,0.08)' : 'rgba(110,160,230,0.04)';
      c.fill();
      c.setLineDash([6, 8]);
      c.lineWidth = picked ? 2.5 : 1.5;
      c.strokeStyle = picked ? 'rgba(255,230,140,0.95)'
        : hot === i ? 'rgba(120,230,160,0.85)' : 'rgba(110,150,210,0.16)';
      rr(c, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 15);
      c.stroke();
      c.setLineDash([]);

      if (!G.bench[i]) {
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = '600 20px "PingFang SC",system-ui,sans-serif';
        c.fillStyle = 'rgba(169,183,204,0.42)';
        c.fillText('空位', r.x + r.w / 2, r.y + r.h / 2);
      }
    }
  }

  // 格子底边五星点：亮几个 = 当前星级
  function drawStarPips(c, cx, cy, star, sc) {
    const gap = 7 * sc;
    const r = Math.max(2.2, 4.5 * sc);
    const startX = cx - gap * 2;
    const litColor = rarityOf(star).color;
    for (let i = 0; i < 5; i++) {
      const lit = i < star;
      const px = startX + i * gap;
      c.save();
      c.translate(px, cy);
      c.beginPath();
      c.moveTo(0, -r);
      c.lineTo(r * 0.9, 0);
      c.lineTo(0, r);
      c.lineTo(-r * 0.9, 0);
      c.closePath();
      if (lit) {
        if (star >= 4) {
          const g = c.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.4);
          g.addColorStop(0, litColor);
          g.addColorStop(0.65, litColor);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = g;
        } else {
          c.fillStyle = litColor;
        }
        c.fill();
      } else {
        c.fillStyle = 'rgba(160,175,200,0.25)';
        c.fill();
      }
      c.restore();
    }
  }

  // 5★ 头顶火焰发冠（低透明度，不糊脸）
  function drawFlameCrown(c, x, headY, flameH, t) {
    const n = 7;
    const spread = flameH * 0.22;
    for (let i = 0; i < n; i++) {
      const phase = t * 4.5 + i * 1.15;
      const sideWob = Math.sin(phase) * flameH * 0.08;
      const fx = x + (i - (n - 1) / 2) * spread + sideWob;
      const lift = Math.sin(t * 6 + i * 0.85) * flameH * 0.06;
      const fh = flameH * (0.72 + 0.28 * Math.sin(t * 5.2 + i * 1.1));
      const baseY = headY - flameH * 0.02 + lift;
      const tipY = baseY - fh;
      const halfW = flameH * 0.14 * (0.85 + 0.15 * Math.sin(i * 0.9));
      const lg = c.createLinearGradient(fx, tipY, fx, baseY + flameH * 0.06);
      lg.addColorStop(0, 'rgba(255,248,150,0.95)');
      lg.addColorStop(0.35, 'rgba(255,175,45,0.82)');
      lg.addColorStop(0.7, 'rgba(255,85,35,0.55)');
      lg.addColorStop(1, 'rgba(255,40,20,0)');
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.58;
      c.fillStyle = lg;
      c.beginPath();
      c.moveTo(fx, baseY);
      c.quadraticCurveTo(fx - halfW, baseY - fh * 0.42, fx - halfW * 0.35, tipY);
      c.quadraticCurveTo(fx, tipY - fh * 0.08, fx + halfW * 0.35, tipY);
      c.quadraticCurveTo(fx + halfW, baseY - fh * 0.42, fx, baseY);
      c.fill();
      c.restore();
    }
  }

  // 星级脚下 / 背后 / 身前光环（layer: ground | behind | front）
  function drawStarAura(c, x, footY, spriteH, body, star, layer, bare, awakened, unitColor) {
    if (awakened) {
      if (layer !== 'ground' || star < 2) return;
      const t = bare ? 0 : G.time;
      const scale = spriteH > 0 ? spriteH : body * 2.2;
      const auraRx = scale * 0.38;
      const auraRy = scale * 0.11;
      const hex = (unitColor && unitColor[0] === '#') ? unitColor : '#5ec8f0';
      const hr = parseInt(hex.slice(1, 3), 16);
      const hg = parseInt(hex.slice(3, 5), 16);
      const hb = parseInt(hex.slice(5, 7), 16);
      const mkA = (a) => 'rgba(' + hr + ',' + hg + ',' + hb + ',' + a + ')';
      c.save();
      c.strokeStyle = mkA(0.62);
      c.lineWidth = 2.5;
      c.beginPath();
      c.ellipse(x, footY, auraRx, auraRy, 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
      const emberN = 3;
      for (let i = 0; i < emberN; i++) {
        const ph = t * 0.85 + i * (Math.PI * 2 / emberN);
        const u = (ph * 0.22 + i * 0.17) % 1;
        const ex = x + Math.sin(ph * 1.7 + i) * auraRx * (0.3 + (i % 2) * 0.1);
        const ey = footY - scale * 0.55 * u;
        const er = scale * (0.016 + (i % 2) * 0.005);
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.22 + (1 - u) * 0.42;
        c.fillStyle = mkA(0.78);
        c.beginPath();
        c.arc(ex, ey, er, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      return;
    }
    if (star < 2) return;
    const t = bare ? 0 : G.time;
    const scale = spriteH > 0 ? spriteH : body * 2.2;
    const headY = footY - scale * 0.92;
    const auraRx = scale * 0.38;
    const auraRy = scale * 0.11;

    if (layer === 'ground') {
      if (star === 2) {
        c.save();
        c.strokeStyle = 'rgba(185,215,255,0.72)';
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(x, footY, auraRx * 0.92, auraRy * 0.95, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      } else if (star === 3) {
        c.save();
        c.translate(x, footY);
        c.rotate(t * 0.55);
        c.strokeStyle = 'rgba(165,120,255,0.55)';
        c.lineWidth = 2;
        c.setLineDash([5, 4]);
        c.beginPath();
        c.ellipse(0, 0, auraRx, auraRy, 0, 0, Math.PI * 2);
        c.stroke();
        c.rotate(-t * 1.1);
        c.strokeStyle = 'rgba(200,160,255,0.4)';
        c.beginPath();
        c.ellipse(0, 0, auraRx * 1.12, auraRy * 1.1, 0, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.restore();
      } else if (star === 4) {
        c.save();
        c.translate(x, footY);
        c.rotate(t * 0.9);
        c.strokeStyle = 'rgba(255,214,102,0.58)';
        c.lineWidth = 2.5;
        c.setLineDash([6, 5]);
        c.beginPath();
        c.ellipse(0, 0, auraRx, auraRy, 0, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.restore();
      } else if (star >= 5) {
        c.save();
        c.translate(x, footY);
        c.rotate(t * 1.1);
        c.strokeStyle = 'rgba(255,214,102,0.62)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.ellipse(0, 0, auraRx, auraRy, 0, 0, Math.PI * 2);
        c.stroke();
        c.rotate(-t * 0.85);
        c.strokeStyle = 'rgba(255,95,80,0.55)';
        c.beginPath();
        c.ellipse(0, 0, auraRx * 1.14, auraRy * 1.12, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
        const wave = bare ? 0 : (t * 1.6) % 1;
        if (!bare || wave < 0.01) {
          const wr = auraRx * (1 + wave * 0.85);
          c.save();
          c.globalAlpha = (1 - wave) * 0.35;
          c.strokeStyle = 'rgba(255,200,120,0.75)';
          c.lineWidth = 2;
          c.beginPath();
          c.ellipse(x, footY, wr, auraRy * (1 + wave * 0.5), 0, 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }
      }
    }

    if (layer === 'behind') {
      const midY = footY - scale * 0.48;
      if (star === 3) {
        const g = c.createRadialGradient(x, midY, scale * 0.08, x, midY, scale * 0.72);
        g.addColorStop(0, 'rgba(170,135,255,0.32)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.save();
        c.globalAlpha = 0.5;
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, midY, scale * 0.72, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      if (star >= 4) {
        const auraR = star >= 5 ? scale * 1.05 : scale * 0.85;
        const g = c.createRadialGradient(x, midY, scale * 0.1, x, midY, auraR);
        g.addColorStop(0, star >= 5 ? 'rgba(255,170,90,0.42)' : 'rgba(255,210,100,0.34)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.save();
        c.globalAlpha = star >= 5 ? 0.5 : 0.48;
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, midY, auraR, 0, Math.PI * 2);
        c.fill();
        c.restore();
        const tongues = star >= 5 ? 5 : 3;
        for (let i = 0; i < tongues; i++) {
          const ang = (i / tongues) * Math.PI * 2 + t * (star >= 5 ? 1.4 : 0.9);
          const tx = x + Math.cos(ang) * scale * 0.22;
          const ty = midY + Math.sin(ang) * scale * 0.12;
          const lg = c.createLinearGradient(tx, ty + scale * 0.2, tx, ty - scale * 0.35);
          lg.addColorStop(0, 'rgba(255,120,40,0)');
          lg.addColorStop(0.4, 'rgba(255,180,60,0.35)');
          lg.addColorStop(1, 'rgba(255,240,140,0.5)');
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 0.38;
          c.fillStyle = lg;
          c.beginPath();
          c.moveTo(tx, ty + scale * 0.15);
          c.lineTo(tx - scale * 0.06, ty - scale * 0.1);
          c.lineTo(tx, ty - scale * 0.38);
          c.lineTo(tx + scale * 0.06, ty - scale * 0.1);
          c.closePath();
          c.fill();
          c.restore();
        }
      }
      if (star >= 5) drawFlameCrown(c, x, headY, scale * 0.34, t);
    }

    if (layer === 'front') {
      const emberN = star === 3 ? 4 : star === 4 ? 6 : star >= 5 ? 8 : 0;
      if (emberN > 0) {
        const riseH = scale * 0.95;
        const col = star >= 5 ? 'rgba(255,200,100,0.75)' : star >= 4 ? 'rgba(255,210,100,0.7)' : 'rgba(170,135,255,0.65)';
        for (let i = 0; i < emberN; i++) {
          const ph = t * (star >= 4 ? 1.15 : 0.9) + i * (Math.PI * 2 / emberN);
          const u = (ph * 0.22 + i * 0.17) % 1;
          const ex = x + Math.sin(ph * 1.7 + i) * auraRx * (0.35 + (i % 3) * 0.12);
          const ey = footY - riseH * u;
          const er = scale * (0.018 + (i % 2) * 0.006);
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 0.25 + (1 - u) * 0.45;
          c.fillStyle = col;
          c.beginPath();
          c.arc(ex, ey, er, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
      }
      if (star === 2) {
        c.save();
        c.globalAlpha = 0.22;
        c.strokeStyle = 'rgba(170,210,255,0.85)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.ellipse(x, footY - scale * 0.48, scale * 0.42, scale * 0.62, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      if (star >= 4 && spriteH <= 0) {
        c.save();
        c.globalAlpha = star >= 5 ? 0.5 : 0.38;
        c.strokeStyle = star >= 5 ? 'rgba(255,180,80,0.85)' : 'rgba(255,214,102,0.75)';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, footY - scale * 0.48, scale * 0.55, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      if (star >= 5 && !bare) {
        const flash = 0.35 + 0.65 * Math.max(0, Math.sin(t * 22) ** 2);
        const bolts = [
          [[x - scale * 0.55, headY - scale * 0.05], [x - scale * 0.28, headY + scale * 0.08], [x - scale * 0.12, headY - scale * 0.18], [x + scale * 0.08, headY + scale * 0.12]],
          [[x + scale * 0.5, headY - scale * 0.12], [x + scale * 0.22, headY + scale * 0.02], [x + scale * 0.05, headY - scale * 0.22], [x - scale * 0.06, headY + scale * 0.06]],
        ];
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = flash;
        c.strokeStyle = 'rgba(245,248,255,0.95)';
        c.lineWidth = 2;
        c.lineJoin = 'round';
        for (const pts of bolts) {
          c.beginPath();
          c.moveTo(pts[0][0], pts[0][1]);
          for (let j = 1; j < pts.length; j++) c.lineTo(pts[j][0], pts[j][1]);
          c.stroke();
        }
        c.restore();
      }
    }
  }

  // 稀有度徽章：C / B / A / S / SS，颜色跟着稀有度走
  function drawRarityBadge(c, cx, cy, star, sc) {
    const rar = rarityOf(star);
    const w = (rar.tier.length > 1 ? 40 : 26) * sc;
    const h = 22 * sc;
    rr(c, cx - w / 2, cy - h / 2, w, h, h / 2);
    c.fillStyle = rar.color;
    c.fill();
    c.lineWidth = 1.2;
    c.strokeStyle = 'rgba(8,12,20,0.55)';
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `900 ${13 * sc}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
    c.fillStyle = '#141b26';
    c.fillText(rar.tier, cx, cy + 0.5);
  }

  // bare = 卡片里的裸单位图：不画编队框、不画角标（卡头已经有稀有度标记）
  function drawUnit(c, x, y, u, sc, bare, spriteSc) {
    const k = KINDS[u.kind];
    const star = u.star;
    const rar = rarityOf(star);
    const sizeScale = Math.sqrt((u.w || 1) * (u.h || 1));
    // 单位本体按格子比例长：1×1 约占格子的 70%，大单位随占格放大（原版也是本体略大于格子）
    const body = CELL * 0.34 * sizeScale * sc * (1 + (star - 1) * 0.04);
    // 2026-12-16 主人反馈：开枪时整个人平移/晃动是负动效。战斗中身体完全静止；
    // 只有准备阶段保留轻微呼吸（上阵后不再整体摇）。
    const prep = G.phase === 'prep';
    const bob = prep ? Math.sin(G.time * 3 + x * 0.01) * 1.6 : 0;

    // 编队框：按占格画矩形（1×1 方、1×2 竖长、2×2 大方），不是一律正方形
    const fw = (u.w || 1) * CELL * 0.95 * sc;
    const fh = (u.h || 1) * CELL * 0.95 * sc;
    const bx = x - fw / 2;
    const by = y - fh / 2 + bob;
    const variant = unitArtTier(k.id, star);
    const awakened = variant === 'awakened';
    const unitImg = unitArt(k.id, star);
    const spriteH = unitImg
      ? CELL * 1.15 * (spriteSc === undefined ? sc * BATTLE_SPRITE_MUL : spriteSc)
        * (1 + (star - 1) * 0.045)
      : 0;
    const footY = unitImg ? y + CELL * 0.28 * sizeScale * sc : y + body * 0.95;

    if (!bare && G.phase !== 'battle') {
      // 准备阶段才画占格框；开战后收起摆盘，只留人物和状态
      c.save();
      if (rar.glow) { c.shadowColor = rar.color; c.shadowBlur = rar.glow * sc; }
      rr(c, bx, by, fw, fh, Math.min(fw, fh) * 0.2);
      c.fillStyle = rar.fill;
      c.fill();
      c.lineWidth = rar.w * sc + 2;
      c.strokeStyle = rar.edge;
      c.stroke();
      c.lineWidth = rar.w * sc;
      c.strokeStyle = rar.color;
      c.stroke();
      c.restore();
    }

    // 影子（有立牌时按立牌宽度）
    let shadowRx = body * 0.9;
    let shadowRy = body * 0.28;
    if (unitImg) {
      const dw0 = spriteH * (unitImg.naturalWidth / unitImg.naturalHeight);
      shadowRx = dw0 * 0.34;
      shadowRy = dw0 * 0.11;
    }
    c.fillStyle = 'rgba(0,0,0,0.42)';
    c.beginPath();
    c.ellipse(x, footY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    c.fill();

    drawStarAura(c, x, footY, spriteH, body, star, 'ground', bare, awakened, k.color);

    if (unitImg) {
      // 待机呼吸/轻摆只留在准备阶段；战斗中立牌纹丝不动
      const phase = x * 0.013 + star * 0.7;
      const sway = prep ? Math.sin(G.time * 1.8 + phase) * 0.012 : 0;
      const float = prep ? Math.sin(G.time * 2.3 + phase) * 1.2 : 0;
      const tint5 = star >= 5 && !awakened && 'filter' in c ? STAR_TINT_5 : null;
      const drawCx = x;
      drawStarAura(c, drawCx, footY, spriteH, body, star, 'behind', bare, awakened, k.color);
      c.save();
      c.translate(drawCx, footY + float);
      c.rotate(sway);
      if (star >= 5 && !awakened) {
        const rimF = 'filter' in c ? STAR_RIM_FILTER : null;
        const rimOff = [[0, -2.2], [0, 2.2], [-2.25, 0], [2.25, 0]];
        for (const [ox, oy] of rimOff) {
          c.save();
          c.translate(ox, oy);
          c.globalAlpha = rimF ? 0.72 : 0.55;
          if (rimF) {
            drawArtSprite(c, unitImg, 0, 0, spriteH, false, rimF);
          } else {
            c.fillStyle = 'rgba(255,195,80,0.45)';
            c.beginPath();
            c.ellipse(0, -spriteH * 0.48, spriteH * 0.28, spriteH * 0.55, 0, 0, Math.PI * 2);
            c.fill();
          }
          c.restore();
        }
      } else if (star === 4) {
        c.save();
        c.globalAlpha = 0.38;
        c.translate(1.5, 0);
        drawArtSprite(c, unitImg, 0, 0, spriteH * 1.02, false, 'filter' in c ? 'sepia(0.35) saturate(2) brightness(1.08)' : null);
        c.restore();
      } else if (star === 2) {
        c.save();
        c.globalAlpha = 0.28;
        c.translate(1, 0);
        drawArtSprite(c, unitImg, 0, 0, spriteH * 1.02, false);
        c.restore();
      }
      drawArtSprite(c, unitImg, 0, 0, spriteH, false, tint5);
      if (star >= 5 && !awakened) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.32;
        const crownY = -spriteH * 0.88;
        const hg = c.createRadialGradient(0, crownY + spriteH * 0.1, 0, 0, crownY + spriteH * 0.1, spriteH * 0.38);
        hg.addColorStop(0, 'rgba(255,230,120,0.95)');
        hg.addColorStop(0.45, 'rgba(255,190,70,0.35)');
        hg.addColorStop(1, 'rgba(255,120,40,0)');
        c.fillStyle = hg;
        c.fillRect(-spriteH * 0.42, crownY, spriteH * 0.84, spriteH * 0.25);
        c.restore();
      }
      if (u.fxT > 0) {
        const a = Math.min(1, u.fxT / 0.45);
        if (a > 0.12) drawArtSprite(c, unitImg, 0, 0, spriteH, a, tint5);
      }
      c.restore();
      drawStarAura(c, drawCx, footY, spriteH, body, star, 'front', bare, awakened, k.color);
    } else {
      // 枪管（朝右，面对敌人）
      c.save();
      c.translate(x, y + bob);
      c.fillStyle = k.deep;
      rr(c, body * 0.52, -body * 0.26, body * 1.02, body * 0.30, 4);
      c.fill();
      c.fillStyle = k.color;
      rr(c, body * 1.34, -body * 0.23, body * 0.22, body * 0.25, 3);
      c.fill();
      c.restore();

      drawStarAura(c, x, footY, 0, body, star, 'behind', bare, awakened, k.color);

      // 身体
      const g2 = c.createLinearGradient(x, y - body + bob, x, y + body + bob);
      g2.addColorStop(0, k.color);
      g2.addColorStop(1, k.deep);
      c.fillStyle = g2;
      c.beginPath();
      c.arc(x, y + bob, body, 0, Math.PI * 2);
      c.fill();

      c.lineWidth = 2.5;
      c.strokeStyle = 'rgba(8,14,24,0.65)';
      c.stroke();

      // 眼睛
      const ex = body * 0.34;
      const ey = -body * 0.12;
      c.fillStyle = '#f7fbff';
      c.beginPath(); c.arc(x - ex, y + ey + bob, body * 0.26, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(x + ex, y + ey + bob, body * 0.26, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#11161f';
      c.beginPath(); c.arc(x - ex + body * 0.05, y + ey + bob + body * 0.04, body * 0.12, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(x + ex + body * 0.05, y + ey + bob + body * 0.04, body * 0.12, 0, Math.PI * 2); c.fill();

      // 刚合成：本体闪白（局部反馈，不整屏闪）
      if (u.fxT > 0) {
        const a = Math.min(1, u.fxT / 0.45);
        c.save();
        c.globalAlpha = 0.5 * a;
        c.fillStyle = '#fff6d0';
        c.beginPath();
        c.arc(x, y + bob, body * (1 + (1 - a) * 0.45), 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      drawStarAura(c, x, footY, 0, body, star, 'front', bare, awakened, k.color);
    }

    // 稀有度角标 + 星点：战斗不画角标；准备画在格子右下角 + 底边星点
    if (!bare && G.phase !== 'battle') {
      drawRarityBadge(c, bx + fw - 10 * sc, by + fh - 10 * sc, star, sc * 0.72);
      drawStarPips(c, bx + fw / 2, by + fh - 4 * sc, star, sc);
    }

    // 血条：受了伤才显示，头顶一根短的（跟立牌/后座，不跟影子）
    if (u.hp < u.maxHp) {
      const pct = clamp(u.hp / u.maxHp, 0, 1);
      const bw2 = unitImg ? spriteH * 0.62 : body * 1.9;
      const hx = x - bw2 / 2;
      const hy = (unitImg ? footY - spriteH : by) - 8 * sc;
      c.fillStyle = 'rgba(0,0,0,0.55)';
      rr(c, hx, hy, bw2, 6 * sc, 3 * sc);
      c.fill();
      c.fillStyle = pct > 0.55 ? '#7ef0a8' : pct > 0.28 ? '#ffd15c' : '#ff6a55';
      rr(c, hx, hy, Math.max(0, bw2 * pct), 6 * sc, 3 * sc);
      c.fill();
    }
  }

  function drawEnemy(c, e) {
    const r = e.r;
    const boss = e.boss ? BOSS[e.boss] : null;
    const def = boss || ENEMIES[e.type] || ENEMIES.grunt;
    const enemyKey = def.art || (boss ? 'boss-' + e.boss : 'grunt');
    const enemyImg = enemyArt(enemyKey);

    const biting = !!e.atkTarget;
    const moving = !biting;
    const runAmp = e.boss ? 0.5 : (e.leap ? 1.15 : 1);
    const stride = moving ? Math.sin(e.runT || 0) : 0;
    const lunge = biting ? Math.max(0, Math.sin(e.t * 3)) * 4 : 0;
    const wob = biting ? Math.sin(e.t) * 2 : 0;
    const bobRun = moving ? Math.abs(stride) * 5 * runAmp : 0;
    const wy = e.y - bobRun + lunge;
    const drawX = e.x + wob;
    const footY = wy + r * 0.9;
    const spriteH = r * 3.4;

    let shadowRx = r * 0.85;
    if (enemyImg) shadowRx = spriteH * (enemyImg.naturalWidth / enemyImg.naturalHeight) * 0.34;
    c.fillStyle = 'rgba(0,0,0,0.38)';
    c.beginPath();
    c.ellipse(e.x, footY, shadowRx, shadowRx * 0.3, 0, 0, Math.PI * 2);
    c.fill();

    // 潮汐炮减速：脚下冰蓝环
    if (e.slowT > 0) {
      c.save();
      c.strokeStyle = 'rgba(120,220,255,0.62)';
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(e.x, footY, Math.max(14, shadowRx * 1.3), Math.max(4, shadowRx * 0.4), 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }

    // BOSS：外圈光环 + 头顶两只角（贴图里已有角则跳过）
    if (boss) {
      c.save();
      c.shadowColor = boss.color;
      c.shadowBlur = r * 0.7;
      c.strokeStyle = boss.color;
      c.globalAlpha = 0.5;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(drawX, wy, r + 7, 0, Math.PI * 2);
      c.stroke();
      c.restore();
      c.globalAlpha = 1;
      if (!enemyImg) {
        c.fillStyle = boss.color;
        for (let s = -1; s <= 1; s += 2) {
          c.beginPath();
          c.moveTo(drawX + s * r * 0.45, wy - r * 0.92);
          c.lineTo(drawX + s * r * 0.78, wy - r * 1.52);
          c.lineTo(drawX + s * r * 0.18, wy - r * 1.02);
          c.closePath();
          c.fill();
        }
      }
    }

    const hitFlash = e.hitT > 0 ? Math.min(1, e.hitT / 0.1) : 0;

    let spriteW = r * 2;
    if (enemyImg) spriteW = spriteH * (enemyImg.naturalWidth / enemyImg.naturalHeight);

    if (enemyImg) {
      c.save();
      c.translate(drawX, footY);
      if (moving) {
        c.rotate(-0.12 * runAmp);
        c.scale(1 + stride * 0.03 * runAmp, 1 - stride * 0.05 * runAmp);
      }
      drawArtSprite(c, enemyImg, 0, 0, spriteH, false);
      if (hitFlash > 0) drawArtSprite(c, enemyImg, 0, 0, spriteH, hitFlash);
      c.restore();
      if (moving) {
        const lineX0 = drawX + spriteW * 0.45;
        for (let i = 0; i < 3; i++) {
          const ly = wy - spriteH * 0.42 + i * (spriteH * 0.14);
          const alpha = 0.22 + i * 0.05;
          c.strokeStyle = 'rgba(210,230,255,' + alpha.toFixed(2) + ')';
          c.lineWidth = i === 1 ? 3 : 2;
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(lineX0 + i * 4, ly);
          c.lineTo(lineX0 + (14 + i * 5) * (e.leap ? 1.7 : 1), ly + (i - 1) * 2);
          c.stroke();
        }
      }
    } else {
      c.save();
      c.translate(drawX, footY);
      if (moving) {
        c.rotate(-0.12 * runAmp);
        c.scale(1 + stride * 0.03 * runAmp, 1 - stride * 0.05 * runAmp);
      }
      const g = c.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, biting ? '#ff9a72' : def.color);
      g.addColorStop(1, def.deep);
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, -r * 0.05, r, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = 'rgba(20,8,8,0.6)';
      c.stroke();
      if (hitFlash > 0) {
        c.globalAlpha = hitFlash * 0.6;
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.arc(0, -r * 0.05, r, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
      }
      c.fillStyle = '#fff2ea';
      c.beginPath(); c.arc(-r * 0.32, -r * 0.17, r * 0.22, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(r * 0.32, -r * 0.17, r * 0.22, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#2a0a08';
      c.beginPath(); c.arc(-r * 0.32, -r * 0.15, r * 0.1, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(r * 0.32, -r * 0.15, r * 0.1, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    if (biting) {
      c.strokeStyle = 'rgba(255,190,120,0.75)';
      c.lineWidth = 3;
      for (let k = -1; k <= 1; k += 2) {
        c.beginPath();
        c.arc(drawX + k * r * 0.55, wy + r * 0.75, r * 0.42, 0.25 * Math.PI, 0.75 * Math.PI);
        c.stroke();
      }
    }

    if (e.hp < e.maxHp) {
      const w = r * (boss ? 2.4 : 1.9);
      const hh = boss ? 8 : 6;
      const hx = e.x - w / 2;
      const hy = footY - spriteH - 8 - (boss ? hh : 0);
      c.fillStyle = 'rgba(0,0,0,0.5)';
      rr(c, hx, hy, w, hh, hh / 2);
      c.fill();
      c.fillStyle = boss ? (boss.bar || '#d08cff') : (e.type === 'brute' ? '#8fd6ff' : '#6ee7a0');
      rr(c, hx, hy, Math.max(0, w * (e.hp / e.maxHp)), hh, hh / 2);
      c.fill();
    }
  }

  function drawShells(c) {
    for (const s of G.shells) {
      const a = Math.max(0, s.life / s.max);
      c.save();
      c.globalAlpha = a * 0.92;
      c.translate(s.x, s.y);
      c.rotate(s.rot);
      const w = s.big ? 8 : 6;
      const h = s.big ? 4 : 3;
      c.fillStyle = '#e0b83a';
      rr(c, -w / 2, -h / 2, w, h, 1);
      c.fill();
      c.fillStyle = '#ffe680';
      rr(c, -w / 2 + 0.5, -h / 2 + 0.3, w - 1, h - 0.6, 0.8);
      c.fill();
      c.restore();
    }
    c.globalAlpha = 1;
  }

  function drawFlashes(c) {
    for (const f of G.flashes) {
      const t = Math.max(0, f.life / f.max);
      const sz = f.size * (0.65 + 0.35 * t);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.translate(f.x, f.y);
      c.rotate(f.ang);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, sz * 1.1);
      g.addColorStop(0, 'rgba(255,255,255,' + (0.75 * t).toFixed(2) + ')');
      g.addColorStop(0.35, f.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, sz, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(255,255,240,' + (0.85 * t).toFixed(2) + ')';
      c.lineWidth = 2;
      c.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        c.save();
        c.rotate(i * Math.PI / 2);
        c.beginPath();
        c.moveTo(0, -sz * 0.15);
        c.lineTo(0, -sz);
        c.stroke();
        c.restore();
      }
      const coneLen = sz * 1.65;
      const coneW = sz * 0.55;
      const cg = c.createLinearGradient(0, 0, coneLen, 0);
      cg.addColorStop(0, 'rgba(255,255,255,' + (0.9 * t).toFixed(2) + ')');
      cg.addColorStop(0.35, f.color);
      cg.addColorStop(1, 'rgba(255,200,80,0)');
      c.fillStyle = cg;
      c.globalAlpha = 0.85 * t;
      c.beginPath();
      c.moveTo(0, -coneW * 0.35);
      c.lineTo(coneLen, 0);
      c.lineTo(0, coneW * 0.35);
      c.closePath();
      c.fill();
      c.restore();
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  function drawBullets(c) {
    for (const b of G.bullets) {
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const nx = b.vx / sp;
      const ny = b.vy / sp;
      const len = sp * 0.013 * (1 + (b.star - 1) * 0.12) * 1.25;
      c.lineCap = 'round';

      // 外层光
      c.strokeStyle = b.color;
      c.globalAlpha = b.glow ? 0.4 : 0.22;
      c.lineWidth = b.size * (b.glow ? 3 : 2);
      c.beginPath();
      c.moveTo(b.x, b.y);
      c.lineTo(b.x - nx * len, b.y - ny * len);
      c.stroke();

      // 内层芯
      c.globalAlpha = 1;
      c.lineWidth = b.size;
      c.strokeStyle = b.glow ? '#fff3c4' : b.color;
      c.beginPath();
      c.moveTo(b.x, b.y);
      c.lineTo(b.x - nx * len, b.y - ny * len);
      c.stroke();

      // 细白芯：拖尾更醒目
      c.strokeStyle = 'rgba(255,255,255,0.55)';
      c.lineWidth = Math.max(2, b.size * 0.45);
      c.beginPath();
      c.moveTo(b.x, b.y);
      c.lineTo(b.x - nx * len * 0.55, b.y - ny * len * 0.55);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.lineCap = 'butt';
  }

  function drawRings(c) {
    for (const r of G.rings) {
      const a = Math.max(0, r.life / r.maxLife);
      c.globalAlpha = a * 0.85;
      c.strokeStyle = `rgba(${r.color},0.95)`;
      c.lineWidth = 1 + 3 * a;
      c.beginPath();
      c.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  function drawBits(c) {
    for (const p of G.bits) {
      const a = Math.max(0, p.life / p.max) * (p.alpha === undefined ? 1 : p.alpha);
      c.globalAlpha = a;
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  function drawFloats(c) {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const f of G.floats) {
      const a = clamp(f.life / f.max, 0, 1);
      c.globalAlpha = a;
      c.font = `800 ${f.size}px "PingFang SC",system-ui,sans-serif`;
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(6,10,18,0.85)';
      c.strokeText(f.text, f.x, f.y);
      c.fillStyle = f.color;
      c.fillText(f.text, f.x, f.y);
    }
    c.globalAlpha = 1;
  }

  // 潮汐炮演出：横扫街面的三道水波（局部特效，不整屏闪白）
  function drawTideFx(c) {
    if (G.tideFx <= 0) return;
    const k = Math.min(1, G.tideFx / 0.55);
    const cy = GRID.y + GRID.h / 2;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.26 + 0.34 * k;
    c.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      c.strokeStyle = i === 1 ? 'rgba(215,248,255,0.9)' : 'rgba(110,220,255,0.85)';
      c.lineWidth = 8 - i * 2;
      c.beginPath();
      for (let x = -10; x <= W + 10; x += 18) {
        const y = cy + (i - 1) * 48 + Math.sin(x * 0.028 + (1 - k) * 9 + i * 1.3) * (56 + i * 16);
        if (x === -10) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
    }
    c.restore();
  }

  // 潮汐炮按钮：战斗时显示在战场右下；外圈是充能进度，满了会发光
  function drawTideButton(c) {
    if (G.phase !== 'battle') return;
    const b = TIDE_BTN;
    const max = tideMax();
    const p = clamp(G.tide / max, 0, 1);
    const ready = p >= 1;
    const pulse = ready ? 0.5 + 0.5 * Math.sin(G.time * 6) : 0;
    c.save();
    c.beginPath();
    c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    c.fillStyle = ready ? 'rgba(18,68,94,0.92)' : 'rgba(14,24,38,0.85)';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = ready ? 'rgba(159,240,255,0.9)' : 'rgba(110,160,210,0.32)';
    c.stroke();

    // 充能环
    if (p > 0.01) {
      c.beginPath();
      c.arc(b.x, b.y, b.r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      c.strokeStyle = ready ? '#b8f6ff' : '#4fc3ef';
      c.lineWidth = 7;
      c.lineCap = 'round';
      if (ready) { c.shadowColor = '#7fe9ff'; c.shadowBlur = 14 + pulse * 12; }
      c.stroke();
      c.shadowBlur = 0;
    }

    // 图标：三道水波
    c.strokeStyle = ready ? '#d6f7ff' : 'rgba(160,205,230,0.7)';
    c.lineWidth = 3;
    c.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const yy = b.y - 28 + i * 12;
      c.beginPath();
      for (let x = -26; x <= 26; x += 6) {
        const y = yy + Math.sin((x + 26) * 0.13 + i * 0.9 + (ready ? G.time * 4 : 0)) * 4;
        if (x === -26) c.moveTo(b.x + x, y); else c.lineTo(b.x + x, y);
      }
      c.stroke();
    }

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 21px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = ready ? '#f2fdff' : '#9fc2d8';
    c.fillText('潮汐炮', b.x, b.y + 26);
    c.font = '700 15px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = ready ? '#9ff0ff' : 'rgba(150,185,210,0.85)';
    c.fillText(ready ? '点我释放' : Math.floor(p * 100) + '%', b.x, b.y + 46);
    c.restore();
  }

  // 金币总额：放在下半区（准备区），和刷新按钮同一条动线
  function drawCoinChip(c) {
    const r = COIN;
    rr(c, r.x, r.y, r.w, r.h, r.h / 2);
    c.fillStyle = 'rgba(20,28,44,0.9)';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = 'rgba(255,209,102,0.35)';
    c.stroke();

    const cx = r.x + 30, cy = r.y + r.h / 2;
    const g = c.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, 15);
    g.addColorStop(0, '#ffe9a3');
    g.addColorStop(1, '#d9a52b');
    c.fillStyle = g;
    c.beginPath();
    c.arc(cx, cy, 14, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(120,80,10,0.5)';
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 18px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = 'rgba(120,80,10,0.8)';
    c.fillText('G', cx, cy + 1);

    const amount = String(Math.floor(G.coins));
    c.textAlign = 'left';
    c.font = '900 32px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = '#ffd166';
    c.fillText(amount, r.x + 54, cy + 1);
    const aw = c.measureText(amount).width;
    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#c8d4e8';
    c.fillText('金币', r.x + 54 + aw + 8, cy + 2);

    // 右侧一行玩法提示，不抢戏
    c.textAlign = 'right';
    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#a9b7cc';
    c.fillText(G.phase === 'battle' ? '金币：顾问 / 清波 / 三选一' : '点选后点格子/拖拽都可以',
      W - 26, COIN.y + COIN.h / 2 + 1);
  }

  function drawHud(c) {
    // 顶栏底衬：街道再亮也读得清；按钮后画，不会被遮住
    const topFade = c.createLinearGradient(0, 0, 0, 76);
    topFade.addColorStop(0, 'rgba(4,8,14,0.62)');
    topFade.addColorStop(1, 'rgba(4,8,14,0)');
    c.fillStyle = topFade;
    c.fillRect(0, 0, W, 76);

    // 本关波数与 BOSS 表（2026-12-16 起每关波数不同）
    const wmax = DATA.wavesFor(G.stage);
    const sched = DATA.bossSchedule(G.stage);
    const schedWaves = Object.keys(sched).map(Number).sort((a, b) => a - b);

    // 顶栏：关卡 / 波次 / 剩余（金币已经挪到下半区）
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.font = '900 27px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = '#e9f1ff';
    c.fillText(`${TUNE.worldName || '第一世界'} · 第 ${G.stage} 关 · ${G.wave}/${wmax} 波`, 24, 38);

    c.font = '700 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = G.phase === 'battle' ? 'rgba(255,150,120,0.95)' : '#b4c2d6';
    c.fillText(G.phase === 'battle' ? '交战中' : G.phase === 'choose' ? '升级中' : '准备', 24, 82);

    // 本关等级 / 经验（杀怪升级，每关最多 20 次）
    c.fillStyle = '#ffd166';
    c.font = '800 24px "PingFang SC",system-ui,sans-serif';
    c.fillText(`Lv.${G.level}/${TUNE.levelCap}`, 104, 82);
    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#b4c2d6';
    c.fillText(G.level >= TUNE.levelCap ? '经验满' : `经验 ${Math.floor(G.xp)}/${xpNeed(G.level)}`, 208, 82);

    // 进度条
    const px = 24, py = 104, pw = W - 48, ph = 8;
    rr(c, px, py, pw, ph, 4);
    c.fillStyle = 'rgba(150,180,220,0.16)';
    c.fill();
    rr(c, px, py, (pw * Math.min(G.wave - 1, wmax)) / wmax, ph, 4);
    c.fillStyle = '#6ec8ff';
    c.fill();
    // BOSS 波标记：每个 BOSS 波一个三角，颜色跟着 BOSS 走；本关最后一只 BOSS 压条尾
    for (const bw of schedWaves) {
      if (bw === wmax) continue;
      const bk = sched[bw];
      const bx = px + (pw * (bw - 1)) / wmax;
      c.fillStyle = (BOSS[bk] && BOSS[bk].color) || '#c05cff';
      c.beginPath();
      c.moveTo(bx - 5, py - 4);
      c.lineTo(bx + 5, py - 4);
      c.lineTo(bx, py + 1);
      c.closePath();
      c.fill();
    }
    const mbx = px + pw - 1;
    const lastBoss = BOSS[sched[wmax]];
    c.fillStyle = (lastBoss && lastBoss.color) || 'rgba(255,90,90,0.95)';
    c.beginPath();
    c.moveTo(mbx - 6, py - 5);
    c.lineTo(mbx + 1, py - 5);
    c.lineTo(mbx - 2, py + 2);
    c.closePath();
    c.fill();

    // 金币（下半区）
    drawCoinChip(c);

    // 按钮：刷新 / 开战。开战不写敌人数（主人：不用告诉玩家多少敌人）
    const price = refreshPrice();
    drawButton(c, BTN.refresh, '刷新', `${price} 金币`, G.phase === 'prep' && G.coins >= price);
    const canFight = G.phase === 'prep';
    drawButton(c, BTN.fight, canFight ? '开战' : '交战中', canFight ? '点一下开打' : '清完自动', canFight);

    // 倍速：×1 / ×2 / ×3（点一下循环；准备阶段只改设置，开战生效）
    rr(c, SPEED_BTN.x, SPEED_BTN.y, SPEED_BTN.w, SPEED_BTN.h, 12);
    c.fillStyle = G.speed > 1 ? 'rgba(255,170,80,0.18)' : 'rgba(20,26,38,0.72)';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = G.speed > 1 ? 'rgba(255,190,90,0.75)' : 'rgba(143,216,255,0.28)';
    c.stroke();
    c.textBaseline = 'middle';
    const spCx = SPEED_BTN.x + SPEED_BTN.w / 2;
    const spCy = SPEED_BTN.y + SPEED_BTN.h / 2;
    const spMain = `×${G.speed}`;
    c.font = '900 28px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    const spMainW = c.measureText(spMain).width;
    c.font = '600 18px "PingFang SC",system-ui,sans-serif';
    const spSubW = c.measureText('倍速').width;
    const spTotalW = spMainW + 6 + spSubW;
    c.textAlign = 'left';
    c.font = '900 28px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = G.speed > 1 ? '#ffc46b' : '#e8f0ff';
    c.fillText(spMain, spCx - spTotalW / 2, spCy);
    c.font = '600 18px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#a9b7cc';
    c.fillText('倍速', spCx - spTotalW / 2 + spMainW + 6, spCy);
    c.textAlign = 'center';

    // 养成 / 音效：顶栏右侧
    rr(c, PANEL_BTN.x, PANEL_BTN.y, PANEL_BTN.w, PANEL_BTN.h, 12);
    c.fillStyle = 'rgba(20,26,38,0.72)';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = 'rgba(255,209,102,0.4)';
    c.stroke();
    c.textAlign = 'center';
    c.font = '700 24px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#ffd166';
    c.fillText('养成', PANEL_BTN.x + PANEL_BTN.w / 2, PANEL_BTN.y + PANEL_BTN.h / 2);

    rr(c, MUTE_BTN.x, MUTE_BTN.y, MUTE_BTN.w, MUTE_BTN.h, 12);
    c.fillStyle = 'rgba(20,26,38,0.72)';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = muted ? 'rgba(150,176,220,0.2)' : 'rgba(143,216,255,0.4)';
    c.stroke();
    c.textAlign = 'center';
    c.font = '700 24px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = muted ? '#a9b7cc' : '#8fd8ff';
    c.fillText(muted ? '静音' : '音效', MUTE_BTN.x + MUTE_BTN.w / 2, MUTE_BTN.y + MUTE_BTN.h / 2);

    if (G.phase === 'battle') drawTideButton(c);

    // 选中单位：脚下高亮圈（点按合成）
    if (G.pick && G.pick.unit && G.pick.unit.cell >= 0) {
      const p = unitCenter(G.pick.unit);
      c.strokeStyle = 'rgba(255,230,140,0.95)';
      c.lineWidth = 3;
      c.setLineDash([5, 4]);
      c.beginPath();
      c.arc(p.x, p.y, 20, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
    }

    // 提示条：桌面战斗镜头只显示到 720，SPLIT_Y-56 会被裁掉
    if (G.toastT > 0 && G.toast) {
      const toastY = camBattle ? 660 : SPLIT_Y - 56;
      const a = Math.min(1, G.toastT / 0.4);
      c.globalAlpha = a;
      c.textAlign = 'center';
      c.font = '800 24px "PingFang SC",system-ui,sans-serif';
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(6,10,18,0.85)';
      c.strokeText(G.toast, W / 2, toastY);
      c.fillStyle = '#dbe8ff';
      c.fillText(G.toast, W / 2, toastY);
      c.globalAlpha = 1;
    }
  }

  function drawButton(c, r, label, sub, enabled) {
    rr(c, r.x, r.y, r.w, r.h, 22);
    if (enabled) {
      const g = c.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, 'rgba(90,190,120,0.95)');
      g.addColorStop(1, 'rgba(46,140,86,0.95)');
      c.fillStyle = g;
    } else {
      c.fillStyle = 'rgba(60,75,100,0.5)';
    }
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = enabled ? 'rgba(160,255,190,0.55)' : 'rgba(120,150,190,0.25)';
    c.stroke();

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 40px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = enabled ? '#ffffff' : 'rgba(200,215,240,0.5)';
    c.fillText(label, r.x + r.w / 2, r.y + r.h * 0.4);

    c.font = '700 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = enabled ? 'rgba(230,255,240,0.88)' : '#a9b7cc';
    c.fillText(sub, r.x + r.w / 2, r.y + r.h * 0.78);
  }

  function choiceRects() {
    const w = 200, h = 280, gap = 18;
    const total = 3 * w + 2 * gap;
    const x0 = (W - total) / 2;
    const y = 500;
    return [0, 1, 2].map((i) => ({ x: x0 + i * (w + gap), y, w, h }));
  }

  function drawChoose(c) {
    c.fillStyle = 'rgba(4,8,14,0.84)';
    c.fillRect(0, 0, W, H);

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 48px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#ffe08a';
    c.fillText('升级！', W / 2, 392);
    c.font = '600 22px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = 'rgba(190,210,240,0.78)';
    c.fillText(`Lv.${Math.max(1, G.level - 1)} → Lv.${G.level} · 本关强化 ${G.level}/${TUNE.levelCap}`, W / 2, 446);

    const rects = choiceRects();
    const tierColor = ['#9fb8d8', '#c79bff', '#ffcc44'];
    const tierName = ['普通', '稀有', '史诗'];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const u = G.choices && G.choices[i];
      if (!u) continue;
      const tint = u.kind === undefined ? '#ffd166' : KINDS[u.kind].color;
      const tc = tierColor[(u.tier || 1) - 1];

      rr(c, r.x, r.y, r.w, r.h, 18);
      c.fillStyle = 'rgba(22,32,50,0.96)';
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = tc || tint;
      c.stroke();

      rr(c, r.x + 14, r.y + 14, r.w - 28, 6, 3);
      c.fillStyle = tc || tint;
      c.fill();

      // 稀有度角标
      rr(c, r.x + r.w - 74, r.y + 30, 58, 26, 13);
      c.fillStyle = 'rgba(8,12,20,0.45)';
      c.fill();
      c.font = '800 14px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = tc || tint;
      c.fillText(tierName[(u.tier || 1) - 1], r.x + r.w - 45, r.y + 43);

      // 兵种 + 词条名 + 效果
      c.font = '900 23px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = tint;
      c.fillText(u.kind === undefined ? '补给' : KINDS[u.kind].name, r.x + r.w / 2, r.y + 86);

      c.font = '800 19px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#cfe0ff';
      c.fillText(u.name || '强化', r.x + r.w / 2, r.y + 120);

      c.font = '900 25px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#e8f0ff';
      c.fillText(u.text, r.x + r.w / 2, r.y + 178);

      c.font = '600 15px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = 'rgba(160,190,230,0.55)';
      c.fillText('点一下', r.x + r.w / 2, r.y + r.h - 26);
    }
  }

  /* ----------------------------------------------------------
     养成面板：花局内金币升兵种等级
     ---------------------------------------------------------- */

  /* ----------------------------------------------------------
     养成：卡片列表 + 详情页（2026-11-20 重做）
     ----------------------------------------------------------
     主人反馈「养成界面太简陋」：现在每张卡有立绘位、定位、等级、核心属性、
     专精摘要；点卡片进详情页，有属性表、技能清单、说明和升级按钮。
     立绘位先用 drawUnit 的程序化小人；真立绘接入时只换这一处。 */

  const CARD = { x: 24, y: 120, w: 328, h: 236, gapX: 16, gapY: 14 };

  function panelRows() {
    return KINDS.map((_, i) => ({
      x: CARD.x + (i % 2) * (CARD.w + CARD.gapX),
      y: CARD.y + Math.floor(i / 2) * (CARD.h + CARD.gapY),
      w: CARD.w, h: CARD.h,
    }));
  }

  // 三条属性加点按钮（攻击 / 血量 / 防御），一排三个
  function attrBtnRects() {
    const w = 196, gap = 12, y = 1240, h = 116;
    return {
      dmg: { x: 54, y, w, h },
      hp: { x: 54 + w + gap, y, w, h },
      def: { x: 54 + (w + gap) * 2, y, w, h },
    };
  }

  function detailBackRect() {
    return { x: 54, y: 60, w: 104, h: 52 };
  }

  function detailRects() {
    return {
      back: detailBackRect(),
      attrs: attrBtnRects(),
      skills: [0, 1, 2, 3].map((n) => ({ x: 54, y: 906 + n * 68, w: 612, h: 58 })),
    };
  }

  // 静态预览单位：不放进 G.slots，不参与战斗
  function previewUnit(i, star) {
    const k = KINDS[i];
    return { kind: i, star: star || 1, w: k.w, h: k.h, cell: -1, hp: 1, maxHp: 1, cd: 0, fxT: 0 };
  }

  // 兵种特性（面板里显示，不占战斗 UI）
  function kindTrait(k) {
    if (k.pellets > 1) return `散射×${k.pellets}`;
    if (k.pierce) return `穿透×${k.pierce}`;
    if (k.splash) return `溅射 ${k.splash}`;
    if (k.heal) return '回血光环';
    if (k.armor) return '减伤光环';
    if (k.coin) return '产金币';
    if (k.haste) return '攻速光环';
    return '单发';
  }

  function wrapText(c, text, x, y, maxW, lineH, maxLines) {
    const chars = Array.from(String(text));
    const lines = [];
    let line = '';
    const noStart = '，。；：！？、）】》”’';
    for (const ch of chars) {
      if (line && c.measureText(line + ch).width > maxW) {
        if (noStart.includes(ch)) {
          // 标点不能顶到下一行开头：挂在上一行末尾
          line += ch;
          lines.push(line);
          line = '';
        } else {
          lines.push(line);
          line = ch;
        }
        if (lines.length >= maxLines) break;
      } else {
        line += ch;
      }
    }
    if (lines.length < maxLines && line) lines.push(line);
    for (let i = 0; i < lines.length; i++) c.fillText(lines[i], x, y + i * lineH);
    return lines.length;
  }

  // 详情页属性：1 星、当前属性点、当前专精下的面版值
  function statCells(i) {
    const k = KINDS[i];
    const m = masteryOf(i);
    const atkMul = dmgMul(i);
    const atk = k.dmg > 0 ? (k.dmg * atkMul * m.dmg).toFixed(1) : '—';
    const dps = k.dmg > 0 ? (k.dmg * atkMul * m.dmg * k.rate * m.rate).toFixed(1) : '—';
    const rate = k.rate > 0 ? (k.rate * m.rate).toFixed(2) : '—';
    const range = k.range > 0 ? Math.round(k.range * m.range) : '—';
    const splash = k.splash ? Math.round(k.splash * m.splash) : '—';
    let aura = '—';
    if (k.heal) aura = `${(k.heal * m.heal * 100).toFixed(2)}%/s`;
    else if (k.armor) aura = `${(k.armor * m.armor * 100).toFixed(0)}%/人`;
    else if (k.coin) aura = `${(k.coin * m.coin).toFixed(2)}/s`;
    else if (k.haste) aura = `+${(k.haste * m.haste * 100).toFixed(0)}%/人`;
    return [
      ['生命', Math.round(k.hp * hpMul(i))],
      ['攻击', atk],
      ['攻速', rate === '—' ? '—' : rate + '/s'],
      ['射程', range],
      ['DPS', dps],
      ['防御', defMul(i) > 0 ? `+${Math.round(defMul(i) * 100)}%` : '—'],
      ['弹道', k.pellets || 1],
      ['穿透', (k.pierce || 0) + m.pierce],
      ['溅射', splash],
      ['光环', aura],
    ];
  }

  function drawPanel(c) {
    if (G.panelDetail !== null) { drawDetail(c); return; }

    c.fillStyle = 'rgba(5,9,16,0.995)';
    c.fillRect(0, 0, W, H);

    // 存档导出/导入（顶栏左侧两个小按钮）
    for (const [r, label] of [[SAVE_BTN, '导出'], [LOAD_BTN, '导入']]) {
      rr(c, r.x, r.y, r.w, r.h, 12);
      c.fillStyle = 'rgba(24,36,54,0.9)';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = 'rgba(143,216,255,0.35)';
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = '700 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#dbe8ff';
      c.fillText(label, r.x + r.w / 2, r.y + r.h / 2);
    }

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 46px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = '#ffe08a';
    c.fillText('养成', W / 2, 48);

    c.font = '600 20px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = '#c8d4e8';
    c.fillText(`强化点 ${SAVE.pts} · 上限 ${attrCap()} · +${Math.round(ATTR_PCT.dmg * 100)}%攻 · Lv.${G.level}/${TUNE.levelCap}`, W / 2, 82);
    c.fillStyle = '#a9b7cc';
    c.font = '600 20px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillText('点卡进详情加点 · 合星门槛 2/4/6 点 → 3/4/5 星', W / 2, 106);

    c.textAlign = 'right';
    c.font = '800 24px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#ffd166';
    c.fillText(`强化点 ${SAVE.pts} · 通关 ${SAVE.cleared.filter(Boolean).length}/${TUNE.stages}`, W - 40, 48);

    const rows = panelRows();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const k = KINDS[i];
      const locked = k.unlock > G.stage;
      const m = masteryOf(i);

      rr(c, r.x, r.y, r.w, r.h, 18);
      c.fillStyle = locked ? 'rgba(16,22,34,0.94)' : 'rgba(20,30,47,0.96)';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = locked ? 'rgba(90,110,140,0.35)' : k.color;
      c.stroke();

      // 立绘位
      rr(c, r.x + 12, r.y + 12, 108, r.h - 24, 14);
      c.fillStyle = 'rgba(4,8,14,0.55)';
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = locked ? 'rgba(90,110,140,0.3)' : k.color;
      c.globalAlpha = locked ? 0.25 : 0.45;
      c.stroke();
      c.globalAlpha = 1;

      if (!locked) {
        c.save();
        const pStar = Math.min(5, maxStarOf(i));
        drawUnit(c, r.x + 66, r.y + r.h / 2 + 6,
          previewUnit(i, pStar), 1.8 / Math.sqrt(k.w * k.h), true, 2.2);
        c.restore();
        drawRarityBadge(c, r.x + r.w - 42, r.y + r.h - 22, pStar, 0.72);
        drawStarPips(c, r.x + 66, r.y + r.h - 22, pStar, 0.85);
      } else {
        c.textAlign = 'center';
        c.font = '900 32px "PingFang SC",system-ui,sans-serif';
        c.fillStyle = 'rgba(140,165,205,0.35)';
        c.fillText('?', r.x + 66, r.y + r.h / 2 - 6);
        c.font = '600 20px "PingFang SC",system-ui,sans-serif';
        c.fillStyle = '#a9b7cc';
        c.fillText(`第 ${k.unlock} 关`, r.x + 66, r.y + r.h / 2 + 26);
      }

      // 右侧文字
      c.textAlign = 'left';
      c.font = '900 22px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
      c.fillStyle = locked ? '#a9b7cc' : '#eef4ff';
      c.fillText(locked ? '？？？' : k.name, r.x + 136, r.y + 38);

      if (locked) {
        c.font = '600 20px "PingFang SC",system-ui,sans-serif';
        c.fillStyle = '#b4c2d6';
        c.fillText(`第 ${k.unlock} 关解锁`, r.x + 136, r.y + 66);
        continue;
      }

      c.font = '600 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#c8d4e8';
      const roleLine = `${k.role} · ${k.skill}`;
      c.font = '600 17px "PingFang SC",system-ui,sans-serif';
      wrapText(c, roleLine.length > 10 ? roleLine.slice(0, 9) + '…' : roleLine, r.x + 136, r.y + 64, r.w - 148, 19, 1);

      c.font = '800 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = k.color;
      c.fillText(`点 ${totalPointsOf(i)}/${attrCap()}`, r.x + 136, r.y + 92);
      c.font = '600 18px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#b4c2d6';
      c.fillText(`合${maxStarOf(i)}星`, r.x + 240, r.y + 92);

      const cells = statCells(i);
      c.font = '600 17px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#dbe8ff';
      c.fillText(`生命 ${cells[0][1]} · ${k.dmg > 0 ? '攻 ' + cells[1][1] : '环 ' + cells[9][1]}`, r.x + 136, r.y + 120);
      c.fillText(k.dmg > 0 ? `距 ${cells[3][1]} · 速 ${cells[2][1]}` : `${kindTrait(k)} · 辅助`, r.x + 136, r.y + 144);

      const nodes = MASTERY[k.id] || [];
      const got = nodes.slice(0, skillCount(i));
      const next = nodes[skillCount(i)];
      c.fillStyle = got.length ? 'rgba(126,232,162,0.95)' : '#a9b7cc';
      c.font = '600 17px "PingFang SC",system-ui,sans-serif';
      const skillSum = got.length ? got[got.length - 1].text : '';
      const skillShort = skillSum.length > 8 ? skillSum.slice(0, 7) + '…' : skillSum;
      c.fillText(`技 ${got.length}/4${skillShort ? ' · ' + skillShort : ''}`, r.x + 136, r.y + 174);
      c.fillStyle = '#b4c2d6';
      if (next) {
        const nt = next.text.length > 9 ? next.text.slice(0, 8) + '…' : next.text;
        c.font = '600 16px "PingFang SC",system-ui,sans-serif';
        c.fillText(`下项 ${nt}（${SKILL_COST[got.length]}点）`, r.x + 136, r.y + 196);
      } else {
        c.fillText('技能已满', r.x + 136, r.y + 196);
      }

      c.textAlign = 'right';
      c.font = '800 18px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = 'rgba(255,224,138,0.9)';
      c.fillText('详情 ›', r.x + r.w - 14, r.y + r.h - 18);
    }

    // 重置：等级和技能全部退回，强化点全额返还
    rr(c, RESET_BTN.x, RESET_BTN.y, RESET_BTN.w, RESET_BTN.h, 12);
    c.fillStyle = 'rgba(58,38,26,0.94)';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = 'rgba(255,180,110,0.6)';
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 24px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#ffc98a';
    c.fillText('重置强化点', RESET_BTN.x + RESET_BTN.w / 2, RESET_BTN.y + RESET_BTN.h / 2);
    c.textBaseline = 'alphabetic';
  }

  function drawDetail(c) {
    const i = G.panelDetail;
    const k = KINDS[i];
    const m = masteryOf(i);
    const locked = k.unlock > G.stage;

    c.fillStyle = 'rgba(5,9,16,0.995)';
    c.fillRect(0, 0, W, H);

    rr(c, 30, 40, 660, 1360, 24);
    c.fillStyle = 'rgba(14,22,36,0.98)';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = k.color;
    c.globalAlpha = 0.55;
    c.stroke();
    c.globalAlpha = 1;

    // 返回
    const back = detailBackRect();
    rr(c, back.x, back.y, back.w, back.h, 14);
    c.fillStyle = 'rgba(60,80,110,0.55)';
    c.fill();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '800 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#dbe8ff';
    c.fillText('‹ 返回', back.x + back.w / 2, back.y + back.h / 2);

    // 标题
    c.textAlign = 'left';
    c.font = '900 40px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = '#eef4ff';
    c.fillText(locked ? '？？？' : k.name, 54, 152);
    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#c8d4e8';
    c.fillText(locked ? `第 ${k.unlock} 关解锁` : `${k.role} · 点 ${totalPointsOf(i)}/${attrCap()} · 合${maxStarOf(i)}星`, 54, 186);

    // 立绘位
    rr(c, 54, 212, 240, 320, 18);
    c.fillStyle = 'rgba(4,8,14,0.6)';
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = k.color;
    c.globalAlpha = 0.55;
    c.stroke();
    c.globalAlpha = 1;
    if (!locked) {
      c.save();
      const pStar = Math.min(5, maxStarOf(i));
      drawUnit(c, 174, 382, previewUnit(i, pStar), 2.5 / Math.sqrt(k.w * k.h), true, 3.0);
      c.restore();
      drawRarityBadge(c, 272, 518, pStar, 0.85);
      drawStarPips(c, 174, 528, pStar, 0.9);
    }

    // 说明
    c.textAlign = 'left';
    c.font = '600 20px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = '#dbe8ff';
    wrapText(c, locked ? '还没解锁。' : k.desc, 318, 236, 340, 26, 4);

    // 属性表
    c.font = '800 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = 'rgba(255,224,138,0.9)';
    c.fillText('属性（当前加点 / 1 星）', 54, 564);

    const cells = statCells(i);
    for (let n = 0; n < cells.length; n++) {
      const col = n % 2;
      const row = Math.floor(n / 2);
      const x = 54 + col * 306;
      const y = 596 + row * 40;
      c.font = '600 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#b4c2d6';
      c.fillText(cells[n][0], x, y);
      c.font = '800 24px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#eef4ff';
      c.fillText(String(cells[n][1]), x + 72, y);
    }

    // 技能 / 专精清单
    c.font = '800 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = 'rgba(255,224,138,0.9)';
    c.fillText('技能与专精', 54, 790);

    rr(c, 54, 812, 612, 78, 14);
    c.fillStyle = 'rgba(30,44,66,0.8)';
    c.fill();
    c.font = '800 19px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = k.color;
    c.fillText(k.skill, 72, 840);
    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#c8d4e8';
    c.fillText(`特性：${kindTrait(k)}`, 72, 868);

    const nodes = MASTERY[k.id] || [];
    const gotSkills = locked ? 0 : skillCount(i);
    for (let n = 0; n < nodes.length; n++) {
      const node = nodes[n];
      const isGot = n < gotSkills;
      const isNext = !locked && n === gotSkills;
      const y = 906 + n * 68;
      rr(c, 54, y, 612, 58, 12);
      c.fillStyle = isGot ? 'rgba(46,96,72,0.55)' : isNext ? 'rgba(44,62,92,0.85)' : 'rgba(28,40,60,0.72)';
      c.fill();
      c.lineWidth = isNext ? 2 : 1;
      c.strokeStyle = isNext ? 'rgba(255,224,138,0.75)' : 'rgba(90,120,160,0.25)';
      c.stroke();
      c.textAlign = 'left';
      c.font = '800 18px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = isGot ? '#8ff0b0' : '#a9b7cc';
      c.fillText(`技能 ${n + 1}`, 72, y + 30);
      c.font = '600 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = isGot ? '#eef4ff' : isNext ? 'rgba(230,240,255,0.95)' : '#8f9db4';
      const nodeTxt = node.text.length > 14 ? node.text.slice(0, 13) + '…' : node.text;
      c.fillText(nodeTxt, 162, y + 30);
      c.textAlign = 'right';
      c.font = '700 20px "PingFang SC",system-ui,sans-serif';
      if (isGot) {
        c.fillStyle = 'rgba(143,240,176,0.85)';
        c.fillText('已解锁', 646, y + 30);
      } else if (isNext) {
        c.fillStyle = 'rgba(255,224,138,0.95)';
        c.fillText(`花 ${SKILL_COST[n]} 点`, 646, y + 30);
      } else {
        c.fillStyle = '#8f9db4';
        c.fillText('需前置', 646, y + 30);
      }
    }

    // 属性加点：三条按钮，1 点 = 1 级，玩家自己选攻击 / 血量 / 防御
    const cleared = SAVE.cleared.filter(Boolean).length;
    const cap = attrCap();
    const total = totalPointsOf(i);
    const atCap = total >= cap;
    const btn = attrBtnRects();
    for (const stat of ATTR_KEYS) {
      const r = btn[stat];
      const cur = attrsOf(i)[stat] | 0;
      const maxEach = ATTR_CAP_EACH[stat];
      const full = cur >= maxEach;
      const can = !locked && !atCap && !full && SAVE.pts >= 1;
      rr(c, r.x, r.y, r.w, r.h, 14);
      c.fillStyle = can ? 'rgba(40,96,68,0.92)' : 'rgba(26,40,60,0.9)';
      c.fill();
      c.lineWidth = can ? 2 : 1.2;
      c.strokeStyle = can ? 'rgba(143,240,176,0.8)' : 'rgba(143,216,255,0.3)';
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = '800 24px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
      c.fillStyle = can ? '#8ff0b0' : '#b4c2d6';
      c.fillText(`${ATTR_NAME[stat]} +${cur}`, r.x + r.w / 2, r.y + 34);
      c.font = '600 20px "PingFang SC",system-ui,sans-serif';
      c.fillStyle = '#c8d4e8';
      const per = stat === 'def' ? `+${Math.round(DEF_PCT * 100)}%/点` : `+${Math.round(ATTR_PCT[stat] * 100)}%/点`;
      c.fillText(per, r.x + r.w / 2, r.y + 62);
      c.fillStyle = can ? 'rgba(143,240,176,0.9)' : '#a9b7cc';
      c.fillText(full ? '已满' : `${cur}/${maxEach}`, r.x + r.w / 2, r.y + 88);
      if (!locked && !atCap && !full && SAVE.pts < 1) {
        c.fillStyle = 'rgba(255,160,120,0.9)';
        c.font = '700 20px "PingFang SC",system-ui,sans-serif';
        c.fillText('点不够', r.x + r.w / 2, r.y + 108);
      }
    }

    c.textAlign = 'center';
    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#a9b7cc';
    const capTip = atCap
      ? `通关 ${cleared}/${TUNE.stages} · 再通 1 关提升上限`
      : `总点 ${total}/${cap} · 剩 ${SAVE.pts} 点`;
    c.fillText(capTip, W / 2, 1374);
  }

  // 存档导出/导入：本地静态站没有服务器，换设备/清缓存前自己留一份
  function exportSave() {
    const raw = JSON.stringify(SAVE);
    const done = () => toast('存档已复制，粘贴保存');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(raw).then(done).catch(() => window.prompt('复制这串存档', raw));
      } else {
        window.prompt('复制这串存档', raw);
      }
    } catch {
      window.prompt('复制这串存档', raw);
    }
  }

  function importSave() {
    const raw = window.prompt('粘贴存档 JSON（会覆盖当前进度）');
    if (!raw) return;
    try {
      SAVE = ensureSave(JSON.parse(raw));
      HIGHEST = SAVE.highest;
      refreshAttrs();
      G.stage = HIGHEST;
      saveGame();
      restart();
      toast('存档已导入');
    } catch {
      toast('存档格式不对');
    }
  }

  function drawEnd(c) {
    c.fillStyle = 'rgba(4,8,14,0.84)';
    c.fillRect(0, 0, W, H);

    const win = G.phase === 'win';
    const last = win && G.stage >= TUNE.stages;
    c.textAlign = 'center';
    c.textBaseline = 'middle';

    c.font = '900 84px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
    c.fillStyle = win ? '#ffd166' : '#ff6a55';
    c.fillText(win ? (last ? '主线通关' : '守住了') : '失守', W / 2, 560);

    c.font = '600 26px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#dbe8ff';
    c.fillText(
      win
        ? (last ? `第 ${G.stage} 关 · ${DATA.wavesFor(G.stage)} 波全部清完` : `第 ${G.stage} 关守住 · ${DATA.wavesFor(G.stage)} 波`)
        : `第 ${G.stage} 关 · 第 ${G.wave} 波有敌人漏过去了`,
      W / 2, 640);

    c.font = '600 20px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = 'rgba(170,195,230,0.85)';
    c.fillText(`击杀 ${G.stats.kills}　合成 ${G.stats.merges} 次　最高 ${RARITY[clamp(G.stats.best, 1, 5) - 1].tier}`, W / 2, 700);

    c.font = '800 24px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = '#8ff0b0';
    const cleared = SAVE.cleared.filter(Boolean).length;
    const tag = win ? (G.firstClear ? '首通' : '再次通关') : '失败';
    const gainTag = G.pointsGained ? ` · 强化点 +${G.pointsGained}` : '';
    c.fillText(`${tag}${gainTag} · 已通关 ${cleared}/${TUNE.stages} · 强化点 ${SAVE.pts}`, W / 2, 750);

    c.font = '700 24px "PingFang SC",system-ui,sans-serif';
    c.fillStyle = 'rgba(200,215,240,0.6)';
    c.fillText(
      win ? (last ? '点一下重打最后一关' : `点一下进入第 ${G.stage + 1} 关`) : '点一下重打本关',
      W / 2, 800);
  }

  /* ----------------------------------------------------------
     循环
     ---------------------------------------------------------- */

  let last = 0;
  const QS = new URLSearchParams(location.search);
  const FAST = Math.max(1, Math.min(8, Number(QS.get('fast')) || 1));

  function frame(now) {
    if (!last) last = now;
    let dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    dt *= FAST;

    // 倍速：每帧多跑几步固定步长，物理/弹道不会因为 dt 变大而穿透。
    // 只在战斗阶段生效；准备阶段永远 1 步（时间冻结）。
    const steps = G.phase === 'battle' ? (G.speed || 1) : 1;
    for (let i = 0; i < steps; i++) update(dt);
    render();
    requestAnimationFrame(frame);
  }

  function setCanvasBacking(cssW, cssH) {
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    // 战斗镜头推到 1080×2160 CSS 时，dpr=2 会到 930 万像素；封顶 600 万，保 60fps，画质仍够
    const cssPx = Math.max(1, cssW * cssH);
    if (cssPx * dpr * dpr > 6000000) dpr = Math.sqrt(6000000 / cssPx);
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    setCanvasBacking(r.width, r.height);
    measure();
  }

  /* 桌面战斗镜头：整屏 fit 时 720×1440 被压到 540×1080，立绘只剩 ~67px。
     战斗阶段（电脑/精确指针）把可见逻辑高度收到 720（HUD + 棋盘 + 街面），
     镜头推近到最多 1.5×；准备/三选一/结算/手机仍整屏，避免裁掉按钮和选择卡。
     推拉用 0.34s 的 CSS 过渡：画布 backing 先按较大一侧画好，过渡中只是被浏览器缩放，不会糊。 */
  const DESKTOP_CAM = () => {
    try {
      return window.matchMedia('(pointer: fine)').matches && window.innerWidth >= 768;
    } catch (_) {
      return false;
    }
  };
  let camBattle = false;   // 当前是否处于桌面战斗镜头（提示条要挪到可见区）
  let camRaf = 0;
  const CAM_MS = 340;
  const REDUCE_MOTION = (() => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch (_) { return false; }
  })();

  function layoutStage(animate) {
    const stage = document.getElementById('stage');
    if (!stage || !stage.style) return;   // headless 假 DOM 没有 style，直接跳过
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fit = Math.min(vw / W, vh / H);
    camBattle = DESKTOP_CAM() && G.phase === 'battle';
    // 战斗镜头：按原生 720 宽显示（最多 1:1），只保留上 960（战场），
    // 纵向裁掉下方准备区；手机/窄窗仍整屏 fit。
    const z = camBattle ? Math.min(1, vw / W, vh / 960) : fit;
    const stageW = W * z;
    const stageH = (camBattle ? 960 : H) * z;
    const canvasW = W * z;
    const canvasH = H * z;
    const toLeft = (vw - stageW) / 2;
    const toTop = (vh - stageH) / 2;
    const curStage = stage.getBoundingClientRect();
    const curCanvas = canvas.getBoundingClientRect();
    const curZ = Math.max(0.01, Math.min(curCanvas.width / W, curCanvas.height / H));
    const tween = !!animate && !REDUCE_MOTION;
    // 过渡中画布按较大分辨率画，CSS 缩放不糊；结束停在原生 1:1
    setCanvasBacking(W * Math.max(z, curZ), H * Math.max(z, curZ));
    stage.style.transition = 'none';
    if (camRaf) { cancelAnimationFrame(camRaf); camRaf = 0; }
    stage.style.right = 'auto';
    stage.style.bottom = 'auto';
    stage.style.margin = '0';
    stage.style.overflow = 'hidden';
    const apply = (sw, sh, l, t, cw, ch) => {
      stage.style.width = sw + 'px';
      stage.style.height = sh + 'px';
      stage.style.left = l + 'px';
      stage.style.top = t + 'px';
      // 画布始终是完整 720×1440（战斗时下半截被 stage 的 overflow 裁掉）
      canvas.style.width = cw + 'px';
      canvas.style.height = ch + 'px';
    };
    if (!tween || (Math.abs(curStage.width - stageW) < 1 && Math.abs(curStage.height - stageH) < 1)) {
      apply(stageW, stageH, toLeft, toTop, canvasW, canvasH);
      measure();
      return;
    }
    rect = null;                            // 过渡中输入坐标改用实时 rect
    const s0 = curStage.width, s1 = curStage.height;
    const c0 = curCanvas.width, c1 = curCanvas.height;
    const l0 = curStage.left, t0 = curStage.top;
    const start = performance.now();
    const step = (now) => {
      const p = Math.max(0, Math.min(1, (now - start) / CAM_MS));
      const e = 1 - Math.pow(1 - p, 3);     // ease-out
      apply(s0 + (stageW - s0) * e, s1 + (stageH - s1) * e,
            l0 + (toLeft - l0) * e, t0 + (toTop - t0) * e,
            c0 + (canvasW - c0) * e, c1 + (canvasH - c1) * e);
      if (p < 1) camRaf = requestAnimationFrame(step);
      else { camRaf = 0; measure(); }
    };
    camRaf = requestAnimationFrame(step);
  }

  /* ----------------------------------------------------------
     事件
     ---------------------------------------------------------- */

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', onDown, { passive: false });
    canvas.addEventListener('pointermove', onMove, { passive: false });
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onUp);
  } else {
    const touchOf = (e) => (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || null;
    canvas.addEventListener('touchstart', (e) => {
      const t = touchOf(e);
      if (!t) return;
      onDown({ pointerId: 1, pointerType: 'touch', clientX: t.clientX, clientY: t.clientY, button: 0, preventDefault() {} });
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      const t = touchOf(e);
      if (!t) return;
      onMove({ pointerId: 1, clientX: t.clientX, clientY: t.clientY, cancelable: true, preventDefault() {} });
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchend', (e) => {
      const t = touchOf(e);
      if (!t) return;
      onUp({ pointerId: 1, clientX: t.clientX, clientY: t.clientY, preventDefault() {} });
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchcancel', () => { G.drag = null; dragId = null; });
  }

  window.addEventListener('resize', () => layoutStage(false));

  /* ----------------------------------------------------------
     启动
     ---------------------------------------------------------- */

  layoutStage(false);
  resetOpen();
  seedBench();
  // 调试/截图入口：?panel=1 直接开养成列表，?panel=1&detail=0 开详情
  if (QS.has('panel')) {
    G.panel = true;
    G.panelDetail = QS.has('detail') ? clamp(Number(QS.get('detail')) || 0, 0, KINDS.length - 1) : null;
  }
  // 调试/截图入口：?choice=1 直接弹一次升级三选一
  if (QS.has('choice')) {
    G.level = 2;
    G.pendingLevels = 1;
    G.levelFrom = 'prep';
    G.choices = rollUpgrades();
    G.phase = 'choose';
  }
  // 调试/截图入口：?battle=1 直接摆 4 个人开打（看敌人大小/数量）
  if (QS.has('battle')) {
    const cells = [12, 7, 8, 13];
    cells.forEach((cell, i) => {
      const u = makeUnit(i, i === 3 ? 2 : 1);
      occupy(cell, u);
    });
    startBattle();
    // 截图用：?battle=1&spawn=1 直接摆一排敌人看大小和密度（速度设 0，不改变逻辑）
    if (QS.has('spawn')) {
      for (let i = 0; i < 12; i++) {
        spawnEnemy();
        const e = G.enemies[G.enemies.length - 1];
        e.x = W - 30 - (i % 4) * 80;
        e.y = ENEMY_MIN_Y + 24 + Math.floor(i / 4) * 80;
        e.speed = 0;
      }
    }
  }
  layoutStage(false);
  toast('把队员拖进格子，两个一样的合成');
  requestAnimationFrame(frame);

  // 测试/调试用
  window.__squad = G;
  window.__squadApi = {
    startBattle, refresh, restart, spawnEnemy, nextStage, settleWave,
    slotIndexAt, benchIndexAt, slotCenter, benchCenter, unitCenter,
    dropToSlot, dropToBench, canPlace, occupy, vacate, fitsAnywhere,
    applyUpgrade, chooseUpgrade, gainXP, xpNeed, choiceRects, rollUpgrades,
    benchCandidateCount, maxBenchStar,
    maxStarOf, saveGame, SAVE, refreshAttrs, finishRun, attrsOf, totalPointsOf, unitMaxHp, refreshUnitHp, unitRect, makeUnit,
    spendAttr, spendSkill, resetPoints, skillCount, attrCap, PTS, SKILL_COST, SKILL_MAX,
    ATTR_CAP_EACH, ATTR_PCT, DEF_PCT, ATTR_KEYS, ATTR_NAME,
    CELL_SHAPES, makeCellCard, makeBenchItem, isCellCard, canPlaceCell: cellAnchorOk, placeCell, resetOpen,
    unitDmg, unitRate, unitRange,
    masteryOf, MASTERY, AFFIX, panelRows, attrBtnRects, detailRects,
    useTide, tideReady, tideMax, killEnemy, defMul, ENEMIES, BOSS, TIDE_BTN,
    wavePlan: DATA.wavePlan, waveMix: DATA.waveMix, bossForWave: DATA.bossForWave,
    wavesFor: DATA.wavesFor, bossSchedule: DATA.bossSchedule,
    HIGHEST, saveStage, layoutStage,
    GRID, BENCH, BTN, SPEED_BTN, PANEL_BTN, MUTE_BTN, COIN, CELL, KINDS, TUNE, MAX_STAR, STAR: MAX_STAR,
    STAGE: { W, H }, SPAWN_X, BASE_X,
    step: (dt) => update(Math.min(dt, 0.05)),
  };
})();
