// 黏脚小岛 · P3-B 图纸造房 + 小屋室内（另一个小世界）
// - SF.HouseLogic：纯数据 + 状态（不依赖 THREE，node vm 可直接单测）
// - SF.createHouse(scene, world, level, savedHouse)：岛上的建房点 + 3 款图纸外观
// - SF.createInterior(blueprintId, opts)：进屋后的独立小房间（独立 scene/camera）
// 口径：休闲的鲁宾孙漂流记，一点点能玩；室内家具固定展示位，不做自由摆放/沙盒。
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  // ============================================================
  // 一、数据表 + 纯逻辑（SF.HouseLogic）
  // ============================================================
  // 建房点兜底（正常情况下用 SF.FREE.house）
  var HOUSE_SPOT = { x: -8.8, z: -1.8 };

  var CROP_LABELS = { carrot: '胡萝卜', strawberry: '草莓', pumpkin: '南瓜' };
  var FISH_LABELS = { sardine: '小沙丁', clown: '小丑鱼', puffer: '河豚', moonfish: '月光鱼' };

  // 3 张图纸：每张固定外观 + 固定材料；建好之后可以免费换图纸改造（不用重新备料）
  var BLUEPRINTS = [
    {
      id: 'cabin', name: '小木屋', tagline: '原木色的小木屋，窗台种着小花',
      cost: { wood: 5, crops: { carrot: 1, strawberry: 1 }, fish: {} },
      theme: {
        wall: 0xe9c58f, wallDark: 0xc9985f, trim: 0xfae9c6, base: 0x9d968a,
        roof: 0xb85a44, roofEdge: 0x8e3f30, door: 0x8b5a38, floor: 0xbb8a58, floorAlt: 0xa87a4b,
        bed: 0xc74f45, rug: 0xf0c27a, accent: 0xe8694f, curtain: 0xf6d9a8,
        shelf: 0x8b5a3c, window: 0xffdf8a, bg: 0x4a3629, lamp: 0xffc978
      }
    },
    {
      id: 'mushroom', name: '蘑菇屋', tagline: '红伞白点的大蘑菇，圆滚滚的',
      cost: { wood: 4, crops: { pumpkin: 2 }, fish: {} },
      theme: {
        wall: 0xf3e6cf, wallDark: 0xd8c3a1, trim: 0xfff6e4, base: 0xb5aa97,
        roof: 0xd9534a, roofEdge: 0xb33f38, door: 0x9a6b3f, floor: 0xc9a271, floorAlt: 0xb78f60,
        bed: 0x7fae5b, rug: 0xf3b4a8, accent: 0xe86a5a, curtain: 0xffe9d6,
        shelf: 0xa0754a, window: 0xffe7a0, bg: 0x43312b, lamp: 0xffcf8a
      }
    },
    {
      id: 'seaside', name: '海风小屋', tagline: '蓝白相间，门口挂着贝壳风铃',
      cost: { wood: 5, crops: {}, fish: { sardine: 1, clown: 1 } },
      theme: {
        wall: 0xdfeef2, wallDark: 0xb7d4dd, trim: 0xffffff, base: 0xa8b6b8,
        roof: 0x4f8db8, roofEdge: 0x3b6f94, door: 0x5b8fa8, floor: 0xcdb690, floorAlt: 0xbba47d,
        bed: 0x6fa9c9, rug: 0xbfe3e8, accent: 0x4f93b8, curtain: 0xf5fbff,
        shelf: 0x6d8e9d, window: 0xfff0b8, bg: 0x2e3a42, lamp: 0xffd493
      }
    }
  ];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function getBlueprint(id) {
    for (var i = 0; i < BLUEPRINTS.length; i++) {
      if (BLUEPRINTS[i].id === id) return BLUEPRINTS[i];
    }
    return null;
  }

  function houseSpot(level) {
    var h = level && level.house;
    if (h && isNum(h.x) && isNum(h.z)) return { x: h.x, z: h.z };
    return { x: HOUSE_SPOT.x, z: HOUSE_SPOT.z };
  }

  // 存档容错：坏 id/非对象一律当没盖
  function normalize(saved) {
    var out = { built: null };
    if (saved && typeof saved === 'object' && typeof saved.built === 'string' && getBlueprint(saved.built)) {
      out.built = saved.built;
    }
    return out;
  }

  function countMap(map, id) {
    if (!map || typeof map !== 'object') return 0;
    var n = map[id];
    return (isNum(n) && n > 0) ? Math.floor(n) : 0;
  }

  // 缺什么料（木头 + 指定菜/鱼），用来给图鉴/卡片提示
  function missingFor(cost, wood, stock) {
    var missing = [];
    var w = isNum(wood) ? Math.floor(wood) : 0;
    if (cost.wood > 0 && w < cost.wood) missing.push('木头还差 ' + (cost.wood - w) + ' 根');
    var id, need, have;
    if (cost.crops) {
      for (id in cost.crops) {
        if (!Object.prototype.hasOwnProperty.call(cost.crops, id)) continue;
        need = cost.crops[id];
        have = countMap(stock && stock.crops, id);
        if (have < need) missing.push((CROP_LABELS[id] || id) + '还差 ' + (need - have) + ' 个');
      }
    }
    if (cost.fish) {
      for (id in cost.fish) {
        if (!Object.prototype.hasOwnProperty.call(cost.fish, id)) continue;
        need = cost.fish[id];
        have = countMap(stock && stock.fish, id);
        if (have < need) missing.push((FISH_LABELS[id] || id) + '还差 ' + (need - have) + ' 条');
      }
    }
    return missing;
  }

  function costText(cost) {
    var parts = [];
    if (cost.wood > 0) parts.push('木头 ' + cost.wood);
    var id;
    if (cost.crops) {
      for (id in cost.crops) {
        if (Object.prototype.hasOwnProperty.call(cost.crops, id)) parts.push((CROP_LABELS[id] || id) + ' ' + cost.crops[id]);
      }
    }
    if (cost.fish) {
      for (id in cost.fish) {
        if (Object.prototype.hasOwnProperty.call(cost.fish, id)) parts.push((FISH_LABELS[id] || id) + ' ' + cost.fish[id]);
      }
    }
    return parts.length ? parts.join(' · ') : '不用材料';
  }

  // 图纸列表（给 UI 用）：没盖过要看材料够不够；盖过之后对应图纸高亮，换图纸免费
  function list(wood, stock, saved) {
    var cur = normalize(saved).built;
    var built = !!cur;
    var out = [];
    for (var i = 0; i < BLUEPRINTS.length; i++) {
      var b = BLUEPRINTS[i];
      var missing = built ? [] : missingFor(b.cost, wood, stock);
      out.push({
        id: b.id,
        name: b.name,
        tagline: b.tagline,
        cost: b.cost,
        costText: costText(b.cost),
        theme: b.theme,
        isBuilt: cur === b.id,
        freeSwitch: built && cur !== b.id,
        affordable: built || missing.length === 0,
        missing: missing
      });
    }
    return out;
  }

  function info(saved, wood, stock) {
    var n = normalize(saved);
    var def = n.built ? getBlueprint(n.built) : null;
    return {
      built: n.built,
      blueprint: def,
      list: list(wood, stock, n)
    };
  }

  // 盖房子 / 换图纸：只改 saved.built；材料由调用方按返回值扣（cozy.pay + state.wood）
  // 第一次盖：要验齐木头+菜+鱼，缺料不扣；盖好之后换图纸免费（不重复收料）
  function build(saved, id, wood, stock) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      return { ok: false, missing: ['存档不可用'], built: null };
    }
    var def = getBlueprint(id);
    if (!def) return { ok: false, missing: ['没有这张图纸'], built: null };
    var cur = normalize(saved).built;
    if (cur === id) return { ok: false, same: true, missing: [], built: cur, blueprint: def };
    if (cur) {
      saved.built = id;
      return { ok: true, free: true, built: id, blueprint: def, cost: def.cost, missing: [] };
    }
    var missing = missingFor(def.cost, wood, stock);
    if (missing.length) return { ok: false, missing: missing, built: null, blueprint: def };
    saved.built = id;
    return { ok: true, free: false, built: id, blueprint: def, cost: def.cost, missing: [] };
  }

  var HouseLogic = {
    BLUEPRINTS: BLUEPRINTS,
    get: getBlueprint,
    spot: houseSpot,
    normalize: normalize,
    missingFor: missingFor,
    costText: costText,
    list: list,
    info: info,
    build: build,
    serialize: function (saved) { return normalize(saved); },
    countMap: countMap
  };
  SF.HouseLogic = HouseLogic;

  // ============================================================
  // 二、视觉小工具（外部/室内都用）
  // ============================================================
  function destroyGroup(g) {
    if (!g) return;
    var geos = [], mats = [], seenG = [], seenM = [];
    g.traverse(function (o) {
      if (o.geometry && seenG.indexOf(o.geometry) < 0) { seenG.push(o.geometry); geos.push(o.geometry); }
      if (o.material) {
        var ms = Array.isArray(o.material) ? o.material : [o.material];
        for (var i = 0; i < ms.length; i++) {
          if (ms[i] && seenM.indexOf(ms[i]) < 0) { seenM.push(ms[i]); mats.push(ms[i]); }
        }
      }
    });
    for (var j = 0; j < geos.length; j++) { try { geos[j].dispose(); } catch (e) { /* ignore */ } }
    for (var k = 0; k < mats.length; k++) {
      try {
        var m = mats[k];
        if (m.map && m.map.dispose) m.map.dispose();
        m.dispose();
      } catch (e1) { /* ignore */ }
    }
    if (g.parent) g.parent.remove(g);
  }

  function nightOf(gameState) {
    if (!gameState || !isNum(gameState.tod) || typeof SF.timePalette !== 'function') return 0;
    try {
      var pal = SF.timePalette(gameState.tod);
      if (pal && isNum(pal.night)) return Math.max(0, Math.min(1, pal.night));
    } catch (e) { /* ignore */ }
    return 0;
  }

  // ============================================================
  // 三、岛上的建房点 + 房子外观
  // ============================================================
  SF.createHouse = function (scene, world, level, savedHouse) {
    if (!THREE) return null;
    var spot = houseSpot(level);
    var groundY = (world && typeof world.heightAt === 'function') ? world.heightAt(spot.x, spot.z) : 0;
    if (!(groundY >= 0)) groundY = 0;
    var yaw = Math.atan2(-spot.x, -spot.z); // 正门朝岛心
    var root = new THREE.Group();
    root.position.set(spot.x, groundY, spot.z);
    root.rotation.y = yaw;
    scene.add(root);

    var cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    function toWorld(lx, lz) {
      return { x: spot.x + lx * cosY + lz * sinY, z: spot.z - lx * sinY + lz * cosY };
    }
    function lam(color, opts) {
      var p = { color: color };
      if (opts) for (var k in opts) p[k] = opts[k];
      return new THREE.MeshLambertMaterial(p);
    }
    function addBox(parent, w, h, d, material, x, y, z, ry) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      if (ry) mesh.rotation.y = ry;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function addSphere(parent, r, material, x, y, z, sx, sy, sz) {
      var mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), material);
      mesh.position.set(x, y, z);
      if (sx) mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function addCyl(parent, rt, rb, h, material, x, y, z, seg) {
      var mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 8), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    }

    // ---- 建房点：四根小木桩 + 图纸桌（一直保留，盖好后当"换图纸"桌） ----
    var plotGroup = new THREE.Group();
    root.add(plotGroup);
    var mWood = lam(0xa6763f), mWoodDark = lam(0x7a5229), mPaper = lam(0xfff6dc), mPaperBlue = lam(0x7fc0e8);
    [[-2.0, -1.55], [2.0, -1.55], [-2.0, 1.55], [2.0, 1.55]].forEach(function (p) {
      addCyl(plotGroup, 0.06, 0.075, 0.55, mWoodDark, p[0], 0.27, p[1], 6);
      addBox(plotGroup, 0.16, 0.07, 0.04, mPaperBlue, p[0], 0.56, p[1]);
    });
    var tableGroup = new THREE.Group();
    tableGroup.position.set(2.9, 0, 1.5);
    plotGroup.add(tableGroup);
    addBox(tableGroup, 1.0, 0.08, 0.64, mWood, 0, 0.74, 0);
    addBox(tableGroup, 0.1, 0.72, 0.5, mWoodDark, -0.38, 0.36, 0);
    addBox(tableGroup, 0.1, 0.72, 0.5, mWoodDark, 0.38, 0.36, 0);
    addBox(tableGroup, 0.5, 0.02, 0.34, mPaper, -0.1, 0.79, 0.02);
    var scroll = addCyl(tableGroup, 0.055, 0.055, 0.5, mPaperBlue, 0.3, 0.82, -0.02, 8);
    scroll.rotation.z = Math.PI / 2;
    var marker = new THREE.Group();
    marker.position.set(0, 1.35, 0);
    tableGroup.add(marker);
    var markerPaper = addBox(marker, 0.34, 0.02, 0.24, mPaperBlue, 0, 0, 0);
    markerPaper.castShadow = false;
    var markerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.3, 22),
      new THREE.MeshBasicMaterial({ color: 0x8fd0f0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
    );
    markerRing.rotation.x = -Math.PI / 2;
    markerRing.position.y = -1.3;
    tableGroup.add(markerRing);

    // ---- 已建好的房子 ----
    var builtGroup = null;
    var windowMats = [];
    var builtState = normalize(savedHouse).built;

    function buildHouse(def) {
      var th = def.theme;
      var g = new THREE.Group();
      var mWall = lam(th.wall), mWallDark = lam(th.wallDark), mTrim = lam(th.trim);
      var mBase = lam(th.base), mRoof = lam(th.roof), mRoofEdge = lam(th.roofEdge);
      var mDoor = lam(th.door), mStone = lam(0x9a968c), mDark = lam(0x5f4630);
      var mWindow = lam(th.window, { emissive: th.window, emissiveIntensity: 0.35 });
      windowMats.push(mWindow);

      addBox(g, 3.7, 0.22, 3.0, mBase, 0, 0.11, 0);
      addBox(g, 3.15, 1.75, 2.5, mWall, 0, 1.09, 0);
      addBox(g, 3.17, 0.14, 2.52, mWallDark, 0, 0.3, 0);

      // 门（正面 +z）
      addBox(g, 0.92, 1.5, 0.1, mTrim, 0, 1.03, 1.29);
      addBox(g, 0.72, 1.32, 0.14, mDoor, 0, 0.96, 1.33);
      addSphere(g, 0.05, lam(0xf3cf7a), 0.24, 0.96, 1.42);
      addBox(g, 1.05, 0.1, 0.46, mStone, 0, 0.05, 1.68);
      addBox(g, 1.0, 0.06, 0.3, lam(th.accent), 0, 1.8, 1.38);

      // 两扇窗
      [-1.06, 1.06].forEach(function (wx) {
        addBox(g, 0.58, 0.58, 0.08, mTrim, wx, 1.28, 1.28);
        addBox(g, 0.44, 0.44, 0.1, mWindow, wx, 1.28, 1.31);
        addBox(g, 0.04, 0.44, 0.12, mTrim, wx, 1.28, 1.32);
        addBox(g, 0.44, 0.04, 0.12, mTrim, wx, 1.28, 1.32);
      });

      // 屋顶：4 边锥顶（旋转 45° 成方顶），再按主题加装饰
      var roofGeo = new THREE.ConeGeometry(2.82, 1.26, def.id === 'mushroom' ? 16 : 4);
      var roof = new THREE.Mesh(roofGeo, mRoof);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1, 1, 0.84);
      roof.position.y = 2.6;
      roof.castShadow = true;
      roof.receiveShadow = true;
      g.add(roof);
      addBox(g, 3.5, 0.12, 2.86, mRoofEdge, 0, 1.99, 0);

      if (def.id === 'cabin') {
        // 窗台花箱 + 柴堆 + 门边小灯
        addBox(g, 0.92, 0.18, 0.24, mWoodDark, -1.06, 0.88, 1.36);
        [0.94, 1.02, 0.96].forEach(function (h, i) {
          addSphere(g, 0.085, lam([0xff8fa3, 0xffd257, 0xffffff][i]), -1.34 + i * 0.27, 1.04, 1.38);
        });
        addBox(g, 0.38, 0.8, 0.38, mStone, 0.86, 2.82, -0.45);
        addBox(g, 0.5, 0.1, 0.5, mStone, 0.86, 3.25, -0.45);
        for (var ci = 0; ci < 3; ci++) {
          var log = addCyl(g, 0.075, 0.075, 0.62, mWood, -2.0, 0.2 + (ci === 2 ? 0.15 : 0), 0.65 + ci * 0.18, 6);
          log.rotation.z = Math.PI / 2;
        }
        addCyl(g, 0.045, 0.055, 0.9, mDark, -0.76, 0.45, 1.5, 6);
        var lamp = addSphere(g, 0.1, lam(0xffe2a0, { emissive: 0xffc66e, emissiveIntensity: 0.5 }), -0.76, 1.0, 1.5);
        lamp.castShadow = false;
      } else if (def.id === 'mushroom') {
        // 红伞白点 + 门口小蘑菇
        var angles = [0.3, 1.25, 2.2, 3.1, 4.05, 5.0, 5.9];
        angles.forEach(function (a, i) {
          var hh = 0.3 + (i % 3) * 0.3;
          var rr = 2.82 * (1 - hh / 1.26) * 0.9;
          var sp = addSphere(g, 0.22, lam(0xfff6e8), Math.cos(a) * rr, 2.6 - 0.63 + hh, Math.sin(a) * rr * 0.84, 1, 0.55, 1);
          sp.castShadow = false;
        });
        addCyl(g, 0.025, 0.03, 0.22, lam(0xf3e6cf), -1.55, 0.11, 1.72, 6);
        addSphere(g, 0.14, lam(0xd9534a), -1.55, 0.26, 1.72, 1, 0.6, 1);
        addCyl(g, 0.02, 0.025, 0.16, lam(0xf3e6cf), -1.28, 0.08, 1.86, 6);
        addSphere(g, 0.1, lam(0xe86a5a), -1.28, 0.19, 1.86, 1, 0.6, 1);
        addBox(g, 0.05, 0.72, 0.05, mDark, 1.52, 0.42, 1.5);
        addSphere(g, 0.13, lam(0x7fae5b), 1.52, 0.82, 1.5);
      } else {
        // 海风小屋：白边 + 条纹遮阳棚 + 贝壳风铃 + 烟囱
        addBox(g, 3.19, 0.1, 2.54, mTrim, 0, 1.6, 0);
        addBox(g, 0.12, 1.56, 0.12, mTrim, -1.56, 0.96, 1.26);
        addBox(g, 0.12, 1.56, 0.12, mTrim, 1.56, 0.96, 1.26);
        addBox(g, 0.38, 0.8, 0.38, mStone, 0.86, 2.82, -0.45);
        addBox(g, 0.5, 0.1, 0.5, mStone, 0.86, 3.25, -0.45);
        for (var ai = 0; ai < 4; ai++) {
          addBox(g, 0.28, 0.06, 0.4, ai % 2 === 0 ? lam(0xffffff) : lam(th.accent), -0.42 + ai * 0.28, 1.86, 1.42);
        }
        addCyl(g, 0.012, 0.012, 0.34, mDark, 0.74, 1.7, 1.46, 5);
        for (var si = 0; si < 3; si++) {
          var sh = addSphere(g, 0.055, lam(0xf8fbff), 0.74 + (si - 1) * 0.09, 1.5 - Math.abs(si - 1) * 0.05, 1.46, 1, 0.7, 0.8);
          sh.castShadow = false;
        }
        addBox(g, 0.5, 0.12, 0.3, lam(0xffffff), 2.0, 1.42, 1.35);
        addBox(g, 0.46, 0.14, 0.26, lam(th.accent), 2.0, 1.56, 1.35);
      }
      root.add(g);
      return g;
    }

    function setBuilt(id) {
      var n = normalize({ built: id });
      if (builtGroup && n.built === builtState) return;
      destroyGroup(builtGroup);
      builtGroup = null;
      windowMats = [];
      builtState = n.built;
      if (builtState) {
        builtGroup = buildHouse(getBlueprint(builtState));
      }
    }

    var api = {
      group: root,
      spot: { x: spot.x, z: spot.z },
      getBuilt: function () { return builtState; },
      setBuilt: setBuilt,
      spots: function () {
        var t = toWorld(2.9, 1.5);
        var out = { plot: { x: spot.x, z: spot.z }, table: { x: t.x, z: t.z }, door: null, front: null };
        if (builtState) {
          var d = toWorld(0, 2.05);
          var f = toWorld(0, 2.6);
          out.door = { x: d.x, z: d.z };
          out.front = { x: f.x, z: f.z, yaw: yaw };
        }
        return out;
      },
      frontPos: function () {
        var f = toWorld(0, 2.6);
        return { x: f.x, z: f.z, yaw: yaw };
      },
      update: function (dt, time, gameState) {
        var night = nightOf(gameState);
        for (var i = 0; i < windowMats.length; i++) {
          windowMats[i].emissiveIntensity = 0.3 + 0.85 * night;
        }
        if (marker) {
          marker.position.y = 1.35 + Math.sin(time * 2.2) * 0.07;
          marker.rotation.y = time * 0.7;
        }
        if (markerRing) markerRing.material.opacity = 0.35 + 0.25 * night + Math.sin(time * 2.6) * 0.08;
      },
      dispose: function () {
        destroyGroup(builtGroup);
        builtGroup = null;
        destroyGroup(plotGroup);
        root.parent && root.parent.remove(root);
      }
    };

    if (builtState) builtGroup = buildHouse(getBlueprint(builtState));
    return api;
  };

  // ============================================================
  // 四、进屋后的独立小世界：SF.createInterior(blueprintId, opts)
  // ============================================================
  SF.createInterior = function (blueprintId, opts) {
    if (!THREE) return null;
    opts = opts || {};
    var def = getBlueprint(blueprintId) || BLUEPRINTS[0];
    var th = def.theme;
    var W = 7.2, D = 5.4, H = 2.8;
    var BX = 3.25, BZ_MIN = -2.35, BZ_MAX = 2.5;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(th.bg);
    scene.fog = null;
    var camera = new THREE.PerspectiveCamera(42, opts.aspect || 1.5, 0.1, 80);

    var hemi = new THREE.HemisphereLight(0xfff1dd, 0x6d5b48, 1.22);
    scene.add(hemi);
    var dir = new THREE.DirectionalLight(0xffe3b8, 1.35);
    dir.position.set(-4, 7, 5);
    scene.add(dir);
    var lampLight = new THREE.PointLight(th.lamp, 0.75, 10, 1.4);
    lampLight.position.set(0, 2.25, -0.3);
    scene.add(lampLight);

    function lam(color, o) {
      var p = { color: color };
      if (o) for (var k in o) p[k] = o[k];
      return new THREE.MeshLambertMaterial(p);
    }
    function addBox(parent, w, h, d, material, x, y, z, ry) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      if (ry) mesh.rotation.y = ry;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function addSphere(parent, r, material, x, y, z, sx, sy, sz) {
      var mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), material);
      mesh.position.set(x, y, z);
      if (sx) mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function addCyl(parent, rt, rb, h, material, x, y, z, seg) {
      var mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 8), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    }
    function addCone(parent, r, h, material, x, y, z, seg) {
      var mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg || 12), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    }

    var room = new THREE.Group();
    scene.add(room);

    // ---- 地板（木板）----
    var mFloor = lam(th.floor), mFloorAlt = lam(th.floorAlt);
    var cols = 9, pw = W / cols;
    for (var i = 0; i < cols; i++) {
      addBox(room, pw - 0.012, 0.12, D, i % 2 ? mFloorAlt : mFloor, -W / 2 + (i + 0.5) * pw, -0.06, 0);
    }

    // ---- 墙（后墙 + 左右墙；前面敞开当剖面看）----
    var mWall = lam(th.wall), mWallDark = lam(th.wallDark), mTrim = lam(th.trim);
    var mDoor = lam(th.door), mDark = lam(0x6b4a34), mAccent = lam(th.accent), mCurtain = lam(th.curtain);
    var mWindow = new THREE.MeshBasicMaterial({ color: 0xa9dcf5 });
    addBox(room, W + 0.36, H, 0.18, mWall, 0, H / 2, -D / 2 - 0.09);
    addBox(room, 0.18, H, D + 0.36, mWall, -W / 2 - 0.09, H / 2, 0);
    addBox(room, 0.18, H, D + 0.36, mWall, W / 2 + 0.09, H / 2, 0);
    // 墙裙 + 踢脚
    addBox(room, W, 0.9, 0.05, mWallDark, 0, 0.45, -D / 2 + 0.025);
    addBox(room, 0.05, 0.9, D, mWallDark, -W / 2 + 0.025, 0.45, 0);
    addBox(room, 0.05, 0.9, D, mWallDark, W / 2 - 0.025, 0.45, 0);
    addBox(room, W, 0.1, 0.07, mTrim, 0, 0.05, -D / 2 + 0.035);
    addBox(room, 0.07, 0.1, D, mTrim, -W / 2 + 0.035, 0.05, 0);
    addBox(room, 0.07, 0.1, D, mTrim, W / 2 - 0.035, 0.05, 0);
    addBox(room, W, 0.08, 0.06, mTrim, 0, 0.92, -D / 2 + 0.03);

    // ---- 后墙：门（几何体稍后在 doorPickGroup 里建，方便点击）----
    var doorX = -2.5, backZ = -D / 2;
    // 门口小地垫
    addBox(room, 0.96, 0.025, 0.55, mAccent, doorX, 0.02, backZ + 0.62);

    // ---- 后墙：窗 ----
    var winX = -0.05, winY = 1.55;
    addBox(room, 1.65, 1.25, 0.1, mTrim, winX, winY, backZ + 0.05);
    addBox(room, 1.4, 1.0, 0.06, mWindow, winX, winY, backZ + 0.11);
    addBox(room, 0.05, 1.0, 0.08, mTrim, winX, winY, backZ + 0.13);
    addBox(room, 1.4, 0.05, 0.08, mTrim, winX, winY, backZ + 0.13);
    addBox(room, 1.82, 0.08, 0.26, mTrim, winX, winY - 0.66, backZ + 0.16);
    addBox(room, 0.3, 1.3, 0.07, mCurtain, winX - 0.86, winY, backZ + 0.14);
    addBox(room, 0.3, 1.3, 0.07, mCurtain, winX + 0.86, winY, backZ + 0.14);
    addBox(room, 2.05, 0.05, 0.08, mDark, winX, winY + 0.68, backZ + 0.15);
    // 窗台小花盆
    addCyl(room, 0.09, 0.07, 0.16, lam(0xc9744e), winX + 0.5, winY - 0.54, backZ + 0.16, 8);
    addSphere(room, 0.12, lam(0x6fae5a), winX + 0.5, winY - 0.38, backZ + 0.16);
    addSphere(room, 0.06, lam(0xff8fa3), winX + 0.5, winY - 0.27, backZ + 0.16);
    // 窗外的一小片光
    var sunPatch = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 1.1),
      new THREE.MeshBasicMaterial({ color: th.window, transparent: true, opacity: 0.18, depthWrite: false })
    );
    sunPatch.position.set(winX, 1.15, backZ + 0.14);
    room.add(sunPatch);

    // ---- 后墙：收藏柜（互动点 3）----
    var shelfX = 2.1;
    var shelfGroup = new THREE.Group();
    room.add(shelfGroup);
    addBox(shelfGroup, 1.75, 1.85, 0.09, lam(th.shelf), shelfX, 1.15, backZ + 0.06);
    [0.48, 0.94, 1.4, 1.86].forEach(function (sy) {
      addBox(shelfGroup, 1.65, 0.06, 0.36, mDark, shelfX, sy, backZ + 0.22);
    });
    addBox(shelfGroup, 0.06, 1.85, 0.4, mDark, shelfX - 0.84, 1.15, backZ + 0.22);
    addBox(shelfGroup, 0.06, 1.85, 0.4, mDark, shelfX + 0.84, 1.15, backZ + 0.22);
    // 架上小物件：菜/鱼/书/星星（固定展示位）
    var shelfItems = [
      { k: 's', c: 0xf28a3a, x: -0.55, y: 0.7 }, { k: 's', c: 0xe84a4a, x: -0.25, y: 0.66 },
      { k: 's', c: 0xf5a742, x: 0.06, y: 0.7 }, { k: 'b', c: 0x6fa9c9, x: 0.45, y: 0.72 },
      { k: 's', c: 0xa9cfe0, x: -0.6, y: 1.15 }, { k: 's', c: 0xff8c42, x: -0.3, y: 1.1 },
      { k: 's', c: 0xf2d16b, x: 0.02, y: 1.14 }, { k: 's', c: 0xb9a8ff, x: 0.34, y: 1.1 },
      { k: 'b', c: 0xf6d9a8, x: 0.62, y: 1.16 }, { k: 's', c: 0xffd257, x: -0.4, y: 1.62 },
      { k: 's', c: 0xff9fb4, x: -0.08, y: 1.6 }, { k: 's', c: 0x9fd0ff, x: 0.26, y: 1.64 }
    ];
    shelfItems.forEach(function (it) {
      if (it.k === 'b') {
        addBox(shelfGroup, 0.16, 0.26, 0.08, lam(it.c), shelfX + it.x, it.y, backZ + 0.24);
      } else {
        addSphere(shelfGroup, 0.1, lam(it.c), shelfX + it.x, it.y, backZ + 0.24, 1, 0.85, 0.9);
      }
    });

    // ---- 床（互动点 2）----
    var bedGroup = new THREE.Group();
    room.add(bedGroup);
    var bedX = -2.8, bedZ = 0.3;
    addBox(bedGroup, 1.42, 0.26, 2.0, mDark, bedX, 0.16, bedZ);
    addBox(bedGroup, 1.32, 0.2, 1.9, lam(0xfff4e2), bedX, 0.4, bedZ);
    addBox(bedGroup, 1.32, 0.1, 1.25, lam(th.bed), bedX, 0.52, bedZ + 0.33);
    addBox(bedGroup, 1.0, 0.15, 0.42, lam(0xffffff), bedX, 0.54, bedZ - 0.68);
    addBox(bedGroup, 1.42, 0.78, 0.1, mDark, bedX, 0.55, bedZ - 0.98);
    addBox(bedGroup, 1.42, 0.42, 0.09, mDark, bedX, 0.36, bedZ + 0.98);

    // ---- 桌子 + 凳子 ----
    var tblX = 0.95, tblZ = 0.95;
    var tableGroup = new THREE.Group();
    room.add(tableGroup);
    addCyl(tableGroup, 0.62, 0.62, 0.08, lam(th.trim), tblX, 0.76, tblZ, 20);
    addCyl(tableGroup, 0.12, 0.18, 0.72, mDark, tblX, 0.38, tblZ, 10);
    addCyl(tableGroup, 0.24, 0.24, 0.08, lam(th.accent), tblX - 0.15, 0.42, tblZ + 0.92, 12);
    addCyl(tableGroup, 0.05, 0.06, 0.4, mDark, tblX - 0.15, 0.2, tblZ + 0.92, 8);
    addCyl(tableGroup, 0.24, 0.24, 0.08, lam(th.accent), tblX + 0.9, 0.42, tblZ + 0.5, 12);
    addCyl(tableGroup, 0.05, 0.06, 0.4, mDark, tblX + 0.9, 0.2, tblZ + 0.5, 8);
    // 桌上的杯子和小盘子
    addCyl(tableGroup, 0.07, 0.06, 0.13, lam(0xffffff), tblX + 0.2, 0.86, tblZ - 0.12, 10);
    addCyl(tableGroup, 0.14, 0.14, 0.03, lam(0xf6e6c9), tblX - 0.18, 0.82, tblZ + 0.08, 14);

    // ---- 地毯 ----
    var rug = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 26),
      new THREE.MeshLambertMaterial({ color: th.rug })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.scale.set(1.28, 0.86, 1);
    rug.position.set(0.1, 0.012, 0.2);
    rug.receiveShadow = true;
    room.add(rug);
    var rugRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 0.98, 26),
      new THREE.MeshLambertMaterial({ color: th.accent })
    );
    rugRing.rotation.x = -Math.PI / 2;
    rugRing.scale.set(1.28, 0.86, 1);
    rugRing.position.set(0.1, 0.016, 0.2);
    room.add(rugRing);

    // ---- 灯（角落落地灯）+ 盆栽 + 墙上小画 ----
    var lampX = 3.15, lampZ = -1.15;
    addCyl(room, 0.035, 0.06, 1.85, mDark, lampX, 0.92, lampZ, 8);
    addCyl(room, 0.26, 0.34, 0.32, lam(th.accent), lampX, 1.95, lampZ, 14).material.side = THREE.DoubleSide;
    addSphere(room, 0.13, lam(0xffe9b8, { emissive: th.lamp, emissiveIntensity: 0.9 }), lampX, 1.86, lampZ).castShadow = false;
    addCyl(room, 0.26, 0.26, 0.05, mDark, lampX, 0.025, lampZ, 14);
    var plantX = 1.35, plantZ = -2.2;
    addCyl(room, 0.17, 0.13, 0.3, lam(0xc9744e), plantX, 0.15, plantZ, 10);
    addSphere(room, 0.22, lam(0x5f9f52), plantX, 0.45, plantZ, 1, 0.9, 1);
    addSphere(room, 0.16, lam(0x74b85f), plantX + 0.17, 0.62, plantZ - 0.05);
    addSphere(room, 0.15, lam(0x6aab58), plantX - 0.16, 0.58, plantZ + 0.04);
    // 右墙小画框
    addBox(room, 0.05, 0.62, 0.86, mTrim, W / 2 - 0.04, 1.65, 0.35);
    addBox(room, 0.07, 0.48, 0.72, lam(th.accent), W / 2 - 0.06, 1.65, 0.35);

    // ---- 互动点（固定站立点）----
    var spots = [
      { id: 'door', type: 'homeDoor', x: doorX, z: BZ_MIN + 0.2, stand: { x: doorX, z: -1.9 }, hint: '出门回小岛 · 按 E 或点这里' },
      { id: 'bed', type: 'homeBed', x: bedX, z: bedZ, stand: { x: -1.75, z: 0.3 }, hint: '躺下睡一觉 · 睡到清晨' },
      { id: 'shelf', type: 'homeShelf', x: shelfX, z: BZ_MIN + 0.25, stand: { x: shelfX, z: -1.8 }, hint: '翻翻收藏柜 · 看看小岛图鉴' }
    ];
    // 点击拾取：给家具 mesh 挂上所属互动点
    var pickables = [];
    function tagPick(group, spotId) {
      group.traverse(function (o) {
        if (o.isMesh) {
          o.userData.houseSpot = spotId;
          pickables.push(o);
        }
      });
    }
    tagPick(bedGroup, 'bed');
    tagPick(shelfGroup, 'shelf');
    // 门单独一个组（含门面板和把手）
    var doorPickGroup = new THREE.Group();
    room.add(doorPickGroup);
    addBox(doorPickGroup, 0.9, 1.9, 0.14, mDoor, doorX, 0.94, backZ + 0.09);
    addBox(doorPickGroup, 0.12, 2.08, 0.14, mTrim, doorX - 0.56, 1.04, backZ + 0.06);
    addBox(doorPickGroup, 0.12, 2.08, 0.14, mTrim, doorX + 0.56, 1.04, backZ + 0.06);
    addBox(doorPickGroup, 1.24, 0.12, 0.14, mTrim, doorX, 2.08, backZ + 0.06);
    addBox(doorPickGroup, 0.62, 0.5, 0.02, mWallDark, doorX, 1.35, backZ + 0.17);
    addBox(doorPickGroup, 0.62, 0.5, 0.02, mWallDark, doorX, 0.6, backZ + 0.17);
    addSphere(doorPickGroup, 0.06, lam(0xe8c67a), doorX + 0.3, 0.95, backZ + 0.16);
    tagPick(doorPickGroup, 'door');
    // 桌子也允许点（只走路，不进入互动）
    tagPick(tableGroup, null);

    // ---- 碰撞（圆 + 房间边界，已含角色半径）----
    var colliders = [
      { x: bedX, z: bedZ, r: 1.02 },
      { x: tblX, z: tblZ, r: 0.94 },
      { x: plantX, z: plantZ, r: 0.62 },
      { x: lampX, z: lampZ, r: 0.55 }
    ];

    // ---- 角色 ----
    var char = SF.createCharacter ? SF.createCharacter(scene, function () { return 0; }) : null;
    var pos = new THREE.Vector3(-1.2, 0, -0.9);
    var yaw = 0;
    var goal = null;
    var pending = null;
    var speedNow = 0;
    var velx = 0, velz = 0;
    var movingNow = false;
    var prevX = pos.x, prevZ = pos.z;
    if (char) {
      char.reset(pos, 0, 0);
      char.setVisible(true);
      char.setRingColor(th.accent);
    }

    function canStand(nx, nz) {
      if (nx < -BX || nx > BX || nz < BZ_MIN || nz > BZ_MAX) return false;
      for (var i = 0; i < colliders.length; i++) {
        var c = colliders[i];
        var dx = nx - c.x, dz = nz - c.z;
        if (dx * dx + dz * dz < c.r * c.r) return false;
      }
      return true;
    }

    function moveAxis(wishx, wishz, dt) {
      var ox = pos.x, oz = pos.z;
      var nx = ox + wishx * 2.0 * dt;
      var nz = oz + wishz * 2.0 * dt;
      if (canStand(nx, nz)) {
        pos.x = nx; pos.z = nz;
      } else if (wishx !== 0 && canStand(nx, oz)) {
        pos.x = nx;
      } else if (wishz !== 0 && canStand(ox, nz)) {
        pos.z = nz;
      }
      return Math.hypot(pos.x - ox, pos.z - oz);
    }

    var interact = null;
    var camLook = new THREE.Vector3(0, 1.0, -0.2);
    var camReady = false;
    function updateCamera(dt, instant) {
      var aspect = camera.aspect || 1.5;
      var narrow = aspect < 1.0;
      var halfW = narrow ? 2.95 : 5.0;
      var tan = Math.tan((camera.fov * Math.PI / 180) / 2);
      var dist = halfW / (Math.max(0.3, tan) * aspect);
      var tx = narrow ? Math.max(-2.2, Math.min(2.2, pos.x * 0.7)) : 0;
      var tz = narrow ? Math.max(-1.5, Math.min(1.4, pos.z * 0.6)) - 0.5 : -0.2;
      if (instant || !camReady) {
        camLook.set(tx, 1.0, tz);
        camReady = true;
      } else {
        var k = 1 - Math.exp(-4.5 * dt);
        camLook.x += (tx - camLook.x) * k;
        camLook.y += (1.0 - camLook.y) * k;
        camLook.z += (tz - camLook.z) * k;
      }
      var pitch = narrow ? 0.72 : 0.58;
      camera.position.set(
        camLook.x,
        camLook.y + Math.sin(pitch) * dist,
        camLook.z + Math.cos(pitch) * dist
      );
      camera.lookAt(camLook);
    }

    function nearestSpot() {
      var best = null, bestD = 1.2;
      for (var i = 0; i < spots.length; i++) {
        var s = spots[i];
        var d = Math.hypot(pos.x - s.stand.x, pos.z - s.stand.z);
        if (d < bestD) { bestD = d; best = s; }
      }
      return best;
    }

    var ray = new THREE.Raycaster();
    var rayNdc = new THREE.Vector2();
    var floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    var rayHit = new THREE.Vector3();

    var api = {
      scene: scene,
      camera: camera,
      char: char,
      def: def,
      interact: null,
      resize: function (aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      },
      // 点屏幕：点到家具就走过去（到了自动互动）；点地板就走到那个点
      tap: function (lp, viewW, viewH) {
        rayNdc.set((lp.x / viewW) * 2 - 1, -(lp.y / viewH) * 2 + 1);
        ray.setFromCamera(rayNdc, camera);
        var hits = ray.intersectObjects(pickables, false);
        if (hits.length) {
          var sid = hits[0].object.userData.houseSpot;
          if (sid) {
            var sp = null;
            for (var i = 0; i < spots.length; i++) if (spots[i].id === sid) sp = spots[i];
            if (sp) {
              goal = { x: sp.stand.x, z: sp.stand.z };
              pending = sp.id;
              return { kind: 'spot', id: sp.id };
            }
          }
        }
        if (ray.ray.intersectPlane(floorPlane, rayHit)) {
          goal = {
            x: Math.max(-BX, Math.min(BX, rayHit.x)),
            z: Math.max(BZ_MIN, Math.min(BZ_MAX, rayHit.z))
          };
          pending = null;
          return { kind: 'floor', x: goal.x, z: goal.z };
        }
        return { kind: 'none' };
      },
      spots: function () {
        return spots.map(function (s) {
          return { id: s.id, type: s.type, x: s.stand.x, z: s.stand.z, hint: s.hint };
        });
      },
      walkToSpot: function (id) {
        for (var i = 0; i < spots.length; i++) {
          if (spots[i].id === id) {
            goal = { x: spots[i].stand.x, z: spots[i].stand.z };
            pending = id;
            return true;
          }
        }
        return false;
      },
      getState: function () {
        return {
          built: def.id,
          pos: { x: Math.round(pos.x * 1000) / 1000, z: Math.round(pos.z * 1000) / 1000 },
          interact: interact ? interact.type : null,
          spots: spots.map(function (s) { return { id: s.id, type: s.type, x: s.stand.x, z: s.stand.z }; })
        };
      },
      // axis：{x(右), z(上), on, mag}；返回 { arrived: 'homeBed' } 表示走到家具旁要自动互动
      update: function (dt, input) {
        input = input || {};
        var axis = input.axis;
        var wishx = 0, wishz = 0;
        if (axis && axis.on) {
          wishx = axis.x * (axis.mag || 1);
          wishz = -axis.z * (axis.mag || 1);
          goal = null;
          pending = null;
        } else if (goal) {
          var gx = goal.x - pos.x, gz = goal.z - pos.z;
          var gl = Math.hypot(gx, gz);
          if (gl < 0.12) {
            goal = null;
          } else {
            wishx = gx / gl;
            wishz = gz / gl;
          }
        }
        var wl = Math.hypot(wishx, wishz);
        if (wl > 1) { wishx /= wl; wishz /= wl; }
        var moved = 0;
        if (wl > 0.001) moved = moveAxis(wishx, wishz, dt);
        var vx = dt > 0 ? (pos.x - prevX) / dt : 0;
        var vz = dt > 0 ? (pos.z - prevZ) / dt : 0;
        var md = Math.hypot(pos.x - prevX, pos.z - prevZ);
        speedNow = dt > 0 ? md / dt : 0;
        movingNow = md > 0.0006;
        velx = vx; velz = vz;
        if (movingNow) yaw = Math.atan2(pos.x - prevX, pos.z - prevZ);
        prevX = pos.x; prevZ = pos.z;

        var arrived = null;
        if (pending) {
          var sp = null;
          for (var pi = 0; pi < spots.length; pi++) if (spots[pi].id === pending) sp = spots[pi];
          if (sp && Math.hypot(pos.x - sp.stand.x, pos.z - sp.stand.z) < 1.15) {
            arrived = sp.type;
            pending = null;
            goal = null;
          }
        }
        interact = nearestSpot();

        if (char) {
          char.update(dt, {
            pos: pos, feetY: 0, yaw: yaw, speed: speedNow, velx: velx, velz: velz,
            moving: movingNow, grounded: true, preset: SF.PRESETS[1], charging: false, charge: 0,
            chop: -1, swingStyle: 0, swingVar: 0, holdingAxe: false, land: 0, dip: 0, vy: 0,
            duangPower: !!input.duangPower
          });
        }
        updateCamera(dt, false);
        api.interact = interact ? { type: interact.type, hint: interact.hint } : null;
        return arrived ? { arrived: arrived } : null;
      },
      dispose: function () {
        destroyGroup(room);
        if (char && char.group && char.group.parent) {
          // createCharacter 把 rig 直接挂 scene 下；统一在 scene 里清一遍
        }
        destroyGroup(scene);
      }
    };

    updateCamera(0, true);
    if (char) {
      char.update(0.016, {
        pos: pos, feetY: 0, yaw: 0, speed: 0, velx: 0, velz: 0, moving: false, grounded: true,
        preset: SF.PRESETS[1], charging: false, charge: 0, chop: -1, swingStyle: 0, swingVar: 0,
        holdingAxe: false, land: 0, dip: 0, vy: 0, duangPower: !!opts.duangPower
      });
    }
    interact = nearestSpot();
    api.interact = interact ? { type: interact.type, hint: interact.hint } : null;
    return api;
  };
})(typeof window !== 'undefined' ? window : globalThis);
