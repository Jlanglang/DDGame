// 黏脚小岛 · 程序化音效（WebAudio，零外部资源）
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};

  var ctx = null;
  var master = null;
  var sfxBus = null;
  var ambBus = null;
  var muted = false;
  var lastStep = 0;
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
      noise({ dur: 0.05, gain: 0.05, freq: 320, freqEnd: 160 });
      tone({ freq: 110, freqEnd: 70, dur: 0.06, gain: 0.035, type: 'sine' });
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
    chop: function () {
      noise({ dur: 0.07, gain: 0.12, freq: 1800, freqEnd: 500 });
      tone({ freq: 170, freqEnd: 90, dur: 0.09, gain: 0.1, type: 'square' });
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
    locked: function () {
      tone({ freq: 190, freqEnd: 120, dur: 0.14, gain: 0.06, type: 'square' });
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
