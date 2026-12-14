// 黏脚小岛 · 3D 世界：岛屿、水面、天空、树、斧子、营地、建筑、星星、粒子
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeCanvasTex(size, paint) {
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    paint(c.getContext('2d'), size);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  SF.makeGrassTexture = function () {
    return makeCanvasTex(128, function (g, s) {
      g.fillStyle = '#8ad264';
      g.fillRect(0, 0, s, s);
      var rnd = mulberry32(7);
      for (var i = 0; i < 520; i++) {
        var x = rnd() * s;
        var y = rnd() * s;
        var r = 1 + rnd() * 2.4;
        g.fillStyle = rnd() < 0.5 ? 'rgba(120,200,86,0.55)' : 'rgba(160,226,116,0.5)';
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
      for (var j = 0; j < 70; j++) {
        g.strokeStyle = 'rgba(96,176,74,0.55)';
        g.lineWidth = 1;
        var bx = rnd() * s;
        var by = rnd() * s;
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(bx + (rnd() - 0.5) * 5, by - 4 - rnd() * 5);
        g.stroke();
      }
    });
  };

  SF.makeSandTexture = function () {
    return makeCanvasTex(128, function (g, s) {
      g.fillStyle = '#f2d8a2';
      g.fillRect(0, 0, s, s);
      var rnd = mulberry32(19);
      for (var i = 0; i < 460; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(226,196,140,0.7)' : 'rgba(255,240,206,0.65)';
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
      }
    });
  };

  SF.makeSkyTexture = function () {
    var c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    var g = c.getContext('2d');
    var grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#5fb4ef');
    grd.addColorStop(0.45, '#9ed9f8');
    grd.addColorStop(0.72, '#d3eefb');
    grd.addColorStop(1, '#ffe9c8');
    g.fillStyle = grd;
    g.fillRect(0, 0, 4, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  SF.createWorld = function (scene, level) {
    var root = new THREE.Group();
    root.name = 'world-' + level.id;
    scene.add(root);

    var heightAt = function (x, z) { return SF.terrainHeight(level, x, z); };
    var pickList = [];
    var groundMeshes = [];
    var trees = [];
    var stars = [];
    var logs = [];
    var puffs = [];
    var sparkles = [];
    var droplets = [];
    var disposables = [];

    function track(obj) {
      disposables.push(obj);
      return obj;
    }

    var M = {
      grassTex: track(SF.makeGrassTexture()),
      sandTex: track(SF.makeSandTexture()),
      grass: track(new THREE.MeshLambertMaterial({ color: 0xffffff })),
      sand: track(new THREE.MeshLambertMaterial({ color: 0xf2d8a2 })),
      sandSide: track(new THREE.MeshLambertMaterial({ color: 0xd8b77c })),
      cliff: track(new THREE.MeshLambertMaterial({ color: 0xb3875d, flatShading: true })),
      cliffTop: track(new THREE.MeshLambertMaterial({ color: 0x7cc45c })),
      bark: track(new THREE.MeshLambertMaterial({ color: 0x9a6b45, flatShading: true })),
      stone: track(new THREE.MeshLambertMaterial({ color: 0x9aa1a8, flatShading: true })),
      stoneDark: track(new THREE.MeshLambertMaterial({ color: 0x7c848c, flatShading: true })),
      bush: track(new THREE.MeshLambertMaterial({ color: 0x55b25a, flatShading: true })),
      leaf1: track(new THREE.MeshLambertMaterial({ color: 0x5fbf56, flatShading: true })),
      leaf2: track(new THREE.MeshLambertMaterial({ color: 0x74cc62, flatShading: true })),
      leaf3: track(new THREE.MeshLambertMaterial({ color: 0x4aa957, flatShading: true })),
      fruit: track(new THREE.MeshLambertMaterial({ color: 0xf05a4a })),
      cloud: track(new THREE.MeshBasicMaterial({ color: 0xffffff })),
      foam: track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }))
    };
    M.grass.map = M.grassTex;
    M.grassTex.repeat.set(3.2, 3.2);
    M.sand.map = M.sandTex;
    M.sandTex.repeat.set(2.4, 2.4);

    // ---- 天空 & 雾 ----
    var skyTex = track(SF.makeSkyTexture());
    scene.background = skyTex;
    scene.fog = new THREE.Fog(0xcfeaf5, 20, 62);

    // ---- 水面 ----
    var waterUniforms = {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x2c86b2) },
      uShallow: { value: new THREE.Color(0x63c6dc) },
      uFog: { value: new THREE.Color(0xcfeaf5) }
    };
    var waterMat = track(new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      vertexShader: [
        'varying vec3 vWorld;',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vWorld = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform vec3 uDeep;',
        'uniform vec3 uShallow;',
        'uniform vec3 uFog;',
        'varying vec3 vWorld;',
        'void main() {',
        '  float w1 = sin(vWorld.x * 0.5 + uTime * 1.05);',
        '  float w2 = sin(vWorld.z * 0.42 - uTime * 0.8 + vWorld.x * 0.15);',
        '  float wave = w1 * 0.5 + w2 * 0.5;',
        '  float sp = sin(vWorld.x * 2.4 + vWorld.z * 1.7 + uTime * 1.9) * 0.5 + 0.5;',
        '  float sparkle = smoothstep(0.86, 0.99, sp);',
        '  vec3 col = mix(uDeep, uShallow, clamp(wave * 0.5 + 0.5, 0.0, 1.0) * 0.5 + 0.2);',
        '  col += vec3(1.0, 0.98, 0.9) * sparkle * 0.16;',
        '  float d = distance(cameraPosition, vWorld);',
        '  float fogF = smoothstep(24.0, 66.0, d);',
        '  col = mix(col, uFog, fogF);',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    }));
    var water = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.06;
    root.add(water);
    track(water.geometry);

    // ---- 岛屿 ----
    var foamMeshes = [];
    level.terrain.forEach(function (d, idx) {
      var topGeo = new THREE.CircleGeometry(d.r, 56);
      track(topGeo);
      var topMat;
      if (d.cliff) {
        topMat = M.cliffTop;
        var wallGeo = new THREE.CylinderGeometry(d.r + 0.06, d.r + 0.28, d.y + 1.3, 44, 1, true);
        track(wallGeo);
        var wall = new THREE.Mesh(wallGeo, M.cliff);
        wall.position.set(d.x, (d.y - 1.3) / 2, d.z);
        wall.castShadow = true;
        wall.receiveShadow = true;
        root.add(wall);
        var rimGeo = new THREE.TorusGeometry(d.r - 0.02, 0.13, 8, 48);
        track(rimGeo);
        var rim = new THREE.Mesh(rimGeo, M.cliff);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(d.x, d.y, d.z);
        rim.castShadow = true;
        root.add(rim);
      } else {
        topMat = M.grass;
        // 沙滩环
        var sandGeo = new THREE.RingGeometry(d.r - 0.05, d.r + 0.72, 56);
        track(sandGeo);
        var sand = new THREE.Mesh(sandGeo, M.sand);
        sand.rotation.x = -Math.PI / 2;
        sand.position.set(d.x, d.y - 0.012, d.z);
        sand.receiveShadow = true;
        root.add(sand);
        // 岛体侧壁
        var baseGeo = new THREE.CylinderGeometry(d.r + 0.72, d.r + 0.95, 1.35, 48, 1, true);
        track(baseGeo);
        var base = new THREE.Mesh(baseGeo, M.sandSide);
        base.position.set(d.x, d.y - 0.69, d.z);
        root.add(base);
        // 浪花环
        var foamGeo = new THREE.RingGeometry(d.r + 0.7, d.r + 1.12, 56);
        track(foamGeo);
        var foam = new THREE.Mesh(foamGeo, M.foam.clone());
        track(foam.material);
        foam.rotation.x = -Math.PI / 2;
        foam.position.set(d.x, d.y - 0.035, d.z);
        foam.userData.phase = idx * 1.7;
        root.add(foam);
        foamMeshes.push(foam);
      }
      var top = new THREE.Mesh(topGeo, topMat);
      top.rotation.x = -Math.PI / 2;
      top.position.set(d.x, d.y + 0.015, d.z);
      top.receiveShadow = true;
      top.userData.ground = true;
      root.add(top);
      groundMeshes.push(top);
    });

    // 远处装饰小岛
    var rndD = mulberry32(level.id * 97 + 5);
    [[-19, -14, 4.2], [17, -18, 3.2], [22, 8, 4.6], [-23, 9, 3.4]].forEach(function (p) {
      var g = new THREE.Group();
      var base = new THREE.Mesh(new THREE.CylinderGeometry(p[2] + 0.8, p[2] + 1.3, 1.4, 22, 1, true), M.sandSide);
      base.position.y = -0.8;
      var sand = new THREE.Mesh(new THREE.CircleGeometry(p[2] + 0.8, 24), M.sand);
      sand.rotation.x = -Math.PI / 2;
      sand.position.y = -0.05;
      var grass = new THREE.Mesh(new THREE.CircleGeometry(p[2], 24), M.grass);
      grass.rotation.x = -Math.PI / 2;
      grass.position.y = 0.02;
      var hill = new THREE.Mesh(new THREE.SphereGeometry(p[2] * 0.55, 12, 8), M.leaf3);
      hill.position.set(p[2] * 0.15, 0.2, -p[2] * 0.1);
      hill.scale.y = 0.75;
      g.add(base, sand, grass, hill);
      g.position.set(p[0], 0, p[1]);
      root.add(g);
    });

    // 云
    var clouds = [];
    for (var ci = 0; ci < 6; ci++) {
      var cg = new THREE.Group();
      var parts = [[0, 0, 0.9], [0.75, 0.1, 0.62], [-0.68, 0.06, 0.55], [0.25, 0.28, 0.5]];
      parts.forEach(function (p) {
        var b = new THREE.Mesh(new THREE.SphereGeometry(p[2], 10, 8), M.cloud);
        b.position.set(p[0], p[1], 0);
        b.scale.set(1.35, 0.7, 1);
        cg.add(b);
      });
      var ang = (ci / 6) * Math.PI * 2 + rndD() * 0.5;
      var rad = 16 + rndD() * 16;
      cg.position.set(Math.cos(ang) * rad, 6.5 + rndD() * 3.5, Math.sin(ang) * rad);
      cg.scale.setScalar(1 + rndD() * 0.8);
      root.add(cg);
      clouds.push({ g: cg, ang: ang, rad: rad, speed: 0.008 + rndD() * 0.01, y: cg.position.y });
    }

    // ---- 树 ----
    function makeTree(t, index) {
      var gy = heightAt(t.x, t.z);
      var group = new THREE.Group();
      var scale = 0.92 + ((index * 37) % 10) * 0.02;
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.125 * scale, 0.19 * scale, 1.12 * scale, 8), M.bark);
      trunk.position.y = 0.56 * scale;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      group.add(trunk);
      var blobs = [
        [0, 1.48, 0, 0.62, M.leaf1],
        [0.34, 1.24, 0.12, 0.45, M.leaf2],
        [-0.34, 1.28, -0.06, 0.46, M.leaf3],
        [0.05, 1.86, -0.05, 0.42, M.leaf2]
      ];
      var foliage = [];
      blobs.forEach(function (b) {
        var m = new THREE.Mesh(new THREE.IcosahedronGeometry(b[3] * scale, 0), b[4]);
        m.position.set(b[0] * scale, b[1] * scale, b[2] * scale);
        m.castShadow = true;
        group.add(m);
        foliage.push(m);
      });
      // 两颗小果子
      var f1 = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), M.fruit);
      f1.position.set(0.32 * scale, 1.22 * scale, 0.42 * scale);
      var f2 = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), M.fruit);
      f2.position.set(-0.28 * scale, 1.3 * scale, 0.36 * scale);
      group.add(f1, f2);
      group.position.set(t.x, gy, t.z);
      group.rotation.y = index * 1.3;
      root.add(group);
      var rec = {
        kind: 'tree', x: t.x, z: t.z, groundY: gy, hp: 2, maxHp: 2,
        group: group, alive: true, shake: 0, fall: 0, index: index, foliage: foliage
      };
      trunk.userData.ref = rec;
      foliage.forEach(function (f) { f.userData.ref = rec; });
      pickList.push(trunk);
      foliage.forEach(function (f) { pickList.push(f); });
      trees.push(rec);
      return rec;
    }
    level.trees.forEach(makeTree);

    // ---- 斧子 ----
    var axeGroup = new THREE.Group();
    var handleMat = track(new THREE.MeshLambertMaterial({ color: 0x8d5a34 }));
    var headMat = track(new THREE.MeshLambertMaterial({ color: 0xd7dee8 }));
    var edgeMat = track(new THREE.MeshLambertMaterial({ color: 0xfff8ef }));
    var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.5, 8), handleMat);
    handle.castShadow = true;
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.09, 0.05), headMat);
    head.position.y = 0.21;
    head.castShadow = true;
    var blade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 4), edgeMat);
    blade.rotation.z = Math.PI / 2;
    blade.position.set(0.15, 0.21, 0);
    blade.castShadow = true;
    axeGroup.add(handle, head, blade);
    var axeRec = { kind: 'axe' };
    axeGroup.traverse(function (o) {
      if (o.isMesh) {
        o.userData.ref = axeRec;
        pickList.push(o);
      }
    });
    var axeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.4, 28),
      track(new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }))
    );
    axeRing.rotation.x = -Math.PI / 2;
    axeRing.userData.ref = axeRec;
    pickList.push(axeRing);
    var axeBaseY = heightAt(level.axe.x, level.axe.z);
    var axeState = { x: level.axe.x, z: level.axe.z, groundY: axeBaseY, held: false };

    function placeAxeFree() {
      axeState.held = false;
      if (axeGroup.parent) axeGroup.parent.remove(axeGroup);
      root.add(axeGroup);
      axeGroup.scale.setScalar(1.15);
      axeGroup.rotation.set(0.12, 0.5, Math.PI / 2);
      axeGroup.position.set(axeState.x, axeState.groundY + 0.12, axeState.z);
      axeRing.visible = true;
      setAxePickable(true);
    }
    function setAxePickable(on) {
      axeGroup.traverse(function (o) {
        if (!o.isMesh) return;
        var idx = pickList.indexOf(o);
        if (on && idx < 0) pickList.push(o);
        if (!on && idx >= 0) pickList.splice(idx, 1);
      });
      var ridx = pickList.indexOf(axeRing);
      if (!on && ridx >= 0) pickList.splice(ridx, 1);
    }
    function layAxeAt(x, z) {
      var h = heightAt(x, z);
      if (h < 0) {
        // 落水的话放回原位
        x = level.axe.x;
        z = level.axe.z;
        h = axeBaseY;
      }
      axeState.x = x;
      axeState.z = z;
      axeState.groundY = h;
      placeAxeFree();
    }

    // ---- 星星 ----
    var starMat = track(new THREE.MeshLambertMaterial({ color: 0xffd24a, emissive: 0x8a5a00, flatShading: true }));
    var starHaloMat = track(new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.35, depthWrite: false }));
    level.stars.forEach(function (s, i) {
      var gy = heightAt(s.x, s.z);
      var baseY = s.y && s.y > 0 ? s.y : (gy >= 0 ? gy + 0.8 : 0.8);
      var group = new THREE.Group();
      var starMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), starMat);
      starMesh.scale.set(1, 1.4, 1);
      starMesh.castShadow = true;
      var halo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.5, 20), starHaloMat);
      halo.rotation.x = -Math.PI / 2;
      group.add(starMesh, halo);
      group.position.set(s.x, baseY + 0.3, s.z);
      root.add(group);
      stars.push({ kind: 'star', x: s.x, z: s.z, baseY: baseY + 0.3, group: group, mesh: starMesh, halo: halo, phase: i * 1.9, taken: false });
    });

    // ---- 营地 ----
    var camp = { x: level.camp.x, z: level.camp.z, groundY: heightAt(level.camp.x, level.camp.z) };
    var campGroup = new THREE.Group();
    campGroup.position.set(camp.x, camp.groundY, camp.z);
    root.add(campGroup);
    var padRec = { kind: 'pad', x: camp.x, z: camp.z };
    var padMat = track(new THREE.MeshLambertMaterial({ color: 0xe8c995 }));
    var pad = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.025;
    pad.receiveShadow = true;
    pad.userData.ref = padRec;
    campGroup.add(pad);
    pickList.push(pad);
    var padRingMat = track(new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
    var padRing = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.36, 32), padRingMat);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.y = 0.035;
    campGroup.add(padRing);
    var readyRing = new THREE.Mesh(
      new THREE.RingGeometry(1.45, 1.82, 36),
      track(new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }))
    );
    readyRing.rotation.x = -Math.PI / 2;
    readyRing.position.y = 0.04;
    readyRing.visible = false;
    root.add(readyRing);
    readyRing.position.set(camp.x, camp.groundY + 0.04, camp.z);
    // 四根木桩 + 木牌 + 小木堆
    var postMat = track(new THREE.MeshLambertMaterial({ color: 0xc4956a }));
    var campPosts = [];
    [[-0.85, -0.5], [0.85, -0.5], [-0.85, 0.55], [0.85, 0.55]].forEach(function (p) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.5, 8), postMat);
      post.position.set(p[0], 0.25, p[1]);
      post.castShadow = true;
      post.userData.ref = padRec;
      campGroup.add(post);
      pickList.push(post);
      campPosts.push(post);
    });
    var signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.95, 8), postMat);
    signPole.position.set(-1.55, 0.47, 0.9);
    signPole.castShadow = true;
    signPole.userData.ref = padRec;
    var signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.06), track(new THREE.MeshLambertMaterial({ color: 0xd9a86a })));
    signBoard.position.set(-1.55, 0.88, 0.9);
    signBoard.rotation.y = 0.45;
    signBoard.castShadow = true;
    signBoard.userData.ref = padRec;
    campGroup.add(signPole, signBoard);
    pickList.push(signPole, signBoard);
    var campWoodMat = track(new THREE.MeshLambertMaterial({ color: 0xa97445 }));
    [[0.5, 0.55, 0.3], [0.72, 0.42, -0.4], [0.42, 0.3, 1.0]].forEach(function (p) {
      var logm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.42, 8), campWoodMat);
      logm.rotation.z = Math.PI / 2;
      logm.rotation.y = p[2];
      logm.position.set(p[0], 0.09, p[1]);
      logm.castShadow = true;
      campGroup.add(logm);
    });

    // 建筑（盖好时才出现）
    var building = null;
    var beam = null;
    var smoke = [];
    function makeHouse() {
      var g = new THREE.Group();
      var wallMat = track(new THREE.MeshLambertMaterial({ color: 0xf8ecd2 }));
      var roofMat = track(new THREE.MeshLambertMaterial({ color: 0xd9684c, flatShading: true }));
      var doorMat = track(new THREE.MeshLambertMaterial({ color: 0x8a5a3b }));
      var winMat = track(new THREE.MeshLambertMaterial({ color: 0xffe08a, emissive: 0x6a4a00 }));
      var bodyM = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.3, 1.55), wallMat);
      bodyM.position.y = 0.65;
      bodyM.castShadow = true;
      bodyM.receiveShadow = true;
      var roof = new THREE.Mesh(new THREE.CylinderGeometry(0, 1.72, 1.05, 4), roofMat);
      roof.position.y = 1.82;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      var door = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.82, 0.08), doorMat);
      door.position.set(-0.2, 0.41, 0.79);
      var win = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.06), winMat);
      win.position.set(0.5, 0.75, 0.79);
      var winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.04), doorMat);
      winFrame.position.set(0.5, 0.75, 0.765);
      // 背面 / 侧面的窗，保证从结算镜头看过去也有细节
      var winBackFrame = winFrame.clone();
      winBackFrame.position.set(-0.35, 0.78, -0.79);
      var winBack = win.clone();
      winBack.position.set(-0.35, 0.78, -0.775);
      var winSideFrame = winFrame.clone();
      winSideFrame.rotation.y = Math.PI / 2;
      winSideFrame.position.set(0.965, 0.78, 0.05);
      var winSide = win.clone();
      winSide.rotation.y = Math.PI / 2;
      winSide.position.set(0.95, 0.78, 0.05);
      var chimney = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.32), wallMat);
      chimney.position.set(0.55, 2.12, -0.3);
      chimney.castShadow = true;
      g.add(bodyM, roof, door, win, winFrame, winBack, winBackFrame, winSide, winSideFrame, chimney);
      return g;
    }
    function makeLighthouse() {
      var g = new THREE.Group();
      var white = track(new THREE.MeshLambertMaterial({ color: 0xfff7ea }));
      var red = track(new THREE.MeshLambertMaterial({ color: 0xe05a45 }));
      var dark = track(new THREE.MeshLambertMaterial({ color: 0x5b6a78 }));
      var lampMat = track(new THREE.MeshBasicMaterial({ color: 0xfff3aa }));
      var segs = [[1.05, 0.92, 1.2, 0.6], [0.92, 0.8, 1.0, 1.7], [0.8, 0.68, 1.0, 2.7]];
      segs.forEach(function (s, i) {
        var m = new THREE.Mesh(new THREE.CylinderGeometry(s[0], s[1], s[2], 16), i % 2 === 0 ? white : red);
        m.position.y = s[3];
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
      });
      var gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.14, 18), dark);
      gallery.position.y = 3.3;
      gallery.castShadow = true;
      g.add(gallery);
      var lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.55, 12), lampMat);
      lamp.position.y = 3.66;
      g.add(lamp);
      var roof = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.62, 16), red);
      roof.position.y = 4.25;
      roof.castShadow = true;
      g.add(roof);
      var door = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.8, 0.08), dark);
      door.position.set(0, 0.42, 0.97);
      g.add(door);
      var beamMat = track(new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.17, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      var beamGroup = new THREE.Group();
      var cone1 = new THREE.Mesh(new THREE.ConeGeometry(0.55, 6.5, 18, 1, true), beamMat);
      cone1.rotation.z = Math.PI / 2;
      cone1.position.set(-3.4, 0, 0);
      var cone2 = new THREE.Mesh(new THREE.ConeGeometry(0.55, 6.5, 18, 1, true), beamMat);
      cone2.rotation.z = -Math.PI / 2;
      cone2.position.set(3.4, 0, 0);
      beamGroup.add(cone1, cone2);
      beamGroup.position.y = 3.66;
      g.add(beamGroup);
      beam = beamGroup;
      return g;
    }
    function build() {
      if (building) return;
      // 移除木桩/木牌/木堆，只留底座
      campPosts.forEach(function (p) {
        var i = pickList.indexOf(p);
        if (i >= 0) pickList.splice(i, 1);
        campGroup.remove(p);
      });
      var i2 = pickList.indexOf(pad);
      if (i2 >= 0) pickList.splice(i2, 1);
      campGroup.remove(signPole, signBoard);
      var i3 = pickList.indexOf(signPole);
      if (i3 >= 0) pickList.splice(i3, 1);
      var i4 = pickList.indexOf(signBoard);
      if (i4 >= 0) pickList.splice(i4, 1);
      readyRing.visible = false;
      building = level.building === 'lighthouse' ? makeLighthouse() : makeHouse();
      building.position.set(camp.x, camp.groundY, camp.z);
      building.rotation.y = Math.atan2(level.spawn.x - camp.x, level.spawn.z - camp.z);
      building.scale.setScalar(0.02);
      building.userData.grow = 0;
      root.add(building);
      if (level.building === 'lighthouse') {
        for (var i = 0; i < 5; i++) {
          var sm = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), M.cloud);
          sm.visible = false;
          root.add(sm);
          smoke.push({ mesh: sm, life: 0, t: i * 0.1 });
        }
      }
    }

    // ---- 装饰（花 / 草 / 石头 / 灌木 / 贝壳）----
    var rnd = mulberry32(level.id * 7919 + 13);
    function scatter(count, fn, minEdge, avoidDist) {
      var placed = 0;
      var tries = 0;
      while (placed < count && tries < count * 30) {
        tries++;
        var d = level.terrain[Math.floor(rnd() * level.terrain.length)];
        var ang = rnd() * Math.PI * 2;
        var rr = Math.sqrt(rnd()) * d.r * 0.9;
        var x = d.x + Math.cos(ang) * rr;
        var z = d.z + Math.sin(ang) * rr;
        if (rr > d.r - minEdge) continue;
        if (heightAt(x, z) !== d.y) continue;
        var ok = true;
        var pts = [level.camp, level.axe, level.spawn].concat(level.trees, level.stars);
        for (var i = 0; i < pts.length; i++) {
          var avoid = avoidDist || 1.1;
          if (pts[i] === level.camp) avoid = 1.9;
          if (Math.hypot(x - pts[i].x, z - pts[i].z) < avoid) { ok = false; break; }
        }
        if (!ok) continue;
        fn(x, d.y, z);
        placed++;
      }
    }
    var flowerMats = [
      track(new THREE.MeshLambertMaterial({ color: 0xff8fa3 })),
      track(new THREE.MeshLambertMaterial({ color: 0xffd257 })),
      track(new THREE.MeshLambertMaterial({ color: 0xffffff })),
      track(new THREE.MeshLambertMaterial({ color: 0xb18cff }))
    ];
    var stemMat = track(new THREE.MeshLambertMaterial({ color: 0x4f9f4a }));
    scatter(26, function (x, y, z) {
      var g = new THREE.Group();
      var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.16, 5), stemMat);
      stem.position.y = 0.08;
      var headF = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6), flowerMats[Math.floor(rnd() * flowerMats.length)]);
      headF.position.y = 0.18;
      headF.scale.set(1, 0.75, 1);
      g.add(stem, headF);
      g.position.set(x, y + 0.01, z);
      g.scale.setScalar(0.8 + rnd() * 0.6);
      root.add(g);
    }, 0.7, 0.8);
    scatter(14, function (x, y, z) {
      var rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13 + rnd() * 0.16, 0), rnd() < 0.5 ? M.stone : M.stoneDark);
      rock.position.set(x, y + 0.07, z);
      rock.rotation.set(rnd() * 2, rnd() * 2, rnd());
      rock.scale.y = 0.7;
      rock.castShadow = true;
      root.add(rock);
    }, 0.8, 1.0);
    scatter(10, function (x, y, z) {
      var g = new THREE.Group();
      for (var i = 0; i < 3; i++) {
        var b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22 + rnd() * 0.12, 0), M.bush);
        b.position.set((rnd() - 0.5) * 0.35, 0.16 + rnd() * 0.08, (rnd() - 0.5) * 0.35);
        b.scale.y = 0.8;
        b.castShadow = true;
        g.add(b);
      }
      g.position.set(x, y, z);
      root.add(g);
    }, 1.0, 1.3);
    // 草丛（三片小叶）
    scatter(40, function (x, y, z) {
      for (var i = 0; i < 3; i++) {
        var blade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 4), M.leaf3);
        blade.position.set(x + (rnd() - 0.5) * 0.12, y + 0.1, z + (rnd() - 0.5) * 0.12);
        blade.rotation.z = (rnd() - 0.5) * 0.5;
        root.add(blade);
      }
    }, 0.4, 0.5);

    // ---- 粒子池 ----
    var puffMat = track(new THREE.MeshBasicMaterial({ color: 0xfff8ee, transparent: true, opacity: 0.75, depthWrite: false }));
    for (var pi = 0; pi < 26; pi++) {
      var pm = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), puffMat);
      pm.visible = false;
      root.add(pm);
      puffs.push({ mesh: pm, life: 0, max: 0.3, vx: 0, vy: 0, vz: 0, kind: 'puff' });
    }
    var sparkMat = track(new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    for (var si = 0; si < 26; si++) {
      var sm2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), sparkMat);
      sm2.visible = false;
      root.add(sm2);
      sparkles.push({ mesh: sm2, life: 0, max: 0.5, vx: 0, vy: 0, vz: 0 });
    }
    var dropMat = track(new THREE.MeshBasicMaterial({ color: 0x9fdcf3, transparent: true, opacity: 0.9 }));
    for (var di = 0; di < 24; di++) {
      var dm = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), dropMat);
      dm.visible = false;
      root.add(dm);
      droplets.push({ mesh: dm, life: 0, max: 0.6, vx: 0, vy: 0, vz: 0 });
    }

    function spawnFrom(pool, x, y, z, n, speed, up) {
      var made = 0;
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (p.life > 0) continue;
        p.life = p.max * (0.75 + Math.random() * 0.4);
        p.mesh.visible = true;
        p.mesh.position.set(x, y, z);
        var a = Math.random() * Math.PI * 2;
        var sp = speed * (0.4 + Math.random() * 0.7);
        p.vx = Math.cos(a) * sp;
        p.vz = Math.sin(a) * sp;
        p.vy = up * (0.5 + Math.random() * 0.8);
        if (++made >= n) break;
      }
    }
    function burstDust(x, y, z, n) { spawnFrom(puffs, x, y + 0.04, z, n || 5, 0.6, 0.5); }
    function burstSparkle(x, y, z, n) { spawnFrom(sparkles, x, y, z, n || 8, 1.1, 1.7); }
    function burstSplash(x, y, z) { spawnFrom(droplets, x, y, z, 14, 1.3, 2.4); }

    function updateParticles(list, dt, gravity) {
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (p.life <= 0) continue;
        p.life -= dt;
        p.vy -= gravity * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        var k = Math.max(p.life / p.max, 0);
        p.mesh.scale.setScalar(0.4 + k * (i % 2 ? 0.9 : 0.6));
        if (p.mesh.position.y < 0.02) {
          p.mesh.position.y = 0.02;
          p.vy = 0;
          p.vx *= 0.85;
          p.vz *= 0.85;
        }
        if (p.life <= 0) p.mesh.visible = false;
      }
    }

    // ---- 木头 ----
    var logMat = track(new THREE.MeshLambertMaterial({ color: 0xb07a46 }));
    var logEndMat = track(new THREE.MeshLambertMaterial({ color: 0xe8c48f }));
    function spawnLog(x, z, tx, tz) {
      var gy = heightAt(x, z);
      var g = new THREE.Group();
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.36, 9), logMat);
      body.rotation.z = Math.PI / 2;
      body.castShadow = true;
      g.add(body);
      var e1 = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.01, 9), logEndMat);
      e1.rotation.z = Math.PI / 2;
      e1.position.x = 0.182;
      var e2 = e1.clone();
      e2.position.x = -0.182;
      g.add(e1, e2);
      var dx = tx - x;
      var dz = tz - z;
      var len = Math.hypot(dx, dz) || 1;
      var ang = Math.atan2(dz, dx) + (Math.random() - 0.5) * 0.6;
      g.position.set(x + Math.cos(ang) * 0.25, gy + 0.55, z + Math.sin(ang) * 0.25);
      g.rotation.y = Math.random() * Math.PI;
      root.add(g);
      logs.push({
        group: g, vx: Math.cos(ang) * 0.7, vz: Math.sin(ang) * 0.7, vy: 2.0,
        settled: false, siteX: x, siteZ: z, age: 0
      });
    }
    function updateLogs(dt, px, pz, py, pickup) {
      var got = 0;
      for (var i = logs.length - 1; i >= 0; i--) {
        var l = logs[i];
        l.age += dt;
        if (!l.settled) {
          l.vy -= 9 * dt;
          l.group.position.y += l.vy * dt;
          l.group.position.x += l.vx * dt;
          l.group.position.z += l.vz * dt;
          l.group.rotation.z += dt * 5;
          var hh = heightAt(l.group.position.x, l.group.position.z);
          if (hh < 0) {
            l.group.position.y = Math.max(l.group.position.y, 0.1);
            if (l.group.position.y <= 0.12) {
              l.group.position.x = l.siteX;
              l.group.position.z = l.siteZ;
              l.group.position.y = heightAt(l.siteX, l.siteZ) + 0.1;
              l.group.rotation.z = Math.PI / 2;
              l.settled = true;
            }
          } else if (l.group.position.y <= hh + 0.09) {
            l.group.position.y = hh + 0.1;
            l.group.rotation.z = Math.PI / 2;
            l.settled = true;
          }
        } else if (pickup) {
          var dist = Math.hypot(l.group.position.x - px, l.group.position.z - pz);
          if (dist < 1.15 && Math.abs(l.group.position.y - py) < 1.6) {
            burstSparkle(l.group.position.x, l.group.position.y + 0.2, l.group.position.z, 5);
            root.remove(l.group);
            logs.splice(i, 1);
            got++;
          }
        }
      }
      return got;
    }

    function update(dt, time, state) {
      waterUniforms.uTime.value = time;
      foamMeshes.forEach(function (f) {
        f.material.opacity = 0.26 + 0.12 * Math.sin(time * 1.4 + f.userData.phase);
        var s = 1 + 0.012 * Math.sin(time * 1.1 + f.userData.phase);
        f.scale.set(s, s, 1);
      });
      clouds.forEach(function (c) {
        c.ang += c.speed * dt;
        c.g.position.set(Math.cos(c.ang) * c.rad, c.y + Math.sin(time * 0.25 + c.ang) * 0.25, Math.sin(c.ang) * c.rad);
      });
      // 树
      trees.forEach(function (t) {
        if (t.shake > 0) {
          t.shake = Math.max(0, t.shake - dt);
          t.group.rotation.z = Math.sin(t.shake * 46) * t.shake * 0.7;
        }
        if (!t.alive) {
          t.fall = Math.min(1.45, t.fall + dt * 2.2);
          t.group.rotation.z = t.fall;
          t.group.position.y = t.groundY - Math.min(t.fall, 0.4) * 0.12;
        }
      });
      // 斧子
      if (!axeState.held) {
        axeGroup.position.y = axeState.groundY + 0.12 + Math.sin(time * 2.4) * 0.035;
        axeRing.position.set(axeState.x, axeState.groundY + 0.04, axeState.z);
        axeRing.material.opacity = 0.65 + 0.25 * Math.sin(time * 3);
      }
      // 星星
      stars.forEach(function (s) {
        if (s.taken) return;
        s.group.position.y = s.baseY + Math.sin(time * 2 + s.phase) * 0.09;
        s.mesh.rotation.y = time * 1.6 + s.phase;
        s.halo.rotation.z = time * 0.8;
        s.halo.material.opacity = 0.28 + 0.14 * Math.sin(time * 3 + s.phase);
      });
      // 建筑
      if (building && building.userData.grow < 1) {
        building.userData.grow = Math.min(1, building.userData.grow + dt * 1.6);
        var g = building.userData.grow;
        var sc = 1 - Math.pow(1 - g, 3);
        building.scale.setScalar(Math.max(0.02, sc));
      }
      if (beam) beam.rotation.y = time * 0.7;
      if (smoke.length) {
        smoke.forEach(function (s) {
          if (!building || building.userData.grow < 0.8) return;
          s.life -= dt;
          if (s.life <= 0) {
            s.life = 1.6 + Math.random() * 1.2;
            s.mesh.visible = true;
            s.mesh.position.set(camp.x + 0.55, camp.groundY + 2.5, camp.z - 0.3);
          }
          s.mesh.position.y += dt * 0.5;
          s.mesh.position.x += dt * 0.18;
          var k = Math.max(0, Math.min(1, s.life / 1.8));
          s.mesh.scale.setScalar(0.6 + (1 - k) * 1.6);
          s.mesh.material = M.cloud;
        });
      }
      updateParticles(puffs, dt, 1.6);
      updateParticles(sparkles, dt, 4.2);
      updateParticles(droplets, dt, 7.5);
    }

    function collectStars(px, py, pz) {
      var got = [];
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        if (s.taken) continue;
        var dx = s.group.position.x - px;
        var dy = s.group.position.y - py;
        var dz = s.group.position.z - pz;
        if (dx * dx + dy * dy + dz * dz < 0.78 * 0.78) {
          s.taken = true;
          s.group.visible = false;
          burstSparkle(s.group.position.x, s.group.position.y, s.group.position.z, 9);
          got.push(i);
        }
      }
      return got;
    }

    function damageTree(tree) {
      if (!tree.alive) return 'dead';
      tree.hp -= 1;
      tree.shake = 0.34;
      burstSparkle(tree.x, tree.groundY + 1.3, tree.z, 4);
      if (tree.hp > 0) return 'hit';
      tree.alive = false;
      // 从可点击列表移除
      for (var i = pickList.length - 1; i >= 0; i--) {
        if (pickList[i].userData && pickList[i].userData.ref === tree) pickList.splice(i, 1);
      }
      return 'fall';
    }

    function setCampReady(on) { readyRing.visible = !!on && !building; }

    function dispose() {
      scene.remove(root);
      root.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
      });
      disposables.forEach(function (d) {
        if (d && d.dispose) {
          try { d.dispose(); } catch (e) { /* ignore */ }
        }
      });
      if (scene.background && scene.background.dispose) {
        try { scene.background.dispose(); } catch (e2) { /* ignore */ }
      }
      scene.background = null;
    }

    placeAxeFree();

    return {
      root: root,
      level: level,
      heightAt: heightAt,
      trees: trees,
      stars: stars,
      logs: logs,
      axe: axeGroup,
      axeRing: axeRing,
      axeState: axeState,
      camp: camp,
      pickList: pickList,
      groundMeshes: groundMeshes,
      buildingRef: function () { return building; },
      placeAxeFree: placeAxeFree,
      layAxeAt: layAxeAt,
      setAxePickable: setAxePickable,
      setAxeHeld: function (held) { axeState.held = !!held; if (held) { axeRing.visible = false; setAxePickable(false); } },
      spawnLog: spawnLog,
      updateLogs: updateLogs,
      damageTree: damageTree,
      build: build,
      setCampReady: setCampReady,
      collectStars: collectStars,
      burstDust: burstDust,
      burstSparkle: burstSparkle,
      burstSplash: burstSplash,
      update: update,
      dispose: dispose
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
