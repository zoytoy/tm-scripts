// ==UserScript==
// @name         LuckyLand Game Auto-Spin
// @namespace    local.luckyland.autospin
// @version      1.0.0
// @description  Holds the spin button (the game's own hold-to-autospin) on LuckyLand Unity slot games. Does nothing until you open a /game/ page AND press Start.
// @match        https://play.luckylandcasino.com/*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/luckyland-autospin.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/luckyland-autospin.user.js
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/*
 * How it works
 * ------------
 * LuckyLand games are Unity WebGL builds: the whole game is one <canvas id="unity-canvas">
 * inside a same-origin iframe. This script presses the spin button on that canvas and keeps
 * it held down, which triggers the game's built-in hold-to-autospin. A watchdog watches your
 * Gold Coin balance (read from the page header, outside the iframe); if it stops moving
 * (bonus popup, autospin dropped, etc.) it releases and re-presses the button.
 *
 * - Only activates on /game/* pages (it watches the URL, so it also works when the lobby
 *   launches a game without a full page reload) and shows a small panel bottom-left.
 * - Never starts by itself unless you set AUTO_START = true below.
 * - No spin/loss/win limits. It stops on: Stop button, leaving the game page, or (safety)
 *   if your SC balance changes at all. Set STOP_IF_SC_CHANGES = false to disable that.
 * - Keep the tab visible: browsers throttle hidden tabs and Unity pauses rendering.
 * - Use "Set spin btn" once per game to record where the spin button is.
 */
