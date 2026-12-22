// 黏脚小岛 · P2 自由岛小玩法：小菜园 / 钓鱼 / 秘密基地 / 小岛图鉴
// - SF.CozyLogic：纯数据 + 状态机（不依赖 THREE，node vm 可直接单测）
// - SF.createCozy(scene, world, level, saved)：全程序化低模视觉（零外链、零贴图），
//   状态与 CozyLogic 共用同一份纯对象；game.js 只调下面的出口。
// 脚本加载顺序：config.js → ... → world.js → cozy.js → game.js
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  // ============================================================
  // 一、数据表 + 纯逻辑（SF.CozyLogic）
  // ============================================================
  var CROPS = [
    { id: 'carrot', name: '胡萝卜', grow: 16, color: 0xf28a3a, css: '#f28a3a', hint: '16 秒长好' },
    { id: 'strawberry', name: '草莓', grow: 24, color: 0xe84a4a, css: '#e84a4a', hint: '24 秒长好' },
    { id: 'pumpkin', name: '南瓜', grow: 32, color: 0xf5a742, css: '#f5a742', hint: '32 秒长好' }
  ];

  // 权重合计 100：小沙丁(46) > 小丑鱼(30) > 河豚(17) > 月光鱼(7，稀有)
  var FISH = [
    { id: 'sardine', name: '小沙丁', color: 0xa9cfe0, css: '#a9cfe0', weight: 46, rarity: '常见' },
    { id: 'clown', name: '小丑鱼', color: 0xff8c42, css: '#ff8c42', weight: 30, rarity: '常见' },
    { id: 'puffer', name: '河豚', color: 0xf2d16b, css: '#f2d16b', weight: 17, rarity: '少见' },
    { id: 'moonfish', name: '月光鱼', color: 0xb9a8ff, css: '#b9a8ff', weight: 7, rarity: '稀有' }
  ];

  // 菜园：围绕 (-3.4, 3.7) 的 2×2，间距 1.0（主岛 y=0，离营地 / 出生点都够远）
  var GARDEN_PLOTS = [
    { x: -3.95, z: 3.15 },
    { x: -2.95, z: 3.15 },
    { x: -3.95, z: 4.15 },
    { x: -2.95, z: 4.15 }
  ];

  // 秘密基地：高台 (7.4,-4.2) r4 y1.5 上
  var BASE_SPOT = { x: 5.5, z: -5.2 };

  // 三级：①木棚 ②灯串+小毯 ③藏宝箱+小旗
  var BASE_STAGES = [
    { label: '搭个小木棚', wood: 2, crops: 0, fish: 0 },
    { label: '挂灯串、铺小毯', wood: 2, crops: 2, fish: 0 },
    { label: '藏宝箱、插小旗', wood: 2, crops: 3, fish: 1 }
  ];

  // 钓鱼节奏
  var BITE_WAIT_MIN = 1.8;   // 抛竿后等鱼咬钩 1.8~3.2s
  var BITE_WAIT_MAX = 3.2;
  var MISS_WAIT_MIN = 1.6;   // 错过咬钩后重新等 1.6~3.2s
  var MISS_WAIT_MAX = 3.2;
  var BITE_WINDOW = 1.15;    // 咬钩窗口 1.15s
  var MAX_COUNT = 999999;

  // ---------- 小工具 ----------
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function cropById(id) {
    for (var i = 0; i < CROPS.length; i++) if (CROPS[i].id === id) return CROPS[i];
    return null;
  }
  function fishById(id) {
    for (var i = 0; i < FISH.length; i++) if (FISH[i].id === id) return FISH[i];
    return null;
  }
  function normalizeRng(rng) { return typeof rng === 'function' ? rng : Math.random; }
  function getRng(state) {
    return state && typeof state._rng === 'function' ? state._rng : Math.random;
  }
  // 非负整数计数：数字字符串也收；负数 / NaN / 非数字 → 0
  function toCount(v) {
    if (typeof v === 'string' && v.trim() !== '') v = Number(v);
    if (typeof v !== 'number' || !isFinite(v) || v <= 0) return 0;
    return Math.min(Math.floor(v), MAX_COUNT);
  }
  function toFlag(v) {
    return v === true || v === 1 || v === '1' || v === 'true';
  }
  function toWood(v) {
    if (typeof v === 'string' && v.trim() !== '') v = Number(v);
    if (typeof v !== 'number' || !isFinite(v) || v <= 0) return 0;
    return Math.min(Math.floor(v), MAX_COUNT);
  }
  function cleanStage(v) {
    if (typeof v === 'string' && v.trim() !== '') v = Number(v);
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    return clamp(Math.floor(v), 0, BASE_STAGES.length);
  }
  function isPlotIndex(i) {
    return typeof i === 'number' && isFinite(i) && Math.floor(i) === i &&
      i >= 0 && i < GARDEN_PLOTS.length;
  }

  function sanitizeGarden(g) {
    var out = [null, null, null, null];
    if (!Array.isArray(g)) return out;
    for (var i = 0; i < out.length && i < g.length; i++) {
      var e = g[i];
      if (!e || typeof e !== 'object') continue;
      var c = cropById(e.crop);
      if (!c) continue;
      var t = e.t;
      if (typeof t === 'string' && t.trim() !== '') t = Number(t);
      if (typeof t !== 'number' || !isFinite(t) || t < 0) t = 0;
      if (t > MAX_COUNT) t = MAX_COUNT;
      out[i] = { crop: c.id, t: t };
    }
    return out;
  }

  // 从 CROPS 里均匀挑一种
  function pickCrop(rng) {
    var r = rng();
    if (!isNum(r)) r = 0;
    var idx = Math.floor(r * CROPS.length);
    if (!(idx >= 0)) idx = 0;
    if (idx >= CROPS.length) idx = CROPS.length - 1;
    return CROPS[idx];
  }

  // 按 FISH 权重挑一条（区间：小沙丁[0,46) 小丑鱼[46,76) 河豚[76,93) 月光鱼[93,100)）
  function pickFish(rng) {
    var total = 0;
    var i;
    for (i = 0; i < FISH.length; i++) total += FISH[i].weight;
    var r = rng();
    if (!isNum(r)) r = 0;
    if (r < 0) r = 0;
    if (r > 1) r = 1;
    var roll = r * total;
    for (i = 0; i < FISH.length; i++) {
      roll -= FISH[i].weight;
      if (roll < 0) return FISH[i];
    }
    return FISH[FISH.length - 1];
  }

  function randRange(rng, lo, hi) {
    var r = rng();
    if (!isNum(r)) r = 0;
    r = clamp(r, 0, 1);
    return lo + (hi - lo) * r;
  }

  // 钓鱼内部状态：{ phase:'idle'|'wait'|'bite', timer, fishId }；外部脏数据顺手修好
  function fishingOf(state) {
    if (!state || typeof state !== 'object') return null;
    var f = state.fishing;
    if (!f || typeof f !== 'object') {
      f = state.fishing = { phase: 'idle', timer: 0, fishId: null };
    }
    if (f.phase !== 'idle' && f.phase !== 'wait' && f.phase !== 'bite') {
      f.phase = 'idle';
      f.timer = 0;
      f.fishId = null;
    }
    if (!isNum(f.timer) || f.timer < 0) f.timer = 0;
    if (f.fishId !== null && f.fishId !== undefined && !fishById(f.fishId)) f.fishId = null;
    return f;
  }

  function countOf(state, kind, id) {
    var m = state && state[kind];
    return m && typeof m === 'object' ? toCount(m[id]) : 0;
  }
  function foundOf(state, kind, id) {
    var e = state && state.ever && state.ever[kind];
    return !!(e && typeof e === 'object' && toFlag(e[id]));
  }
  function sumsOf(state) {
    var crops = 0, fish = 0, i, id;
    for (i = 0; i < CROPS.length; i++) { id = CROPS[i].id; crops += countOf(state, 'crops', id); }
    for (i = 0; i < FISH.length; i++) { id = FISH[i].id; fish += countOf(state, 'fish', id); }
    return { crops: crops, fish: fish };
  }
  // 逐类扣够 need 个；调用前已保证总数够
  function deduct(state, kind, list, need) {
    if (!state[kind] || typeof state[kind] !== 'object') state[kind] = {};
    var map = state[kind];
    var rem = need;
    for (var i = 0; i < list.length && rem > 0; i++) {
      var id = list[i].id;
      var have = toCount(map[id]);
      if (have <= 0) continue;
      var take = Math.min(have, rem);
      map[id] = have - take;
      rem -= take;
    }
    return rem;
  }
  function nextStageDef(stage) {
    if (!(stage >= 0 && stage < BASE_STAGES.length)) return null;
    var d = BASE_STAGES[stage];
    return { label: d.label, wood: d.wood, crops: d.crops, fish: d.fish };
  }

  var CozyLogic = {};

  CozyLogic.CROPS = CROPS;
  CozyLogic.FISH = FISH;
  CozyLogic.GARDEN_PLOTS = GARDEN_PLOTS;
  CozyLogic.BASE_STAGES = BASE_STAGES;
  CozyLogic.BASE_SPOT = BASE_SPOT;
  CozyLogic.BITE_WAIT_MIN = BITE_WAIT_MIN;
  CozyLogic.BITE_WAIT_MAX = BITE_WAIT_MAX;
  CozyLogic.MISS_WAIT_MIN = MISS_WAIT_MIN;
  CozyLogic.MISS_WAIT_MAX = MISS_WAIT_MAX;
  CozyLogic.BITE_WINDOW = BITE_WINDOW;
  CozyLogic.MAX_COUNT = MAX_COUNT;

  // 存档 / 坏存档碎片 → 干净状态；rng 挂在不可枚举的 _rng 上（JSON.stringify 不带它）
  CozyLogic.create = function (saved, rng) {
    var src = (saved && typeof saved === 'object' && !Array.isArray(saved)) ? saved : {};
    var state = {
      crops: {},
      fish: {},
      ever: { crops: {}, fish: {} },
      baseStage: cleanStage(src.baseStage),
      garden: sanitizeGarden(src.garden),
      fishing: { phase: 'idle', timer: 0, fishId: null }
    };
    var i, id;
    var sc = (src.crops && typeof src.crops === 'object') ? src.crops : {};
    for (i = 0; i < CROPS.length; i++) {
      id = CROPS[i].id;
      state.crops[id] = toCount(sc[id]);
    }
    var sf = (src.fish && typeof src.fish === 'object') ? src.fish : {};
    for (i = 0; i < FISH.length; i++) {
      id = FISH[i].id;
      state.fish[id] = toCount(sf[id]);
    }
    var se = (src.ever && typeof src.ever === 'object') ? src.ever : {};
    var sec = (se.crops && typeof se.crops === 'object') ? se.crops : {};
    var sef = (se.fish && typeof se.fish === 'object') ? se.fish : {};
    for (i = 0; i < CROPS.length; i++) {
      id = CROPS[i].id;
      state.ever.crops[id] = toFlag(sec[id]);
    }
    for (i = 0; i < FISH.length; i++) {
      id = FISH[i].id;
      state.ever.fish[id] = toFlag(sef[id]);
    }
    Object.defineProperty(state, '_rng', {
      value: normalizeRng(rng),
      enumerable: false,
      writable: true,
      configurable: true
    });
    return state;
  };

  // 每帧推进：菜地 t 累加；钓鱼状态机；返回事件 [{type:'fish-bite'} | {type:'fish-missed'}]
  CozyLogic.update = function (state, dt) {
    var events = [];
    if (!state || typeof state !== 'object') return events;
    var step = (isNum(dt) && dt > 0) ? dt : 0;
    if (step <= 0) return events;

    // 菜地生长
    if (Array.isArray(state.garden)) {
      for (var i = 0; i < state.garden.length; i++) {
        var e = state.garden[i];
        if (!e) continue;
        var c = cropById(e.crop);
        if (!c) continue;
        e.t = (isNum(e.t) ? e.t : 0) + step;
      }
    }

    // 钓鱼状态机（一次 update 只做一次相位切换，剩余时间不跨相位结算）
    var f = fishingOf(state);
    if (f) {
      if (f.phase === 'wait') {
        f.timer -= step;
        if (f.timer <= 0) {
          if (!fishById(f.fishId)) f.fishId = pickFish(getRng(state)).id;
          f.phase = 'bite';
          f.timer = BITE_WINDOW;
          events.push({ type: 'fish-bite' });
        }
      } else if (f.phase === 'bite') {
        f.timer -= step;
        if (f.timer <= 0) {
          f.phase = 'wait';
          f.timer = randRange(getRng(state), MISS_WAIT_MIN, MISS_WAIT_MAX);
          f.fishId = null; // 重新选鱼：下次咬钩时按权重再挑
          events.push({ type: 'fish-missed' });
        }
      }
    }
    return events;
  };

  // 看一块地：{stage, cropId, cropName, remaining}
  CozyLogic.gardenPeek = function (state, i) {
    var empty = { stage: 'empty', cropId: null, cropName: null, remaining: 0 };
    if (!state || !isPlotIndex(i)) return empty;
    var e = Array.isArray(state.garden) ? state.garden[i] : null;
    if (!e || typeof e !== 'object') return empty;
    var c = cropById(e.crop);
    if (!c) return empty;
    var t = isNum(e.t) ? e.t : 0;
    var rem = c.grow - t;
    if (rem <= 0) return { stage: 'ripe', cropId: c.id, cropName: c.name, remaining: 0 };
    return { stage: 'growing', cropId: c.id, cropName: c.name, remaining: rem };
  };

  // 用一块地：空地播种 / 熟了收获 / 还在长就等；越界 {ok:false}
  CozyLogic.gardenUse = function (state, i) {
    if (!state || typeof state !== 'object' || !isPlotIndex(i)) return { ok: false };
    if (!Array.isArray(state.garden)) state.garden = [null, null, null, null];
    if (!state.ever || typeof state.ever !== 'object') state.ever = { crops: {}, fish: {} };
    if (!state.ever.crops || typeof state.ever.crops !== 'object') state.ever.crops = {};

    var p = CozyLogic.gardenPeek(state, i);
    if (p.stage === 'empty') {
      var c = pickCrop(getRng(state));
      state.garden[i] = { crop: c.id, t: 0 };
      state.ever.crops[c.id] = true;
      return { ok: true, action: 'plant', cropId: c.id, cropName: c.name, grow: c.grow };
    }
    if (p.stage === 'ripe') {
      if (!state.crops || typeof state.crops !== 'object') state.crops = {};
      state.crops[p.cropId] = toCount(state.crops[p.cropId]) + 1;
      state.ever.crops[p.cropId] = true;
      state.garden[i] = null;
      return { ok: true, action: 'harvest', cropId: p.cropId, cropName: p.cropName };
    }
    return { ok: true, action: 'wait', remaining: p.remaining };
  };

  // ---------- 钓鱼 ----------
  CozyLogic.fishStart = function (state) {
    if (!state || typeof state !== 'object') return { ok: false };
    var f = fishingOf(state);
    if (!f || f.phase !== 'idle') return { ok: false };
    f.phase = 'wait';
    f.timer = randRange(getRng(state), BITE_WAIT_MIN, BITE_WAIT_MAX);
    f.fishId = null;
    return { ok: true, phase: 'wait' };
  };

  CozyLogic.fishAction = function (state) {
    if (!state || typeof state !== 'object') return { ok: false };
    var f = fishingOf(state);
    if (!f) return { ok: false };
    if (f.phase === 'bite') {
      var fish = fishById(f.fishId);
      if (!fish) {
        fish = pickFish(getRng(state));
        f.fishId = fish.id;
      }
      if (!state.fish || typeof state.fish !== 'object') state.fish = {};
      state.fish[fish.id] = toCount(state.fish[fish.id]) + 1;
      if (!state.ever || typeof state.ever !== 'object') state.ever = { crops: {}, fish: {} };
      if (!state.ever.fish || typeof state.ever.fish !== 'object') state.ever.fish = {};
      state.ever.fish[fish.id] = true;
      f.phase = 'idle';
      f.timer = 0;
      f.fishId = null;
      return { ok: true, action: 'catch', fishId: fish.id, fishName: fish.name, color: fish.color };
    }
    if (f.phase === 'wait') return { ok: true, action: 'wait' };
    return { ok: false };
  };

  CozyLogic.fishCancel = function (state) {
    if (!state || typeof state !== 'object') return false;
    var f = fishingOf(state);
    if (!f) return false;
    var was = f.phase !== 'idle';
    f.phase = 'idle';
    f.timer = 0;
    f.fishId = null;
    return was;
  };

  CozyLogic.fishState = function (state) {
    var f = state && state.fishing;
    if (!f || typeof f !== 'object') return 'idle';
    return (f.phase === 'wait' || f.phase === 'bite') ? f.phase : 'idle';
  };

  // ---------- 秘密基地 ----------
  CozyLogic.baseInfo = function (state, wood) {
    var stage = cleanStage(state && state.baseStage);
    var w = toWood(wood);
    var tot = sumsOf(state);
    var next = nextStageDef(stage);
    var missing = [];
    if (next) {
      if (w < next.wood) missing.push('木头还差 ' + (next.wood - w) + ' 根');
      if (tot.crops < next.crops) missing.push('作物还差 ' + (next.crops - tot.crops) + ' 个');
      if (tot.fish < next.fish) missing.push('鱼还差 ' + (next.fish - tot.fish) + ' 条');
    }
    return {
      stage: stage,
      maxStage: BASE_STAGES.length,
      next: next,
      canBuild: !!next && missing.length === 0,
      missing: missing
    };
  };

  // wood 只读不扣（调用方自己扣），crops/fish 由这里按 CROPS/FISH 顺序跨种类扣
  CozyLogic.baseBuild = function (state, wood) {
    if (!state || typeof state !== 'object') return { ok: false, missing: [] };
    var info = CozyLogic.baseInfo(state, wood);
    if (!info.next) return { ok: false, missing: [] };
    if (!info.canBuild) return { ok: false, missing: info.missing.slice() };
    deduct(state, 'crops', CROPS, info.next.crops);
    deduct(state, 'fish', FISH, info.next.fish);
    state.baseStage = info.stage + 1;
    return {
      ok: true,
      stage: state.baseStage,
      label: info.next.label,
      cost: { wood: info.next.wood, crops: info.next.crops, fish: info.next.fish }
    };
  };

  // ---------- 图鉴 ----------
  CozyLogic.collection = function (state) {
    var info = CozyLogic.baseInfo(state, 0);
    var crops = [];
    var fish = [];
    var i, c, f;
    for (i = 0; i < CROPS.length; i++) {
      c = CROPS[i];
      crops.push({
        id: c.id,
        name: c.name,
        color: c.color,
        count: countOf(state, 'crops', c.id),
        found: foundOf(state, 'crops', c.id)
      });
    }
    for (i = 0; i < FISH.length; i++) {
      f = FISH[i];
      fish.push({
        id: f.id,
        name: f.name,
        color: f.color,
        count: countOf(state, 'fish', f.id),
        found: foundOf(state, 'fish', f.id)
      });
    }
    return {
      crops: crops,
      fish: fish,
      base: { stage: info.stage, maxStage: info.maxStage, next: info.next }
    };
  };

  // ---------- 空投 / 奖励：直接发菜或鱼进库存 + 图鉴 ----------
  // kind 只收 'crop' | 'fish'；id 必须对得上 CROPS / FISH；n 为正整数（省略默认 1）。
  // 超过库存上限（MAX_COUNT）时钳制：返回的 n 是实际入账数量，total 是入账后总数；
  // 已经满仓时 ok:true、n:0、total:MAX_COUNT（请求本身合法，只是没空间再加）。
  CozyLogic.grant = function (state, kind, id, n) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return { ok: false };
    if (kind !== 'crop' && kind !== 'fish') return { ok: false };
    var item = kind === 'crop' ? cropById(id) : fishById(id);
    if (!item) return { ok: false };
    var amount = (n === undefined) ? 1 : n;
    if (typeof amount !== 'number' || !isFinite(amount) || amount <= 0 || Math.floor(amount) !== amount) {
      return { ok: false };
    }
    var key = kind === 'crop' ? 'crops' : 'fish';
    if (!state[key] || typeof state[key] !== 'object') state[key] = {};
    if (!state.ever || typeof state.ever !== 'object') state.ever = { crops: {}, fish: {} };
    if (!state.ever[key] || typeof state.ever[key] !== 'object') state.ever[key] = {};
    var before = toCount(state[key][id]);
    var total = Math.min(MAX_COUNT, before + amount);
    var added = total - before;
    state[key][id] = total;
    state.ever[key][id] = true;
    return { ok: true, kind: kind, id: item.id, name: item.name, n: added, total: total };
  };

  // ---------- 图纸造房扣料：cost = { crops: { id: n }, fish: { id: n } } ----------
  // 同一次扣减里全有才扣（原子）；缺料不扣，返回 missing 文案
  CozyLogic.pay = function (state, cost) {
    if (!state || typeof state !== 'object' || !cost) return { ok: false };
    var crops = (cost.crops && typeof cost.crops === 'object') ? cost.crops : {};
    var fish = (cost.fish && typeof cost.fish === 'object') ? cost.fish : {};
    var id, need, item;
    var missing = [];
    for (id in crops) {
      if (!Object.prototype.hasOwnProperty.call(crops, id)) continue;
      need = crops[id];
      if (!isNum(need) || need <= 0) continue;
      if (countOf(state, 'crops', id) < need) {
        item = cropById(id);
        missing.push((item ? item.name : id) + '还差 ' + (need - countOf(state, 'crops', id)) + ' 个');
      }
    }
    for (id in fish) {
      if (!Object.prototype.hasOwnProperty.call(fish, id)) continue;
      need = fish[id];
      if (!isNum(need) || need <= 0) continue;
      if (countOf(state, 'fish', id) < need) {
        item = fishById(id);
        missing.push((item ? item.name : id) + '还差 ' + (need - countOf(state, 'fish', id)) + ' 条');
      }
    }
    if (missing.length) return { ok: false, missing: missing };
    for (id in crops) {
      if (!Object.prototype.hasOwnProperty.call(crops, id)) continue;
      need = crops[id];
      if (!isNum(need) || need <= 0) continue;
      state.crops[id] = countOf(state, 'crops', id) - need;
    }
    for (id in fish) {
      if (!Object.prototype.hasOwnProperty.call(fish, id)) continue;
      need = fish[id];
      if (!isNum(need) || need <= 0) continue;
      state.fish[id] = countOf(state, 'fish', id) - need;
    }
    return { ok: true };
  };

  // ---------- 存档 / 调试 ----------
  CozyLogic.serialize = function (state) {
    var out = {
      crops: {},
      fish: {},
      ever: { crops: {}, fish: {} },
      baseStage: cleanStage(state && state.baseStage),
      garden: sanitizeGarden(state && state.garden)
    };
    var i, id;
    for (i = 0; i < CROPS.length; i++) {
      id = CROPS[i].id;
      out.crops[id] = countOf(state, 'crops', id);
      out.ever.crops[id] = foundOf(state, 'crops', id);
    }
    for (i = 0; i < FISH.length; i++) {
      id = FISH[i].id;
      out.fish[id] = countOf(state, 'fish', id);
      out.ever.fish[id] = foundOf(state, 'fish', id);
    }
    return out;
  };

  // 把所有已种作物直接催熟；返回催熟了几块地
  CozyLogic.debugGrow = function (state) {
    var n = 0;
    if (!state || !Array.isArray(state.garden)) return n;
    for (var i = 0; i < state.garden.length && i < GARDEN_PLOTS.length; i++) {
      var e = state.garden[i];
      if (!e || typeof e !== 'object') continue;
      var c = cropById(e.crop);
      if (!c) continue;
      e.t = c.grow;
      n++;
    }
    return n;
  };

  // wait 直接切 bite（还没选鱼就按权重选一条）；返回是否切到了 bite
  CozyLogic.debugBite = function (state) {
    if (!state || typeof state !== 'object') return false;
    var f = fishingOf(state);
    if (!f) return false;
    if (f.phase !== 'wait' && f.phase !== 'bite') return false;
    if (!fishById(f.fishId)) f.fishId = pickFish(getRng(state)).id;
    f.phase = 'bite';
    f.timer = BITE_WINDOW;
    return true;
  };

  // 栈桥边钓鱼点（纯数学，方便单测；与主控核对过在岸上）：
  //   e = pierSeat - dir*3.0；横向 lat=(-dirz,dirx) 1.6m
  CozyLogic.fishingSpot = function (pierSeat) {
    if (!pierSeat || !isNum(pierSeat.x) || !isNum(pierSeat.z)) return null;
    var dx = isNum(pierSeat.dirx) ? pierSeat.dirx : 0;
    var dz = isNum(pierSeat.dirz) ? pierSeat.dirz : 0;
    var ex = pierSeat.x - dx * 3.0;
    var ez = pierSeat.z - dz * 3.0;
    return {
      x: ex - dz * 1.6,
      z: ez + dx * 1.6,
      yaw: isNum(pierSeat.yaw) ? pierSeat.yaw : 0
    };
  };

  SF.CozyLogic = CozyLogic;

  // ============================================================
  // 二、视觉层：SF.createCozy(scene, world, level, saved)
  //     全程序化低模（圆/锥/盒/线），不引贴图、不引外链；
  //     不往 world.pickList 里塞东西（主控按距离做 E / 提示条互动）。
  // ============================================================
  SF.createCozy = function (scene, world, level, saved) {
    if (!THREE || !scene || typeof scene.add !== 'function') return null;

    var state = CozyLogic.create(saved);
    var disposed = false;

    var root = new THREE.Group();
    root.name = 'cozy';
    scene.add(root);

    // 资源账本：几何 / 材质统一登记，dispose 时一起清
    var geos = [];
    var mats = [];
    function tg(g) { geos.push(g); return g; }
    function tm(m) { mats.push(m); return m; }

    function heightAt(x, z) {
      var y;
      if (world && typeof world.heightAt === 'function') y = world.heightAt(x, z);
      else if (level && typeof SF.terrainHeight === 'function') y = SF.terrainHeight(level, x, z);
      else y = 0;
      if (!isNum(y) || y < 0) y = 0;
      return y;
    }

    var WATER_Y = (isNum(SF.WATER_SURFACE) ? SF.WATER_SURFACE : -0.05) + 0.015;

    // ---------- 材质（共享） ----------
    var M = {
      dirt: tm(new THREE.MeshLambertMaterial({ color: 0x8a7450, flatShading: true })),
      rim: tm(new THREE.MeshLambertMaterial({ color: 0x9c7246, flatShading: true })),
      soil: tm(new THREE.MeshLambertMaterial({ color: 0x6b4930, flatShading: true })),
      clod: tm(new THREE.MeshLambertMaterial({ color: 0x7d5638, flatShading: true })),
      leaf: tm(new THREE.MeshLambertMaterial({ color: 0x74cc5f, flatShading: true })),
      leafDark: tm(new THREE.MeshLambertMaterial({ color: 0x4fa64c, flatShading: true })),
      carrot: tm(new THREE.MeshLambertMaterial({ color: 0xf28a3a, flatShading: true })),
      strawberry: tm(new THREE.MeshLambertMaterial({ color: 0xe84a4a, flatShading: true })),
      pumpkin: tm(new THREE.MeshLambertMaterial({ color: 0xf5a742, flatShading: true })),
      wood: tm(new THREE.MeshLambertMaterial({ color: 0xc99a63, flatShading: true })),
      woodDark: tm(new THREE.MeshLambertMaterial({ color: 0x9c7246, flatShading: true })),
      roof: tm(new THREE.MeshLambertMaterial({ color: 0xb05f45, flatShading: true })),
      cream: tm(new THREE.MeshLambertMaterial({ color: 0xf3e3c4 })),
      clothRed: tm(new THREE.MeshLambertMaterial({ color: 0xe87058 })),
      chest: tm(new THREE.MeshLambertMaterial({ color: 0x8a5a34, flatShading: true })),
      gold: tm(new THREE.MeshLambertMaterial({ color: 0xf2c14e, flatShading: true })),
      dark: tm(new THREE.MeshLambertMaterial({ color: 0x3d2e22 })),
      lamp: tm(new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false })),
      window: tm(new THREE.MeshBasicMaterial({ color: 0xffe9b0, fog: false })),
      halo: tm(new THREE.MeshBasicMaterial({
        color: 0xffd36e, transparent: true, opacity: 0.18, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false
      })),
      flag: tm(new THREE.MeshLambertMaterial({ color: 0xe85a4a, side: THREE.DoubleSide, flatShading: true })),
      string: tm(new THREE.LineBasicMaterial({ color: 0x4a3a2a })),
      bobberRed: tm(new THREE.MeshLambertMaterial({ color: 0xe84a4a })),
      bobberWhite: tm(new THREE.MeshLambertMaterial({ color: 0xfff6e8 })),
      bobberStick: tm(new THREE.MeshLambertMaterial({ color: 0xc9a36b })),
      ring: tm(new THREE.MeshBasicMaterial({
        color: 0xfff3b0, transparent: true, opacity: 0.85, depthWrite: false,
        side: THREE.DoubleSide, fog: false
      })),
      line: tm(new THREE.LineBasicMaterial({ color: 0xfff2d8, transparent: true, opacity: 0.85, fog: false }))
    };

    // ---------- 小积木工具 ----------
    function addMesh(parent, geo, mat, x, y, z) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x || 0, y || 0, z || 0);
      parent.add(m);
      return m;
    }
    function boxAt(parent, w, h, d, mat, x, y, z, cast, receive) {
      var m = addMesh(parent, tg(new THREE.BoxGeometry(w, h, d)), mat, x, y, z);
      if (cast) m.castShadow = true;
      if (receive) m.receiveShadow = true;
      return m;
    }
    function cylAt(parent, rt, rb, h, seg, mat, x, y, z, cast) {
      var m = addMesh(parent, tg(new THREE.CylinderGeometry(rt, rb, h, seg)), mat, x, y, z);
      if (cast) m.castShadow = true;
      return m;
    }

    // ============================================================
    // 2.1 小菜园：4 块土圃 + 按阶段显隐的作物
    // ============================================================
    var plotRimGeo = tg(new THREE.CylinderGeometry(0.56, 0.62, 0.07, 14));
    var plotSoilGeo = tg(new THREE.CylinderGeometry(0.44, 0.5, 0.12, 12));
    var plotClodGeo = tg(new THREE.SphereGeometry(0.11, 6, 5));

    // 作物零件共享几何（每种零件一份，4 块地 × 3 种作物共用）
    var PG = {
      stem: tg(new THREE.CylinderGeometry(0.022, 0.03, 0.18, 5)),
      sproutLeaf: tg(new THREE.ConeGeometry(0.065, 0.22, 5)),
      stemGrow: tg(new THREE.CylinderGeometry(0.03, 0.04, 0.34, 5)),
      bigLeaf: tg(new THREE.ConeGeometry(0.09, 0.36, 5)),
      carrotBody: tg(new THREE.ConeGeometry(0.115, 0.36, 7)),
      carrotLeaf: tg(new THREE.ConeGeometry(0.07, 0.24, 5)),
      collar: tg(new THREE.SphereGeometry(0.1, 7, 5)),
      berry: tg(new THREE.SphereGeometry(0.1, 9, 7)),
      calyx: tg(new THREE.ConeGeometry(0.075, 0.065, 6)),
      baseLeaf: tg(new THREE.ConeGeometry(0.09, 0.2, 5)),
      pumpkin: tg(new THREE.SphereGeometry(0.2, 10, 8)),
      pumpkinSide: tg(new THREE.SphereGeometry(0.17, 8, 6)),
      stemShort: tg(new THREE.CylinderGeometry(0.028, 0.04, 0.12, 5))
    };

    function makeCropGroup(cropId, stageKey) {
      var g = new THREE.Group();
      if (stageKey === 'sprout') {
        addMesh(g, PG.stem, M.leafDark, 0, 0.09, 0);
        var sl1 = addMesh(g, PG.sproutLeaf, M.leaf, -0.07, 0.24, 0);
        sl1.rotation.z = 0.62;
        var sl2 = addMesh(g, PG.sproutLeaf, M.leaf, 0.07, 0.24, 0);
        sl2.rotation.z = -0.62;
        var sl3 = addMesh(g, PG.sproutLeaf, M.leafDark, 0, 0.26, 0.05);
        sl3.rotation.x = 0.55;
        return g;
      }
      if (stageKey === 'leaf') {
        addMesh(g, PG.stemGrow, M.leafDark, 0, 0.17, 0);
        for (var k = 0; k < 4; k++) {
          var a = k * Math.PI / 2 + 0.45;
          var leaf = addMesh(g, PG.bigLeaf, k % 2 ? M.leaf : M.leafDark,
            Math.sin(a) * 0.13, 0.36, Math.cos(a) * 0.13);
          leaf.rotation.z = -Math.sin(a) * 0.62;
          leaf.rotation.x = Math.cos(a) * 0.62;
        }
        return g;
      }
      // 成熟：三种作物各有辨识度
      if (cropId === 'carrot') {
        // 橙色胡萝卜锥（尖朝下埋土）+ 绿顶
        var body = addMesh(g, PG.carrotBody, M.carrot, 0, 0.2, 0);
        body.rotation.x = Math.PI;
        var collar = addMesh(g, PG.collar, M.leaf, 0, 0.39, 0);
        collar.scale.set(1.25, 0.5, 1.25);
        for (var ck = 0; ck < 3; ck++) {
          var ca = ck * Math.PI * 2 / 3 + 0.3;
          var cl = addMesh(g, PG.carrotLeaf, M.leaf, Math.sin(ca) * 0.06, 0.52, Math.cos(ca) * 0.06);
          cl.rotation.z = -Math.sin(ca) * 0.38;
          cl.rotation.x = Math.cos(ca) * 0.38;
        }
        return g;
      }
      if (cropId === 'strawberry') {
        // 绿底叶 + 红球 + 绿萼
        for (var sk = 0; sk < 5; sk++) {
          var sa = sk * Math.PI * 2 / 5 + 0.2;
          var bl = addMesh(g, PG.baseLeaf, M.leafDark, Math.sin(sa) * 0.14, 0.08, Math.cos(sa) * 0.14);
          bl.rotation.z = -Math.sin(sa) * 0.95;
          bl.rotation.x = Math.cos(sa) * 0.95;
          bl.scale.set(1.1, 0.8, 0.8);
        }
        var berries = [[-0.11, 0.22, 0.05], [0.12, 0.17, -0.07], [0.02, 0.14, 0.14]];
        for (var bi = 0; bi < berries.length; bi++) {
          var b = berries[bi];
          var bm = addMesh(g, PG.berry, M.strawberry, b[0], b[1], b[2]);
          bm.scale.set(1, 1.16, 1);
          var cap = addMesh(g, PG.calyx, M.leaf, b[0], b[1] + 0.12, b[2]);
          cap.rotation.x = Math.PI;
          cap.scale.set(1.15, 0.9, 1.15);
        }
        return g;
      }
      // 南瓜：扁橙球 + 两侧瓣 + 绿蒂
      var pm = addMesh(g, PG.pumpkin, M.pumpkin, 0, 0.17, 0);
      pm.scale.set(1.25, 0.8, 1.25);
      var psl = addMesh(g, PG.pumpkinSide, M.pumpkin, -0.14, 0.17, -0.03);
      psl.scale.set(0.92, 0.78, 1.08);
      var psr = addMesh(g, PG.pumpkinSide, M.pumpkin, 0.14, 0.17, 0.03);
      psr.scale.set(0.92, 0.78, 1.08);
      addMesh(g, PG.stemShort, M.leafDark, 0, 0.37, 0);
      var pl = addMesh(g, PG.baseLeaf, M.leaf, 0.22, 0.1, 0.08);
      pl.rotation.z = -1.05;
      pl.rotation.x = 0.3;
      pl.scale.set(1.2, 0.9, 0.9);
      return g;
    }

    function plantKeyFor(entry) {
      if (!entry || typeof entry !== 'object') return '';
      var c = cropById(entry.crop);
      if (!c) return '';
      var t = isNum(entry.t) ? entry.t : 0;
      if (t >= c.grow) return c.id + ':ripe';
      return c.id + ':' + (t < c.grow * 0.42 ? 'sprout' : 'leaf');
    }

    var plots = [];
    for (var pi = 0; pi < GARDEN_PLOTS.length; pi++) {
      var pt = GARDEN_PLOTS[pi];
      var pgy = heightAt(pt.x, pt.z);
      var plotG = new THREE.Group();
      plotG.position.set(pt.x, pgy, pt.z);
      plotG.name = 'cozy-plot-' + pi;
      root.add(plotG);

      var rim = new THREE.Mesh(plotRimGeo, M.rim);
      rim.position.y = 0.035;
      rim.receiveShadow = true;
      plotG.add(rim);
      var soil = new THREE.Mesh(plotSoilGeo, M.soil);
      soil.position.y = 0.1;
      soil.castShadow = true;
      soil.receiveShadow = true;
      plotG.add(soil);
      var clods = [[-0.2, 0.02], [0.2, -0.05], [0.02, 0.2]];
      for (var ci = 0; ci < clods.length; ci++) {
        var clod = new THREE.Mesh(plotClodGeo, M.clod);
        clod.position.set(clods[ci][0], 0.165, clods[ci][1]);
        clod.scale.set(1.35, 0.55, 1.15);
        clod.rotation.y = ci * 0.7 + 0.3;
        plotG.add(clod);
      }
      var plantHolder = new THREE.Group();
      plantHolder.position.y = 0.13;
      plantHolder.name = 'cozy-plant-' + pi;
      plotG.add(plantHolder);
      plots.push({ x: pt.x, z: pt.z, y: pgy, group: plotG, plant: plantHolder, cache: {}, curKey: '' });
    }

    function refreshPlot(i, force) {
      var p = plots[i];
      if (!p) return;
      var entry = state.garden && state.garden[i] ? state.garden[i] : null;
      var key = plantKeyFor(entry);
      if (!force && p.curKey === key) return;
      var k;
      for (k in p.cache) {
        if (Object.prototype.hasOwnProperty.call(p.cache, k)) p.cache[k].visible = false;
      }
      if (key) {
        if (!p.cache[key]) {
          var parts = key.split(':');
          var cg = makeCropGroup(parts[0], parts[1]);
          p.plant.add(cg);
          p.cache[key] = cg;
        }
        p.cache[key].visible = true;
      }
      p.curKey = key;
    }
    function refreshAllPlots() {
      for (var i = 0; i < plots.length; i++) refreshPlot(i, false);
    }

    // ============================================================
    // 2.2 秘密基地：4 档外观（空地木牌+木板 → 小木棚 → 灯串小毯 → 藏宝箱小旗）
    // ============================================================
    var baseG = new THREE.Group();
    baseG.position.set(BASE_SPOT.x, heightAt(BASE_SPOT.x, BASE_SPOT.z), BASE_SPOT.z);
    baseG.name = 'cozy-base';
    var faceTo = (level && level.spawn) || (level && level.camp) || { x: 0, z: 0 };
    baseG.rotation.y = Math.atan2(faceTo.x - BASE_SPOT.x, faceTo.z - BASE_SPOT.z);
    root.add(baseG);

    var baseParts = {};
    var lamps = []; // { bulb, halo, phase }
    var flagMesh = null;
    var shownStage = -1;

    // 空地（一直有）：一小块踩实的土
    var patch = new THREE.Mesh(tg(new THREE.CylinderGeometry(1.26, 1.32, 0.05, 18)), M.dirt);
    patch.position.y = 0.025;
    patch.receiveShadow = true;
    baseG.add(patch);

    // 木牌（一直在）
    var signG = new THREE.Group();
    signG.position.set(-1.35, 0, 0.45);
    signG.rotation.y = 0.22;
    signG.name = 'cozy-base-sign';
    cylAt(signG, 0.045, 0.055, 1.0, 6, M.woodDark, 0, 0.5, 0, true);
    boxAt(signG, 0.72, 0.44, 0.07, M.wood, 0, 1.06, 0.02, true, false);
    boxAt(signG, 0.8, 0.08, 0.09, M.woodDark, 0, 1.33, 0.02, true, false);
    boxAt(signG, 0.5, 0.07, 0.02, M.woodDark, 0, 1.12, 0.065, false, false);
    boxAt(signG, 0.32, 0.07, 0.02, M.woodDark, 0, 0.96, 0.065, false, false);
    baseG.add(signG);
    baseParts.sign = signG;

    // 木板 + 四角木桩（0 级）
    var planksG = new THREE.Group();
    planksG.name = 'cozy-base-planks';
    var plankData = [[0.62, 0.05, 0.25, 0.12], [0.6, 0.115, 0.27, -0.08], [0.64, 0.18, 0.24, 0.03]];
    for (var pli = 0; pli < plankData.length; pli++) {
      var pd = plankData[pli];
      var pM = boxAt(planksG, 1.0, 0.06, 0.2, M.wood, pd[0], pd[1], pd[2], true, false);
      pM.rotation.y = pd[3];
    }
    baseG.add(planksG);
    baseParts.planks = planksG;

    var stakesG = new THREE.Group();
    stakesG.name = 'cozy-base-stakes';
    var stakePos = [[-0.85, -0.75], [0.85, -0.75], [-0.85, 0.75], [0.85, 0.75]];
    for (var sti = 0; sti < stakePos.length; sti++) {
      cylAt(stakesG, 0.032, 0.042, 0.42, 5, M.woodDark, stakePos[sti][0], 0.21, stakePos[sti][1], true);
    }
    baseG.add(stakesG);
    baseParts.stakes = stakesG;

    // 小木棚（≥1 级）：斜顶、门洞、小窗、台阶
    var hutG = new THREE.Group();
    hutG.name = 'cozy-base-hut';
    boxAt(hutG, 1.9, 0.12, 1.7, M.woodDark, 0, 0.06, -0.15, true, true); // 台基
    for (var pki = 0; pki < 4; pki++) {
      var pxs = pki % 2 ? 0.82 : -0.82;
      var pzs = pki < 2 ? -0.78 : 0.52;
      boxAt(hutG, 0.1, 0.92, 0.1, M.wood, pxs, 0.58, pzs, true, false); // 四角柱
    }
    boxAt(hutG, 1.56, 0.82, 0.08, M.wood, 0, 0.55, -0.78, true, false); // 后墙
    boxAt(hutG, 0.08, 0.82, 1.34, M.wood, -0.82, 0.55, -0.13, true, false); // 左墙
    boxAt(hutG, 0.08, 0.82, 1.34, M.wood, 0.82, 0.55, -0.13, true, false); // 右墙
    boxAt(hutG, 0.58, 0.82, 0.08, M.wood, -0.5, 0.55, 0.52, true, false); // 前墙左
    boxAt(hutG, 0.58, 0.82, 0.08, M.wood, 0.5, 0.55, 0.52, true, false); // 前墙右
    boxAt(hutG, 0.5, 0.84, 0.05, M.dark, 0, 0.56, 0.4, false, false); // 门内暗
    boxAt(hutG, 0.3, 0.28, 0.05, M.woodDark, -0.5, 0.73, 0.575, false, false); // 窗框
    boxAt(hutG, 0.22, 0.2, 0.03, M.window, -0.5, 0.73, 0.605, false, false); // 窗（暖光）
    var roof = boxAt(hutG, 2.1, 0.1, 2.0, M.roof, 0, 1.28, -0.1, true, false);
    roof.rotation.x = 0.17;
    boxAt(hutG, 2.14, 0.08, 0.14, M.woodDark, 0, 1.455, -0.98, true, false); // 屋脊条
    boxAt(hutG, 0.52, 0.06, 0.24, M.woodDark, 0, 0.09, 0.72, false, true); // 门口台阶
    baseG.add(hutG);
    baseParts.hut = hutG;

    // 灯串两根木杆 + 垂下来的小灯（≥2 级）
    var lampsG = new THREE.Group();
    lampsG.name = 'cozy-base-lamps';
    var ballGeo = tg(new THREE.SphereGeometry(0.055, 7, 5));
    var bulbGeo = tg(new THREE.SphereGeometry(0.058, 8, 6));
    var haloGeo = tg(new THREE.SphereGeometry(0.17, 8, 6));
    var poleXs = [-1.16, 1.16];
    for (var lpi = 0; lpi < poleXs.length; lpi++) {
      cylAt(lampsG, 0.038, 0.05, 1.5, 6, M.woodDark, poleXs[lpi], 0.75, 1.0, true);
      addMesh(lampsG, ballGeo, M.woodDark, poleXs[lpi], 1.53, 1.0);
    }
    var stringTop = 1.48;
    var stringSag = 0.34;
    var curvePts = [];
    for (var si = 0; si <= 10; si++) {
      var stt = si / 10;
      curvePts.push(new THREE.Vector3(-1.16 + 2.32 * stt, stringTop - stringSag * Math.sin(Math.PI * stt), 1.0));
    }
    lampsG.add(new THREE.Line(tg(new THREE.BufferGeometry().setFromPoints(curvePts)), M.string));
    var bulbTs = [0.14, 0.32, 0.5, 0.68, 0.86];
    for (var lbi = 0; lbi < bulbTs.length; lbi++) {
      var bt = bulbTs[lbi];
      var lbx = -1.16 + 2.32 * bt;
      var lby = stringTop - stringSag * Math.sin(Math.PI * bt) - 0.045;
      var bulb = addMesh(lampsG, bulbGeo, M.lamp, lbx, lby, 1.0);
      var halo = addMesh(lampsG, haloGeo, M.halo, lbx, lby, 1.0);
      lamps.push({ bulb: bulb, halo: halo, phase: lbi * 1.3 });
    }
    baseG.add(lampsG);
    baseParts.lamps = lampsG;

    // 小毯 + 小木箱（≥2 级）
    var blanketG = new THREE.Group();
    blanketG.name = 'cozy-base-blanket';
    boxAt(blanketG, 0.86, 0.035, 0.62, M.cream, 0, 0.07, 0, false, true);
    boxAt(blanketG, 0.86, 0.014, 0.09, M.clothRed, 0, 0.092, -0.17, false, false);
    boxAt(blanketG, 0.86, 0.014, 0.09, M.clothRed, 0, 0.092, 0.17, false, false);
    blanketG.position.set(-0.62, 0, 1.08);
    blanketG.rotation.y = 0.12;
    baseG.add(blanketG);
    baseParts.blanket = blanketG;

    var crateG = new THREE.Group();
    crateG.name = 'cozy-base-crate';
    boxAt(crateG, 0.38, 0.34, 0.38, M.wood, 0, 0.17, 0, true, false);
    boxAt(crateG, 0.42, 0.06, 0.42, M.woodDark, 0, 0.37, 0, true, false);
    boxAt(crateG, 0.06, 0.35, 0.39, M.woodDark, 0, 0.17, 0, false, false);
    crateG.position.set(1.05, 0, 0.16);
    crateG.rotation.y = -0.16;
    baseG.add(crateG);
    baseParts.crate = crateG;

    // 藏宝箱（3 级）：木箱 + 微开的盖 + 金边 + 金锁
    var chestG = new THREE.Group();
    chestG.name = 'cozy-base-chest';
    boxAt(chestG, 0.52, 0.26, 0.36, M.chest, 0, 0.13, 0, true, false);
    var lid = boxAt(chestG, 0.54, 0.13, 0.38, M.chest, 0, 0.325, -0.06, true, false);
    lid.rotation.x = -0.5;
    boxAt(chestG, 0.07, 0.28, 0.385, M.gold, -0.16, 0.13, 0, false, false);
    boxAt(chestG, 0.07, 0.28, 0.385, M.gold, 0.16, 0.13, 0, false, false);
    boxAt(chestG, 0.1, 0.11, 0.06, M.gold, 0, 0.27, 0.2, false, false);
    chestG.position.set(-0.62, 0.092, 1.08);
    chestG.rotation.y = 0.14;
    baseG.add(chestG);
    baseParts.chest = chestG;

    // 小旗（3 级）：旗杆 + 金球 + 三角旗（会轻轻飘）
    var flagG = new THREE.Group();
    flagG.name = 'cozy-base-flag';
    cylAt(flagG, 0.025, 0.032, 1.95, 6, M.woodDark, 0, 0.975, 0, true);
    addMesh(flagG, ballGeo, M.gold, 0, 1.98, 0);
    var flagGeo = tg(new THREE.BufferGeometry());
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0.46, 0, 0.64, 0.24, 0], 3));
    flagGeo.computeVertexNormals();
    flagMesh = new THREE.Mesh(flagGeo, M.flag);
    flagMesh.position.set(0.03, 1.42, 0);
    // 旗面朝基地正面（+z）飘，别戳进旁边高台的树冠
    flagMesh.rotation.y = -Math.PI / 2;
    flagG.add(flagMesh);
    flagG.position.set(1.38, 0, 0.58);
    flagG.rotation.y = 0.16;
    baseG.add(flagG);
    baseParts.flag = flagG;

    // 屋檐多挂 3 盏更亮的灯（3 级）
    var extraLampsG = new THREE.Group();
    extraLampsG.name = 'cozy-base-extra-lamps';
    var extraBulbGeo = tg(new THREE.SphereGeometry(0.065, 8, 6));
    var extraHaloGeo = tg(new THREE.SphereGeometry(0.2, 8, 6));
    var eaveXs = [-0.62, 0, 0.62];
    for (var ebi = 0; ebi < eaveXs.length; ebi++) {
      var ex = eaveXs[ebi];
      var eb = addMesh(extraLampsG, extraBulbGeo, M.lamp, ex, 1.05, 0.93);
      var eh = addMesh(extraLampsG, extraHaloGeo, M.halo, ex, 1.05, 0.93);
      lamps.push({ bulb: eb, halo: eh, phase: 1.7 + ebi * 1.1 });
    }
    extraLampsG.add(new THREE.Line(tg(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.9, 1.1, 0.93),
      new THREE.Vector3(0.9, 1.1, 0.93)
    ])), M.string));
    baseG.add(extraLampsG);
    baseParts.extraLamps = extraLampsG;

    var stageHideKeys = ['planks', 'stakes', 'hut', 'lamps', 'blanket', 'crate', 'chest', 'flag', 'extraLamps'];
    function applyBaseStage(force) {
      var s = cleanStage(state.baseStage);
      if (!force && shownStage === s) return;
      shownStage = s;
      for (var i = 0; i < stageHideKeys.length; i++) {
        var k = stageHideKeys[i];
        if (baseParts[k]) baseParts[k].visible = false;
      }
      if (baseParts.sign) baseParts.sign.visible = true;
      if (s === 0) {
        if (baseParts.planks) baseParts.planks.visible = true;
        if (baseParts.stakes) baseParts.stakes.visible = true;
      } else {
        if (baseParts.hut) baseParts.hut.visible = true;
        if (s >= 2) {
          if (baseParts.lamps) baseParts.lamps.visible = true;
          if (baseParts.blanket) baseParts.blanket.visible = true;
          if (baseParts.crate) baseParts.crate.visible = true;
        }
        if (s >= 3) {
          if (baseParts.chest) baseParts.chest.visible = true;
          if (baseParts.flag) baseParts.flag.visible = true;
          if (baseParts.extraLamps) baseParts.extraLamps.visible = true;
        }
      }
    }

    // ============================================================
    // 2.3 钓鱼：浮漂（红白小球）+ 咬钩小环 + 鱼线（仅钓鱼时显示）
    // ============================================================
    var pier = (world && world.pierSeat) ? world.pierSeat : null;
    var fishSpot = pier ? CozyLogic.fishingSpot(pier) : null;
    var bobberHome = null;
    if (pier && fishSpot) {
      var pdx = isNum(pier.dirx) ? pier.dirx : 0;
      var pdz = isNum(pier.dirz) ? pier.dirz : 0;
      // 浮漂甩到栈桥尽头外侧的水里（离主岛岸线 15m 以外）
      bobberHome = {
        x: pier.x + pdx * 0.9 - pdz * 0.75,
        z: pier.z + pdz * 0.9 + pdx * 0.75,
        y: WATER_Y
      };
    }
    var handAnchor = fishSpot
      ? { x: fishSpot.x, y: heightAt(fishSpot.x, fishSpot.z) + 0.92, z: fishSpot.z }
      : null;

    var bobberG = new THREE.Group();
    bobberG.name = 'cozy-bobber';
    addMesh(bobberG, tg(new THREE.SphereGeometry(0.085, 9, 7)), M.bobberRed, 0, 0.02, 0);
    var bobBand = addMesh(bobberG, tg(new THREE.TorusGeometry(0.086, 0.024, 6, 12)), M.bobberWhite, 0, 0.01, 0);
    bobBand.rotation.x = Math.PI / 2;
    addMesh(bobberG, tg(new THREE.CylinderGeometry(0.012, 0.014, 0.12, 5)), M.bobberStick, 0, 0.15, 0);
    bobberG.visible = false;
    root.add(bobberG);

    var ringMesh = new THREE.Mesh(tg(new THREE.RingGeometry(0.17, 0.26, 20)), M.ring);
    ringMesh.name = 'cozy-bite-ring';
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.visible = false;
    root.add(ringMesh);

    var fishLineGeo = tg(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0)
    ]));
    var fishLine = new THREE.Line(fishLineGeo, M.line);
    fishLine.name = 'cozy-fishing-line';
    fishLine.frustumCulled = false;
    fishLine.visible = false;
    root.add(fishLine);

    function setFishLine(ax, ay, az, bx, by, bz) {
      var arr = fishLineGeo.attributes.position.array;
      arr[0] = ax; arr[1] = ay; arr[2] = az;
      arr[3] = bx; arr[4] = by; arr[5] = bz;
      fishLineGeo.attributes.position.needsUpdate = true;
    }

    var shownFish = '';
    var bobberY = WATER_Y;

    function refreshFishing() {
      var ph = CozyLogic.fishState(state);
      var active = ph === 'wait' || ph === 'bite';
      if (ph !== shownFish) {
        if (ph === 'idle') bobberY = WATER_Y;
        shownFish = ph;
      }
      var canShow = active && !!bobberHome;
      bobberG.visible = canShow;
      fishLine.visible = canShow && !!handAnchor;
      ringMesh.visible = canShow && ph === 'bite';
      if (canShow) {
        bobberG.position.set(bobberHome.x, bobberY, bobberHome.z);
        ringMesh.position.set(bobberHome.x, WATER_Y + 0.008, bobberHome.z);
        if (handAnchor) {
          setFishLine(handAnchor.x, handAnchor.y, handAnchor.z,
            bobberHome.x, bobberY + 0.12, bobberHome.z);
        }
      }
    }

    // ============================================================
    // 2.4 对外出口
    // ============================================================
    function update(dt, time, gameState) {
      if (disposed) return [];
      var step = isNum(dt) ? dt : 0;
      var t = isNum(time) ? time : 0;
      var events = CozyLogic.update(state, step);

      // 菜地：生长阶段涨了就换模型
      refreshAllPlots();
      // 基地（等级只经 baseBuild 变，仍每帧兜一下）
      applyBaseStage(false);

      // 钓鱼：浮漂 / 鱼线 / 咬钩小环
      refreshFishing();
      var ph = CozyLogic.fishState(state);
      if (bobberHome && (ph === 'wait' || ph === 'bite')) {
        bobberG.visible = true;
        fishLine.visible = !!handAnchor;
        var target = ph === 'bite' ? WATER_Y - 0.15 : WATER_Y + Math.sin(t * 2.6) * 0.022;
        var k = Math.min(1, step * 12);
        if (k <= 0) k = 1;
        bobberY += (target - bobberY) * k;
        bobberG.position.set(bobberHome.x, bobberY, bobberHome.z);
        if (handAnchor) {
          setFishLine(handAnchor.x, handAnchor.y, handAnchor.z,
            bobberHome.x, bobberY + 0.12, bobberHome.z);
        }
        if (ph === 'bite') {
          var rp = 0.5 + 0.5 * Math.sin(t * 9.0);
          ringMesh.visible = true;
          ringMesh.position.set(bobberHome.x, WATER_Y + 0.008, bobberHome.z);
          ringMesh.scale.setScalar(0.85 + rp * 0.85);
          M.ring.opacity = 0.35 + 0.5 * rp;
        }
      }

      // 夜里小灯更亮（gameState.tod → SF.timePalette().night；拿不到就按白天常量）
      var night = 0;
      if (gameState && isNum(gameState.tod) && typeof SF.timePalette === 'function') {
        try {
          var pal = SF.timePalette(gameState.tod);
          if (pal && isNum(pal.night)) night = clamp(pal.night, 0, 1);
        } catch (e) { night = 0; }
      }
      var boost = shownStage >= 3 ? 1.3 : 1;
      M.halo.opacity = (0.12 + 0.34 * night) * boost;
      if (shownStage >= 2) {
        for (var li = 0; li < lamps.length; li++) {
          var lamp = lamps[li];
          var pulse = 1 + 0.08 * Math.sin(t * 2.8 + lamp.phase);
          lamp.bulb.scale.setScalar(pulse);
          lamp.halo.scale.setScalar((0.72 + 0.5 * night) * boost * (0.94 + 0.06 * pulse));
        }
      }
      if (flagMesh && shownStage >= 3) {
        flagMesh.rotation.y = -Math.PI / 2 + Math.sin(t * 2.6) * 0.16;
      }
      return events;
    }

    function spots() {
      return {
        garden: GARDEN_PLOTS.map(function (p) { return { x: p.x, z: p.z }; }),
        fishing: fishSpot ? { x: fishSpot.x, z: fishSpot.z, yaw: fishSpot.yaw } : null,
        base: { x: BASE_SPOT.x, z: BASE_SPOT.z }
      };
    }

    function getState() {
      var garden = [];
      var crops = {};
      var fish = {};
      var i, id;
      for (i = 0; i < GARDEN_PLOTS.length; i++) {
        var entry = (state.garden && state.garden[i]) ? state.garden[i] : null;
        var pk = CozyLogic.gardenPeek(state, i);
        var c = entry ? cropById(entry.crop) : null;
        garden.push({
          cropId: pk.cropId,
          cropName: pk.cropName,
          t: entry && isNum(entry.t) ? entry.t : 0,
          grow: c ? c.grow : 0,
          stage: pk.stage
        });
      }
      for (i = 0; i < CROPS.length; i++) { id = CROPS[i].id; crops[id] = toCount(state.crops[id]); }
      for (i = 0; i < FISH.length; i++) { id = FISH[i].id; fish[id] = toCount(state.fish[id]); }
      return {
        garden: garden,
        fishing: { phase: CozyLogic.fishState(state) },
        base: { stage: cleanStage(state.baseStage), maxStage: BASE_STAGES.length },
        crops: crops,
        fish: fish
      };
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      try { scene.remove(root); } catch (e) { /* ignore */ }
      for (var i = 0; i < geos.length; i++) {
        var g = geos[i];
        if (g && typeof g.dispose === 'function') {
          try { g.dispose(); } catch (e1) { /* ignore */ }
        }
      }
      for (var j = 0; j < mats.length; j++) {
        var m = mats[j];
        if (m && typeof m.dispose === 'function') {
          try { m.dispose(); } catch (e2) { /* ignore */ }
        }
      }
      geos.length = 0;
      mats.length = 0;
    }

    // 初始视觉
    refreshAllPlots();
    applyBaseStage(true);
    refreshFishing();

    return {
      update: update,
      spots: spots,
      gardenPeek: function (i) { return CozyLogic.gardenPeek(state, i); },
      gardenUse: function (i) {
        var r = CozyLogic.gardenUse(state, i);
        if (r && r.ok) {
          refreshPlot(i, true);
          if (r.action === 'plant' && world && typeof world.burstDust === 'function' && isPlotIndex(i)) {
            var px = GARDEN_PLOTS[i].x;
            var pz = GARDEN_PLOTS[i].z;
            world.burstDust(px, heightAt(px, pz) + 0.16, pz, 4);
          }
        }
        return r;
      },
      fishStart: function () {
        var r = CozyLogic.fishStart(state);
        refreshFishing();
        return r;
      },
      fishAction: function () {
        var r = CozyLogic.fishAction(state);
        refreshFishing();
        return r;
      },
      fishCancel: function () {
        var r = CozyLogic.fishCancel(state);
        refreshFishing();
        return r;
      },
      fishState: function () { return CozyLogic.fishState(state); },
      baseInfo: function (wood) { return CozyLogic.baseInfo(state, wood); },
      baseBuild: function (wood) {
        var r = CozyLogic.baseBuild(state, wood);
        if (r && r.ok) applyBaseStage(true);
        return r;
      },
      collection: function () { return CozyLogic.collection(state); },
      // 空投奖励：只改库存/图鉴，菜地与基地外观不用动（collection/getState/getSave 都现读 state）
      grant: function (kind, id, n) { return CozyLogic.grant(state, kind, id, n); },
      pay: function (cost) { return CozyLogic.pay(state, cost); },
      getState: getState,
      getSave: function () { return CozyLogic.serialize(state); },
      debugGrow: function () {
        var n = CozyLogic.debugGrow(state);
        refreshAllPlots();
        return n;
      },
      debugBite: function () {
        var ok = CozyLogic.debugBite(state);
        refreshFishing();
        return ok;
      },
      dispose: dispose
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
