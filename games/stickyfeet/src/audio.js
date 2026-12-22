// 黏脚小岛 · 程序化音效（WebAudio，零外部资源）
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};

  var ctx = null;
  var master = null;
  var sfxBus = null;
  var ambBus = null;
  var musicBus = null;
  var musicTimer = null;
  var musicNext = 0;
  var musicBar = 0;
  var musicStarted = false;
  var muted = false;
  var lastStep = 0;
  var lastDuang = 0;
  var chargeOsc = null;
  var chargeGain = null;
  var birdTimer = null;
  var started = false;

  function now() { return ctx ? ctx.currentTime : 0; }

  function makeNoiseBuffer(sec) {
    var len = Math.floor(ctx.sampleRate * sec);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function envGain(t0, attack, dur, peak) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    return g;
  }

  function tone(opt) {
    if (!ctx) return;
    var t0 = now() + (opt.when || 0);
    var dur = opt.dur || 0.15;
    var osc = ctx.createOscillator();
    var g = envGain(t0, opt.attack || 0.008, dur, opt.gain || 0.1);
    osc.type = opt.type || 'sine';
    osc.frequency.setValueAtTime(opt.freq, t0);
    if (opt.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opt.freqEnd), t0 + dur);
    osc.connect(g);
    g.connect(sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(opt) {
    if (!ctx) return;
    var t0 = now() + (opt.when || 0);
    var dur = opt.dur || 0.15;
    var src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(dur + 0.05);
    var filter = ctx.createBiquadFilter();
    filter.type = opt.filter || 'lowpass';
    filter.frequency.setValueAtTime(opt.freq || 800, t0);
    if (opt.freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(40, opt.freqEnd), t0 + dur);
    filter.Q.value = opt.q || 0.8;
    var g = envGain(t0, opt.attack || 0.005, dur, opt.gain || 0.1);
    src.connect(filter);
    filter.connect(g);
    g.connect(sfxBus);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  var SFX = {
    ui: function () { tone({ freq: 660, freqEnd: 880, dur: 0.06, gain: 0.06, type: 'triangle' }); },
    step: function () {
      if (!ctx) return;
      var t = now();
      if (t - lastStep < 0.09) return;
      lastStep = t;
      var p = 0.92 + Math.random() * 0.18;
      noise({ dur: 0.05, gain: 0.05, freq: 320 * p, freqEnd: 160 * p });
      tone({ freq: 110 * p, freqEnd: 70 * p, dur: 0.06, gain: 0.035, type: 'sine' });
    },
    jump: function () {
      tone({ freq: 300, freqEnd: 780, dur: 0.16, gain: 0.09, type: 'sine' });
      tone({ freq: 150, freqEnd: 320, dur: 0.2, gain: 0.06, type: 'triangle', when: 0.02 });
      noise({ dur: 0.08, gain: 0.05, freq: 900, freqEnd: 300 });
    },
    land: function () {
      tone({ freq: 120, freqEnd: 55, dur: 0.12, gain: 0.1, type: 'sine' });
      noise({ dur: 0.09, gain: 0.07, freq: 400, freqEnd: 120 });
    },
    splash: function () {
      noise({ dur: 0.45, gain: 0.14, freq: 1400, freqEnd: 220, filter: 'bandpass', q: 0.7 });
      tone({ freq: 420, freqEnd: 140, dur: 0.32, gain: 0.07, type: 'sine' });
    },
    swing: function () {
      if (!ctx) return;
      var t0 = now();
      var src = ctx.createBufferSource();
      src.buffer = makeNoiseBuffer(0.22);
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(520, t0);
      bp.frequency.exponentialRampToValueAtTime(1900, t0 + 0.14);
      var g = envGain(t0, 0.03, 0.2, 0.055);
      src.connect(bp);
      bp.connect(g);
      g.connect(sfxBus);
      src.start(t0);
      src.stop(t0 + 0.24);
    },
    squeak: function () {
      tone({ freq: 640, freqEnd: 900, dur: 0.12, gain: 0.05, type: 'triangle' });
      tone({ freq: 920, freqEnd: 560, dur: 0.14, gain: 0.04, type: 'sine', when: 0.14 });
      tone({ freq: 620, freqEnd: 860, dur: 0.12, gain: 0.045, type: 'triangle', when: 0.3 });
    },
    chop: function () {
      var p = 0.9 + Math.random() * 0.22;
      noise({ dur: 0.07, gain: 0.13, freq: 1800 * p, freqEnd: 480 * p });
      tone({ freq: 175 * p, freqEnd: 88 * p, dur: 0.1, gain: 0.1, type: 'square' });
      noise({ dur: 0.16, gain: 0.045, freq: 900, freqEnd: 260, filter: 'bandpass', q: 0.9, when: 0.01 });
    },
    treefall: function () {
      noise({ dur: 0.5, gain: 0.1, freq: 700, freqEnd: 90 });
      tone({ freq: 190, freqEnd: 48, dur: 0.4, gain: 0.09, type: 'triangle' });
    },
    pickup: function () {
      tone({ freq: 660, dur: 0.08, gain: 0.08, type: 'triangle' });
      tone({ freq: 990, dur: 0.12, gain: 0.08, type: 'triangle', when: 0.07 });
    },
    star: function () {
      tone({ freq: 1046, dur: 0.14, gain: 0.075, type: 'sine' });
      tone({ freq: 1318, dur: 0.14, gain: 0.075, type: 'sine', when: 0.07 });
      tone({ freq: 1568, dur: 0.22, gain: 0.08, type: 'sine', when: 0.14 });
    },
    build: function () {
      [523, 659, 784, 1046].forEach(function (f, i) {
        tone({ freq: f, dur: 0.26, gain: 0.09, type: 'triangle', when: i * 0.09 });
      });
      tone({ freq: 1046, dur: 0.5, gain: 0.06, type: 'sine', when: 0.42 });
      noise({ dur: 0.25, gain: 0.05, freq: 2400, freqEnd: 800, filter: 'highpass', when: 0.4 });
    },
    win: function () {
      var notes = [523, 659, 784, 1046, 988, 1175, 1568];
      notes.forEach(function (f, i) {
        tone({ freq: f, dur: i === notes.length - 1 ? 0.55 : 0.2, gain: 0.085, type: 'triangle', when: i * 0.12 });
      });
    },
    boing: function () {
      tone({ freq: 240, freqEnd: 520, dur: 0.13, gain: 0.055, type: 'sine' });
      tone({ freq: 360, freqEnd: 620, dur: 0.1, gain: 0.025, type: 'triangle', when: 0.03 });
    },
    meow: function () {
      tone({ freq: 620, freqEnd: 880, dur: 0.13, gain: 0.05, type: 'sine' });
      tone({ freq: 760, freqEnd: 520, dur: 0.17, gain: 0.045, type: 'sine', when: 0.12 });
    },
    creak: function () {
      noise({ dur: 0.13, gain: 0.035, freq: 360, freqEnd: 170, filter: 'bandpass', q: 1.2 });
      tone({ freq: 190, freqEnd: 120, dur: 0.12, gain: 0.03, type: 'triangle' });
    },
    locked: function () {
      tone({ freq: 190, freqEnd: 120, dur: 0.14, gain: 0.06, type: 'square' });
    },
    plane: function () {
      tone({ freq: 130, freqEnd: 105, dur: 0.9, gain: 0.05, type: 'sawtooth', filter: 'lowpass' });
      tone({ freq: 118, freqEnd: 96, dur: 0.7, gain: 0.035, type: 'triangle', when: 0.35 });
    },
    duang: function () {
      if (!ctx) return;
      var t = now();
      if (t - lastDuang < 0.11) return;
      lastDuang = t;
      var p = 0.9 + Math.random() * 0.2;
      tone({ freq: 185 * p, freqEnd: 380 * p, dur: 0.13, gain: 0.055, type: 'sine' });
      tone({ freq: 330 * p, freqEnd: 150 * p, dur: 0.17, gain: 0.04, type: 'triangle', when: 0.045 });
    },
    magic: function () {
      [523, 659, 784, 1046, 1318].forEach(function (f, i) {
        tone({ freq: f, dur: 0.18, gain: 0.06, type: 'triangle', when: i * 0.055 });
      });
      noise({ dur: 0.26, gain: 0.03, freq: 3200, freqEnd: 900, filter: 'highpass', when: 0.04 });
    }
  };

  function startHiss() {
    if (!ctx || ambBus) return;
    var src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(4);
    src.loop = true;
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    lp.Q.value = 0.4;
    var lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    var lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);
    var g = ctx.createGain();
    g.gain.value = 0.045;
    var lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.21;
    var lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 0.02;
    lfo2.connect(lfo2Gain);
    lfo2Gain.connect(g.gain);
    src.connect(lp);
    lp.connect(g);
    g.connect(ambBus);
    src.start();
    lfo.start();
    lfo2.start();
  }

  function startSurf() {
    if (!ctx) return;
    // 远处涌浪：慢速起伏的带通噪声
    var src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(6);
    src.loop = true;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.35;
    var g = ctx.createGain();
    g.gain.value = 0.02;
    var lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    var lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.022;
    lfo.connect(lfoGain);
    lfoGain.connect(g.gain);
    var lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.055;
    var lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 120;
    lfo2.connect(lfo2Gain);
    lfo2Gain.connect(bp.frequency);
    src.connect(bp);
    bp.connect(g);
    g.connect(ambBus);
    src.start();
    lfo.start();
    lfo2.start();
  }

  function scheduleBird() {
    if (!ctx) return;
    clearTimeout(birdTimer);
    birdTimer = setTimeout(function () {
      if (ctx && !muted && started) {
        var base = 1900 + Math.random() * 900;
        var t0 = now() + 0.02;
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.018, t0 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
        var o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(base, t0);
        o.frequency.exponentialRampToValueAtTime(base * 1.35, t0 + 0.06);
        o.frequency.exponentialRampToValueAtTime(base * 0.95, t0 + 0.17);
        o.connect(g);
        g.connect(ambBus);
        o.start(t0);
        o.stop(t0 + 0.2);
        if (Math.random() < 0.5) {
          var o2 = ctx.createOscillator();
          var g2 = ctx.createGain();
          g2.gain.setValueAtTime(0.0001, t0 + 0.22);
          g2.gain.linearRampToValueAtTime(0.016, t0 + 0.25);
          g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
          o2.type = 'sine';
          o2.frequency.setValueAtTime(base * 1.08, t0 + 0.22);
          o2.frequency.exponentialRampToValueAtTime(base * 1.45, t0 + 0.28);
          o2.connect(g2);
          g2.connect(ambBus);
          o2.start(t0 + 0.22);
          o2.stop(t0 + 0.42);
        }
      }
      scheduleBird();
    }, 3200 + Math.random() * 4500);
  }

  // ---- 轻尤克里里 BGM（程序化，走主静音）----
  var UKE = {
    bpm: 86,
    // 尤克里里 GCEA 定弦的和弦按法（弦频 Hz）
    chords: {
      C:  { notes: [392.00, 261.63, 329.63, 523.25], root: 130.81 },
      G:  { notes: [392.00, 293.66, 392.00, 493.88], root: 98.00 },
      Am: { notes: [440.00, 261.63, 329.63, 440.00], root: 110.00 },
      F:  { notes: [440.00, 261.63, 349.23, 440.00], root: 87.31 }
    },
    order: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'C'],
    // 8 个八分音符位：dir 1 下扫 / -1 上扫 / 0 空；vel 是力度
    strum: [
      { dir: 1, vel: 0.95 }, { dir: 0, vel: 0 }, { dir: 1, vel: 0.72 }, { dir: -1, vel: 0.5 },
      { dir: 0, vel: 0 }, { dir: -1, vel: 0.46 }, { dir: 1, vel: 0.78 }, { dir: -1, vel: 0.42 }
    ]
  };

  function pluckNote(freq, t0, dur, peak, bright) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    var o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq, t0);
    o1.connect(g);
    var o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2, t0);
    var g2 = ctx.createGain();
    g2.gain.value = bright === undefined ? 0.22 : bright;
    o2.connect(g2);
    g2.connect(g);
    g.connect(musicBus);
    o1.start(t0);
    o2.start(t0);
    o1.stop(t0 + dur + 0.05);
    o2.stop(t0 + dur + 0.05);
  }

  function scheduleMusic() {
    if (!ctx || !musicBus) return;
    var beat = 60 / UKE.bpm;
    var slot = beat / 2;
    var barLen = beat * 4;
    var horizon = now() + 0.8;
    if (musicNext < now()) musicNext = now() + 0.08;
    while (musicNext < horizon) {
      var chord = UKE.chords[UKE.order[musicBar % UKE.order.length]];
      for (var s = 0; s < UKE.strum.length; s++) {
        var st = UKE.strum[s];
        if (!st.dir) continue;
        var t0 = musicNext + s * slot + Math.random() * 0.012;
        var accent = (s === 0 || s === 2) ? 1 : 0.82;
        for (var i = 0; i < chord.notes.length; i++) {
          var idx = st.dir > 0 ? i : chord.notes.length - 1 - i;
          if (st.dir < 0 && idx === 0) continue;
          pluckNote(chord.notes[idx], t0 + i * 0.014, 0.55 + (s === 0 ? 0.35 : 0), 0.045 * st.vel * accent, 0.22);
        }
      }
      // 低音轻拨：第 1、3 拍
      pluckNote(chord.root, musicNext + 0.01, 1.5, 0.05, 0.08);
      pluckNote(chord.root, musicNext + beat * 2 + 0.01, 1.1, 0.034, 0.08);
      musicNext += barLen;
      musicBar++;
    }
  }

  function startMusic() {
    if (!ctx || musicStarted) return;
    musicStarted = true;
    musicBus = ctx.createGain();
    musicBus.gain.value = 0.55;
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2800;
    lp.Q.value = 0.4;
    musicBus.connect(lp);
    lp.connect(master);
    musicNext = now() + 0.35;
    musicBar = 0;
    scheduleMusic();
    musicTimer = setInterval(scheduleMusic, 160);
  }

  var Audio = {
    init: function () {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume();
        return;
      }
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
      } catch (e) {
        ctx = null;
        return;
      }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.9;
      sfxBus.connect(master);
      ambBus = ctx.createGain();
      ambBus.gain.value = muted ? 0 : 1;
      ambBus.connect(master);
      startHiss();
      startSurf();
      startMusic();
      if (!started) {
        started = true;
        scheduleBird();
      }
      if (ctx.state === 'suspended') ctx.resume();
    },
    sfx: function (name) {
      if (!ctx || muted) return;
      if (ctx.state === 'suspended') ctx.resume();
      var fn = SFX[name];
      if (fn) fn();
    },
    chargeStart: function () {
      if (!ctx || muted) return;
      if (chargeOsc) return;
      chargeOsc = ctx.createOscillator();
      chargeOsc.type = 'sine';
      chargeOsc.frequency.value = 180;
      chargeGain = ctx.createGain();
      chargeGain.gain.value = 0.0001;
      chargeOsc.connect(chargeGain);
      chargeGain.connect(sfxBus);
      var t = now();
      chargeGain.gain.linearRampToValueAtTime(0.035, t + 0.05);
      chargeOsc.start(t);
    },
    chargeUpdate: function (p) {
      if (!ctx || !chargeOsc) return;
      chargeOsc.frequency.setTargetAtTime(180 + p * 420, now(), 0.03);
    },
    chargeEnd: function () {
      if (!ctx || !chargeOsc) return;
      var o = chargeOsc;
      var g = chargeGain;
      var t = now();
      try {
        g.gain.setTargetAtTime(0.0001, t, 0.02);
        o.stop(t + 0.12);
      } catch (e) { /* 已停 */ }
      chargeOsc = null;
      chargeGain = null;
    },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 1, now(), 0.02);
      if (ambBus) ambBus.gain.setTargetAtTime(muted ? 0 : 1, now(), 0.02);
      if (muted) Audio.chargeEnd();
    },
    isMuted: function () { return muted; },
    _mutedBeforeInit: function (m) { muted = !!m; }
  };

  SF.Audio = Audio;
})(typeof window !== 'undefined' ? window : globalThis);
