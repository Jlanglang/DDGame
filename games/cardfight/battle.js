/* 卡牌战斗 · 战斗页逻辑
   依赖 formation.js（站位规则 / 阵容存档）、levels.js（20 关）、combat.js（规则） */
(function () {
  'use strict';

  var W = 1280, H = 720;
  var BATTLE_SCALE = 1.7;
  var BATTLE_SLOT_SCALE = 2.2;
  var SCENE_BG = {
    trial: 'assets/scenes/trial.webp',
    moss: 'assets/scenes/moss.webp',
    lava: 'assets/scenes/lava.webp',
    cliff: 'assets/scenes/cliff.webp'
  };
  var CHAPTER_SCENE = ['trial', 'moss', 'lava', 'cliff'];
  var CUTIN = {
    dajian: 'assets/cutins/dajian.webp',
    aurora: 'assets/cutins/aurora.webp',
    yueguang: 'assets/cutins/yueguang.webp'
  };

  var stage = document.getElementById('stage');
  var sceneBg = document.getElementById('sceneBg');
  var sceneParticles = document.getElementById('sceneParticles');
  var unitsHost = document.getElementById('units');
  var logText = document.getElementById('logText');
  var roundEl = document.getElementById('round');
  var teamHp = document.getElementById('teamHp');
  var statusEl = document.getElementById('status');
  var enemyHpEl = document.getElementById('enemyHp');
  var btnStart = document.getElementById('start');
  var btnAuto = document.getElementById('auto');
  var btnAgain = document.getElementById('again');
  var btnSpeed = document.getElementById('speed');
  var btnMute = document.getElementById('btnMute');
  var slotsHost = document.getElementById('slots');
  var fxHost = document.getElementById('fx');
  var flashEl = document.getElementById('flash');
  var cutinEl = document.getElementById('cutin');
  var cutinImg = document.getElementById('cutinImg');

  /* 结算遮罩样式（只战斗页要，直接注入） */
  (function () {
    var st = document.createElement('style');
    st.textContent = [
      '#endcard{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;',
      'background:rgba(8,6,10,.72);backdrop-filter:blur(6px)}',
      '#endcard .endcard-inner{width:430px;padding:26px 30px 22px;border-radius:16px;',
      'border:1px solid rgba(214,176,112,.45);background:linear-gradient(180deg,#1b141c,#120e14);',
      'text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.6);animation:endcardIn .24s ease-out}',
      '@keyframes endcardIn{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}',
      '.end-tag{font-size:11px;letter-spacing:.3em;color:#b99a6d}',
      '#endcard h2{margin:8px 0 6px;font-size:24px;color:#f5e4c8}',
      '#endcard p{margin:0 0 18px;font-size:12px;color:#9f8d75}',
      '.end-actions{display:flex;gap:10px;justify-content:center}',
      '.end-actions .btn{min-width:96px;height:38px;line-height:36px;padding:0 16px;border-radius:999px;',
      'border:1px solid rgba(217,176,106,.45);background:rgba(30,20,18,.9);color:#f2ddb8;font-size:13px;',
      'text-decoration:none;display:inline-block;cursor:pointer;font-family:inherit}',
      '.end-actions .btn.primary{background:linear-gradient(180deg,#dfb15f,#a76a2e);border-color:#f4d494;color:#24130a;font-weight:700}'
    ].join('');
    document.head.appendChild(st);
  })();

  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- 关卡 & 阵容 ---------- */
  function levelFromUrl() {
    var m = /[?&]level=(\d+)/.exec(location.search);
    var id = m ? parseInt(m[1], 10) : 1;
    return CF.levelById(id) || CF.LEVELS[0];
  }

  var LEVEL = levelFromUrl();

  function playerUnits() {
    return CF.loadFormation().map(function (it, i) {
      var h = CF.HEROES[it.hero];
      return {
        id: 'p' + i + '-' + it.hero,
        art: it.hero, hero: it.hero,
        name: h.name, img: h.img,
        side: 'player', row: it.slot <= 2 ? 'front' : 'back', slot: it.slot,
        col: it.slot <= 2 ? it.slot - 1 : it.slot - 4,
        atk: h.atk, hp: h.hp, maxHp: h.hp, rage: 0,
        rageSkill: h.rageSkill, attackFrames: h.attackFrames, skillImg: h.skillImg,
        alive: true, acted: false
      };
    });
  }

  function buildUnits() {
    return playerUnits().concat(CF.enemyUnits(LEVEL));
  }

  var units = buildUnits();
  var POS = {};
  var slotPos = { player: {}, enemy: {} };
  var unitNodes = {};
  var lastUnitRender = {};
  var lastHud = {};

  var fighting = false;
  var selectedId = '';
  var round = 1;
  var timer = 0;
  var resumeLoop = false;
  var rageQueue = [];
  var rageSeq = 0;
  var autoRage = false;
  var speed = 1;
  var saved = null;
  var ended = false;
  var battleStats = { playerDamage: 0, playerKills: 0, gold: 0 };

  function reducedMotion() {
    return window.CF_UI && CF_UI.reducedMotion();
  }

  var playerTotal = units.filter(function (u) { return u.side === 'player'; }).length;
  var enemyTotal = units.filter(function (u) { return u.side === 'enemy'; }).length;

  /* ---------- 站位 ---------- */
  /* 1/3/4 是横排步进的锚点，只对「有人的格子」按立牌宽度放大；
     空格子由 computeSlots 退回未缩放的默认宽度，保持前排 1/2 列紧凑不叠人。 */
  function slotWidths(side) {
    var w = {};
    units.forEach(function (u) {
      if (u.side !== side) return;
      if (u.slot === 1 || u.slot === 3 || u.slot === 4) {
        w[u.slot] = CF.widthOf(u.art) * BATTLE_SLOT_SCALE;
      }
    });
    return w;
  }

  function sceneKeyForLevel(level) {
    if (level && level.scene && SCENE_BG[level.scene]) return level.scene;
    var ch = (level && level.chapter) ? level.chapter : 1;
    return CHAPTER_SCENE[Math.min(4, Math.max(1, ch)) - 1] || 'trial';
  }

  function buildSceneParticles() {
    if (!sceneParticles) return;
    sceneParticles.innerHTML = '';
    if (reducedMotion()) return;
    var n = 8 + Math.floor(Math.random() * 9);
    var i;
    for (i = 0; i < n; i += 1) {
      var dot = document.createElement('i');
      dot.style.left = (6 + Math.random() * 88) + '%';
      dot.style.top = (12 + Math.random() * 72) + '%';
      dot.style.animationDelay = (Math.random() * 5) + 's';
      dot.style.animationDuration = (4.5 + Math.random() * 4) + 's';
      sceneParticles.appendChild(dot);
    }
  }

  var sceneEnterDone = false;
  function runUnitEnter() {
    if (sceneEnterDone || reducedMotion()) return;
    sceneEnterDone = true;
    var delay = 0;
    units.forEach(function (u) {
      var node = nodeOf(u.id);
      if (!node) return;
      var cls = u.side === 'player' ? 'enter-p' : 'enter-e';
      (function (n, c) {
        setTimeout(function () {
          n.classList.add(c);
          setTimeout(function () { n.classList.remove(c); }, 350 / speed);
        }, delay / speed);
      })(node, cls);
      delay += 40;
    });
  }

  function onSceneReady() {
    if (stage.classList.contains('scene-ready')) return;
    stage.classList.add('scene-ready');
    runUnitEnter();
  }

  function applyScene() {
    var key = sceneKeyForLevel(LEVEL);
    var src = SCENE_BG[key];
    stage.dataset.scene = key;
    buildSceneParticles();
    if (!sceneBg || !src) {
      setTimeout(runUnitEnter, 0);
      return;
    }
    var pre = new Image();
    pre.onload = function () {
      sceneBg.src = src;
      if (sceneBg.complete && sceneBg.naturalWidth) onSceneReady();
    };
    pre.onerror = function () {
      setTimeout(runUnitEnter, 0);
    };
    pre.src = src;
    sceneBg.onload = function () {
      if (sceneBg.naturalWidth) onSceneReady();
    };
    sceneBg.onerror = function () {
      setTimeout(runUnitEnter, 0);
    };
    sceneBg.src = src;
  }

  function computeSlots() {
    slotPos.player = CF.computeSlots('player', slotWidths('player'));
    slotPos.enemy = CF.computeSlots('enemy', slotWidths('enemy'));
  }

  function fit() {
    var s = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.setProperty('--stage-scale', s);
    stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  function nodeOf(id) {
    var ref = unitNodes[id];
    return ref ? ref.node : null;
  }

  function buildScene() {
    unitsHost.innerHTML = '';
    unitNodes = {};
    lastUnitRender = {};
    computeSlots();
    var frag = document.createDocumentFragment();
    units.forEach(function (u) {
      var sp = slotPos[u.side][u.slot] || slotPos[u.side][1];
      var s = CF.depthScale(720 - sp.bottom);
      /* 立牌高度直接带走透视缩放：远的人真小、近的人真大；
         盒子高度 = 画面高度，名牌才会贴着头顶，而不是漂在半空 */
      var h = Math.round(CF.BODY_H * BATTLE_SCALE * s);
      POS[u.id] = { left: sp.left, bottom: sp.bottom, h: h };
      var node = document.createElement('div');
      node.id = 'u-' + u.id;
      node.className = 'unit ' + (u.side === 'player' ? 'player' : 'enemy') + (u.row === 'back' ? ' back' : '');
      node.style.left = sp.left + 'px';
      node.style.bottom = sp.bottom + 'px';
      node.style.height = h + 'px';
      node.style.setProperty('--s', s);
      node.style.setProperty('--bs', BATTLE_SCALE);
      node.style.zIndex = Math.round((720 - sp.bottom) / 10);
      node.dataset.id = u.id;

      var portrait = document.createElement('div');
      portrait.className = 'portrait';
      var img = document.createElement('img');
      img.src = u.img;
      img.alt = '';
      img.draggable = false;
      img.style.height = '100%';
      portrait.appendChild(img);

      var plate = document.createElement('div');
      plate.className = 'plate';
      var nm = document.createElement('div');
      nm.className = 'nm';
      nm.appendChild(document.createTextNode(u.name));
      var slotno = document.createElement('span');
      slotno.className = 'slotno';
      slotno.textContent = String(u.slot);
      nm.appendChild(slotno);
      var hpbar = document.createElement('div');
      hpbar.className = 'hpbar';
      var bar = document.createElement('i');
      hpbar.appendChild(bar);
      var rageWrap = document.createElement('div');
      rageWrap.className = 'rage-bar';
      var rageFill = document.createElement('i');
      rageWrap.appendChild(rageFill);
      plate.appendChild(nm);
      plate.appendChild(hpbar);
      plate.appendChild(rageWrap);
      node.appendChild(portrait);
      node.appendChild(plate);

      node.addEventListener('pointerdown', function (e) {
        if (!e.isPrimary) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        onUnitClick(u);
      });
      unitNodes[u.id] = { node: node, nm: nm, slotno: slotno, bar: bar, rageBar: rageFill, img: img };
      frag.appendChild(node);
    });
    unitsHost.appendChild(frag);
  }

  function buildSlots() {
    slotsHost.innerHTML = '';
    computeSlots();
    var frag = document.createDocumentFragment();
    ['player', 'enemy'].forEach(function (side) {
      for (var no = 1; no <= 5; no += 1) {
        var p = slotPos[side][no];
        var used = units.some(function (u) { return u.side === side && u.slot === no; });
        var d = document.createElement('div');
        d.className = 'slot-marker' + (used ? '' : ' empty');
        d.style.left = p.left + 'px';
        d.style.bottom = p.bottom + 'px';
        var s = CF.depthScale(720 - p.bottom);
        d.style.width = (72 * s) + 'px';
        d.style.height = (72 * s * CF.FLOOR_RATIO) + 'px';
        d.style.fontSize = (9 * s) + 'px';
        d.textContent = no;
        frag.appendChild(d);
      }
    });
    slotsHost.appendChild(frag);
  }

  function preloadBattleImages() {
    var seen = {};
    var sceneKey = sceneKeyForLevel(LEVEL);
    if (SCENE_BG[sceneKey]) seen[SCENE_BG[sceneKey]] = true;
    units.forEach(function (u) {
      if (u.img) seen[u.img] = true;
      (u.attackFrames || []).forEach(function (src) { seen[src] = true; });
      if (u.skillImg) seen[u.skillImg] = true;
      var art = u.hero || u.art;
      if (art && CUTIN[art]) seen[CUTIN[art]] = true;
    });
    Object.keys(seen).forEach(function (src) {
      var im = new Image();
      im.src = src;
    });
  }

  /* ---------- 基础 ---------- */
  function logLine(text, boldPrefix) {
    var row = document.createElement('div');
    if (boldPrefix) {
      var b = document.createElement('b');
      b.textContent = boldPrefix;
      row.appendChild(b);
      row.appendChild(document.createTextNode(text));
    } else {
      row.textContent = text;
    }
    return row;
  }

  function log(text, boldPrefix) {
    var row = logLine(text, boldPrefix);
    if (logText.firstChild) logText.insertBefore(row, logText.firstChild);
    else logText.appendChild(row);
    while (logText.childNodes.length > 4) logText.removeChild(logText.lastChild);
  }

  function living(side) { return CardFight.livingSide(units, side); }

  function outcome() {
    if (!living('player').length) return 'lose';
    if (!living('enemy').length) return 'win';
    return '';
  }

  function toggleClass(node, cls, on) {
    var has = node.classList.contains(cls);
    if (on && !has) node.classList.add(cls);
    else if (!on && has) node.classList.remove(cls);
  }

  function render() {
    units.forEach(function (u) {
      var ref = unitNodes[u.id];
      if (!ref) return;
      var node = ref.node;
      var last = lastUnitRender[u.id] || {};
      var hp = Math.max(0, u.hp);
      var ratio = u.maxHp ? hp / u.maxHp : 0;
      var queued = rageQueue.some(function (q) { return q.id === u.id; });
      var ready = !!(u.rageSkill && (u.rage || 0) >= CardFight.RAGE_MAX);

      if (last.sel !== (u.id === selectedId)) {
        toggleClass(node, 'sel', u.id === selectedId);
        last.sel = u.id === selectedId;
      }
      if (last.acted !== (!!u.acted && u.alive)) {
        toggleClass(node, 'acted', !!u.acted && u.alive);
        last.acted = !!u.acted && u.alive;
      }
      if (last.queue !== queued) {
        toggleClass(node, 'queue', queued);
        last.queue = queued;
      }
      if (last.ready !== ready) {
        toggleClass(node, 'ready', ready);
        last.ready = ready;
      }
      if (last.guard !== !!(u.guard > 0)) {
        toggleClass(node, 'guard', !!(u.guard > 0));
        last.guard = !!(u.guard > 0);
      }
      if (last.dead !== !u.alive) {
        toggleClass(node, 'dead', !u.alive);
        last.dead = !u.alive;
      }
      if (last.name !== u.name) {
        ref.nm.firstChild.nodeValue = u.name;
        last.name = u.name;
      }
      if (last.slot !== u.slot) {
        ref.slotno.textContent = String(u.slot);
        last.slot = u.slot;
      }
      var barW = Math.max(0, Math.min(100, ratio * 100)) + '%';
      if (last.barW !== barW) {
        ref.bar.style.width = barW;
        last.barW = barW;
      }
      var rageRatio = CardFight.RAGE_MAX ? (u.rage || 0) / CardFight.RAGE_MAX : 0;
      var rageW = Math.max(0, Math.min(100, rageRatio * 100)) + '%';
      if (u.rageSkill && last.rageW !== rageW) {
        ref.rageBar.style.width = rageW;
        last.rageW = rageW;
      } else if (!u.rageSkill && last.rageW !== '0%') {
        ref.rageBar.style.width = '0%';
        last.rageW = '0%';
      }
      lastUnitRender[u.id] = last;
    });

    var players = living('player').length;
    var enemies = living('enemy').length;
    var teamTxt = players + ' / ' + playerTotal + ' 人';
    if (lastHud.teamHp !== teamTxt) {
      teamHp.textContent = teamTxt;
      lastHud.teamHp = teamTxt;
    }
    var enemyTxt = enemies + ' / ' + enemyTotal + ' 人';
    if (lastHud.enemyHp !== enemyTxt) {
      enemyHpEl.textContent = enemyTxt;
      lastHud.enemyHp = enemyTxt;
    }
    var roundTxt = '回合 ' + round;
    if (lastHud.round !== roundTxt) {
      roundEl.textContent = roundTxt;
      lastHud.round = roundTxt;
    }
    var statusTxt = autoRage ? '自动怒气：开' : '自动怒气：关';
    if (lastHud.status !== statusTxt) {
      statusEl.textContent = statusTxt;
      lastHud.status = statusTxt;
    }
    var startDisabled = fighting || ended;
    if (lastHud.startDisabled !== startDisabled) {
      btnStart.disabled = startDisabled;
      lastHud.startDisabled = startDisabled;
    }
    var autoTxt = autoRage ? '关自动' : '开自动';
    if (lastHud.autoTxt !== autoTxt) {
      btnAuto.textContent = autoTxt;
      lastHud.autoTxt = autoTxt;
    }
    if (lastHud.againDisabled !== false) {
      btnAgain.disabled = false;
      lastHud.againDisabled = false;
    }
  }

  /* ---------- 交互 ---------- */
  function toast(text) {
    var d = document.createElement('div');
    d.className = 'toast';
    d.textContent = text;
    fxHost.appendChild(d);
    setTimeout(function () { d.remove(); }, 1500 / speed);
  }

  function onUnitClick(u) {
    if (!u || ended) return;
    if (!fighting) { selectedId = u.id; toast('点开战开始；点英雄排怒气'); render(); return; }
    if (u.side !== 'player') { selectedId = u.id; render(); return; }
    if (!u.rageSkill) { selectedId = u.id; toast('这个单位没有怒气技能'); render(); return; }
    if (CardFight.rageReady(u)) {
      if (rageQueue.some(function (q) { return q.id === u.id; })) {
        toast(u.name + ' 的怒气已经排队');
      } else if (offerRage(u)) {
        toast(u.name + ' 怒气释放 · 排队');
      }
    } else {
      selectedId = u.id;
      toast(u.name + ' 怒气 ' + (u.rage || 0) + ' / ' + CardFight.RAGE_MAX);
    }
    render();
  }

  /* ---------- 特效 ---------- */
  function unitCenter(id) {
    var p = POS[id];
    if (!p) return { x: 640, y: 420 };
    return { x: p.left, y: H - p.bottom - p.h * 0.55 };
  }

  function showDamage(id, amount, crit) {
    var p = POS[id];
    if (!p) return;
    var d = document.createElement('div');
    d.className = 'dmg' + (crit ? ' crit' : '');
    d.textContent = '-' + amount;
    d.style.left = (p.left + (Math.random() * 40 - 20)) + 'px';
    d.style.top = (H - p.bottom - p.h * 0.72) + 'px';
    fxHost.appendChild(d);
    setTimeout(function () { d.remove(); }, 820 / speed);
  }

  function impactFx(id, big, heal, killed) {
    var c = unitCenter(id);
    var d = document.createElement('div');
    d.className = 'impact' + (heal ? ' heal' : '') + (killed ? ' kill' : '');
    d.style.left = c.x + 'px';
    d.style.top = c.y + 'px';
    d.style.width = d.style.height = (killed ? 160 : big ? 140 : 90) + 'px';
    fxHost.appendChild(d);
    setTimeout(function () { d.remove(); }, 460 / speed);
  }

  function screenFlash(gold) {
    if (reducedMotion() || !flashEl) return;
    flashEl.hidden = false;
    flashEl.classList.remove('on', 'gold');
    void flashEl.offsetWidth;
    if (gold) flashEl.classList.add('gold');
    flashEl.classList.add('on');
    setTimeout(function () {
      flashEl.classList.remove('on', 'gold');
      flashEl.hidden = true;
    }, 120 / speed);
  }

  function slashFx(attackerId, targetId) {
    if (reducedMotion()) return;
    var node = nodeOf(attackerId);
    var a = POS[attackerId];
    var b = POS[targetId];
    if (!node || !a) return;
    var dir = b && b.left < a.left ? -1 : 1;
    var el = document.createElement('div');
    el.className = 'slash';
    el.style.setProperty('--slash-rot', (dir < 0 ? 145 : -35) + 'deg');
    node.appendChild(el);
    setTimeout(function () { el.remove(); }, 300 / speed);
  }

  function sparkFx(id) {
    if (reducedMotion()) return;
    var node = nodeOf(id);
    if (!node) return;
    var count = 3 + Math.floor(Math.random() * 3);
    var i;
    for (i = 0; i < count; i += 1) {
      var sp = document.createElement('div');
      sp.className = 'spark';
      var ang = Math.random() * Math.PI * 2;
      var dist = 10 + Math.random() * 18;
      sp.style.left = (40 + Math.random() * 20) + '%';
      sp.style.bottom = (35 + Math.random() * 25) + '%';
      sp.style.setProperty('--sx', (Math.cos(ang) * dist) + 'px');
      sp.style.setProperty('--sy', (Math.sin(ang) * dist) + 'px');
      node.appendChild(sp);
      setTimeout(function (s) { return function () { s.remove(); }; }(sp), 260 / speed);
    }
  }

  var cutinSeq = 0;

  function playCutin(unit, label) {
    if (reducedMotion() || !cutinEl) return;
    var art = unit.hero || unit.art;
    var src = art && CUTIN[art];
    if (!src) return;
    var seq = ++cutinSeq;
    var nameEl = cutinEl.querySelector('.cutin-name');
    var skillEl = cutinEl.querySelector('.cutin-skill');
    cutinImg.onload = function () {
      if (seq !== cutinSeq) return;
      cutinEl.hidden = false;
      cutinEl.classList.remove('fade-out');
      if (nameEl) nameEl.textContent = unit.name;
      if (skillEl) skillEl.textContent = label;
      clearTimeout(playCutin.timer);
      playCutin.timer = setTimeout(function () {
        if (seq !== cutinSeq) return;
        cutinEl.classList.add('fade-out');
        playCutin.hideTimer = setTimeout(function () {
          if (seq !== cutinSeq) return;
          cutinEl.hidden = true;
          cutinEl.classList.remove('fade-out');
          cutinImg.removeAttribute('src');
        }, 200 / speed);
      }, 650 / speed);
    };
    cutinImg.onerror = function () {
      if (seq === cutinSeq) cutinEl.hidden = true;
    };
    cutinImg.src = src;
    if (cutinImg.complete && cutinImg.naturalWidth) cutinImg.onload();
  }

  function showHeal(id, amount) {
    var p = POS[id];
    if (!p) return;
    var d = document.createElement('div');
    d.className = 'dmg heal';
    d.textContent = '+' + amount;
    d.style.left = (p.left + (Math.random() * 30 - 15)) + 'px';
    d.style.top = (H - p.bottom - p.h * 0.72) + 'px';
    fxHost.appendChild(d);
    setTimeout(function () { d.remove(); }, 820 / speed);
  }

  function beamFx(fromId, toId) {
    var a = unitCenter(fromId);
    var b = unitCenter(toId);
    var dx = b.x - a.x, dy = b.y - a.y;
    var len = Math.sqrt(dx * dx + dy * dy);
    var deg = Math.atan2(dy, dx) * 180 / Math.PI;
    var d = document.createElement('div');
    d.className = 'beam';
    d.style.left = a.x + 'px';
    d.style.top = (a.y - 7) + 'px';
    d.style.width = len + 'px';
    d.style.setProperty('--a', deg + 'deg');
    fxHost.appendChild(d);
    setTimeout(function () { d.remove(); }, 440 / speed);
  }

  function skillBanner(name, label) {
    var d = document.createElement('div');
    d.className = 'skill-banner';
    d.textContent = name + ' · ' + label;
    fxHost.appendChild(d);
    setTimeout(function () { d.remove(); }, 950 / speed);
  }

  function lunge(attackerId, targetId) {
    var node = nodeOf(attackerId);
    var a = POS[attackerId], b = POS[targetId];
    if (!node || !a) return;
    var dir = b && b.left < a.left ? -1 : 1;
    node.style.setProperty('--dx', (dir * 24) + 'px');
    node.style.setProperty('--dy', '-10px');
    node.classList.add('attacking');
    setTimeout(function () { node.classList.remove('attacking'); }, 330 / speed);
  }

  function setUnitImg(id, src) {
    var ref = unitNodes[id];
    if (!ref || !src) return;
    ref.img.src = src;
  }

  function playAttack(unit) {
    if (window.CF_SFX) CF_SFX.play('swing');
    var frames = unit.attackFrames || [];
    if (!frames.length) return;
    setUnitImg(unit.id, frames[0]);
    setTimeout(function () { setUnitImg(unit.id, unit.img); }, 260 / speed);
  }

  function playSkill(unit) {
    if (!unit.skillImg) return;
    setUnitImg(unit.id, unit.skillImg);
    setTimeout(function () { setUnitImg(unit.id, unit.img); }, 680 / speed);
  }

  /* ---------- 怒气 ---------- */
  function offerRage(unit) {
    var result = CardFight.enqueueRage(rageQueue, unit, rageSeq);
    if (!result.ok) return false;
    rageQueue = result.queue;
    rageSeq = result.seq;
    log(' 怒气排队', unit.name);
    return true;
  }

  function pullReady() {
    var before = {};
    rageQueue.forEach(function (item) { before[item.id] = true; });
    var result = CardFight.enqueueReady(rageQueue, units, rageSeq, { playerAuto: autoRage });
    rageQueue = result.queue;
    rageSeq = result.seq;
    result.queue.forEach(function (item) {
      if (before[item.id]) return;
      var u = units.find(function (x) { return x.id === item.id; });
      log((u ? u.name : item.id) + ' 怒气排队');
    });
  }

  function gainRage(unit, n) {
    if (!unit || !unit.rageSkill || !CardFight.alive(unit)) return;
    var before = unit.rage || 0;
    unit.rage = Math.min(CardFight.RAGE_MAX, before + n);
    if (before < CardFight.RAGE_MAX && unit.rage >= CardFight.RAGE_MAX) {
      if (window.CF_SFX) CF_SFX.play('rageReady');
      if (unit.side === 'enemy' || autoRage) offerRage(unit);
      else toast(unit.name + ' 怒气已满 · 点英雄释放');
    }
  }

  function skillLabel(type) {
    if (type === 'back') return '落日狙击';
    if (type === 'guard') return '磐石架势';
    if (type === 'heal-row') return '月华治愈';
    if (type === 'row-sweep') return '横扫一排';
    if (type === 'front-sweep') return '横扫前排';
    if (type === 'execute') return '斩杀追击';
    return '怒气';
  }

  function describe(attacker, action, result) {
    if (action.type === 'guard') {
      return attacker.name + ' 怒气 磐石架势，防御 +' + (result.guard || CardFight.GUARD_DEF);
    }
    if (action.type === 'heal-row') {
      if (!result.heals || !result.heals.length) return attacker.name + ' 怒气 月华治愈，这一排已经满血';
      return result.heals.map(function (h) {
        return attacker.name + ' 月华治愈 ' + h.name + '，+' + h.heal;
      }).join('；');
    }
    if (action.type === 'back' || action.type === 'row-sweep' || action.type === 'front-sweep' || action.type === 'execute') {
      var label = skillLabel(action.type);
      if (!result.ok) return attacker.name + ' ' + label + '，' + result.reason;
      if (result.reason === '落空') return attacker.name + ' ' + label + '，落空';
      return result.hits.map(function (h, i) {
        var prefix = i === 1 ? '追击 ' : '';
        return attacker.name + ' ' + label + ' ' + prefix + h.name + '，' + h.damage + ' 伤害';
      }).join('；');
    }
    var verb = action.asRage ? '怒气' : (action.type === 'pick' ? '选取攻击' : '自动攻击');
    if (!result.ok) return attacker.name + ' ' + verb + '，' + result.reason;
    return result.hits.map(function (h) {
      return attacker.name + ' ' + verb + ' ' + h.name + '，' + h.damage + ' 伤害';
    }).join('；');
  }

  function stageShake() {
    if (reducedMotion()) return;
    stage.classList.remove('shake');
    void stage.offsetWidth;
    stage.classList.add('shake');
    clearTimeout(stageShake.timer);
    stageShake.timer = setTimeout(function () { stage.classList.remove('shake'); }, 210 / speed);
  }

  function showBattleIntro() {
    if (reducedMotion()) return;
    var d = document.createElement('div');
    d.className = 'battle-intro';
    d.innerHTML =
      '<div class="t1">第 ' + LEVEL.id + ' 关 · ' + LEVEL.name + '</div>' +
      '<div class="vs">VS</div>';
    stage.appendChild(d);
    setTimeout(function () { d.remove(); }, 1000 / speed);
  }

  function hitAnim(id, killed) {
    var node = nodeOf(id);
    if (!node) return;
    if (killed && !reducedMotion()) node.classList.add('kill-hit');
    node.classList.add('hit');
    setTimeout(function () {
      node.classList.remove('hit');
      node.classList.remove('kill-hit');
    }, (killed ? 260 : 160) / speed);
  }

  function applyStrike(attackerId, action) {
    var attacker = units.find(function (u) { return u.id === attackerId; });
    if (!attacker) return;
    var result = CardFight.strike(units, attackerId, action);
    log(describe(attacker, action, result));
    if (result.ok) {
      if (action.asRage) playSkill(attacker);
      else playAttack(attacker);
      if (result.hits.length) {
        lunge(attackerId, result.hits[0].id);
        if (!action.asRage) slashFx(attackerId, result.hits[0].id);
      }
      if (action.asRage) {
        var skLabel = skillLabel(action.type);
        if (window.CF_SFX) CF_SFX.play('skill');
        playCutin(attacker, skLabel);
        skillBanner(attacker.name, skLabel);
        screenFlash(true);
        if (action.type === 'back' && result.hits.length) beamFx(attackerId, result.hits[0].id);
      }
      if (action.asRage) attacker.rage = 0;
      else {
        attacker.acted = true;
        gainRage(attacker, CardFight.RAGE_ON_ATTACK);
        if (attacker.guard) {
          attacker.guard = 0;
          log(attacker.name + ' 普攻完成，护盾消失');
        }
      }
      var kills = 0;
      var needShake = !!action.asRage;
      result.hits.forEach(function (h) {
        if (h.damage >= attacker.atk * 2) needShake = true;
        if (attacker.side === 'player') {
          battleStats.playerDamage += h.damage;
          if (h.killed) battleStats.playerKills += 1;
        }
        var isCrit = h.damage >= attacker.atk * 2;
        if (window.CF_SFX) CF_SFX.play(action.asRage || isCrit ? 'crit' : 'hit');
        if (action.asRage || isCrit) screenFlash(!!action.asRage);
        hitAnim(h.id, h.killed);
        sparkFx(h.id);
        showDamage(h.id, h.damage, !!action.asRage || isCrit);
        impactFx(h.id, !!action.asRage || h.killed, false, h.killed);
        var victim = units.find(function (u) { return u.id === h.id; });
        gainRage(victim, CardFight.rageOnHurt(victim.maxHp, h.hpBefore, h.hp));
        if (h.killed) kills += 1;
      });
      if (needShake) stageShake();
      if (result.heals) {
        result.heals.forEach(function (h) {
          if (window.CF_SFX) CF_SFX.play('heal');
          showHeal(h.id, h.heal);
          impactFx(h.id, false, true, false);
        });
      }
      if (kills) gainRage(attacker, kills * CardFight.RAGE_ON_KILL);
    }
    var end = outcome();
    if (end) {
      finish(end);
    }
    render();
  }

  /* ---------- 回合循环 ---------- */
  function stopLoop() { clearInterval(timer); timer = 0; }

  function startLoop() {
    stopLoop();
    if (document.hidden) {
      resumeLoop = fighting && !ended;
      return;
    }
    timer = setInterval(step, 700 / speed);
    resumeLoop = false;
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (timer) {
        resumeLoop = fighting && !ended;
        stopLoop();
      }
    } else if (resumeLoop && fighting && !ended) {
      startLoop();
    }
  });

  function resolveRage() {
    var taken = CardFight.takeRage(rageQueue, units);
    rageQueue = taken.queue;
    if (!taken.unit) return false;
    applyStrike(taken.unit.id, { type: taken.unit.rageSkill || 'back', asRage: true });
    return true;
  }

  function step() {
    if (!fighting || ended || outcome()) return;
    pullReady();
    if (rageQueue.length) { resolveRage(); return; }
    var actor = CardFight.nextActor(units);
    if (!actor) {
      units.forEach(function (u) { u.acted = false; });
      round += 1;
      if (window.CF_SFX) CF_SFX.play('round');
      log('第 ' + round + ' 回合');
      render();
      return;
    }
    applyStrike(actor.id, { type: 'auto' });
  }

  function startBattle() {
    if (fighting || ended) return;
    saved = units.map(function (u) { var c = {}; for (var k in u) c[k] = u[k]; return c; });
    fighting = true;
    round = 1;
    rageQueue = [];
    rageSeq = 0;
    battleStats = { playerDamage: 0, playerKills: 0, gold: 0 };
    units.forEach(function (u) { u.acted = false; });
    showBattleIntro();
    if (window.CF_SFX) CF_SFX.play('round');
    log('第 ' + LEVEL.id + ' 关 · ' + LEVEL.name + '，开战');
    render();
    startLoop();
  }

  function again() {
    stopLoop();
    resumeLoop = false;
    cutinSeq += 1;
    clearTimeout(playCutin.timer);
    clearTimeout(playCutin.hideTimer);
    if (cutinEl) {
      cutinEl.hidden = true;
      cutinEl.classList.remove('fade-out');
      if (cutinImg) cutinImg.removeAttribute('src');
    }
    fighting = false;
    ended = false;
    round = 1;
    rageQueue = [];
    rageSeq = 0;
    if (saved) units = saved.map(function (u) { var c = {}; for (var k in u) c[k] = u[k]; return c; });
    else units = buildUnits();
    units.forEach(function (u) { u.hp = u.maxHp; u.alive = true; u.acted = false; u.rage = 0; u.guard = 0; });
    playerTotal = units.filter(function (u) { return u.side === 'player'; }).length;
    enemyTotal = units.filter(function (u) { return u.side === 'enemy'; }).length;
    lastHud = {};
    sceneEnterDone = false;
    var card = document.getElementById('endcard');
    if (card) card.remove();
    log('重新摆好，可以再打。');
    buildScene();
    if (stage.classList.contains('scene-ready')) runUnitEnter();
    else setTimeout(runUnitEnter, 0);
    render();
  }

  /* ---------- 结算 ---------- */
  function finish(result) {
    if (ended) return;
    ended = true;
    stopLoop();
    resumeLoop = false;
    fighting = false;
    var reward = 0;
    if (result === 'win') {
      CF.markCleared(LEVEL.id);
      if (window.ECO) {
        reward = ECO.stageReward(LEVEL.id);
        ECO.addGold(reward);
      }
    }
    battleStats.gold = reward;
    if (window.CF_SFX) CF_SFX.play(result === 'win' ? 'victory' : 'defeat');
    showEndCard(result, reward);
    render();
  }

  function showEndCard(result, reward) {
    var win = result === 'win';
    var card = document.createElement('div');
    card.id = 'endcard';
    var statsHtml =
      '<div class="end-stats">' +
      '<div><b>回合</b> ' + round + '</div>' +
      '<div><b>我方输出</b> ' + battleStats.playerDamage + '</div>' +
      '<div><b>我方击杀</b> ' + battleStats.playerKills + '</div>' +
      '<div><b>获得金币</b> ' + (win ? ('+' + battleStats.gold) : '0') + '</div>' +
      (!win ? '<div>撑到第 ' + round + ' 回合</div>' : '') +
      '</div>';
    card.innerHTML =
      '<div class="endcard-inner">' +
        '<div class="end-tag">' + (win ? '关卡通过' : '战斗失败') + '</div>' +
        '<h2>' + LEVEL.name + '</h2>' +
        statsHtml +
        '<p>' + (win
          ? '已记录进度' + (reward ? ' · 金币 +' + reward : '') + '，可以继续下一关。'
          : '调整一下布阵，再来一次。') + '</p>' +
        '<div class="end-actions">' +
          '<a class="btn" href="index.html">返回关卡</a>' +
          '<button class="btn" id="endAgain" type="button">再打一次</button>' +
          (win && LEVEL.id < CF.LEVELS.length ? '<a class="btn primary" href="battle.html?level=' + (LEVEL.id + 1) + '">下一关</a>' : '') +
        '</div>' +
      '</div>';
    stage.appendChild(card);
    card.querySelector('#endAgain').addEventListener('click', function () {
      card.remove();
      again();
      startBattle();
    });
  }

  /* ---------- 启动 ---------- */
  var stageNameEl = document.querySelector('.stage-name');
  if (stageNameEl) stageNameEl.textContent = '第 ' + LEVEL.id + ' 关 · ' + LEVEL.name;
  document.title = '卡牌战斗 · ' + LEVEL.name;

  btnStart.addEventListener('click', startBattle);
  btnAgain.addEventListener('click', again);
  btnAuto.addEventListener('click', function () {
    autoRage = !autoRage;
    if (autoRage && fighting && !outcome()) pullReady();
    render();
  });
  btnSpeed.addEventListener('click', function () {
    setSpeed(speed === 1 ? 2 : speed === 2 ? 3 : 1);
  });

  function setSpeed(n) {
    if (n < 1 || n > 3) return;
    speed = n;
    btnSpeed.textContent = '×' + speed;
    btnSpeed.classList.toggle('on', speed > 1);
    stage.style.setProperty('--spd', speed);
    if (fighting) startLoop();
  }

  document.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    var k = e.key;
    var activating = (k === ' ' || k === 'Enter');
    if (activating && e.target && e.target.closest && e.target.closest('button, a, [role="button"]')) return;
    if (activating) {
      if (!fighting && !ended) { e.preventDefault(); startBattle(); }
      return;
    }
    if (k === '1') setSpeed(1);
    else if (k === '2') setSpeed(2);
    else if (k === '3') setSpeed(3);
    else if (k === 'a' || k === 'A') { btnAuto.click(); }
    else if (k === 'r' || k === 'R') {
      e.preventDefault();
      again();
      if (!document.hidden) startBattle();
    }
    else if (k === 'Escape') { location.href = 'index.html'; }
  });

  if (btnMute && !window.CF_SFX) btnMute.hidden = true;

  preloadBattleImages();
  buildScene();
  buildSlots();
  applyScene();
  render();
  log('点开战开始；点英雄排怒气');
  log('第 ' + LEVEL.id + ' 关 · ' + LEVEL.name + '：点开战开始');

  if (/[?&]debug=1/.test(location.search)) {
    window.__cf = {
      units: function () { return units; },
      start: startBattle,
      step: step,
      finish: finish,
      level: LEVEL
    };
  }
})();
