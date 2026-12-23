// 黏脚小岛 · 主逻辑：状态机、输入、镜头、任务链、UI、存档
(function () {
  'use strict';
  var THREE = window.THREE;
  var SF = window.SF;
  if (!THREE || !SF) return;

  var $ = function (id) { return document.getElementById(id); };
  var clamp = THREE.MathUtils.clamp;
  var damp = THREE.MathUtils.damp;
  var dampAngle = function (cur, target, lambda, dt) {
    var diff = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
    return cur + diff * (1 - Math.exp(-lambda * dt));
  };
  function detectTouchUI() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    } catch (e) { /* ignore */ }
    return (navigator.maxTouchPoints || 0) > 0;
  }

  // ---------- 横竖屏：自动（触屏 + 物理横屏）+ 手动按钮强制切换 ----------
  // 旧做法只靠 CSS 媒体查询 (hover:none)/(pointer:coarse)，部分手机内置浏览器不匹配；
  // 现在由 JS 算出逻辑视口并加 class，强制切换时整页旋转 90°（竖着拿 → 横屏布局 / 横着拿 → 竖屏布局）。
  var ORIENT_KEY = 'stickyfeet.v2.orient';
  function readOrientPref() {
    try {
      var m = window.localStorage.getItem(ORIENT_KEY);
      return m === 'landscape' || m === 'portrait' ? m : 'auto';
    } catch (e) { return 'auto'; }
  }
  var orientPref = readOrientPref();
  function isHandheld() {
    return detectTouchUI() && Math.min(window.innerWidth, window.innerHeight) <= 560;
  }
  function computeView() {
    var pw = window.innerWidth, ph = window.innerHeight;
    var touch = detectTouchUI();
    var handheld = touch && Math.min(pw, ph) <= 560;
    var rot = '', landscape = false;
    if (handheld && orientPref === 'landscape') {
      landscape = true;
      if (pw <= ph) rot = 'cw';
    } else if (handheld && orientPref === 'portrait') {
      landscape = false;
      if (pw > ph) rot = 'ccw';
    } else {
      // 自动：触屏 + 物理横屏 + 高度 ≤ 560 → 横屏 HUD（与旧媒体查询一致，触摸判定用 detectTouchUI 兜底）
      landscape = touch && pw > ph && ph <= 560;
    }
    var w = rot ? ph : pw;
    var h = rot ? pw : ph;
    return { w: w, h: h, rot: rot, landscape: landscape, narrow: w <= 760, pw: pw, ph: ph };
  }
  var view = computeView();
  function toLogical(clientX, clientY) {
    if (view.rot === 'cw') return { x: clientY, y: view.pw - clientX };
    if (view.rot === 'ccw') return { x: view.ph - clientY, y: clientX };
    return { x: clientX, y: clientY };
  }
  function syncOrientBtn() {
    var b = $('orientBtn');
    if (!b) return;
    b.classList.toggle('on-touch', isHandheld());
    var lab = $('orientLabel');
    if (lab) lab.textContent = view.landscape ? '竖屏' : '横屏';
    var t = view.landscape ? '切到竖屏' : '切到横屏';
    b.title = t;
    b.setAttribute('aria-label', t);
  }
  function applyOrient() {
    view = computeView();
    var de = document.documentElement;
    de.style.setProperty('--sf-vw', view.pw + 'px');
    de.style.setProperty('--sf-vh', view.ph + 'px');
    de.classList.toggle('sf-rot-cw', view.rot === 'cw');
    de.classList.toggle('sf-rot-ccw', view.rot === 'ccw');
    de.classList.toggle('sf-landscape', view.landscape);
    de.classList.toggle('sf-landscape-sm', view.landscape && view.w <= 640);
    de.classList.toggle('sf-narrow', view.narrow);
    syncOrientBtn();
  }

  // 无头测试省 CPU：?lowcpu=1 时关抗锯齿/阴影、像素比降到 1，并且每 4 帧才画一次（逻辑照常每帧跑）
  var lowCpu = false;
  try { lowCpu = /[?&]lowcpu=1(?:&|$)/.test(window.location.search); } catch (e) { /* ignore */ }

  // ---------- 渲染基础 ----------
  var renderer = new THREE.WebGLRenderer({ antialias: !lowCpu });
  renderer.setPixelRatio(lowCpu ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(view.w, view.h);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // 画面基调：ACES 电影级色调映射（高光收得软一点、暗部更沉、色彩更实）+ 曝光补偿
  // （2026-12-23 对比后定：1.3 比 1.15 更有层次又不至于过曝；低功耗测试模式也走同一条）
  var TONE_EXPOSURE = 1.3;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = TONE_EXPOSURE;
  renderer.shadowMap.enabled = !lowCpu;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  var renderTick = 0;
  function drawFrame() {
    renderTick++;
    if (lowCpu && (renderTick % 4) !== 0) return;
    if (state.place === 'sea' && state.boatRun) renderer.render(state.boatRun.scene, state.boatRun.camera);
    else if (state.place === 'interior' && state.interior) renderer.render(state.interior.scene, state.interior.camera);
    else renderer.render(scene, camera);
  }
  var canvas = renderer.domElement;
  canvas.id = 'game-canvas';
  canvas.tabIndex = 0;
  document.body.prepend(canvas);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(40, view.w / view.h, 0.2, 300);

  var hemi = new THREE.HemisphereLight(0xffeedb, 0x8cbd7c, 1.22);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xffc98a, 2.55);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 52;
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 16;
  sun.shadow.camera.bottom = -16;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  sun.shadow.camera.updateProjectionMatrix();
  var sunTarget = new THREE.Object3D();
  scene.add(sunTarget);
  sun.target = sunTarget;
  scene.add(sun);

  // 点地指示圈
  var tapRing = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.24, 20),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  tapRing.rotation.x = -Math.PI / 2;
  tapRing.visible = false;
  scene.add(tapRing);
  var tapRingLife = 0;

  // 蓄力跳落点预览
  var landPreview = new THREE.Group();
  var landRingMat = new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide });
  var landDotMat = new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.38, depthWrite: false });
  var landRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.32, 28), landRingMat);
  landRing.rotation.x = -Math.PI / 2;
  var landDot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 18), landDotMat);
  landDot.rotation.x = -Math.PI / 2;
  landPreview.add(landRing, landDot);
  landPreview.visible = false;
  scene.add(landPreview);

  // ---------- 存档 ----------
  function loadSave() {
    var base = SF.defaultSave();
    try {
      var raw = window.localStorage.getItem(SF.SAVE_KEY);
      if (!raw) return base;
      var s = JSON.parse(raw);
      base.muted = !!s.muted;
      base.seenHelp = !!s.seenHelp;
      if (s.cozy && typeof s.cozy === 'object') base.cozy = s.cozy;
      if (s.house && typeof s.house === 'object') {
        base.house = SF.HouseLogic ? SF.HouseLogic.normalize(s.house) : { built: null };
      }
    } catch (e) { /* 无 localStorage 时内存存档 */ }
    return base;
  }
  function writeSave() {
    try {
      window.localStorage.setItem(SF.SAVE_KEY, JSON.stringify(state.save));
    } catch (e) { /* ignore */ }
  }

  // ---------- P2 自由岛：小菜园 / 钓鱼 / 秘密基地 / 图鉴 ----------
  function syncCozySave() {
    if (state.cozy && state.cozy.getSave) state.save.cozy = state.cozy.getSave();
    writeSave();
  }
  function disposeCozy() {
    if (state.interior) {
      try { if (state.interior.dispose) state.interior.dispose(); } catch (e) { /* ignore */ }
      state.interior = null;
    }
    if (state.house) {
      try { if (state.house.dispose) state.house.dispose(); } catch (e) { /* ignore */ }
      state.house = null;
    }
    if (state.place === 'interior') {
      state.place = 'island';
      document.body.classList.remove('in-interior');
      if (state.char) state.char.setVisible(true);
    }
    if (state.boatRun) {
      try { if (state.boatRun.dispose) state.boatRun.dispose(); } catch (e) { /* ignore */ }
      state.boatRun = null;
    }
    if (state.place === 'sea') {
      state.place = 'island';
      document.body.classList.remove('in-sea');
      seaTouch.left = false;
      seaTouch.right = false;
      seaDrag = null;
      if (state.char) state.char.setVisible(true);
    }
    if (state.airdrop) {
      try { if (state.airdrop.dispose) state.airdrop.dispose(); } catch (e) { /* ignore */ }
      state.airdrop = null;
    }
    if (state.cozy) {
      try { if (state.cozy.dispose) state.cozy.dispose(); } catch (e) { /* ignore */ }
      state.cozy = null;
    }
    state.fishing = false;
  }
  function cancelFishing(silent) {
    if (!state.fishing) return;
    state.fishing = false;
    if (state.cozy && state.cozy.fishCancel) state.cozy.fishCancel();
    resetActHold();
    updateActButton();
    state.hintText = '';
    if (!silent) refreshHint(true);
  }
  function startFishing(it) {
    if (!state.cozy || state.fishing) return;
    var r = state.cozy.fishStart();
    if (!r || !r.ok) return;
    state.fishing = true;
    state.job = null;
    state.hasGoal = false;
    if (state.charging) cancelCharge();
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    resetActHold();
    if (it && typeof it.yaw === 'number') state.yaw = it.yaw;
    SF.Audio.sfx('ui');
    updateActButton();
    state.hintText = '';
    refreshHint(true);
  }
  function updateCollectUI() {
    if (!state.cozy || !state.cozy.collection) return;
    var col = state.cozy.collection();
    function listHtml(items) {
      var html = '';
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        html += '<span class="collect-item' + (it.found ? ' got' : '') + '">' +
          it.name + '<b>' + (it.found ? '×' + it.count : '·') + '</b></span>';
      }
      return html;
    }
    var cropsEl = $('collectCrops');
    if (cropsEl) cropsEl.innerHTML = listHtml(col.crops);
    var fishEl = $('collectFish');
    if (fishEl) fishEl.innerHTML = listHtml(col.fish);
    var b = col.base;
    var baseEl = $('collectBase');
    if (baseEl) {
      var line = '秘密基地 ' + b.stage + '/' + b.maxStage;
      if (b.next) {
        line += ' · 下一级：' + b.next.label + '（木头 ' + b.next.wood + ' · 作物 ' + b.next.crops + ' · 鱼 ' + b.next.fish + '）';
      } else {
        line += ' · 搭好啦！';
      }
      baseEl.textContent = line;
    }
    var statsEl = $('collectStats');
    if (statsEl) {
      var done = 0, total = 0;
      for (var k in state.freeTasks) {
        total++;
        if (state.freeTasks[k]) done++;
      }
      var stats = [
        { n: '海星', v: state.stars + '/' + (state.level ? state.level.stars.length : 6), on: state.stars > 0 },
        { n: '木头', v: String(state.wood), on: state.wood > 0 },
        { n: '小岛小事', v: done + '/' + total, on: done > 0 },
        { n: '秘密基地', v: b.stage + '/' + b.maxStage, on: b.stage > 0 },
        { n: '小房子', v: houseBuiltName() || '还没盖', on: !!houseBuiltName() }
      ];
      var sHtml = '';
      for (var si = 0; si < stats.length; si++) {
        sHtml += '<span class="collect-item' + (stats[si].on ? ' got' : '') + '">' + stats[si].n + '<b>' + stats[si].v + '</b></span>';
      }
      statsEl.innerHTML = sHtml;
    }
  }
  function openCollect(fromMenu) {
    if (!state.cozy || state.phase !== 'playing') return;
    state.collectOpen = true;
    state.collectFromMenu = !!fromMenu;
    state.paused = true;
    if (state.charging) cancelCharge();
    if (state.fishing) cancelFishing(true);
    SF.Audio.init();
    SF.Audio.sfx('ui');
    updateCollectUI();
    var el = $('overlayCollect');
    if (el) el.classList.remove('hidden');
  }
  function closeCollect() {
    if (!state.collectOpen) return;
    state.collectOpen = false;
    var el = $('overlayCollect');
    if (el) el.classList.add('hidden');
    if (!state.collectFromMenu) state.paused = false;
    state.collectFromMenu = false;
    SF.Audio.sfx('ui');
  }

  // ---------- P3-B 图纸造房 + 室内小世界 ----------
  function hex6(n) { return ('000000' + (n >>> 0).toString(16)).slice(-6); }
  function houseStock() {
    if (state.cozy && state.cozy.getState) {
      var cs = state.cozy.getState();
      return { crops: cs.crops || {}, fish: cs.fish || {} };
    }
    return { crops: {}, fish: {} };
  }
  function houseBuiltName() {
    if (!SF.HouseLogic) return '';
    var n = SF.HouseLogic.normalize(state.save.house);
    var def = n.built ? SF.HouseLogic.get(n.built) : null;
    return def ? def.name : '';
  }
  function houseInfo() {
    if (!SF.HouseLogic) return { built: null, blueprint: null, list: [] };
    return SF.HouseLogic.info(state.save.house, state.wood, houseStock());
  }
  function updateBlueprintUI() {
    var listEl = $('bpList');
    if (!listEl) return;
    var info = houseInfo();
    var html = '';
    for (var i = 0; i < info.list.length; i++) {
      var b = info.list[i];
      var cls = 'bp-card' + (b.isBuilt ? ' on' : '') + (b.affordable ? '' : ' lack');
      var tag = b.isBuilt ? '现在住这里' : (b.freeSwitch ? '换图纸 · 免费' : (b.affordable ? '备齐啦 · 可以盖' : '材料还不够'));
      if (b.missing && b.missing.length) tag += '：' + b.missing.join('，');
      html += '<button type="button" class="' + cls + '" data-bp="' + b.id + '"' + (b.isBuilt ? ' disabled' : '') + '>' +
        '<span class="bp-swatch" style="background:#' + hex6(b.theme.wall) + '"><i style="background:#' + hex6(b.theme.roof) + '"></i></span>' +
        '<span class="bp-body"><b>' + b.name + '</b><small>' + b.tagline + '</small>' +
        '<em>' + b.costText + (b.freeSwitch ? '（换图纸不用再备料）' : '') + '</em>' +
        '<span class="bp-tag">' + tag + '</span></span></button>';
    }
    listEl.innerHTML = html;
    var note = $('bpNote');
    if (note) {
      note.textContent = info.built
        ? '已经盖了「' + info.blueprint.name + '」——换个图纸改造不用再备料'
        : '挑一张图纸，攒够材料就能盖；盖好能进屋，里面是另一个小世界';
    }
  }
  function openBlueprint() {
    if (state.phase !== 'playing' || state.paused || state.place !== 'island') return;
    state.blueprintOpen = true;
    state.paused = true;
    if (state.charging) cancelCharge();
    if (state.fishing) cancelFishing(true);
    SF.Audio.init();
    SF.Audio.sfx('ui');
    updateBlueprintUI();
    var el = $('overlayBlueprint');
    if (el) el.classList.remove('hidden');
  }
  function closeBlueprint(silent) {
    if (!state.blueprintOpen) return;
    state.blueprintOpen = false;
    var el = $('overlayBlueprint');
    if (el) el.classList.add('hidden');
    state.paused = false;
    if (!silent) SF.Audio.sfx('ui');
    state.hintText = '';
    refreshHint(true);
  }
  function tryBuildHouse(id) {
    if (!SF.HouseLogic || state.phase !== 'playing') return { ok: false };
    if (!state.save.house || typeof state.save.house !== 'object') state.save.house = { built: null };
    var stock = houseStock();
    var r = SF.HouseLogic.build(state.save.house, id, state.wood, stock);
    if (!r.ok) {
      if (!r.same) {
        SF.Audio.sfx('locked');
        if (r.missing && r.missing.length) toast('材料还不够：' + r.missing.join('，'));
      }
      updateBlueprintUI();
      return r;
    }
    if (!r.free) {
      var payRes = (state.cozy && state.cozy.pay) ? state.cozy.pay(r.cost) : { ok: true };
      if (payRes && payRes.ok === false) {
        // 兜底：库存对不上，回滚
        state.save.house.built = null;
        SF.Audio.sfx('locked');
        updateBlueprintUI();
        return { ok: false, missing: payRes.missing || [] };
      }
      state.wood -= r.cost.wood;
      if (state.wood < 0) state.wood = 0;
    }
    if (state.house) state.house.setBuilt(r.built);
    if (state.cozy) syncCozySave(); else writeSave();
    var hx = state.house ? state.house.spot.x : state.pos.x;
    var hz = state.house ? state.house.spot.z : state.pos.z;
    var hy = state.world ? state.world.heightAt(hx, hz) : 0;
    if (state.world && state.world.burstSparkle) {
      state.world.burstSparkle(hx, hy + 1.5, hz, 16);
      state.world.burstDust(hx, hy + 0.15, hz, 8);
    }
    if (state.world && state.world.burstFirework) state.world.burstFirework(hx, hy + 3.0, hz);
    floater((r.free ? '改造：' : '盖好啦：') + r.blueprint.name, hx, hy + 2.4, hz, 'star');
    closeBlueprint(true);
    SF.Audio.sfx('build');
    toast(r.free ? '房子换个样子啦：' + r.blueprint.name : r.blueprint.name + '盖好啦！进屋看看～');
    updateCollectUI();
    state.hintText = '';
    refreshHint(true);
    return r;
  }
  function enterInterior() {
    if (state.phase !== 'playing' || state.place === 'interior' || !state.house || !SF.createInterior) return false;
    var n = SF.HouseLogic.normalize(state.save.house);
    if (!n.built) return false;
    if (state.fishing) cancelFishing(true);
    if (state.charging) cancelCharge();
    state.job = null;
    state.hasGoal = false;
    state.landing = null;
    landPreview.visible = false;
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    keys.clear();
    resetJoy();
    resetActHold();
    state.interior = SF.createInterior(n.built, { aspect: view.w / view.h, duangPower: state.duangPower });
    if (!state.interior) return false;
    state.place = 'interior';
    if (state.char) state.char.setVisible(false);
    var introEl = $('intro');
    if (introEl) introEl.classList.remove('show');
    state.interact = null;
    state.hintText = '';
    document.body.classList.add('in-interior');
    SF.Audio.sfx('creak');
    state.interior.update(0, { axis: { x: 0, z: 0, on: false, mag: 0 }, duangPower: state.duangPower });
    state.interact = state.interior.interact;
    refreshHint(true);
    return true;
  }
  function exitInterior() {
    if (state.place !== 'interior') return;
    if (state.interior) {
      try { if (state.interior.dispose) state.interior.dispose(); } catch (e) { /* ignore */ }
      state.interior = null;
    }
    state.place = 'island';
    document.body.classList.remove('in-interior');
    if (state.char) state.char.setVisible(true);
    var hp = state.house && state.house.frontPos ? state.house.frontPos() : null;
    if (hp && state.world) {
      var h = state.world.heightAt(hp.x, hp.z);
      if (h >= 0) {
        state.pos.set(hp.x, 0, hp.z);
        state.prevX = hp.x;
        state.prevZ = hp.z;
        state.feetY = h;
        state.floorY = h;
        state.grounded = true;
        state.vy = 0;
        state.speed = 0;
        state.moving = false;
        state.velx = 0;
        state.velz = 0;
        state.yaw = hp.yaw;
        state.lastSafe = { x: hp.x, z: hp.z, y: h };
        state.lastIsland = islandIndexOf(hp.x, hp.z);
        if (state.char) state.char.reset(state.pos, h, state.yaw);
      }
    }
    state.camReady = false;
    state.interact = null;
    state.hintText = '';
    refreshHint(true);
    SF.Audio.sfx('ui');
  }
  function sleepInHouse() {
    state.tod = 0.93;
    SF.Audio.sfx('ui');
    toast('睡了个好觉，天亮了～');
    state.hintText = '';
    refreshHint(true);
  }
  function updateInterior(dt) {
    var it = state.interior;
    if (!it) { exitInterior(); return; }
    var ev = it.update(dt, { axis: inputAxis(), duangPower: state.duangPower });
    state.interact = it.interact;
    if (ev && ev.arrived && it.interact) {
      state.interact = it.interact;
      doInteract();
    }
    refreshHint(false);
  }

  // ---------- P3-C 出海小支线：栈桥边小船上船，顺风冲一段 ----------
  function seaAxis() {
    var ax = inputAxis();
    var x = ax.on ? ax.x : 0;
    if (joy.on) x = joy.x;
    if (seaTouch.left) x -= 1;
    if (seaTouch.right) x += 1;
    if (seaDrag) x = seaDrag.dir;
    return clamp(x, -1, 1);
  }
  function updateSeaHud() {
    var s = state.boatRun && state.boatRun.getState ? state.boatRun.getState() : null;
    if (!s) return;
    var distEl = $('seaDist'), lootEl = $('seaLoot');
    if (distEl) {
      distEl.textContent = s.phase === 'finished' ? '到岸啦' : ('航程 ' + Math.floor(s.dist) + ' / ' + SF.BoatLogic.RUN_LENGTH + ' m');
    }
    if (lootEl) lootEl.textContent = '漂流物 木' + s.collected.wood + ' · 瓶' + s.collected.bottle;
  }
  function enterSea() {
    if (state.phase !== 'playing' || state.paused || state.place !== 'island') return false;
    if (!SF.BoatLogic || !SF.createBoatRun) return false;
    if (state.fishing) cancelFishing(true);
    if (state.charging) cancelCharge();
    state.job = null;
    state.hasGoal = false;
    state.landing = null;
    landPreview.visible = false;
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.cinema = null;
    keys.clear();
    resetJoy();
    resetActHold();
    seaTouch.left = false;
    seaTouch.right = false;
    seaDrag = null;
    var run = SF.createBoatRun({
      palette: SF.timePalette(state.tod),
      aspect: view.w / view.h,
      duangPower: state.duangPower,
      seed: ((Date.now() >>> 0) % 1000000) + 1
    });
    if (!run) return false;
    state.boatRun = run;
    state.place = 'sea';
    if (state.char) state.char.setVisible(false);
    var introEl = $('intro');
    if (introEl) introEl.classList.remove('show');
    state.interact = null;
    state.hintText = '';
    document.body.classList.add('in-sea');
    SF.Audio.sfx('ui');
    refreshHint(true);
    updateSeaHud();
    return true;
  }
  function exitSea() {
    if (state.place !== 'sea') return;
    if (state.boatRun) {
      try { if (state.boatRun.dispose) state.boatRun.dispose(); } catch (e) { /* ignore */ }
      state.boatRun = null;
    }
    state.place = 'island';
    document.body.classList.remove('in-sea');
    seaTouch.left = false;
    seaTouch.right = false;
    seaDrag = null;
    if (state.char) state.char.setVisible(true);
    var bs = SF.BoatLogic && state.world && state.world.pierSeat ? SF.BoatLogic.boardingSpot(state.world.pierSeat) : null;
    if (bs && state.world) {
      var h = state.world.heightAt(bs.x, bs.z);
      if (h >= 0) {
        state.pos.set(bs.x, 0, bs.z);
        state.prevX = bs.x;
        state.prevZ = bs.z;
        state.feetY = h;
        state.floorY = h;
        state.grounded = true;
        state.vy = 0;
        state.speed = 0;
        state.moving = false;
        state.velx = 0;
        state.velz = 0;
        state.yaw = bs.yaw;
        state.lastSafe = { x: bs.x, z: bs.z, y: h };
        state.lastIsland = islandIndexOf(bs.x, bs.z);
        if (state.char) state.char.reset(state.pos, h, state.yaw);
      }
    }
    state.camReady = false;
    state.interact = null;
    state.hintText = '';
    refreshHint(true);
    SF.Audio.sfx('ui');
    toast('回到小岛啦～');
  }
  function updateSeaRun(dt) {
    var br = state.boatRun;
    if (!br) { exitSea(); return; }
    var ev = br.update(dt, { x: seaAxis() });
    if (ev && ev.length) {
      for (var i = 0; i < ev.length; i++) {
        var e = ev[i];
        if (!e) continue;
        if (e.type === 'pickup') {
          if (e.kind === 'wood') {
            state.wood += 1;
            SF.Audio.sfx('pickup');
            floater('漂流木 +1', e.x, 1.2, -e.d, 'star');
          } else {
            var rw = SF.BoatLogic.rollBottle(Math.random);
            if (rw && state.cozy && state.cozy.grant) {
              state.cozy.grant(rw.type, rw.id, rw.n || 1);
              syncCozySave();
              updateCollectUI();
            }
            SF.Audio.sfx('pickup');
            if (rw) toast('漂流瓶里是 ' + rw.label + '，记进图鉴啦');
            floater('漂流瓶：' + (rw ? rw.label : '小礼物'), e.x, 1.25, -e.d, 'star');
          }
        } else if (e.type === 'hit') {
          SF.Audio.sfx('land');
          floater('duang！', e.x, 1.1, -e.d);
        } else if (e.type === 'finish') {
          SF.Audio.sfx('win');
          toast('到岸啦！这一趟捡了 木头×' + e.collected.wood + '、漂流瓶×' + e.collected.bottle);
        }
      }
    }
    updateSeaHud();
    state.hintText = '';
    refreshHint(false);
  }

  // ---------- 状态 ----------
  var state = {
    phase: 'boot', // menu | playing | won_pending | won
    paused: false,
    levelId: 'free',
    level: null,
    world: null,
    cozy: null,
    airdrop: null,
    char: null,
    save: loadSave(),
    time: 0,
    menuTime: 0,
    tod: 0.24,
    stars: 0,
    wood: 0,
    held: null,
    job: null,
    hasGoal: false,
    goal: new THREE.Vector3(),
    presetIndex: 0,
    preset: SF.PRESETS[0],
    pos: new THREE.Vector3(),
    feetY: 0,
    floorY: 0,
    grounded: true,
    vy: 0,
    yaw: 0,
    prevX: 0,
    prevZ: 0,
    velx: 0,
    velz: 0,
    speed: 0,
    moving: false,
    charging: false,
    charge: 0,
    airX: 0,
    airZ: 0,
    airSpeed: 0,
    chopT: 0,
    chopDur: 0,
    chopTree: null,
    chopHit: false,
    chopFree: false,
    swingQueued: false,
    swingStyle: 0,
    swingVar: 0,
    land: 0,
    hitstop: 0,
    dying: 0,
    lastSafe: { x: 0, z: 0, y: 0 },
    cam: { yaw: 0, pitch: 0.46, dist: 7 },
    camReady: false,
    hintText: '',
    toastTimer: null,
    cinema: null,
    interact: null,
    fishing: false,
    collectOpen: false,
    collectFromMenu: false,
    freeTasks: { chop: false, island: false, sea: false, horse: false, cat: false, fire: false },
    freeStarDone: false,
    celebrate: 0,
    celebrateSpawn: 0,
    lastIsland: -1,
    landing: null,
    duangPower: false,
    place: 'island', // island | interior | sea
    interior: null,
    boatRun: null,
    house: null,
    blueprintOpen: false
  };

  var FREE_TASK_LABELS = { chop: '砍树', island: '跳岛', sea: '看海', horse: '摇木马', cat: '找猫', fire: '烤火' };

  function updateFreeCardUI() {
    var card = $('freeCard');
    if (!card) return;
    var items = card.querySelectorAll('.fc-item');
    var done = 0;
    for (var i = 0; i < items.length; i++) {
      var key = items[i].getAttribute('data-task');
      var on = !!(state.freeTasks && state.freeTasks[key]);
      items[i].classList.toggle('done', on);
      if (on) done++;
    }
    var total = items.length || 6;
    var dn = $('fcDone');
    if (dn) dn.textContent = done + '/' + total;
    var title = $('fcTitle');
    if (title) title.textContent = done >= total ? '全做完啦' : '小岛小事';
    card.classList.toggle('all-done', done >= total);
  }

  function resetFreeTasks() {
    state.freeTasks = { chop: false, island: false, sea: false, horse: false, cat: false, fire: false };
    state.freeStarDone = false;
    state.celebrate = 0;
    state.celebrateSpawn = 0;
    state.lastIsland = -1;
    if (state.world && state.world.setLitBoost) state.world.setLitBoost(0);
    updateFreeCardUI();
  }

  function markFreeTask(key) {
    if (!state.level || !state.level.free) return;
    if (!state.freeTasks || state.freeTasks[key] === undefined) return;
    if (state.freeTasks[key]) return;
    state.freeTasks[key] = true;
    updateFreeCardUI();
    var done = 0, total = 0;
    for (var k in state.freeTasks) {
      total++;
      if (state.freeTasks[k]) done++;
    }
    SF.Audio.sfx('pickup');
    floater('✓ ' + (FREE_TASK_LABELS[key] || key), state.pos.x, state.feetY + 1.35, state.pos.z, 'star');
    if (done >= total) {
      toast('小岛上的小事都做完啦！');
      state.celebrate = Math.max(state.celebrate, 1.6);
      state.celebrateSpawn = 0.35;
      if (state.world) state.world.burstSparkle(state.pos.x, state.feetY + 1.2, state.pos.z, 10);
    }
  }

  function startFreeStarCelebration() {
    state.freeStarDone = true;
    state.celebrate = Math.max(state.celebrate, 3.2);
    state.celebrateSpawn = 0.05;
    if (state.world && state.world.setLitBoost) state.world.setLitBoost(1);
    SF.Audio.sfx('win');
    toast('6 颗星全找到啦！小岛亮起来了');
  }

  function islandIndexOf(x, z) {
    var lv = state.level;
    if (!lv || !lv.terrain) return -1;
    var best = -1, bestY = -999;
    for (var i = 0; i < lv.terrain.length; i++) {
      var d = lv.terrain[i];
      var dx = x - d.x, dz = z - d.z;
      if (dx * dx + dz * dz <= d.r * d.r && d.y > bestY) {
        best = i;
        bestY = d.y;
      }
    }
    return best;
  }

  function predictLanding() {
    if (!state.level || !state.world) return null;
    var lv = state.level;
    var J = SF.JUMP;
    var p = state.preset;
    var c = clamp(state.charge, 0, 1);
    var dir = inputAxis();
    var lx, lz, mag;
    if (dir.on) {
      var w = camDirFromKeys(dir);
      lx = w.x;
      lz = w.z;
      mag = dir.mag;
    } else {
      lx = Math.sin(state.yaw);
      lz = Math.cos(state.yaw);
      mag = 1;
    }
    var x = state.pos.x, z = state.pos.z, y = Math.max(0, state.feetY);
    var vy = (J.BASE + J.GAIN * c) * p.jumpPow;
    var hs = J.AIR_SPEED * (J.START_SPEED + J.SPEED_SPAN * c) * mag;
    var dt = 1 / 120;
    var t = 0;
    while (t < 4) {
      t += dt;
      vy -= J.GRAVITY * dt;
      y += vy * dt;
      var nx = x + lx * hs * dt;
      var nz = z + lz * hs * dt;
      var rad = Math.hypot(nx, nz);
      if (rad > lv.worldLimit) {
        nx *= lv.worldLimit / rad;
        nz *= lv.worldLimit / rad;
      }
      var nh = state.world.heightAt(nx, nz);
      if (!(nh > y + 0.05)) {
        x = nx;
        z = nz;
      }
      var h = state.world.heightAt(x, z);
      if (vy <= 0 && h >= 0 && y <= h) return { x: x, z: z, y: h, water: false };
      if (h < 0 && y <= SF.WATER_SURFACE) return { x: x, z: z, y: SF.WATER_SURFACE, water: true };
    }
    return { x: x, z: z, y: y, water: false };
  }

  function updateLandPreview() {
    var show = state.phase === 'playing' && state.charging && !state.paused && !state.cinema && state.world && state.level;
    if (!show) {
      state.landing = null;
      if (landPreview.visible) landPreview.visible = false;
      return;
    }
    var res = predictLanding();
    state.landing = res;
    if (!res) {
      landPreview.visible = false;
      return;
    }
    landPreview.visible = true;
    landPreview.position.set(res.x, res.y + 0.07, res.z);
    var col = res.water ? 0xff8b7a : 0xfff2a8;
    landRingMat.color.setHex(col);
    landDotMat.color.setHex(col);
    landPreview.scale.setScalar(1 + 0.08 * Math.sin(state.time * 10));
  }

  var heightAtCurrent = function (x, z) {
    return state.world ? state.world.heightAt(x, z) : SF.WATER;
  };

