
(function () {
  'use strict';

  // ---- 设置 ----
  var CONFIG = {
    theme: 'ok',      
    voice: 'kalimba', 
    gold: 'fixed'     
  };

  var THEMES = {
    ok: { paper: '#FFFFFB', inks: ['#1C1C1C', '#D0104C', '#005CAF'] },
    cn: { paper: '#F5F0E4', inks: ['#1F1D1A', '#BF242A', '#1685A9'] }
  };
  var NOTES = [587.33, 698.46, 659.26, 523.25, 783.99];          // D5 F5 E5 C5 G5
  var PAIRS = [[0, 1], [2, 0], [1, 2], [0, 2], [1, 0]];            // 每块滴下的外圈、内圈颜色
  var BLOCK_X = [0, 302, 410, 517, 820], BLOCK_W = [260, 66, 65, 260, 260]; // logo 原图（1080 宽）里的位置
  var MOTIFS = {
    douyin: [0, 2, 4], kuaishou: [1, 3, 4], bilibili: [0, 3, 2], xhs: [4, 3, 2], channels: [2, 4, 3],
    tiktok: [0, 4, 2], youtube: [3, 1, 4], instagram: [2, 3, 4], reddit: [4, 2, 0], mail: [0, 1, 2]
  };

  var stage = document.getElementById('stage');
  var canvas = document.getElementById('paper');
  var organ = document.getElementById('organ');
  var sealsEl = document.getElementById('seals');
  var keys = Array.prototype.slice.call(organ.querySelectorAll('.key'));
  var ctx = canvas.getContext('2d');
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  stage.classList.remove('t-ok', 't-cn');
  stage.classList.add(CONFIG.theme === 'cn' ? 't-cn' : 't-ok');
  if (CONFIG.theme === 'cn') {
    var kai = document.createElement('link');
    kai.rel = 'stylesheet';
    kai.href = 'https://fonts.googleapis.com/css2?family=Ma+Shan+Zheng&display=swap';
    document.head.appendChild(kai);
  }
  var theme = THEMES[CONFIG.theme === 'cn' ? 'cn' : 'ok'];
  function color(i) { return i < 0 ? theme.paper : theme.inks[i % 3]; }

  var W = 1440, H = 900, dpr = 1;
  var polys = [], anims = [], drips = [], strokes = [], flecks = [];
  var dirty = true, needResample = false, ci = 0;
  var timers = [];
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

  // ---- 尺寸、金箔 ----
  function resize() {
    var r = stage.getBoundingClientRect();
    W = Math.max(320, r.width);
    H = Math.max(480, r.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    makeFlecks();
    dirty = true;
  }
  // 洒金：固定种子的随机碎金箔，换尺寸时位置不乱跳。
  function makeFlecks() {
    var s = 20261204;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
    var n = Math.round((W * H) / 8500);
    flecks = [];
    for (var i = 0; i < n; i++) {
      var x = rnd() * W, y = rnd() * H;
      var size = 1.2 + Math.pow(rnd(), 2.2) * 5.5;
      var rot = rnd() * Math.PI;
      var pts = [];
      for (var k = 0; k < 4; k++) {
        var a = rot + (k / 4) * Math.PI * 2 + (rnd() - 0.5) * 0.9;
        var rr = size * (0.55 + rnd() * 0.6);
        pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      flecks.push({ pts: pts, alpha: 0.45 + rnd() * 0.45 });
    }
  }

  function local(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function blockRect(i) {
    var o = organ.getBoundingClientRect(), m = stage.getBoundingClientRect();
    var s = o.width / 1080;
    return { x: o.left - m.left + BLOCK_X[i] * s, y: o.top - m.top, w: BLOCK_W[i] * s, h: o.height };
  }
  // 开场那排墨：在 logo 底边和印章顶边之间，偏上一点。
  function rowY() {
    var r = blockRect(0), bottom = r.y + r.h;
    var s = sealsEl.getBoundingClientRect(), m = stage.getBoundingClientRect();
    var floor = s.top - m.top - 30;
    return bottom + Math.max(40, floor - bottom) * 0.42;
  }

  // ---- 墨流：一滴墨把周围已有的纹样按面积守恒往外推 ----
  function movable() {
    var list = polys.map(function (p) { return p.pts; });
    if (CONFIG.gold === 'float') flecks.forEach(function (f) { list.push(f.pts); });
    return list;
  }
  function circle(cx, cy, r, n) {
    var pts = new Array(n * 2);
    for (var i = 0; i < n; i++) { var a = (i / n) * Math.PI * 2; pts[i * 2] = cx + Math.cos(a) * r; pts[i * 2 + 1] = cy + Math.sin(a) * r; }
    return pts;
  }
  function drop(cx, cy, R, c) {
    var n = Math.max(64, Math.min(420, Math.round((Math.PI * 2 * R) / 5)));
    polys.push({ c: c, pts: circle(cx, cy, 0.5, n) });
    anims.push({ cx: cx, cy: cy, R: R, prev: 0.5, t0: performance.now(), dur: still ? 1 : 520 });
    if (polys.length > 110) polys.shift();
  }
  // rich（开场）：色、纸、另一色、纸、中心一点，五层；平时三层。
  function dropSet(x, y, R, pair, rich) {
    var a = pair[0], b = pair[1];
    var layers = rich ? [[a, 1], [-1, 0.74], [b, 0.52], [-1, 0.3], [a, 0.14]] : [[a, 1], [-1, 0.62], [b, 0.36]];
    var step = still ? 0 : 150;
    layers.forEach(function (l, j) {
      if (j === 0) drop(x, y, R * l[1], l[0]);
      else later(function () { drop(x, y, R * l[1], l[0]); }, j * step);
    });
  }
  function grow(cx, cy, dA) {
    movable().forEach(function (a) {
      for (var i = 0; i < a.length; i += 2) {
        var dx = a[i] - cx, dy = a[i + 1] - cy, d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) continue;
        var k = Math.sqrt(1 + dA / d2);
        a[i] = cx + dx * k; a[i + 1] = cy + dy * k;
      }
    });
  }
  // 引一笔：离这条水平线越近，被带着往 x 方向走得越多。
  function tine(y0, dz, c) {
    movable().forEach(function (a) {
      for (var i = 0; i < a.length; i += 2) {
        var w = Math.exp(-Math.abs(a[i + 1] - y0) / c);
        if (w < 0.003) continue;
        a[i] += dz * w;
      }
    });
  }
  function stir(x, y, dx, dy) {
    var s2 = 2 * 70 * 70;
    movable().forEach(function (a) {
      for (var i = 0; i < a.length; i += 2) {
        var ex = a[i] - x, ey = a[i + 1] - y;
        var w = Math.exp(-(ex * ex + ey * ey) / s2);
        if (w < 0.002) continue;
        a[i] += dx * w * 1.15; a[i + 1] += dy * w * 1.15;
      }
    });
    needResample = true; dirty = true;
  }
  function resample() {
    polys.forEach(function (p) {
      var a = p.pts;
      if (a.length > 7000) return;
      var out = [], n = a.length / 2;
      for (var i = 0; i < n; i++) {
        var x0 = a[i * 2], y0 = a[i * 2 + 1], j = (i + 1) % n, x1 = a[j * 2], y1 = a[j * 2 + 1];
        out.push(x0, y0);
        var dx = x1 - x0, dy = y1 - y0;
        if (dx * dx + dy * dy > 64) out.push((x0 + x1) / 2, (y0 + y1) / 2);
      }
      p.pts = out;
    });
    needResample = false;
  }

  function tick(now) {
    if (drips.length) {
      var left = [];
      drips.forEach(function (d) {
        var t = Math.min(1, (now - d.t0) / d.dur);
        d.y = d.y0 + (d.y1 - d.y0) * t * t;
        if (t >= 1) dropSet(d.x, d.y1, d.R, d.pair, d.rich); else left.push(d);
      });
      drips = left;
      dirty = true;
    }
    if (anims.length) {
      var live = [];
      anims.forEach(function (an) {
        var t = Math.min(1, (now - an.t0) / an.dur);
        var r = Math.max(0.5, an.R * (1 - Math.pow(1 - t, 3)));
        grow(an.cx, an.cy, r * r - an.prev * an.prev);
        an.prev = r;
        if (t < 1) live.push(an);
      });
      anims = live;
      needResample = true; dirty = true;
    }
    if (strokes.length) {
      var going = [];
      strokes.forEach(function (s) {
        var t = Math.min(1, (now - s.t0) / s.dur);
        var e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        var z = s.Z * e;
        tine(s.y0, z - s.prev, s.c);
        s.prev = z;
        if (t < 1) going.push(s);
      });
      strokes = going;
      needResample = true; dirty = true;
    }
    if (needResample) resample();
    if (dirty) draw();
    requestAnimationFrame(tick);
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme.paper;
    ctx.fillRect(0, 0, W, H);
    polys.forEach(function (p) {
      var a = p.pts;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      for (var i = 2; i < a.length; i += 2) ctx.lineTo(a[i], a[i + 1]);
      ctx.closePath(); ctx.fillStyle = color(p.c); ctx.fill();
    });
    ctx.fillStyle = '#C9A45C';
    flecks.forEach(function (f) {
      var a = f.pts;
      ctx.globalAlpha = f.alpha;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[2], a[3]); ctx.lineTo(a[4], a[5]); ctx.lineTo(a[6], a[7]); ctx.closePath(); ctx.fill();
    });
    ctx.globalAlpha = 1;
    // 正在往下落的墨滴：上尖下圆。
    drips.forEach(function (d) {
      var y = d.y == null ? d.y0 : d.y;
      ctx.fillStyle = color(d.pair[0]);
      ctx.beginPath();
      ctx.moveTo(d.x, y - 11);
      ctx.bezierCurveTo(d.x + 2, y - 5, d.x + 7, y - 1, d.x + 7, y + 4);
      ctx.arc(d.x, y + 4, 7, 0, Math.PI, false);
      ctx.bezierCurveTo(d.x - 7, y - 1, d.x - 2, y - 5, d.x, y - 11);
      ctx.fill();
    });
    dirty = false;
  }

  // ---- 方块 ----
  var hits = [0, 0, 0, 0, 0];
  var dragging = false;
  function setDown(i, on) { keys[i].classList.toggle('down', on); }
  function hit(i, o) {
    o = o || {};
    hits[i] += 1;
    var k = keys[i];
    k.classList.remove('fa', 'fb');
    k.classList.add(hits[i] % 2 ? 'fa' : 'fb');
    if (!o.tap) keys.forEach(function (_, j) { if (j !== i) setDown(j, false); });
    setDown(i, true);
    if (o.tap) later(function () { setDown(i, false); }, 130);
    if (!o.silent) pluck(NOTES[i], o.soft ? 0.55 : 1, (i - 2) * 0.25);
    if (!o.motif) drip(i, o);
  }
  function drip(i, o) {
    var r = blockRect(i), row = rowY();
    var x = r.x + r.w * (o.compose ? 0.5 : 0.35 + Math.random() * 0.3);
    var y0 = r.y + r.h + 2;
    var y1 = o.compose ? row : row + (Math.random() - 0.5) * 120;
    var R = Math.max(30, Math.min(118, r.w * 0.62));
    if (r.w < 60) R = Math.max(26, r.w * 0.95);
    if (o.small) R *= 0.55;
    drips.push({ x: x, y0: y0, y1: y1, R: R, pair: PAIRS[i], rich: !!o.compose, t0: performance.now(), dur: still ? 1 : 340 });
    dirty = true;
  }
  keys.forEach(function (k, i) {
    k.addEventListener('pointerdown', function (e) {
      // 触摸时浏览器会把手指「锁」在按下的那块上；放开它，划过别的方块才收得到。
      try { k.releasePointerCapture(e.pointerId); } catch (err) { /* 不支持就算了 */ }
      dragging = true;
      hit(i);
    });
    k.addEventListener('pointerenter', function () { if (dragging) hit(i, { small: true, soft: true }); });
    k.addEventListener('click', function (e) { if (e.detail === 0) hit(i, { tap: true }); });
  });
  function release() { dragging = false; keys.forEach(function (_, j) { setDown(j, false); }); }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  // 开场：五块从左到右各滴一滴，排成一排，再沿这排引两笔（没有声音）。
  function compose() {
    var gap = still ? 0 : 240, start = still ? 0 : 520;
    [0, 1, 2, 3, 4].forEach(function (i, j) { later(function () { hit(i, { tap: true, silent: true, compose: true }); }, start + j * gap); });
    later(function () {
      var y0 = rowY();
      var Z = Math.min(170, W * 0.12);
      strokes.push({ y0: y0 - 16, Z: Z, c: 30, t0: performance.now(), dur: still ? 1 : 1300, prev: 0 });
      later(function () { strokes.push({ y0: y0 + 26, Z: -Z * 0.78, c: 26, t0: performance.now(), dur: still ? 1 : 1200, prev: 0 }); }, still ? 0 : 420);
    }, still ? 30 : start + 4 * gap + 340 + 1250);
  }

  // ---- 纸面 ----
  var ptr = null;
  function noteAt(y) {
    var steps = [0, 2, 4, 7, 9];
    var idx = Math.max(0, Math.min(14, Math.floor((1 - y / H) * 15)));
    return 440 * Math.pow(2, (60 + 12 * Math.floor(idx / 5) + steps[idx % 5] - 69) / 12);
  }
  canvas.addEventListener('pointerdown', function (e) {
    var p = local(e);
    ptr = { id: e.pointerId, x: p.x, y: p.y, sx: p.x, sy: p.y, moved: false, glide: 0, last: 0 };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 不支持就算了 */ }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!ptr || ptr.id !== e.pointerId) return;
    var p = local(e);
    if (!ptr.moved && Math.hypot(p.x - ptr.sx, p.y - ptr.sy) > 6) ptr.moved = true;
    if (ptr.moved) {
      stir(p.x, p.y, p.x - ptr.x, p.y - ptr.y);
      // 刮奏：搅墨的手每走 34px 拨一下。
      ptr.glide += Math.hypot(p.x - ptr.x, p.y - ptr.y);
      var t = performance.now();
      if (ptr.glide > 34 && t - ptr.last > 45) { ptr.glide = 0; ptr.last = t; pluck(noteAt(p.y), 0.4, (p.x / W) * 2 - 1); }
    }
    ptr.x = p.x; ptr.y = p.y;
  });
  function paperUp(e) {
    var s = ptr;
    ptr = null;
    if (!s || s.moved || e.type === 'pointercancel') return;
    var k = ci++;
    dropSet(s.x, s.y, Math.min(W, H) * (0.1 + Math.random() * 0.06), [k % 3, (k + 1) % 3], false);
    pluck(noteAt(s.y), 1, (s.x / W) * 2 - 1);
  }
  canvas.addEventListener('pointerup', paperUp);
  canvas.addEventListener('pointercancel', paperUp);

  // ---- 右上角 ----
  var muted = false;
  var muteBtn = document.getElementById('mute');
  muteBtn.addEventListener('click', function () {
    muted = !muted;
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.setAttribute('aria-label', muted ? '打开声音' : '静音');
    if (audio) audio.master.gain.value = muted ? 0 : 0.9;
  });
  // 换一张纸：纸面清空，logo 从左到右跳一遍、弹一遍，不滴墨。
  document.getElementById('fresh').addEventListener('click', function () {
    polys = []; anims = []; drips = []; strokes = [];
    makeFlecks(); dirty = true;
    [0, 1, 2, 3, 4].forEach(function (i, j) { later(function () { hit(i, { tap: true, motif: true }); }, j * 160); });
  });

  // ---- 印章 ----
  var qrToggle = document.getElementById('qr-toggle');
  var qrPop = document.getElementById('qr-pop');
  function setQr(open) {
    qrPop.hidden = !open;
    qrToggle.setAttribute('aria-expanded', String(open));
    qrToggle.classList.toggle('on', open);
    qrToggle.parentElement.classList.toggle('qr-open', open);
  }
  qrToggle.addEventListener('click', function () { setQr(qrPop.hidden); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !qrPop.hidden) { setQr(false); qrToggle.focus(); } });
  document.addEventListener('pointerdown', function (e) { if (!qrPop.hidden && !qrToggle.parentElement.contains(e.target)) setQr(false); });
  Array.prototype.forEach.call(sealsEl.querySelectorAll('.seal'), function (seal) {
    var playMotif = function () {
      (MOTIFS[seal.dataset.k] || [0, 2, 4]).forEach(function (b, j) { later(function () { hit(b, { tap: true, soft: true, motif: true }); }, j * 140); });
    };
    seal.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') playMotif(); });
    // 键盘切到印章时也弹（鼠标点击引起的聚焦不算，免得和悬停弹两遍）。
    seal.addEventListener('focus', function () { if (seal.matches(':focus-visible')) playMotif(); });
  });

  // ---- 声音 ----
  // 浏览器要访客先碰一下页面才准出声：鼠标是按下的那一刻，手机触屏要等手指抬起。
  // 所以声音引擎在页面打开时就先建好（这时是暂停的），访客一碰页面就打开它；
  // 还没打开时按下的音先记着，一打开就补上；等了太久（超过 LATE）的不补，免得过一会儿才响。
  var audio = null, noise = null, cache = {}, waiting = [];
  var LATE = 500;
  function unlockAudio() {
    var a = warmAudio();
    if (!a || a.ac.state === 'running' || document.hidden) return;
    var p = a.ac.resume();
    if (p && p.catch) p.catch(function () { /* 这次不准出声，等下一次碰页面 */ });
    // 老版本的 iOS 还要在这一下里真的放点什么才算解锁：放一个采样的静音。
    var s = a.ac.createBufferSource();
    s.buffer = a.ac.createBuffer(1, 1, a.ac.sampleRate);
    s.connect(a.ac.destination);
    s.start(0);
  }
  ['pointerdown', 'pointerup', 'mousedown', 'touchend', 'keydown', 'click'].forEach(function (type) {
    document.addEventListener(type, unlockAudio, true);
  });
  // 切到别的标签页、锁屏时暂停，省电也把声卡让出来；回来时马上接着开（访客碰过页面，不用再点一下）。
  document.addEventListener('visibilitychange', function () {
    if (!audio) return;
    if (document.hidden) { if (audio.ac.state === 'running') audio.ac.suspend(); }
    else unlockAudio();
  });
  function flush() {
    if (!audio || audio.ac.state !== 'running') return;
    var t = performance.now(), list = waiting;
    waiting = [];
    list.forEach(function (n) { if (t - n.t < LATE) play(n.f, n.v, n.p); });
  }
  function warmAudio() {
    if (audio) return audio;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    var ac = new AC();
    if (ac.addEventListener) ac.addEventListener('statechange', flush);
    else ac.onstatechange = flush;
    var master = ac.createGain(); master.gain.value = muted ? 0 : 0.9;
    var comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 2.5; comp.attack.value = 0.01;
    // 偏暖的大厅混响：噪声先过一道低通再按指数衰减；前面留 25ms 的预延迟。
    var len = Math.floor(ac.sampleRate * 3.4);
    var ir = ac.createBuffer(2, len, ac.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = ir.getChannelData(ch), lp = 0;
      for (var i = 0; i < len; i++) { lp = lp * 0.55 + (Math.random() * 2 - 1) * 0.45; d[i] = lp * Math.pow(1 - i / len, 2.6); }
    }
    var verb = ac.createConvolver(); verb.buffer = ir;
    var pre = ac.createDelay(0.1); pre.delayTime.value = 0.025;
    var wet = ac.createGain(); wet.gain.value = 0.42;
    var dry = ac.createGain(); dry.gain.value = 0.82;
    function bus(send) {
      var b = ac.createGain(), s = ac.createGain();
      s.gain.value = send;
      b.connect(dry); b.connect(s); s.connect(pre);
      return b;
    }
    audio = { ac: ac, master: master, harp: bus(1), guitar: bus(1.25), kalimba: bus(1.7) };
    pre.connect(verb); verb.connect(wet);
    dry.connect(master); wet.connect(master); master.connect(comp); comp.connect(ac.destination);
    var nlen = Math.floor(ac.sampleRate * 0.2);
    noise = ac.createBuffer(1, nlen, ac.sampleRate);
    var nd = noise.getChannelData(0);
    for (var j = 0; j < nlen; j++) nd[j] = Math.random() * 2 - 1;
    return audio;
  }
  function pluck(freq, vol, pan) {
    if (muted) return;
    if (!audio || audio.ac.state !== 'running') {
      waiting.push({ f: freq, v: vol, p: pan, t: performance.now() });
      if (waiting.length > 16) waiting.shift();
      return;
    }
    play(freq, vol, pan);
  }
  function play(freq, vol, pan) {
    if (CONFIG.voice === 'harp') harp(freq, vol, pan);
    else if (CONFIG.voice === 'guitar') guitar(freq, vol, pan);
    else kalimba(freq, vol, pan);
  }
  function panner(ac, value) {
    if (!ac.createStereoPanner) return null;
    var p = ac.createStereoPanner(); p.pan.value = value; return p;
  }
  function envSine(ac, f, gain, len, t, dest, attack) {
    var o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    var g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + (attack || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + len + 0.05);
  }
  function click(ac, t, freq, q, peak, len, dest) {
    var n = ac.createBufferSource(); n.buffer = noise;
    var bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
    var g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(bp); bp.connect(g); g.connect(dest); n.start(t); n.stop(t + len + 0.02);
  }
  // 拇指琴：两片簧片（音高差约 3 音分，左右各一）叠在一起；基音 + 二次泛音 + 拇指琴特有的高次不谐和泛音（很快消失）；
  // 起音有一点拨簧片的「嗒」；琴箱低频略提；余音低音长、高音短；混响送得最多。
  function kalimba(freq, vol, pan) {
    var ac = audio.ac, now = ac.currentTime, v = vol == null ? 1 : vol;
    var T = Math.max(1.4, Math.min(3.4, 3.8 - freq / 500));
    var sum = ac.createGain(); sum.gain.value = 0.9 * v;
    var shelf = ac.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 260; shelf.gain.value = 3;
    var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000; lp.Q.value = 0.5;
    sum.connect(shelf); shelf.connect(lp);
    var p = panner(ac, Math.max(-0.5, Math.min(0.5, pan || 0)));
    if (p) { lp.connect(p); p.connect(audio.kalimba); } else lp.connect(audio.kalimba);
    [[1.0017, -0.25], [0.9983, 0.25]].forEach(function (tine) {
      var side = panner(ac, tine[1]);
      var dest = sum;
      if (side) { side.connect(sum); dest = side; }
      [[1, 0.42, T], [2, 0.05, T * 0.3], [5.4, 0.12, 0.12], [8.9, 0.035, 0.05]].forEach(function (pt) {
        envSine(ac, freq * tine[0] * pt[0], pt[1], pt[2], now, dest);
      });
    });
    click(ac, now, 3200, 2, 0.08 * v, 0.012, sum);
  }
  // Karplus-Strong 一根弦：smooth 越大激励越软，at 是拨弦位置（占弦长的比例），t60 是余音长度。
  function string(kind, freq, smooth, at, mix, t60) {
    var key = kind + '|' + Math.round(freq * 10);
    if (cache[key]) return cache[key];
    var ac = audio.ac, sr = ac.sampleRate;
    var len = Math.floor(sr * (t60 + 0.4));
    var buf = ac.createBuffer(1, len, sr), out = buf.getChannelData(0);
    var N = Math.max(4, Math.round(sr / freq));
    var raw = new Float32Array(N), prev = 0, i;
    for (i = 0; i < N; i++) { prev = prev * smooth + (Math.random() * 2 - 1) * (1 - smooth); raw[i] = prev; }
    var P = Math.max(1, Math.round(N * at));
    var line = new Float32Array(N);
    for (i = 0; i < N; i++) line[i] = raw[i] - raw[(i - P + N) % N];
    var keep = Math.exp(Math.log(0.001) / (t60 * freq));
    var idx = 0, peak = 0;
    for (var n = 0; n < len; n++) {
      var a = line[idx], b = line[(idx + 1) % N];
      out[n] = a; line[idx] = (a * mix + b * (1 - mix)) * keep; idx = (idx + 1) % N;
      if (Math.abs(a) > peak) peak = Math.abs(a);
    }
    var k = peak ? 0.9 / peak : 1;
    for (n = 0; n < len; n++) out[n] *= k;
    cache[key] = buf;
    return buf;
  }
  function twoStrings(ac, buf, t60, now, sum, detune, spread) {
    [[1 + detune, -spread], [1 - detune, spread]].forEach(function (s) {
      var src = ac.createBufferSource(); src.buffer = buf; src.playbackRate.value = s[0];
      var g = ac.createGain(); g.gain.value = 0.5; src.connect(g);
      var p = panner(ac, s[1]);
      if (p) { g.connect(p); p.connect(sum); } else g.connect(sum);
      src.start(now); src.stop(now + t60 + 0.4);
    });
  }
  function chain(ac, nodes) { for (var i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; }
  function filter(ac, type, f, q, gain) {
    var b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (gain != null) b.gain.value = gain;
    return b;
  }
  // 竖琴（之前记下来的那一版）。
  function harp(freq, vol, pan) {
    var ac = audio.ac, now = ac.currentTime, v = vol == null ? 1 : vol;
    var t60 = Math.max(1.8, Math.min(6, 6.5 - freq / 180));
    var buf = string('harp', freq, 0.6, 0.42, 0.55, t60);
    var sum = ac.createGain();
    sum.gain.setValueAtTime(0, now); sum.gain.linearRampToValueAtTime(0.62 * v, now + 0.006);
    var out = chain(ac, [sum, filter(ac, 'lowshelf', 240, null, 3.5), filter(ac, 'peaking', 3000, 0.9, -4.5), filter(ac, 'lowpass', 5200, 0.5)]);
    var p = panner(ac, Math.max(-0.6, Math.min(0.6, pan || 0)));
    if (p) { out.connect(p); p.connect(audio.harp); } else out.connect(audio.harp);
    twoStrings(ac, buf, t60, now, sum, 0.0011, 0.18);
    envSine(ac, freq, 0.22, t60 * 0.75, now, sum, 0.008);
    envSine(ac, freq * 2, 0.06, t60 * 0.35, now, sum, 0.008);
  }
  // 古典吉他：比竖琴低一个八度，两根弦叠在一起、垫一层基音，琴箱在 100Hz、210Hz、400Hz 附近共鸣。
  function guitar(freq, vol, pan) {
    var ac = audio.ac, now = ac.currentTime, v = vol == null ? 1 : vol;
    var f = freq / 2;
    var t60 = Math.max(1.6, Math.min(5.2, 5.6 - f / 200));
    var buf = string('guitar', f, 0.62, 0.24, 0.5, t60);
    var sum = ac.createGain();
    sum.gain.setValueAtTime(0, now); sum.gain.linearRampToValueAtTime(0.66 * v, now + 0.004);
    var out = chain(ac, [sum, filter(ac, 'peaking', 100, 1.3, 6), filter(ac, 'peaking', 210, 1.1, 4), filter(ac, 'peaking', 400, 1, 1.5), filter(ac, 'peaking', 2600, 1, -2.5), filter(ac, 'lowpass', 4800, 0.6)]);
    var p = panner(ac, Math.max(-0.5, Math.min(0.5, pan || 0)));
    var dest = out;
    if (p) { out.connect(p); dest = p; }
    dest.connect(audio.guitar);
    twoStrings(ac, buf, t60, now, sum, 0.0009, 0.22);
    envSine(ac, f, 0.16, t60 * 0.6, now, sum, 0.008);
    envSine(ac, f * 2, 0.04, t60 * 0.3, now, sum, 0.008);
    click(ac, now, 1800, 1, 0.05 * v, 0.014, dest);
  }

  // ---- 启动 ----
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  else window.addEventListener('resize', resize);
  requestAnimationFrame(tick);
  compose();
  // 第一帧画出来以后、开场墨滴落下之前，先把声音引擎建好（第一次建要一两百毫秒，不让它卡在访客的第一下上）。
  requestAnimationFrame(function () { setTimeout(warmAudio, 0); });
})();
