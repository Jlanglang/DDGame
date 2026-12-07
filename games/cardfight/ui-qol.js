/* 卡牌战斗 · 四页通用 QoL（横屏提示 / 减动效 / 页面淡入） */
(function (global) {
  'use strict';

  var reduced = false;
  try {
    reduced = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { /* ignore */ }

  function reducedMotion() { return reduced; }

  function initPageEnter() {
    if (reduced) return;
    var root = document.documentElement;
    root.classList.add('cf-page-enter');
  }

  function pageKey() {
    var p = (global.location.pathname || '').split('/').pop() || 'index.html';
    return p;
  }

  function initLandscapeTip() {
    var el = document.getElementById('landscapeTip');
    if (!el) return;
    var key = 'cf.landscapeDismiss.' + pageKey();
    var dismissed = false;
    try { dismissed = global.sessionStorage.getItem(key) === '1'; } catch (e) { /* ignore */ }

    function sync() {
      var show = false;
      try {
        show = global.matchMedia('(orientation: portrait) and (max-width: 900px)').matches;
      } catch (e2) { show = false; }
      el.hidden = dismissed || !show;
    }
    sync();
    try {
      global.matchMedia('(orientation: portrait)').addEventListener('change', sync);
    } catch (e3) {
      global.addEventListener('resize', sync);
    }
    var btn = document.getElementById('landscapeDismiss');
    if (btn) {
      btn.addEventListener('click', function () {
        dismissed = true;
        try { global.sessionStorage.setItem(key, '1'); } catch (e4) { /* ignore */ }
        el.hidden = true;
      });
    }
  }

  function boot() {
    initPageEnter();
    initLandscapeTip();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  global.CF_UI = {
    reducedMotion: reducedMotion,
    initPageEnter: initPageEnter,
    initLandscapeTip: initLandscapeTip
  };
})(window);