var keys = new Set();
  var activePointers = new Map();
  var joy = { id: null, x: 0, y: 0, mag: 0, on: false, cx: 0, cy: 0, radius: 24 };
var actHold = { id: null, on: false };
var seaTouch = { left: false, right: false };
var seaDrag = null;
  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var clock = new THREE.Clock();
  var camTarget = new THREE.Vector3();
  var camDesired = new THREE.Vector3();
  var lookAt = new THREE.Vector3();
  var tmpV = new THREE.Vector3();
  var groundPoint = new THREE.Vector3();

  // ---------- 场景/存档 ----------
  function applyMute() {
    SF.Audio.setMuted(state.save.muted);
    var b = $('muteBtn');
    if (b) {
      b.classList.toggle('muted', state.save.muted);
      b.setAttribute('aria-label', state.save.muted ? '打开声音' : '关掉声音');
    }
  }

  function buildMenuWorld() {
    disposeCozy();
    if (state.world) {
      if (state.world.axe.parent && state.world.axe.parent !== state.world.root) {
        state.world.axe.parent.remove(state.world.axe);
      }
      state.world.dispose();
    }
    state.level = SF.FREE;
    state.levelId = 'free';
    state.world = SF.createWorld(scene, state.level);
    state.house = SF.createHouse ? SF.createHouse(scene, state.world, state.level, state.save.house) : null;
    state.place = 'island';
    state.blueprintOpen = false;
    document.body.classList.remove('in-interior');
    document.body.classList.remove('in-sea');
    if (!state.char) {
      state.char = SF.createCharacter(scene, heightAtCurrent);
      bindCharFootLand();
    }
    var sp = state.level.spawn;
    var fy = state.world.heightAt(sp.x, sp.z);
    state.pos.set(sp.x, 0, sp.z);
    state.feetY = fy;
    state.floorY = fy;
    state.yaw = sp.face;
    state.char.setVisible(true);
    state.char.reset(state.pos, fy, sp.face);
    state.char.setRingColor(SF.PRESETS[0].ring);
    state.duangPower = false;
    state.char.update(0.016, idleCharState());
  }

  function idleCharState() {
    return {
      pos: state.pos, feetY: state.feetY, yaw: state.yaw, speed: 0, velx: 0, velz: 0,
      moving: false, grounded: true, preset: SF.PRESETS[0], charging: false, charge: 0,
      chop: -1, swingStyle: 0, swingVar: 0, holdingAxe: false, land: 0, dip: 0, vy: 0,
      duangPower: false
    };
  }

  function bindCharFootLand() {
    if (!state.char) return;
    state.char.onFootLand(function (x, y, z) {
      if (state.phase === 'playing' && state.world) {
        state.world.burstDust(x, y, z, state.duangPower ? 5 : 3);
        SF.Audio.sfx(state.duangPower ? 'duang' : 'step');
        if (state.duangPower) state.world.burstSparkle(x, y + 0.12, z, 2);
      }
    });
  }

  function startLevel(id) {
    SF.Audio.init();
    SF.Audio.sfx('ui');
    disposeCozy();
    if (state.world) {
      if (state.world.axe.parent && state.world.axe.parent !== state.world.root) {
        state.world.axe.parent.remove(state.world.axe);
      }
      state.world.dispose();
    }
    state.levelId = 'free';
    state.level = SF.FREE;
    state.world = SF.createWorld(scene, state.level);
    state.house = SF.createHouse ? SF.createHouse(scene, state.world, state.level, state.save.house) : null;
    state.cozy = SF.createCozy ? SF.createCozy(scene, state.world, state.level, state.save.cozy) : null;
    state.airdrop = SF.createAirdrop ? SF.createAirdrop(scene, state.world, state.level) : null;
    if (!state.char) {
      state.char = SF.createCharacter(scene, heightAtCurrent);
      bindCharFootLand();
    }
    state.phase = 'playing';
    state.paused = false;
    state.place = 'island';
    state.blueprintOpen = false;
    document.body.classList.remove('in-interior');
    document.body.classList.remove('in-sea');
    seaTouch.left = false;
    seaTouch.right = false;
    seaDrag = null;
    state.time = 0;
    state.tod = 0.24;
    state.stars = 0;
    state.wood = 0;
    state.held = null;
    state.duangPower = false;
    state.job = null;
    state.hasGoal = false;
    state.charging = false;
    state.charge = 0;
    state.chopT = 0;
    state.chopDur = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.swingStyle = 0;
    state.swingVar = 0;
    state.hitstop = 0;
    state.dying = 0;
    state.land = 0;
    state.vy = 0;
    state.grounded = true;
    state.cinema = null;
    state.fishing = false;
    state.collectOpen = false;
    state.collectFromMenu = false;
    document.body.classList.remove('cinema-mode');
    state.interact = null;
    state.landing = null;
    landPreview.visible = false;
    resetFreeTasks();
    state.hintText = '';
    resetJoy();
    resetActHold();
    var sp = state.level.spawn;
    var fy = state.world.heightAt(sp.x, sp.z);
    state.pos.set(sp.x, 0, sp.z);
    state.prevX = sp.x;
    state.prevZ = sp.z;
    state.feetY = fy;
    state.floorY = fy;
    state.yaw = sp.face;
    state.lastIsland = islandIndexOf(sp.x, sp.z);
    state.lastSafe = { x: sp.x, z: sp.z, y: fy };
    state.cam.yaw = sp.face;
    state.cam.pitch = 0.46;
    state.cam.dist = defaultCamDist();
    state.camReady = false;
    state.presetIndex = 0;
    applyPreset(0, true);
    state.char.reset(state.pos, fy, sp.face);
    state.char.setVisible(true);
    state.char.setRingColor(state.preset.ring);
    // DOM
    document.body.classList.add('in-game');
    $('overlayStart').classList.add('hidden');
    $('overlayMenu').classList.add('hidden');
    var collectEl = $('overlayCollect');
    if (collectEl) collectEl.classList.add('hidden');
    var bpEl = $('overlayBlueprint');
    if (bpEl) bpEl.classList.add('hidden');
    $('hud').classList.remove('hidden');
    refreshPresetButtons();
    updateActButton();
    showIntro();
    refreshHint(true);
    updateHUD();
    updateFreeCardUI();
  }

  function restartLevel() {
    closeMenu();
    startLevel(state.levelId);
  }

  function backToMenu() {
    closeMenu();
    if (state.place === 'interior') exitInterior();
    if (state.place === 'sea') exitSea();
    state.blueprintOpen = false;
    var bpEl = $('overlayBlueprint');
    if (bpEl) bpEl.classList.add('hidden');
    state.cinema = null;
    state.interact = null;
    state.landing = null;
    state.fishing = false;
    state.collectOpen = false;
    state.collectFromMenu = false;
    landPreview.visible = false;
    resetJoy();
    resetActHold();
    document.body.classList.remove('cinema-mode');
    document.body.classList.remove('in-game');
    $('hud').classList.add('hidden');
    var collectEl = $('overlayCollect');
    if (collectEl) collectEl.classList.add('hidden');
    buildMenuWorld();
    state.phase = 'menu';
    state.paused = false;
    $('overlayStart').classList.remove('hidden');
  }

  function openMenu() {
    if (state.phase !== 'playing') return;
    if (state.paused) return;
    state.paused = true;
    if (state.charging) cancelCharge();
    if (state.fishing) cancelFishing(true);
    keys.clear();
    resetJoy();
    resetActHold();
    $('overlayMenu').classList.remove('hidden');
  }
  function closeMenu() {
    state.paused = false;
    var m = $('overlayMenu');
    if (m) m.classList.add('hidden');
  }

  // ---------- 预设/按钮 ----------
  function refreshPresetButtons() {
    for (var i = 0; i < 3; i++) {
      var b = $('preset' + i);
      if (!b) continue;
      b.classList.toggle('on', i === state.presetIndex);
      b.classList.remove('locked');
      b.disabled = false;
      b.setAttribute('aria-label', SF.PRESETS[i].name);
      b.title = SF.PRESETS[i].hint;
    }
  }

  function applyPreset(i, silent) {
    if (i < 0 || i >= 3) return;
    state.presetIndex = i;
    state.preset = SF.PRESETS[i];
    if (state.char) state.char.setRingColor(state.preset.ring);
    refreshPresetButtons();
  }

  function updateActButton() {
    var act = $('actBtn');
    var has = state.held === 'axe';
    var fishing = !!state.fishing;
    var drop = $('dropBtn');
    if (drop) drop.disabled = !has || state.phase !== 'playing' || fishing;
    if (!act) return;
    act.classList.toggle('take', !has && !fishing);
    act.classList.toggle('chop', has && !fishing);
    act.setAttribute('aria-label', fishing ? '收竿' : (has ? '砍树' : '拿斧子'));
    act.title = fishing ? '收竿' : (has ? '砍树' : '拿斧子');
    var label = $('actLabel');
    if (label) label.textContent = fishing ? '收' : (has ? '砍' : '拿');
  }

  function showIntro() {
    var el = $('intro');
    if (!el) return;
    $('introTitle').textContent = state.level.name;
    $('introSub').textContent = state.level.subtitle;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  // ---------- 提示/飘字 ----------
  function toast(text) {
    var el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  function floater(text, x, y, z, cls) {
    var host = $('floaters');
    if (!host) return;
    var cam = (state.place === 'sea' && state.boatRun) ? state.boatRun.camera : camera;
    tmpV.set(x, y, z).project(cam);
    if (tmpV.z > 1) return;
    var px = (tmpV.x * 0.5 + 0.5) * view.w;
    var py = (-tmpV.y * 0.5 + 0.5) * view.h;
    var el = document.createElement('div');
    el.className = 'floater' + (cls ? ' ' + cls : '');
    el.textContent = text;
    el.style.left = px.toFixed(0) + 'px';
    el.style.top = py.toFixed(0) + 'px';
    host.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 950);
  }

  function refreshHint(force) {
    var lv = state.level;
    if (!lv) return;
    var h = '';
    if (state.place === 'sea') {
      var bst = state.boatRun && state.boatRun.getState ? state.boatRun.getState() : null;
      if (bst && bst.phase === 'finished') h = '到岸啦！按 E 或点这里回小岛';
      else h = 'A/D 或左右按钮掌舵 · 躲开礁石，捡漂流物 · 按 E 回小岛';
    } else if (state.place === 'interior') {
      h = state.interact ? state.interact.hint : '屋里暖暖的 · 点地走走，靠近床、收藏柜或门按 E';
    } else if (state.fishing) {
      var fs = state.cozy && state.cozy.fishState ? state.cozy.fishState() : 'wait';
      h = fs === 'bite' ? '咬钩啦！按 E、点这里或右下【收】收竿' : '等鱼儿咬钩… 按 E 收竿 · 移动就收线';
    } else if (state.cinema) {
      h = '海风正好，慢慢看 · 点屏幕或按 E 起身';
    } else if (state.interact) {
      h = state.interact.hint;
    } else if (state.held === 'axe') {
      h = '拿着斧子点/按住【砍】原地挥 · 贴近树会自动劈中';
    } else {
      h = lv.hints[Math.floor(state.time / 7) % lv.hints.length];
    }
    if (h !== state.hintText || force) {
      state.hintText = h;
      var el = $('hintText');
      if (el) {
        el.textContent = h;
        var bar = $('hintBar');
        if (bar) {
          bar.classList.toggle('can-interact', !!(state.interact || state.cinema || state.fishing || state.place === 'sea'));
          bar.classList.remove('pop');
          void bar.offsetWidth;
          bar.classList.add('pop');
        }
      }
    }
  }

  function defaultCamDist() {
    var mobile = view.w < 760 || (detectTouchUI() && view.h < 600);
    return mobile ? 8.2 : 7.0;
  }

  function updateHUD() {
    var lv = state.level;
    if (!lv) return;
    $('starCount').textContent = '★ ' + state.stars + '/' + lv.stars.length;
  }

  function pulseChargeUI() {
    var jb = $('jumpBtn');
    if (!jb) return;
    jb.style.setProperty('--charge', state.charging ? state.charge.toFixed(3) : '0');
    jb.classList.toggle('charging', state.charging);
  }

  // ---------- 输入：键盘 ----------
  window.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    if (state.phase === 'menu') {
      if (e.code === 'Enter' || e.code === 'Space') {
        SF.Audio.init();
        SF.Audio.sfx('ui');
        startLevel('free');
      }
      return;
    }
    if (e.code === 'Escape') {
      if (state.blueprintOpen) closeBlueprint();
      else if (state.collectOpen) closeCollect();
      else if (state.paused) closeMenu();
      else openMenu();
      return;
    }
    if (state.paused) return;
    if (state.place === 'sea') {
      keys.add(e.code);
      if (e.code === 'KeyE' && !e.repeat) exitSea();
      return;
    }
    if (state.place === 'interior') {
      keys.add(e.code);
      if (e.code === 'KeyE' && !e.repeat && state.interact) doInteract();
      return;
    }
    if (state.cinema) {
      if (e.code === 'KeyE' && !e.repeat) doInteract();
      else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) doInteract();
      return;
    }
    if (e.repeat) {
      if (e.code === 'KeyE' || e.code === 'KeyQ') return;
    }
    keys.add(e.code);
    if (state.phase !== 'playing' || state.dying > 0) return;
    if (state.fishing) {
      if (e.code === 'KeyE' && !e.repeat) { doInteract(); return; }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) {
        cancelFishing(true);
      } else {
        return;
      }
    }
    if (e.code === 'Digit1') applyPreset(0);
    else if (e.code === 'Digit2') applyPreset(1);
    else if (e.code === 'Digit3') applyPreset(2);
    else if (e.code === 'Space') {
      if (!e.repeat) startCharge();
    } else if (e.code === 'KeyE' && !e.repeat) {
      if (state.interact) doInteract();
      else pressAct();
    }
    else if (e.code === 'KeyQ' && !e.repeat) pressDrop();
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) {
      cancelJobForManual();
    }
  });
  window.addEventListener('keyup', function (e) {
    keys.delete(e.code);
    if (e.code === 'Space' && state.phase === 'playing' && !state.paused) endCharge();
  });
  window.addEventListener('blur', function () {
    keys.clear();
    resetJoy();
    resetActHold();
    seaTouch.left = false;
    seaTouch.right = false;
    seaDrag = null;
    if (state.charging) cancelCharge();
  });

  function keyAxis() {
    var x = 0;
    var z = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) z += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) z -= 1;
    return { x: x, z: z, on: x !== 0 || z !== 0 };
  }

  function inputAxis() {
    var k = keyAxis();
    if (k.on) return { x: k.x, z: k.z, on: true, mag: 1 };
    if (!joy.on) return { x: 0, z: 0, on: false, mag: 0 };
    return { x: joy.x, z: -joy.y, on: true, mag: joy.mag };
  }

  function resetJoy() {
    joy.id = null;
    joy.x = 0;
    joy.y = 0;
    joy.mag = 0;
    joy.on = false;
    var knob = $('joyKnob');
    if (knob) knob.style.transform = '';
    var el = $('joy');
    if (el) el.classList.remove('active');
  }

  function resetActHold() {
    actHold.id = null;
    actHold.on = false;
  }

  function bindJoystick() {
    var el = $('joy');
    if (!el) return;
    function setFrom(lx, ly) {
      var dx = lx - joy.cx;
      var dy = ly - joy.cy;
      var len = Math.hypot(dx, dy);
      var max = joy.radius;
      if (len > max) { dx *= max / len; dy *= max / len; len = max; }
      joy.x = dx / max;
      joy.y = dy / max;
      joy.mag = Math.min(1, len / max);
      joy.on = joy.mag > 0.16;
      var knob = $('joyKnob');
      if (knob) knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    }
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      if (joy.id !== null) return;
      joy.id = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      var rect = el.getBoundingClientRect();
      // 整页旋转时 getBoundingClientRect 是物理坐标，换算回逻辑坐标再算圆心/位移
      var c = toLogical(rect.left + rect.width / 2, rect.top + rect.height / 2);
      joy.cx = c.x;
      joy.cy = c.y;
      joy.radius = Math.max(16, Math.min(el.offsetWidth, el.offsetHeight) / 2 - 26);
      el.classList.add('active');
      var lp = toLogical(e.clientX, e.clientY);
      setFrom(lp.x, lp.y);
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerId !== joy.id) return;
      e.preventDefault();
      var lp = toLogical(e.clientX, e.clientY);
      setFrom(lp.x, lp.y);
    });
    function endJoy(e) {
      if (e.pointerId !== joy.id) return;
      try { el.releasePointerCapture(e.pointerId); } catch (err) { /* 已经松开 */ }
      resetJoy();
    }
    el.addEventListener('pointerup', endJoy);
    el.addEventListener('pointercancel', endJoy);
    el.addEventListener('lostpointercapture', function (e) {
      if (e.pointerId === joy.id) resetJoy();
    });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  // ---------- 输入：按钮 ----------
  function bindButtons() {
    var jump = $('jumpBtn');
    jump.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      try { jump.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      startCharge();
    });
    var releaseJump = function (e) {
      if (e) e.preventDefault();
      endCharge();
    };
    jump.addEventListener('pointerup', releaseJump);
    jump.addEventListener('pointercancel', releaseJump);
    jump.addEventListener('lostpointercapture', function () { if (state.charging) endCharge(); });

    var actBtn = $('actBtn');
    actBtn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      if (state.fishing) {
        doInteract();
        return;
      }
      if (actHold.id !== null) return;
      actHold.id = e.pointerId;
      actHold.on = state.held === 'axe';
      try { actBtn.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      pressAct();
    });
    function endActHold(e) {
      if (e && e.pointerId !== actHold.id) return;
      resetActHold();
    }
    actBtn.addEventListener('pointerup', endActHold);
    actBtn.addEventListener('pointercancel', endActHold);
    actBtn.addEventListener('lostpointercapture', function (e) {
      if (e.pointerId === actHold.id) resetActHold();
    });
    $('dropBtn').addEventListener('pointerdown', function (e) {
      e.preventDefault();
      pressDrop();
    });
    for (var i = 0; i < 3; i++) {
      (function (idx) {
        $('preset' + idx).addEventListener('click', function () {
          SF.Audio.init();
          if (state.phase === 'playing') {
            SF.Audio.sfx('ui');
            applyPreset(idx);
            refreshHint(false);
          }
        });
      })(i);
    }
    $('menuBtn').addEventListener('click', function () { SF.Audio.init(); openMenu(); });
    var orientBtn = $('orientBtn');
    if (orientBtn) orientBtn.addEventListener('click', function () {
      SF.Audio.init();
      SF.Audio.sfx('ui');
      // 按钮写的是「切到哪边」：当前横屏 → 切竖屏；当前竖屏 → 切横屏
      orientPref = view.landscape ? 'portrait' : 'landscape';
      try { window.localStorage.setItem(ORIENT_KEY, orientPref); } catch (e) { /* ignore */ }
      activePointers.clear();
      state.pinch = null;
      keys.clear();
      resetJoy();
      resetActHold();
      if (state.charging) cancelCharge();
      if (state.fishing) cancelFishing(true);
      onResize();
    });
    var startBtn = $('startFreeBtn');
    if (startBtn) startBtn.addEventListener('click', function () {
      SF.Audio.init();
      SF.Audio.sfx('ui');
      startLevel('free');
    });
    var collectBtn = $('collectBtn');
    if (collectBtn) collectBtn.addEventListener('click', function () {
      if (state.phase === 'playing' && !state.paused) openCollect(false);
    });
    var menuCollectBtn = $('menuCollectBtn');
    if (menuCollectBtn) menuCollectBtn.addEventListener('click', function () {
      openCollect(true);
    });
    var collectClose = $('collectClose');
    if (collectClose) collectClose.addEventListener('click', function () {
      closeCollect();
    });
    var bpClose = $('bpClose');
    if (bpClose) bpClose.addEventListener('click', function () {
      closeBlueprint();
    });
    var bpList = $('bpList');
    if (bpList) bpList.addEventListener('click', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('.bp-card') : null;
      if (!card || card.disabled) return;
      var id = card.getAttribute('data-bp');
      if (id) tryBuildHouse(id);
    });
    var hintBarEl = $('hintBar');
    if (hintBarEl) hintBarEl.addEventListener('click', function () {
      if (state.phase === 'playing' && !state.paused &&
        (state.cinema || state.interact || state.fishing || state.place === 'sea')) doInteract();
    });
    $('muteBtn').addEventListener('click', function () {
      state.save.muted = !state.save.muted;
      applyMute();
      SF.Audio.init();
      writeSave();
      SF.Audio.sfx('ui');
    });
    $('menuMuteBtn').addEventListener('click', function () {
      state.save.muted = !state.save.muted;
      applyMute();
      SF.Audio.init();
      writeSave();
      SF.Audio.sfx('ui');
      syncMenuMuteText();
    });
    $('resumeBtn').addEventListener('click', closeMenu);
    $('menuRestartBtn').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      restartLevel();
    });
    $('menuBackBtn').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      backToMenu();
    });
    function bindSeaHold(btn, key) {
      if (!btn) return;
      btn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        SF.Audio.init();
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
        seaTouch[key] = true;
        btn.classList.add('on');
      });
      function up(e) {
        if (e) e.preventDefault();
        seaTouch[key] = false;
        btn.classList.remove('on');
      }
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
    }
    bindSeaHold($('seaLeft'), 'left');
    bindSeaHold($('seaRight'), 'right');
    var seaExitBtn = $('seaExitBtn');
    if (seaExitBtn) seaExitBtn.addEventListener('click', function () {
      SF.Audio.sfx('ui');
      if (state.place === 'sea') exitSea();
    });
  }

  function syncMenuMuteText() {
    var b = $('menuMuteBtn');
    if (b) b.textContent = state.save.muted ? '声音：关' : '声音：开';
  }

  // ---------- 输入：画布（点地/点物/转镜头/缩放） ----------
  function bindCanvas() {
    canvas.addEventListener('pointerdown', function (e) {
      SF.Audio.init();
      if (e.button === 2) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      var lp = toLogical(e.clientX, e.clientY);
      if (state.place === 'sea') {
        seaDrag = { id: e.pointerId, dir: lp.x < view.w * 0.5 ? -1 : 1 };
        return;
      }
      activePointers.set(e.pointerId, {
        id: e.pointerId,
        startX: lp.x,
        startY: lp.y,
        lastX: lp.x,
        lastY: lp.y,
        moved: false
      });
      if (activePointers.size === 2) {
        var ps = Array.from(activePointers.values());
        state.pinch = {
          dist: Math.hypot(ps[0].startX - ps[1].startX, ps[0].startY - ps[1].startY),
          camDist: state.cam.dist
        };
        ps.forEach(function (p) { p.moved = true; });
      }
    });
    canvas.addEventListener('pointermove', function (e) {
      if (state.place === 'sea') {
        if (seaDrag && seaDrag.id === e.pointerId) {
          var lps = toLogical(e.clientX, e.clientY);
          seaDrag.dir = lps.x < view.w * 0.5 ? -1 : 1;
        }
        return;
      }
      var p = activePointers.get(e.pointerId);
      if (!p) return;
      var lp = toLogical(e.clientX, e.clientY);
      var dx = lp.x - p.lastX;
      var dy = lp.y - p.lastY;
      p.lastX = lp.x;
      p.lastY = lp.y;
      if (state.phase !== 'playing') return;
      if (state.paused) return;
      if (state.place === 'interior') return;
      if (activePointers.size >= 2 && state.pinch) {
        var ps = Array.from(activePointers.values());
        var d = Math.hypot(ps[0].lastX - ps[1].lastX, ps[0].lastY - ps[1].lastY);
        if (state.pinch.dist > 10 && d > 10) {
          state.cam.dist = clamp(state.pinch.camDist * (state.pinch.dist / d), 3.0, 12);
        }
        return;
      }
      var total = Math.hypot(lp.x - p.startX, lp.y - p.startY);
      if (!p.moved && total > 8) p.moved = true;
      if (p.moved) {
        state.cam.yaw -= dx * 0.007;
        state.cam.pitch = clamp(state.cam.pitch + dy * 0.005, 0.16, 1.28);
      }
    });
    function endPointer(e) {
      if (seaDrag && seaDrag.id === e.pointerId) {
        seaDrag = null;
        try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* 已经松开 */ }
        return;
      }
      var p = activePointers.get(e.pointerId);
      if (!p) return;
      activePointers.delete(e.pointerId);
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* 已经松开 */ }
      if (activePointers.size < 2) state.pinch = null;
      if (activePointers.size === 0 && !p.moved && e.type === 'pointerup') {
        handleTap(toLogical(e.clientX, e.clientY));
      }
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', function (e) {
      if (seaDrag && seaDrag.id === e.pointerId) seaDrag = null;
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) state.pinch = null;
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (state.place !== 'island') return;
      state.cam.dist = clamp(state.cam.dist + e.deltaY * 0.0022, 3.0, 12);
    }, { passive: false });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function handleTap(lp) {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    if (state.place === 'interior') {
      if (state.interior) state.interior.tap(lp, view.w, view.h);
      return;
    }
    if (state.place === 'sea') return;
    if (state.cinema) { doInteract(); return; }
    if (state.fishing) { doInteract(); return; }
    // lp 已是逻辑视口坐标（整页旋转时 canvas 仍铺满逻辑视口）
    ndc.x = (lp.x / view.w) * 2 - 1;
    ndc.y = -(lp.y / view.h) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects(state.world.pickList, false);
    if (hits.length) {
      var ref = hits[0].object.userData.ref;
      if (ref && ref.kind === 'tree') {
        if (state.held !== 'axe') {
          toast('先捡起斧子才能砍树');
          SF.Audio.sfx('locked');
          return;
        }
        if (!ref.alive) return;
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, ref.x, ref.z)) {
          toast('隔着水/高台走不过去，先黏脚蓄力跳过去');
          SF.Audio.sfx('locked');
          return;
        }
        state.job = { type: 'chop', tree: ref };
        state.hasGoal = false;
        SF.Audio.sfx('ui');
        return;
      }
      if (ref && ref.kind === 'axe') {
        if (state.held === 'axe') return;
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, state.world.axeState.x, state.world.axeState.z)) {
          toast('斧子在对岸，先跳过去');
          SF.Audio.sfx('locked');
          return;
        }
        state.job = { type: 'take' };
        state.hasGoal = false;
        SF.Audio.sfx('ui');
        return;
      }
    }
    var ghits = raycaster.intersectObjects(state.world.groundMeshes, false);
    if (ghits.length) {
      var pt = ghits[0].point;
      cancelJobForManual();
      state.goal.set(pt.x, 0, pt.z);
      state.hasGoal = true;
      tapRing.position.set(pt.x, pt.y + 0.04, pt.z);
      tapRing.visible = true;
      tapRingLife = 0.5;
    }
  }

  // ---------- 动作 ----------
  function cancelJobForManual() {
    if (state.job) state.job = null;
    state.hasGoal = false;
  }

  function startCharge() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema || state.fishing || state.place !== 'island') return;
    if (!state.grounded || state.charging) return;
    state.charging = true;
    state.charge = 0;
    state.job = null;
    state.hasGoal = false;
    SF.Audio.chargeStart();
  }

  function cancelCharge() {
    if (!state.charging) return;
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    SF.Audio.chargeEnd();
  }

  function endCharge() {
    if (!state.charging) return;
    var c = clamp(state.charge, 0, 1);
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    SF.Audio.chargeEnd();
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || !state.grounded) return;
    var J = SF.JUMP;
    var p = state.preset;
    // 起跳方向：方向键优先，否则沿当前朝向
    var dir = inputAxis();
    var lx = Math.sin(state.yaw);
    var lz = Math.cos(state.yaw);
    if (dir.on) {
      var w = camDirFromKeys(dir);
      if (w.x !== 0 || w.z !== 0) {
        lx = w.x;
        lz = w.z;
        state.yaw = Math.atan2(lx, lz);
      }
    }
    state.grounded = false;
    state.vy = (J.BASE + J.GAIN * c) * p.jumpPow;
    state.airX = lx;
    state.airZ = lz;
    state.airSpeed = J.AIR_SPEED * (J.START_SPEED + J.SPEED_SPAN * c);
    state.lastPy = state.feetY;
    state.jumpCharge = c;
    SF.Audio.sfx('jump');
    if (state.world) {
      state.world.burstDust(state.pos.x, state.feetY, state.pos.z, 6);
      state.world.burstSparkle(state.pos.x, state.feetY + 0.15, state.pos.z, 4);
    }
  }

  function camDirFromKeys(dir) {
    var fx = -Math.sin(state.cam.yaw);
    var fz = -Math.cos(state.cam.yaw);
    var rx = Math.cos(state.cam.yaw);
    var rz = -Math.sin(state.cam.yaw);
    var x = fx * dir.z + rx * dir.x;
    var z = fz * dir.z + rz * dir.x;
    var len = Math.hypot(x, z);
    if (len < 1e-5) return { x: 0, z: 0 };
    return { x: x / len, z: z / len };
  }

  function pressAct() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema || state.fishing || state.place !== 'island') return;
    if (state.charging) return;
    if (state.held !== 'axe') {
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, state.world.axeState.x, state.world.axeState.z)) {
        toast('斧子在水那边，先跳过去');
        SF.Audio.sfx('locked');
        return;
      }
      state.job = { type: 'take' };
      state.hasGoal = false;
      SF.Audio.sfx('ui');
      return;
    }
    // 自由挥砍：原地就挥，不用先走过去；近处有树会自动转身劈它
    state.job = null;
    state.hasGoal = false;
    freeSwing();
  }

  function pressDrop() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema || state.fishing || state.place !== 'island') return;
    if (state.held !== 'axe') return;
    state.held = null;
    if (state.job && state.job.type === 'chop') state.job = null;
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.world.setAxeHeld(false);
    state.char.detachAxe(state.world.axe);
    var dx = Math.sin(state.yaw) * 0.75;
    var dz = Math.cos(state.yaw) * 0.75;
    state.world.layAxeAt(state.pos.x + dx, state.pos.z + dz);
    SF.Audio.sfx('land');
    state.world.burstDust(state.pos.x + dx, state.feetY, state.pos.z + dz, 4);
    updateActButton();
    refreshHint(false);
  }

  function gripAxe() {
    if (state.held === 'axe') return;
    state.held = 'axe';
    state.world.setAxeHeld(true);
    state.char.attachAxe(state.world.axe);
    SF.Audio.sfx('pickup');
    state.world.burstSparkle(state.pos.x, state.feetY + 0.7, state.pos.z, 8);
    floater('斧子到手', state.pos.x, state.feetY + 1.2, state.pos.z);
    updateActButton();
  }

  // 挥砍命中：劈到 HIT_AT 这一刻才结算伤害/掉木头
  function resolveChopHit() {
    var tree = state.chopTree;
    state.chopHit = true;
    if (state.chopFree) {
      // 自由挥砍：命中帧按当前位置/朝向找树（砍空就是空挥）
      tree = findTreeInFront(2.3, 0.2);
      state.chopTree = tree;
    }
    if (!tree || !tree.alive) return;
    var result = state.world.damageTree(tree);
    SF.Audio.sfx('chop');
    state.hitstop = 0.045;
    state.world.spawnLog(tree.x, tree.z, state.pos.x, state.pos.z);
    var hx = tree.x + (state.pos.x - tree.x) * 0.18;
    var hz = tree.z + (state.pos.z - tree.z) * 0.18;
    state.world.burstChips(hx, tree.groundY + 0.72, hz, 7);
    state.world.burstDust(tree.x, tree.groundY + 0.1, tree.z, 3);
    if (result === 'fall') {
      SF.Audio.sfx('treefall');
      markFreeTask('chop');
      if (state.job && state.job.tree === tree) {
        state.job = null;
        state.hasGoal = false;
      }
    }
  }

  // 起手：只起动画和风声，命中在 updatePlaying 里按 HIT_AT 结算
  function startSwing(tree, free) {
    state.chopT = SF.SWING.DUR;
    state.chopDur = SF.SWING.DUR;
    state.chopTree = tree;
    state.chopHit = false;
    state.chopFree = !!free;
    // 每次挥砍带一点姿态变化（直劈 / 斜抡）
    state.swingStyle = Math.random() < 0.35 ? 1 : 0;
    state.swingVar = (Math.random() - 0.5) * 2;
    SF.Audio.sfx('swing');
  }

  function strike(tree) {
    startSwing(tree, false);
  }

  // 身边能走到的最近一棵树（自由挥砍起手自动转身用）
  function nearestTreeInReach(maxDist) {
    var best = null;
    var bestD = maxDist;
    state.world.trees.forEach(function (t) {
      if (!t.alive) return;
      var d = Math.hypot(t.x - state.pos.x, t.z - state.pos.z);
      if (d >= bestD) return;
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, t.x, t.z)) return;
      best = t;
      bestD = d;
    });
    return best;
  }

  // 命中帧：朝向前方一定距离/角度内的树
  function findTreeInFront(maxDist, minDot) {
    var ux = Math.sin(state.yaw);
    var uz = Math.cos(state.yaw);
    var best = null;
    var bestD = maxDist;
    state.world.trees.forEach(function (t) {
      if (!t.alive) return;
      var dx = t.x - state.pos.x;
      var dz = t.z - state.pos.z;
      var d = Math.hypot(dx, dz);
      if (d > bestD) return;
      if (d > 0.05 && (dx * ux + dz * uz) / d < minDot) return;
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, t.x, t.z)) return;
      best = t;
      bestD = d;
    });
    return best;
  }

  function freeSwing() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema || state.place !== 'island') return;
    if (state.held !== 'axe') return;
    if (state.chopT > 0) {
      state.swingQueued = true; // 连按接力下一刀
      return;
    }
    var t = nearestTreeInReach(2.2);
    if (t) state.yaw = Math.atan2(t.x - state.pos.x, t.z - state.pos.z);
    startSwing(t, true);
  }

  // ---------- 自动任务 ----------
  function approach(x, z, dist) {
    var dx = state.pos.x - x;
    var dz = state.pos.z - z;
    var len = Math.hypot(dx, dz) || 1;
    state.goal.set(x + (dx / len) * dist, 0, z + (dz / len) * dist);
    state.hasGoal = true;
  }

  function updateJob(dt) {
    var job = state.job;
    if (!job || state.dying > 0) return;
    if (job.type === 'take') {
      if (state.held === 'axe') { state.job = null; return; }
      var ax = state.world.axeState.x;
      var az = state.world.axeState.z;
      var d = Math.hypot(state.pos.x - ax, state.pos.z - az);
      if (d > 0.9) {
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, ax, az)) {
          state.job = null; state.hasGoal = false;
          toast('斧子在水那边，先跳过去');
          return;
        }
        approach(ax, az, 0.55);
        return;
      }
      state.hasGoal = false;
      gripAxe();
      state.job = null;
      return;
    }
    if (job.type === 'chop') {
      if (state.held !== 'axe') { state.job = { type: 'take' }; return; }
      var tree = job.tree;
      if (!tree || !tree.alive) { state.job = null; state.hasGoal = false; return; }
      var dt2 = Math.hypot(state.pos.x - tree.x, state.pos.z - tree.z);
      if (dt2 > 1.2) {
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, tree.x, tree.z)) {
          state.job = null; state.hasGoal = false;
          toast('隔着水/高台走不过去，先黏脚蓄力跳过去');
          return;
        }
        approach(tree.x, tree.z, 0.95);
        return;
      }
      state.hasGoal = false;
      state.yaw = dampAngle(state.yaw, Math.atan2(tree.x - state.pos.x, tree.z - state.pos.z), 14, dt);
      if (state.chopT <= 0) strike(tree);
      return;
    }
  }

  // ---------- 落水/复活 ----------
  function splash() {
    state.dying = 0.55;
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    SF.Audio.chargeEnd();
    SF.Audio.sfx('splash');
    state.world.burstSplash(state.pos.x, SF.WATER_SURFACE + 0.1, state.pos.z);
    floater('扑通！', state.pos.x, 0.6, state.pos.z);
    state.char.setVisible(false);
    state.job = null;
    state.hasGoal = false;
    state.vy = 0;
  }

  function finishRespawn() {
    state.dying = 0;
    state.pos.x = state.lastSafe.x;
    state.pos.z = state.lastSafe.z;
    state.floorY = state.lastSafe.y;
    state.feetY = state.lastSafe.y;
    state.grounded = true;
    state.vy = 0;
    state.charging = false;
    state.charge = 0;
    state.char.setVisible(true);
    state.char.reset(state.pos, state.feetY, state.yaw);
    state.camReady = false;
    toast('回到岸上，再来一次');
  }

  // ---------- 自由岛互动 ----------
  function updateFreeInteract() {
    var best = null;
    var bestD = 1.9;
    var p = state.world.pierSeat;
    if (p) {
      // 互动点在栈桥入口（岸上），看海时再走到桥尽头
      var ex = p.x - p.dirx * 3.0;
      var ez = p.z - p.dirz * 3.0;
      var d = Math.hypot(state.pos.x - ex, state.pos.z - ez);
      if (d < bestD) { bestD = d; best = { type: 'pier', hint: '在栈桥边看会儿海 · 按 E 或点这里' }; }
    }
    if (SF.BoatLogic && SF.BoatLogic.boardingSpot) {
      var bsp = SF.BoatLogic.boardingSpot(p);
      if (bsp) {
        var db = Math.hypot(state.pos.x - bsp.x, state.pos.z - bsp.z);
        if (db < bestD) {
          bestD = db;
          best = { type: 'boat', hint: '解开小船 · 顺风出海冲一段 · 按 E 或点这里' };
        }
      }
    }
    var h = state.world.horsePos;
    if (h) {
      var dh = Math.hypot(state.pos.x - h.x, state.pos.z - h.z);
      if (dh < bestD) { bestD = dh; best = { type: 'horse', hint: '摇一摇木马 · 按 E 或点这里' }; }
    }
    var cp = state.world.catPos;
    if (cp && !(state.world.isCatFollowing && state.world.isCatFollowing())) {
      var dc = Math.hypot(state.pos.x - cp.x, state.pos.z - cp.z);
      if (dc < bestD) { bestD = dc; best = { type: 'cat', hint: '摸摸小猫 · 按 E 或点这里' }; }
    }
    var fp = state.world.campfirePos;
    if (fp) {
      var df = Math.hypot(state.pos.x - fp.x, state.pos.z - fp.z);
      if (df < bestD) { bestD = df; best = { type: 'fire', hint: '烤烤火 · 按 E 或点这里' }; }
    }
    var dp = state.world.duangPos;
    if (dp) {
      var dd = Math.hypot(state.pos.x - dp.x, state.pos.z - dp.z);
      if (dd < bestD) {
        bestD = dd;
        best = {
          type: 'duang',
          hint: state.duangPower ? '再吃一颗神奇果 · 停下 duang duang' : '吃一颗神奇果 · 一直duang一duang'
        };
      }
    }
    // P3-B：图纸桌 / 家门
    if (state.house) {
      var hs = state.house.spots();
      if (hs && hs.table) {
        var dtb = Math.hypot(state.pos.x - hs.table.x, state.pos.z - hs.table.z);
        if (dtb < bestD) {
          bestD = dtb;
          var hb = state.save.house && SF.HouseLogic ? SF.HouseLogic.normalize(state.save.house).built : null;
          best = {
            type: 'blueprint',
            hint: hb ? '换个图纸改造房子 · 按 E 或点这里' : '看看图纸 · 盖一座小房子 · 按 E 或点这里'
          };
        }
      }
      if (hs && hs.door) {
        var hdr = Math.hypot(state.pos.x - hs.door.x, state.pos.z - hs.door.z);
        if (hdr < bestD) {
          bestD = hdr;
          best = { type: 'home', hint: '进屋歇歇 · 按 E 或点这里' };
        }
      }
    }
    // P2：小菜园 / 钓鱼点 / 秘密基地
    var spots = state.cozy && state.cozy.spots ? state.cozy.spots() : null;
    if (spots) {
      if (spots.fishing) {
        var fs = spots.fishing;
        var dfs = Math.hypot(state.pos.x - fs.x, state.pos.z - fs.z);
        if (dfs < bestD) {
          bestD = dfs;
          best = { type: 'fishing', yaw: fs.yaw, hint: '在栈桥边钓会儿鱼 · 按 E 或点这里' };
        }
      }
      if (spots.garden) {
        for (var gi = 0; gi < spots.garden.length; gi++) {
          var g = spots.garden[gi];
          var dg = Math.hypot(state.pos.x - g.x, state.pos.z - g.z);
          if (dg >= bestD || dg >= 1.3) continue;
          var pk = state.cozy.gardenPeek(gi);
          var gh = '这块地空着 · 按 E 种点菜';
          if (pk && pk.stage === 'growing') {
            gh = pk.cropName + ' 还在长 · 等一会儿（' + Math.ceil(pk.remaining) + ' 秒）';
          } else if (pk && pk.stage === 'ripe') {
            gh = '收获 ' + pk.cropName + ' · 按 E 或点这里';
          }
          bestD = dg;
          best = { type: 'garden', index: gi, hint: gh };
        }
      }
      if (spots.base) {
        var bp = spots.base;
        var db = Math.hypot(state.pos.x - bp.x, state.pos.z - bp.z);
        if (db < bestD) {
          var bi = state.cozy.baseInfo(state.wood);
          var bh;
          if (!bi.next) bh = '秘密基地搭好啦 · 看看图鉴';
          else bh = '搭秘密基地 · ' + bi.next.label + ' · 按 E 或点这里';
          bestD = db;
          best = { type: 'base', hint: bh };
        }
      }
    }
    // P3：空投物资箱
    if (state.airdrop && state.airdrop.cratePos) {
      var ac = state.airdrop.cratePos();
      if (ac) {
        var da = Math.hypot(state.pos.x - ac.x, state.pos.z - ac.z);
        if (da < bestD) {
          bestD = da;
          best = { type: 'airdrop', hint: '打开空投箱 · 按 E 或点这里' };
        }
      }
    }
    state.interact = best;
  }

  function doInteract() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    if (state.place === 'sea') { exitSea(); return; }
    if (state.place === 'interior') {
      var iti = state.interact;
      if (!iti) return;
      if (iti.type === 'homeDoor') exitInterior();
      else if (iti.type === 'homeBed') sleepInHouse();
      else if (iti.type === 'homeShelf') openCollect(false);
      return;
    }
    if (state.cinema) { exitCinema(); return; }
    if (state.fishing) {
      var fr = state.cozy ? state.cozy.fishAction() : null;
      if (!fr || !fr.ok) { cancelFishing(true); return; }
      if (fr.action === 'catch') {
        SF.Audio.sfx('pickup');
        floater('钓到 ' + fr.fishName + '！', state.pos.x, state.feetY + 1.4, state.pos.z, 'star');
        toast('钓到一条' + fr.fishName + '，记进图鉴啦');
        if (state.world) state.world.burstSparkle(state.pos.x, state.feetY + 0.9, state.pos.z, 8);
        state.fishing = false;
        syncCozySave();
        updateActButton();
        updateCollectUI();
        state.hintText = '';
        refreshHint(true);
      } else {
        SF.Audio.sfx('ui');
        floater('还没咬钩…', state.pos.x, state.feetY + 1.1, state.pos.z);
      }
      return;
    }
    var it = state.interact;
    if (!it) return;
    if (it.type === 'pier') enterCinema();
    else if (it.type === 'boat') enterSea();
    else if (it.type === 'horse') {
      state.world.rockHorse();
      SF.Audio.sfx('squeak');
      floater('嘎吱嘎吱～', state.pos.x, state.feetY + 1.0, state.pos.z);
      markFreeTask('horse');
    } else if (it.type === 'cat') {
      state.world.petCat();
      SF.Audio.sfx('meow');
      floater('喵～', state.pos.x, state.feetY + 1.0, state.pos.z);
      markFreeTask('cat');
    } else if (it.type === 'fire') {
      state.world.pokeCampfire();
      SF.Audio.sfx('ui');
      floater('暖烘烘～', state.pos.x, state.feetY + 1.0, state.pos.z);
      markFreeTask('fire');
    } else if (it.type === 'duang') {
      state.duangPower = !state.duangPower;
      var dp = state.world.duangPos;
      if (state.duangPower) {
        SF.Audio.sfx('magic');
        if (dp) state.world.burstSparkle(dp.x, dp.y + 0.65, dp.z, 14);
        state.world.burstSparkle(state.pos.x, state.feetY + 1.1, state.pos.z, 6);
        floater('duang duang！', state.pos.x, state.feetY + 1.3, state.pos.z, 'star');
        toast('吃了神奇果：整个人一直duang一duang～');
      } else {
        SF.Audio.sfx('ui');
        floater('力量收回啦', state.pos.x, state.feetY + 1.2, state.pos.z);
        toast('神奇力量收起来了，再吃一颗还能duang');
      }
    } else if (it.type === 'fishing') {
      startFishing(it);
    } else if (it.type === 'blueprint') {
      openBlueprint();
    } else if (it.type === 'home') {
      enterInterior();
    } else if (it.type === 'garden') {
      var gr = state.cozy ? state.cozy.gardenUse(it.index) : null;
      if (gr && gr.ok) {
        if (gr.action === 'plant') {
          SF.Audio.sfx('ui');
          floater('种下' + gr.cropName, state.pos.x, state.feetY + 1.1, state.pos.z);
          syncCozySave();
          updateCollectUI();
        } else if (gr.action === 'harvest') {
          SF.Audio.sfx('pickup');
          floater(gr.cropName + ' +1', state.pos.x, state.feetY + 1.15, state.pos.z, 'star');
          if (state.world) state.world.burstSparkle(state.pos.x, state.feetY + 0.7, state.pos.z, 6);
          syncCozySave();
          updateCollectUI();
        } else {
          SF.Audio.sfx('ui');
          floater('还要等 ' + Math.ceil(gr.remaining || 0) + ' 秒', state.pos.x, state.feetY + 1.1, state.pos.z);
        }
      }
      state.hintText = '';
      refreshHint(false);
    } else if (it.type === 'base') {
      var info = state.cozy ? state.cozy.baseInfo(state.wood) : null;
      if (!info) return;
      if (!info.next) { openCollect(false); return; }
      if (!info.canBuild) {
        SF.Audio.sfx('locked');
        toast(info.missing.join('，'));
        return;
      }
      var br = state.cozy.baseBuild(state.wood);
      if (br && br.ok) {
        state.wood -= br.cost.wood;
        SF.Audio.sfx('build');
        var bs = state.cozy.spots().base;
        var bsy = state.world.heightAt(bs.x, bs.z);
        if (state.world) {
          state.world.burstSparkle(bs.x, bsy + 1.0, bs.z, 16);
          state.world.burstDust(bs.x, bsy + 0.15, bs.z, 8);
        }
        floater('秘密基地 Lv.' + br.stage + ' · ' + br.label, bs.x, bsy + 1.9, bs.z, 'star');
        if (br.stage >= info.maxStage) {
          toast('秘密基地搭好啦！小岛又亮了一点');
          state.celebrate = Math.max(state.celebrate, 3.0);
          state.celebrateSpawn = 0.08;
          if (state.world && state.world.burstFirework) state.world.burstFirework(bs.x, bsy + 2.6, bs.z);
          if (state.world && state.world.setLitBoost) state.world.setLitBoost(1);
          SF.Audio.sfx('win');
        } else {
          toast('秘密基地搭起来啦：' + br.label);
        }
        syncCozySave();
        updateCollectUI();
        state.hintText = '';
        refreshHint(true);
      } else if (br) {
        SF.Audio.sfx('locked');
        toast(br.missing ? br.missing.join('，') : '材料还不够');
      }
    } else if (it.type === 'airdrop') {
      var ar = state.airdrop ? state.airdrop.open() : null;
      if (ar && ar.ok && ar.reward) {
        var rw = ar.reward;
        if (rw.type === 'wood') {
          state.wood += rw.n;
        } else if (state.cozy && state.cozy.grant) {
          state.cozy.grant(rw.type, rw.id, rw.n);
        }
        SF.Audio.sfx('pickup');
        floater('空投：' + rw.label, state.pos.x, state.feetY + 1.4, state.pos.z, 'star');
        toast('空投补给：' + rw.label);
        if (rw.type !== 'wood') syncCozySave();
        if (state.world && state.world.burstSparkle) {
          state.world.burstSparkle(state.pos.x, state.feetY + 0.8, state.pos.z, 8);
        }
        updateCollectUI();
        state.hintText = '';
        refreshHint(true);
      } else {
        SF.Audio.sfx('ui');
      }
    }
  }

  function enterCinema() {
    if (state.fishing) cancelFishing(true);
    var p = state.world.pierSeat;
    if (!p) return;
    state.job = null;
    state.hasGoal = false;
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    SF.Audio.chargeEnd();
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.cinema = { t: 0, seat: p };
    markFreeTask('sea');
    document.body.classList.add('cinema-mode');
    state.pos.set(p.x, 0, p.z);
    state.prevX = p.x;
    state.prevZ = p.z;
    state.feetY = p.y;
    state.floorY = p.y;
    state.grounded = true;
    state.vy = 0;
    state.yaw = p.yaw;
    state.speed = 0;
    state.moving = false;
    state.velx = 0;
    state.velz = 0;
    state.lastSafe = { x: p.x, z: p.z, y: p.y };
    state.char.reset(state.pos, p.y, p.yaw);
    state.camReady = false;
    state.hintText = '';
    refreshHint(true);
    SF.Audio.sfx('ui');
  }

  function exitCinema() {
    if (!state.cinema) return;
    var p = state.cinema.seat;
    state.cinema = null;
    document.body.classList.remove('cinema-mode');
    state.interact = null;
    state.hintText = '';
    // 起身回到岸上（栈桥入口），别把角色留在水面上的栈桥尽头
    if (p) {
      var ex = p.x - p.dirx * 3.0;
      var ez = p.z - p.dirz * 3.0;
      var h = state.world.heightAt(ex, ez);
      if (h >= 0) {
        state.pos.x = ex;
        state.pos.z = ez;
        state.prevX = ex;
        state.prevZ = ez;
        state.feetY = h;
        state.floorY = h;
        state.grounded = true;
        state.vy = 0;
        state.speed = 0;
        state.moving = false;
        state.velx = 0;
        state.velz = 0;
        state.lastSafe = { x: ex, z: ez, y: h };
        state.lastIsland = islandIndexOf(ex, ez);
        state.char.reset(state.pos, h, state.yaw);
      }
    }
    camTarget.set(state.pos.x, state.feetY + 0.66, state.pos.z);
    state.camReady = true;
    refreshHint(true);
  }

  function updateCinemaCamera(dt) {
    var c = state.cinema;
    var p = c.seat;
    var px = -p.dirz;
    var pz = p.dirx;
    var side = 2.5 + Math.sin(c.t * 0.12) * 0.55;
    var back = 2.9;
    var camY = p.y + 1.75 + Math.sin(c.t * 0.09) * 0.12;
    tmpV.set(p.x - p.dirx * back + px * side, camY, p.z - p.dirz * back + pz * side);
    camera.position.lerp(tmpV, 1 - Math.exp(-2.6 * dt));
    tmpV.set(p.x + p.dirx * 7.5, p.y + 0.25, p.z + p.dirz * 7.5);
    camera.lookAt(tmpV);
  }

  // ---------- 主循环 ----------
  function updatePlaying(dt) {
    var lv = state.level;
    if (!lv) return;
    if (state.phase === 'playing') state.time += dt;
    if (state.chopT > 0) {
      state.chopT = Math.max(0, state.chopT - dt);
      if (!state.chopHit && state.chopDur > 0 && state.chopDur - state.chopT >= SF.SWING.HIT_AT) {
        resolveChopHit();
      }
      if (state.chopT <= 0) {
        state.chopTree = null;
        state.chopHit = false;
        state.chopFree = false;
        if (state.swingQueued) {
          state.swingQueued = false;
          if (state.held === 'axe') freeSwing();
        }
      }
    }
    state.land = Math.max(0, state.land - dt * 5);
    if (state.dying > 0) {
      state.dying -= dt;
      if (state.dying <= 0) finishRespawn();
      return;
    }
    if (state.phase !== 'playing') return;
    if (state.cinema) {
      state.cinema.t += dt;
      state.interact = { type: 'stand', hint: '海风正好，慢慢看 · 点屏幕或按 E 起身' };
      if (joy.on) doInteract();
      return;
    }
    // 自由岛庆祝烟花（集齐星星 / 做完小事）
    if (state.celebrate > 0) {
      state.celebrate -= dt;
      state.celebrateSpawn -= dt;
      if (state.celebrateSpawn <= 0 && state.world) {
        state.celebrateSpawn = 0.26;
        var ca = Math.random() * Math.PI * 2;
        var cr = 2.2 + Math.random() * 4.2;
        var cfx = state.pos.x + Math.cos(ca) * cr;
        var cfz = state.pos.z + Math.sin(ca) * cr;
        var cfy = state.feetY + 3.0 + Math.random() * 2.4;
        state.world.burstFirework(cfx, cfy, cfz);
      }
    }

    var axis = inputAxis();
    if (state.fishing && axis.on) cancelFishing(true);
    if (axis.on) {
      cancelJobForManual();
    } else {
      updateJob(dt);
    }

    // 蓄力
    if (state.charging) {
      state.charge = Math.min(1, state.charge + dt * state.preset.chargeRate / SF.JUMP.CHARGE_TIME);
      SF.Audio.chargeUpdate(state.charge);
    }
    // 手机按住【砍】连劈：一次按住自动接下一刀，松手后这一刀收势为止
    if (actHold.on) {
      if (state.held !== 'axe') actHold.on = false;
      else if (!state.charging && state.chopT <= 0 && !state.fishing) freeSwing();
    }

    // 期望方向
    var wishx = 0;
    var wishz = 0;
    if (!state.charging) {
      if (axis.on) {
        var w = camDirFromKeys(axis);
        wishx = w.x * axis.mag;
        wishz = w.z * axis.mag;
      } else if (state.hasGoal) {
        var gx = state.goal.x - state.pos.x;
        var gz = state.goal.z - state.pos.z;
        var gl = Math.hypot(gx, gz);
        if (gl < 0.14) {
          state.hasGoal = false;
        } else {
          wishx = gx / gl;
          wishz = gz / gl;
        }
      }
    }

    if (state.grounded) {
      var sp = state.preset.speed;
      var moved = false;
      if (wishx !== 0 || wishz !== 0) {
        var nx = state.pos.x + wishx * sp * dt;
        var nz = state.pos.z + wishz * sp * dt;
        var rad = Math.hypot(nx, nz);
        if (rad > lv.worldLimit) {
          nx *= lv.worldLimit / rad;
          nz *= lv.worldLimit / rad;
        }
        var movedStep = tryGroundMove(nx, nz);
        moved = movedStep;
        if (!movedStep && state.hasGoal && !state.job) state.hasGoal = false;
      }
      if (state.grounded) {
        // 站在这块地上，更新安全点
        if (state.floorY >= 0) {
          state.lastSafe.x = state.pos.x;
          state.lastSafe.z = state.pos.z;
          state.lastSafe.y = state.floorY;
        }
        var mx = state.pos.x - state.prevX;
        var mz = state.pos.z - state.prevZ;
        var md = Math.hypot(mx, mz);
        if (md > 0.0008) state.yaw = dampAngle(state.yaw, Math.atan2(mx, mz), 10, dt);
        state.lastIsland = islandIndexOf(state.pos.x, state.pos.z);
      } else {
        // 刚走出边缘，开始下落
        state.vy = 0;
      }
    } else {
      // 空中
      var J = SF.JUMP;
      state.vy -= J.GRAVITY * dt;
      state.feetY += state.vy * dt;
      var airx = 0;
      var airz = 0;
      if (!state.charging && axis.on) {
        var w2 = camDirFromKeys(axis);
        airx = w2.x * axis.mag * state.airSpeed;
        airz = w2.z * axis.mag * state.airSpeed;
      } else {
        airx = state.airX * state.airSpeed;
        airz = state.airZ * state.airSpeed;
      }
      var anx = state.pos.x + airx * dt;
      var anz = state.pos.z + airz * dt;
      var arad = Math.hypot(anx, anz);
      if (arad > lv.worldLimit) {
        anx *= lv.worldLimit / arad;
        anz *= lv.worldLimit / arad;
      }
      var nh = state.world.heightAt(anx, anz);
      if (nh > state.feetY + 0.05) {
        // 撞高台侧面：水平被挡
      } else {
        state.pos.x = anx;
        state.pos.z = anz;
      }
      var hNow = state.world.heightAt(state.pos.x, state.pos.z);
      if (state.vy <= 0 && hNow >= 0 && state.feetY <= hNow) {
        // 落地
        state.feetY = hNow;
        state.floorY = hNow;
        state.grounded = true;
        state.vy = 0;
        var landIdx = islandIndexOf(state.pos.x, state.pos.z);
        if (state.lastIsland >= 0 && landIdx >= 0 && landIdx !== state.lastIsland) markFreeTask('island');
        state.lastIsland = landIdx;
        state.land = 1.35;
        state.char.landOn(hNow);
        state.world.burstDust(state.pos.x, hNow, state.pos.z, 8);
        state.world.burstSparkle(state.pos.x, hNow + 0.2, state.pos.z, 3);
        SF.Audio.sfx('land');
      } else if (hNow < 0 && state.feetY <= SF.WATER_SURFACE) {
        splash();
        return;
      }
    }

    // 速度/朝向/移动标记
    var movedX = state.pos.x - state.prevX;
    var movedZ = state.pos.z - state.prevZ;
    var movedD = Math.hypot(movedX, movedZ);
    state.speed = dt > 0 ? movedD / dt : 0;
    state.moving = state.grounded && state.speed > 0.25;
    state.velx = dt > 0 ? movedX / dt : 0;
    state.velz = dt > 0 ? movedZ / dt : 0;
    state.prevX = state.pos.x;
    state.prevZ = state.pos.z;
    if (state.moving || !state.grounded) {
      // 空中也保持面向
    }

    // 自由岛互动点
    if (state.fishing) {
      state.interact = null;
    } else {
      updateFreeInteract();
      if (state.world.catPos && state.freeTasks && !state.freeTasks.cat &&
        Math.hypot(state.pos.x - state.world.catPos.x, state.pos.z - state.world.catPos.z) < 2.1) {
        markFreeTask('cat');
      }
    }

    // 收集
    var picked = state.world.updateLogs(dt, state.pos.x, state.pos.z, state.feetY, true);
    if (picked > 0) {
      state.wood += picked;
      SF.Audio.sfx('pickup');
      floater('木头 +' + picked, state.pos.x, state.feetY + 1.3, state.pos.z, 'wood');
    }
    var got = state.world.collectStars(state.pos.x, state.feetY + 0.7, state.pos.z);
    if (got.length > 0) {
      state.stars += got.length;
      SF.Audio.sfx('star');
      floater('★ +' + got.length, state.pos.x, state.feetY + 1.5, state.pos.z, 'star');
      if (state.stars >= lv.stars.length && !state.freeStarDone) startFreeStarCelebration();
    }
  }

  function tryGroundMove(nx, nz) {
    var lv = state.level;
    var curY = state.floorY;
    var ox = state.pos.x;
    var oz = state.pos.z;
    var res = attemptGroundStep(ox, oz, nx, nz, curY);
    if (res.ok) {
      var movedNow = Math.hypot(res.nx - ox, res.nz - oz) > 0.0005;
      applyGroundStep(res);
      return movedNow;
    }
    // 沿岸滑动：先试 x，再试 z
    var r1 = attemptGroundStep(ox, oz, nx, oz, curY);
    if (r1.ok) {
      applyGroundStep(r1);
      return Math.abs(r1.nx - ox) > 0.0005;
    }
    var r2 = attemptGroundStep(ox, oz, ox, nz, curY);
    if (r2.ok) {
      applyGroundStep(r2);
      return Math.abs(r2.nz - oz) > 0.0005;
    }
    return false;
  }

  function attemptGroundStep(fromX, fromZ, nx, nz, curY) {
    var h = state.world.heightAt(nx, nz);
    if (h < 0) return { ok: false, h: h };
    if (h > curY + SF.MAX_STEP) return { ok: false, h: h };
    return { ok: true, h: h, nx: nx, nz: nz };
  }

  function applyGroundStep(r) {
    state.pos.x = r.nx;
    state.pos.z = r.nz;
    if (r.h < state.floorY - SF.MAX_STEP) {
      // 走出台沿：进入下落
      state.floorY = r.h;
      state.grounded = false;
      state.vy = 0;
    } else {
      state.floorY = r.h;
      state.feetY = r.h;
    }
  }

  function updateMenu(dt) {
    state.menuTime += dt;
    var lv = state.level;
    if (!lv) return;
    state.world.update(dt, state.menuTime, null);
    if (state.house) state.house.update(dt, state.menuTime, null);
    state.char.update(dt, idleCharState());
    // 镜头慢绕
    var ang = state.menuTime * 0.08 + 0.6;
    var rad = 19.5;
    var h = 6.8;
    camera.position.set(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
    camera.lookAt(0, 0.6, 0);
    state.camReady = false;
    applyEnvironment(SF.timePalette(0.22));
  }

  function applyEnvironment(pal) {
    var lx = Math.cos(pal.lightEl) * Math.sin(pal.lightAz);
    var ly = Math.sin(pal.lightEl);
    var lz = Math.cos(pal.lightEl) * Math.cos(pal.lightAz);
    hemi.color.setRGB(pal.hemiSky[0], pal.hemiSky[1], pal.hemiSky[2], THREE.SRGBColorSpace);
    hemi.groundColor.setRGB(pal.hemiGround[0], pal.hemiGround[1], pal.hemiGround[2], THREE.SRGBColorSpace);
    hemi.intensity = pal.hemiInt;
    sun.color.setRGB(pal.lightColor[0], pal.lightColor[1], pal.lightColor[2], THREE.SRGBColorSpace);
    sun.intensity = pal.lightInt;
    sun.position.set(state.pos.x + lx * 18, state.feetY + Math.max(0.8, ly * 18), state.pos.z + lz * 18);
    sunTarget.position.set(state.pos.x, state.feetY + 0.4, state.pos.z);
    scene.fog.color.setRGB(pal.fog[0], pal.fog[1], pal.fog[2], THREE.SRGBColorSpace);
    if (state.world) state.world.setPalette(pal);
  }

  function updateCamera(dt) {
    var lookY = state.feetY + 0.66;
    lookAt.set(state.pos.x, lookY, state.pos.z);
    if (!state.camReady) camTarget.copy(lookAt);
    else camTarget.lerp(lookAt, 1 - Math.exp(-10 * dt));
    var horiz = Math.cos(state.cam.pitch) * state.cam.dist;
    camDesired.set(
      camTarget.x + Math.sin(state.cam.yaw) * horiz,
      camTarget.y + Math.sin(state.cam.pitch) * state.cam.dist,
      camTarget.z + Math.cos(state.cam.yaw) * horiz
    );
    var minY = (state.level ? state.feetY + 0.25 : 0.35);
    if (camDesired.y < minY) camDesired.y = minY;
    // 镜头遮挡：角色与镜头之间隔着高台/山崖/树冠时，把镜头收近到遮挡物之前
    if (state.world && state.level) {
      var ox = camTarget.x, oy = camTarget.y, oz = camTarget.z;
      var odx = camDesired.x - ox, ody = camDesired.y - oy, odz = camDesired.z - oz;
      var full = Math.hypot(odx, ody, odz);
      if (full > 0.01) {
        var oSteps = Math.ceil(full / 0.22);
        var hitT = 1;
        for (var oi = 2; oi <= oSteps; oi++) {
          var ot = oi / oSteps;
          var opx = ox + odx * ot;
          var opy = oy + ody * ot;
          var opz = oz + odz * ot;
          var blocked = false;
          var oh = state.world.heightAt(opx, opz);
          if (oh > -0.5 && oh + 0.18 > opy) blocked = true;
          if (!blocked) {
            var otrees = state.world.trees;
            for (var oti = 0; oti < otrees.length; oti++) {
              var otr = otrees[oti];
              if (!otr.alive) continue;
              if (opy < otr.groundY + 0.45 || opy > otr.groundY + 2.65) continue;
              var otdx = opx - otr.x, otdz = opz - otr.z;
              if (otdx * otdx + otdz * otdz < 0.9 * 0.9) { blocked = true; break; }
            }
          }
          if (blocked) {
            hitT = Math.max(0.12, (oi - 1.4) / oSteps);
            break;
          }
        }
        if (hitT < 1) camDesired.set(ox + odx * hitT, oy + ody * hitT, oz + odz * hitT);
      }
    }
    if (!state.camReady) {
      camera.position.copy(camDesired);
      state.camReady = true;
    } else {
      camera.position.lerp(camDesired, 1 - Math.exp(-10 * dt));
    }
    camera.lookAt(camTarget);
  }

  function frame() {
    var rawDt = Math.min(clock.getDelta() || 0.016, 0.05);
    if (state.paused) {
      drawFrame();
      requestAnimationFrame(frame);
      return;
    }
    if (state.phase === 'menu') {
      updateMenu(rawDt);
      drawFrame();
      requestAnimationFrame(frame);
      return;
    }
    if (state.place === 'interior') {
      updateInterior(rawDt);
      drawFrame();
      requestAnimationFrame(frame);
      return;
    }
    if (state.place === 'sea') {
      updateSeaRun(rawDt);
      drawFrame();
      requestAnimationFrame(frame);
      return;
    }
    var dt = rawDt;
    if (state.hitstop > 0) {
      state.hitstop -= rawDt;
      dt = rawDt * 0.12;
    }
    updatePlaying(dt);
    if (!state.world) {
      requestAnimationFrame(frame);
      return;
    }
    var worldEvents = state.world.update(dt, state.time + state.menuTime, state);
    if (state.house) state.house.update(dt, state.time + state.menuTime, state);
    if (worldEvents && worldEvents.length && state.phase === 'playing') {
      for (var wei = 0; wei < worldEvents.length; wei++) {
        if (worldEvents[wei] === 'mushroom') SF.Audio.sfx('boing');
        else if (worldEvents[wei] === 'sign') SF.Audio.sfx('creak');
      }
    }
    // P2 模块（菜园/钓鱼/基地）每帧推进 + 事件
    var cozyEvents = state.cozy ? state.cozy.update(dt, state.time + state.menuTime, state) : null;
    if (cozyEvents && cozyEvents.length && state.phase === 'playing') {
      for (var cei = 0; cei < cozyEvents.length; cei++) {
        var ce = cozyEvents[cei];
        if (!ce) continue;
        if (ce.type === 'fish-bite') {
          SF.Audio.sfx('boing');
          floater('咬钩啦！', state.pos.x, state.feetY + 1.5, state.pos.z, 'star');
          state.hintText = '';
          refreshHint(true);
        } else if (ce.type === 'fish-missed') {
          SF.Audio.sfx('locked');
          floater('鱼儿跑掉了…', state.pos.x, state.feetY + 1.2, state.pos.z);
        }
      }
    }
    // P3 空投：小飞机 / 物资箱
    var airdropEvents = state.airdrop ? state.airdrop.update(dt, state.time + state.menuTime, state) : null;
    if (airdropEvents && airdropEvents.length && state.phase === 'playing') {
      for (var aei = 0; aei < airdropEvents.length; aei++) {
        var ae = airdropEvents[aei];
        if (!ae) continue;
        if (ae.type === 'plane-start') {
          SF.Audio.sfx('plane');
          toast('嗡嗡——有小飞机飞过小岛！');
        } else if (ae.type === 'drop') {
          SF.Audio.sfx('ui');
          floater('空投！', ae.x, 3.0, ae.z, 'star');
        } else if (ae.type === 'crate-landed') {
          SF.Audio.sfx('land');
          toast('空投物资落地啦，去看看！');
          var acy = state.world ? state.world.heightAt(ae.x, ae.z) : 0;
          floater('物资箱', ae.x, acy + 1.3, ae.z, 'star');
        }
      }
    }

    // 角色
    var charState = {
      pos: state.pos,
      feetY: state.feetY,
      yaw: state.yaw,
      speed: state.speed,
      velx: state.velx,
      velz: state.velz,
      moving: state.moving,
      grounded: state.grounded,
      preset: state.preset,
      charging: state.charging,
      charge: state.charge,
      chop: state.chopT > 0 && state.chopDur > 0 ? 1 - state.chopT / state.chopDur : -1,
      swingStyle: state.swingStyle,
      swingVar: state.swingVar,
      holdingAxe: state.held === 'axe',
      land: state.land,
      dip: state.charging ? 0.9 * state.charge : 0,
      vy: state.vy,
      duangPower: state.duangPower
    };
    state.char.update(dt, charState);
    if (state.cinema) {
      updateCinemaCamera(rawDt);
    } else {
      updateCamera(rawDt);
    }
    pulseChargeUI();
    refreshHint(false);
    updateHUD();
    updateLandPreview();

    // 点地圈
    if (tapRingLife > 0) {
      tapRingLife -= rawDt;
      tapRing.material.opacity = Math.max(0, tapRingLife / 0.5) * 0.8;
      tapRing.scale.setScalar(1 + (0.5 - tapRingLife) * 1.2);
      if (tapRingLife <= 0) tapRing.visible = false;
    }

    // 昼夜调色板：300s 走完一圈
    if (state.phase === 'playing') state.tod = (state.tod + rawDt / 300) % 1;
    applyEnvironment(SF.timePalette(state.tod));

    drawFrame();
    requestAnimationFrame(frame);
  }

  function onResize() {
    applyOrient();
    camera.aspect = view.w / view.h;
    camera.updateProjectionMatrix();
    if (state.interior) state.interior.resize(view.w / view.h);
    if (state.boatRun) state.boatRun.resize(view.w / view.h);
    renderer.setSize(view.w, view.h);
    resetJoy();
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', function () { setTimeout(onResize, 150); });

  // ---------- 启动 ----------
  function boot() {
    applyOrient();
    SF.Audio._mutedBeforeInit(state.save.muted);
    applyMute();
    bindButtons();
    bindCanvas();
    bindJoystick();
    syncMenuMuteText();
    updateFreeCardUI();
    buildMenuWorld();
    state.phase = 'menu';
    $('overlayStart').classList.remove('hidden');
    clock.getDelta();
    requestAnimationFrame(frame);
  }

  // ---------- 调试/测试口（沿用 __sticky 名字）----------
  window.__sticky = {
    startLevel: startLevel,
    restart: restartLevel,
    backToMenu: backToMenu,
    setPreset: applyPreset,
    pressAct: pressAct,
    interact: doInteract,
    pressDrop: pressDrop,
    startCharge: startCharge,
    endCharge: endCharge,
    teleport: function (x, z) {
      if (!state.world) return false;
      if (state.place === 'interior') exitInterior();
      if (state.place === 'sea') exitSea();
      var h = state.world.heightAt(x, z);
      if (h < 0) return false;
      state.pos.x = x; state.pos.z = z;
      state.prevX = x; state.prevZ = z;
      state.floorY = h; state.feetY = h;
      state.grounded = true; state.vy = 0;
      state.job = null; state.hasGoal = false;
      state.charging = false; state.charge = 0;
      state.landing = null; landPreview.visible = false;
      state.chopT = 0; state.chopTree = null; state.chopHit = false;
      state.chopFree = false; state.swingQueued = false;
      state.cinema = null; state.interact = null;
      if (state.fishing) {
        state.fishing = false;
        if (state.cozy && state.cozy.fishCancel) state.cozy.fishCancel();
      }
      document.body.classList.remove('cinema-mode');
      state.dying = 0;
      state.char.setVisible(true);
      state.char.reset(state.pos, h, state.yaw);
      state.lastSafe = { x: x, z: z, y: h };
      state.lastIsland = islandIndexOf(x, z);
      state.camReady = false;
      return true;
    },
    setYaw: function (a) { state.yaw = a; },
    setTod: function (t) { state.tod = t; },
    setCamera: function (yaw, pitch, dist) {
      if (yaw !== undefined) state.cam.yaw = yaw;
      if (pitch !== undefined) state.cam.pitch = pitch;
      if (dist !== undefined) state.cam.dist = dist;
      state.camReady = false;
    },
    getState: function () {
      return {
        phase: state.phase, paused: state.paused, level: state.levelId,
        pos: { x: state.pos.x, z: state.pos.z },
        feetY: state.feetY, floorY: state.floorY, grounded: state.grounded,
        yaw: state.yaw, preset: state.presetIndex, charging: state.charging,
        charge: state.charge, wood: state.wood,
        stars: state.stars, held: state.held, time: state.time,
        job: state.job ? state.job.type : null, dying: state.dying,
        free: true, cinema: !!state.cinema, fishing: !!state.fishing,
        collectOpen: !!state.collectOpen,
        interact: state.interact ? state.interact.type : null,
        interactIndex: state.interact && state.interact.index !== undefined ? state.interact.index : null,
        swinging: state.chopT > 0,
        tod: state.tod,
        cam: { yaw: state.cam.yaw, pitch: state.cam.pitch, dist: state.cam.dist },
        joy: { on: joy.on, x: joy.x, y: joy.y },
        preview: state.landing ? { x: state.landing.x, z: state.landing.z, y: state.landing.y, water: state.landing.water } : null,
        freeTasks: Object.assign({}, state.freeTasks),
        freeStarDone: state.freeStarDone,
        duangPower: !!state.duangPower,
        place: state.place,
        blueprintOpen: !!state.blueprintOpen,
        house: houseInfo().built,
        camActual: Math.round(camera.position.distanceTo(camTarget) * 100) / 100,
        decor: state.world && state.world.decorCounts ? { mushroom: state.world.decorCounts.mushroom, sign: state.world.decorCounts.sign } : null,
        terrain: state.world && state.level ? SF.terrainHeight(state.level, state.pos.x, state.pos.z) : -999,
        cozy: state.cozy && state.cozy.getState ? state.cozy.getState() : null,
        airdrop: state.airdrop && state.airdrop.getState ? state.airdrop.getState() : null,
        boat: state.boatRun && state.boatRun.getState ? state.boatRun.getState() : null
      };
    },
    getSave: function () { return JSON.parse(JSON.stringify(state.save)); },
    freeSpots: function () {
      if (!state.world) return null;
      return {
        pier: state.world.pierSeat || null,
        horse: state.world.horsePos || null,
        cat: state.world.catPos || null,
        fire: state.world.campfirePos || null,
        duang: state.world.duangPos || null,
        mushrooms: state.world.mushroomSpots ? state.world.mushroomSpots() : [],
        sign: state.world.signPos || null,
        garden: state.cozy && state.cozy.spots ? state.cozy.spots().garden : [],
        fishing: state.cozy && state.cozy.spots ? state.cozy.spots().fishing : null,
        base: state.cozy && state.cozy.spots ? state.cozy.spots().base : null,
        house: state.house && state.house.spots ? state.house.spots() : null,
        boat: SF.BoatLogic && state.world ? SF.BoatLogic.boardingSpot(state.world.pierSeat) : null
      };
    },
    cozySpots: function () { return state.cozy && state.cozy.spots ? state.cozy.spots() : null; },
    cozyGrow: function () { return state.cozy && state.cozy.debugGrow ? state.cozy.debugGrow() : null; },
    cozyBite: function () { if (state.cozy && state.cozy.debugBite) state.cozy.debugBite(); state.hintText = ''; refreshHint(true); },
    giveWood: function (n) { state.wood = Math.max(0, state.wood + (Number(n) || 0)); state.hintText = ''; refreshHint(false); return state.wood; },
    airdropNow: function () {
      if (state.airdrop && state.airdrop.forceSpawn) state.airdrop.forceSpawn();
      state.hintText = '';
      refreshHint(true);
      return state.airdrop && state.airdrop.getState ? state.airdrop.getState() : null;
    },
    airdropPos: function () { return state.airdrop && state.airdrop.cratePos ? state.airdrop.cratePos() : null; },
    openCollect: function () { openCollect(false); },
    closeCollect: closeCollect,
    openBlueprint: openBlueprint,
    closeBlueprint: function () { closeBlueprint(); },
    buildHouse: tryBuildHouse,
    houseInfo: houseInfo,
    houseSpots: function () { return state.house && state.house.spots ? state.house.spots() : null; },
    enterHouse: function () { return enterInterior(); },
    exitHouse: function () { exitInterior(); },
    interiorState: function () { return state.interior && state.interior.getState ? state.interior.getState() : null; },
    interiorWalkTo: function (id) { return state.interior && state.interior.walkToSpot ? state.interior.walkToSpot(id) : false; },
    interiorTap: function (x, y) { return state.interior && state.interior.tap ? state.interior.tap({ x: x, y: y }, view.w, view.h) : null; },
    enterBoat: function () { return enterSea(); },
    exitBoat: function () { exitSea(); },
    boatState: function () { return state.boatRun && state.boatRun.getState ? state.boatRun.getState() : null; },
    boatPut: function (lane, dist) { return state.boatRun && state.boatRun.debugPut ? state.boatRun.debugPut(lane, dist) : null; },
    boatSpots: function () { return SF.BoatLogic && state.world ? SF.BoatLogic.boardingSpot(state.world.pierSeat) : null; },
    giveCrop: function (id, n) {
      var c = Number(n) || 1;
      if (state.cozy && state.cozy.grant) state.cozy.grant('crop', id, c);
      syncCozySave();
      updateCollectUI();
      return state.cozy && state.cozy.getState ? state.cozy.getState().crops : null;
    },
    giveFish: function (id, n) {
      var c = Number(n) || 1;
      if (state.cozy && state.cozy.grant) state.cozy.grant('fish', id, c);
      syncCozySave();
      updateCollectUI();
      return state.cozy && state.cozy.getState ? state.cozy.getState().fish : null;
    },
    terrainHeight: function (x, z) { return state.world ? state.world.heightAt(x, z) : -999; },
    worldToScreen: function (x, y, z) {
      tmpV.set(x, y, z).project(camera);
      return {
        x: (tmpV.x * 0.5 + 0.5) * view.w,
        y: (-tmpV.y * 0.5 + 0.5) * view.h
      };
    },
    viewInfo: function () {
      return {
        w: view.w, h: view.h, rot: view.rot, landscape: view.landscape,
        narrow: view.narrow, orient: orientPref,
        pw: window.innerWidth, ph: window.innerHeight
      };
    },
    // 逻辑坐标 → 物理 clientX/clientY（强制旋转时测试/调试点屏幕用）
    logicalToClient: function (x, y) {
      if (view.rot === 'cw') return { x: view.pw - y, y: x };
      if (view.rot === 'ccw') return { x: y, y: view.ph - x };
      return { x: x, y: y };
    },
    setOrient: function (pref) {
      orientPref = pref === 'landscape' || pref === 'portrait' ? pref : 'auto';
      try {
        if (orientPref === 'auto') window.localStorage.removeItem(ORIENT_KEY);
        else window.localStorage.setItem(ORIENT_KEY, orientPref);
      } catch (e) { /* ignore */ }
      activePointers.clear();
      state.pinch = null;
      resetJoy();
      resetActHold();
      if (state.charging) cancelCharge();
      onResize();
    },
    charState: function () {
      return {
        holdingAxe: state.held === 'axe',
        x: state.pos.x, z: state.pos.z, y: state.feetY,
        duang: state.char && state.char.duangInfo ? state.char.duangInfo() : null
      };
    },
    rendererInfo: function () { return renderer.info && renderer.info.render ? renderer.info.render : null; }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