(function () {
  'use strict';

  const AUTO_START = false;           // true = start as soon as the game is ready
  const STOP_IF_SC_CHANGES = true;    // safety: never keep going if Sweeps Coins move
  const RELEASE_AFTER_MS = 0;         // 0 = hold the button down the whole time.
                                      // If the game latches autospin after a long press and
                                      // then ignores the held button, set ~1500 instead.
  const STALL_MS = 20000;             // no GC movement for this long => re-press the button
  const LOG = '[LL-AutoSpin]';
  const DEFAULT_SPIN = { fx: 0.91, fy: 0.915 }; // spin button as a fraction of the canvas

  const store = {
    get(k, d) { try { const v = localStorage.getItem('llas:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('llas:' + k, JSON.stringify(v)); } catch (e) {} },
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);

  // ---------- game frame / canvas ----------
  function findFrame() {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const c = f.contentDocument && f.contentDocument.getElementById('unity-canvas');
        if (c) return { frame: f, doc: f.contentDocument, win: f.contentWindow, canvas: c };
      } catch (e) { /* cross-origin ad/pixel frames */ }
    }
    return null;
  }

  function spinPoint() { return store.get('spin:' + location.pathname, DEFAULT_SPIN); }

  // Press/release on the canvas at a fixed spot (so a hold stays on one point).
  let pressAt = null;
  function sendMouse(g, down, x, y) {
    const W = g.win;
    const base = { bubbles: true, cancelable: true, view: W, clientX: x, clientY: y, screenX: x, screenY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: down ? 1 : 0 };
    g.canvas.dispatchEvent(new W.PointerEvent(down ? 'pointerdown' : 'pointerup', base));
    g.canvas.dispatchEvent(new W.MouseEvent(down ? 'mousedown' : 'mouseup', base));
  }

  function press() {
    const g = findFrame();
    if (!g) throw new Error('game canvas not found');
    const p = spinPoint();
    const r = g.canvas.getBoundingClientRect();
    pressAt = { x: r.left + p.fx * r.width + rand(-2, 2), y: r.top + p.fy * r.height + rand(-2, 2) };
    const base = { bubbles: true, view: g.win, clientX: pressAt.x, clientY: pressAt.y, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    g.canvas.dispatchEvent(new g.win.PointerEvent('pointerover', base));
    g.canvas.dispatchEvent(new g.win.MouseEvent('mousemove', base));
    sendMouse(g, true, pressAt.x, pressAt.y);
  }

  function release() {
    const g = findFrame();
    if (!g || !pressAt) return;
    sendMouse(g, false, pressAt.x, pressAt.y);
    pressAt = null;
  }

  async function tap() { press(); await sleep(rand(70, 130)); release(); }

  // ---------- balances (read from the page header, outside the iframe) ----------
  const balEls = {};
  function readBal(kind) {
    let el = balEls[kind];
    if (!el || !el.isConnected) {
      const re = kind === 'GC' ? /^GC\s*[\d,]+/ : /^SC\s*[\d,.]+/;
      el = [...document.querySelectorAll('div')].find((e) => e.children.length === 0 && re.test((e.textContent || '').trim())) || null;
      balEls[kind] = el;
    }
    if (!el) return null;
    const n = parseFloat(el.textContent.replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  // ---------- run loop ----------
  const state = { running: false, token: 0, rounds: 0, rehold: 0, t0: 0 };
  let ui = null;

  function setStatus(msg) { if (ui) ui.status.textContent = msg; }

  async function stop(reason) {
    if (!state.running) return;
    state.running = false;
    state.token++;
    release();
    // If autospin latched after a long press, a tap is what turns it off.
    if (RELEASE_AFTER_MS > 0) { await sleep(300); try { await tap(); } catch (e) {} }
    if (ui) { ui.start.disabled = false; ui.stop.disabled = true; }
    setStatus('Stopped: ' + reason);
    console.log(LOG, 'stopped:', reason);
  }

  async function engage() {
    press();
    if (RELEASE_AFTER_MS > 0) { await sleep(RELEASE_AFTER_MS); release(); }
  }

  async function runLoop(token) {
    const startGC = readBal('GC'), startSC = readBal('SC');
    if (startGC === null) return stop('could not read GC balance');
    let lastGC = startGC, lastMove = Date.now();
    state.rounds = 0; state.rehold = 0; state.t0 = Date.now();

    try { await engage(); } catch (e) { return stop(e.message); }

    while (state.running && token === state.token) {
      await sleep(500);
      if (!state.running || token !== state.token) return;

      const gc = readBal('GC'), sc = readBal('SC');
      if (STOP_IF_SC_CHANGES && startSC !== null && sc !== null && sc !== startSC) return stop('SC balance changed');

      if (gc !== null && gc !== lastGC) { lastGC = gc; lastMove = Date.now(); state.rounds++; }

      // Watchdog: autospin dropped (popup, bonus end, etc.) -> re-press. Skip while tab is hidden.
      if (!document.hidden && Date.now() - lastMove > STALL_MS) {
        release();
        await sleep(rand(400, 900));
        if (!state.running || token !== state.token) return;
        try { await engage(); } catch (e) { return stop(e.message); }
        state.rehold++;
        lastMove = Date.now();
      }

      const mins = Math.floor((Date.now() - state.t0) / 60000);
      setStatus('Running ' + mins + 'm | GC ' + (gc ?? '?') + ' (net ' + ((gc ?? startGC) - startGC) + ') | balance moves ' + state.rounds + ' | re-holds ' + state.rehold);
    }
  }

  function start() {
    if (state.running) return;
    if (!findFrame()) return setStatus('Game not ready yet');
    state.running = true;
    state.token++;
    ui.start.disabled = true; ui.stop.disabled = false;
    runLoop(state.token);
  }

  // ---------- calibration: click once on the spin button to record where it is ----------
  function calibrate() {
    const g = findFrame();
    if (!g) return setStatus('Game not ready yet');
    if (state.running) stop('calibrating');
    const fr = g.frame.getBoundingClientRect();
    const cr = g.canvas.getBoundingClientRect();
    const ov = document.createElement('div');
    Object.assign(ov.style, { position: 'fixed', left: fr.left + cr.left + 'px', top: fr.top + cr.top + 'px', width: cr.width + 'px', height: cr.height + 'px', cursor: 'crosshair', zIndex: 2147483646, background: 'rgba(255,255,0,.12)', outline: '2px dashed #ff0' });
    ov.title = 'Click the SPIN button';
    ov.addEventListener('click', (e) => {
      e.stopPropagation(); e.preventDefault();
      const fx = (e.clientX - (fr.left + cr.left)) / cr.width;
      const fy = (e.clientY - (fr.top + cr.top)) / cr.height;
      store.set('spin:' + location.pathname, { fx, fy });
      ov.remove();
      setStatus('Spin button saved (' + fx.toFixed(3) + ', ' + fy.toFixed(3) + ')');
    }, true);
    document.body.appendChild(ov);
    setStatus('Click the SPIN button on the game...');
  }

  // ---------- panel ----------
  function mount() {
    const box = document.createElement('div');
    box.id = 'llas-panel';
    box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;background:rgba(15,15,30,.92);color:#eee;font:12px/1.4 system-ui,sans-serif;padding:8px;border-radius:8px;width:200px;box-shadow:0 2px 10px #000a';
    box.innerHTML =
      '<div style="font-weight:600;margin-bottom:4px">Auto-Spin (hold)</div>' +
      '<div style="display:flex;gap:4px;margin:6px 0"><button data-a="start">Start</button><button data-a="stop" disabled>Stop</button><button data-a="cal">Set spin btn</button></div>' +
      '<div data-s style="opacity:.85;min-height:2.6em">Idle. Press Start.</div>';
    document.body.appendChild(box);
    ui = {
      box,
      status: box.querySelector('[data-s]'),
      start: box.querySelector('[data-a=start]'),
      stop: box.querySelector('[data-a=stop]'),
    };
    ui.start.onclick = start;
    ui.stop.onclick = () => stop('manual stop');
    box.querySelector('[data-a=cal]').onclick = calibrate;
    console.log(LOG, 'panel ready on', location.pathname);
    if (AUTO_START) setTimeout(start, 1500);
  }

  function unmount() {
    if (state.running) stop('left game page');
    if (ui) { ui.box.remove(); ui = null; }
  }

  // The lobby launches games via client-side routing too, so watch the URL instead of
  // trusting @match alone. Panel exists only while a game canvas is actually present.
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) { lastPath = location.pathname; if (state.running) stop('page changed'); }
    const inGame = location.pathname.startsWith('/game/') && !!findFrame();
    if (inGame && !ui) mount();
    else if (!inGame && ui) unmount();
  }, 1000);
})();
