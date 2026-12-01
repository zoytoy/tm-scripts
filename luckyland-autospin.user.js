// ==UserScript==
// @name         LuckyLand Game Auto-Spin
// @namespace    local.luckyland.autospin
// @version      1.1.0
// @description  Holds the spin button (the game's own hold-to-autospin) on LuckyLand Unity slot games, only 7am-11pm Eastern, with random breaks. Does nothing until you open a /game/ page AND press Start.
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
 * Schedule (all times Eastern, America/New_York, follows daylight saving):
 * - Only spins between 7:00 and 23:00. The edges move a random 0-15 minutes inward each day
 *   (so it starts 7:00-7:15 and stops 22:45-23:00) and it never spins outside the window.
 *   Outside the window it releases the button and waits; it resumes by itself at the next open.
 * - Every ~3 hours (random 2h30-3h30) of running it takes a 10-20 minute break.
 * - Every 4-20 minutes it also lets go of the button for 5-45 seconds, like a person would.
 *
 * Other behavior
 * - Only activates on /game/* pages (it watches the URL, so it also works when the lobby
 *   launches a game without a full page reload) and shows a small panel bottom-left.
 * - Starts only when you press Start. Once started it stays "armed": if the page reloads it
 *   picks up again by itself. Stop (or leaving the game page) disarms it.
 * - No spin/loss/win limits. It stops on: Stop button, leaving the game page, or (safety)
 *   if your SC balance changes while it is spinning. STOP_IF_SC_CHANGES = false disables that.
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

  // Schedule
  const TZ = 'America/New_York';      // use 'Etc/GMT+5' for fixed EST all year (no daylight saving)
  const WINDOW_START_H = 7;           // 7:00
  const WINDOW_END_H = 23;            // 23:00
  const EDGE_JITTER_MIN = 15;         // window edges move up to this many minutes inward
  const BREAK_EVERY_MIN = [150, 210]; // a long break after this much running (min)
  const BREAK_LEN_MIN = [10, 20];     // long break length (min)
  const MICRO_EVERY_MIN = [4, 20];    // short let-go-of-the-button gaps
  const MICRO_LEN_SEC = [5, 45];
  const STALL_SEC = [15, 30];         // no GC movement for this long => re-press the button

  const LOG = '[LL-AutoSpin]';
  const DEFAULT_SPIN = { fx: 0.91, fy: 0.915 }; // spin button as a fraction of the canvas

  const store = {
    get(k, d) { try { const v = localStorage.getItem('llas:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('llas:' + k, JSON.stringify(v)); } catch (e) {} },
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const fmtMs = (ms) => {
    const m = Math.max(0, Math.round(ms / 60000));
    return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') + 'm' : m + 'm';
  };

  // ---------- Eastern-time window ----------
  const etFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  function etNow() {
    const p = {};
    for (const x of etFmt.formatToParts(new Date(Date.now()))) p[x.type] = x.value;
    return { date: p.year + '-' + p.month + '-' + p.day, min: (parseInt(p.hour, 10) % 24) * 60 + parseInt(p.minute, 10) };
  }
  let dayJit = null;
  function edges() {
    const { date } = etNow();
    if (!dayJit || dayJit.date !== date) {
      dayJit = {
        date,
        start: WINDOW_START_H * 60 + Math.floor(rand(0, EDGE_JITTER_MIN + 1)),
        end: WINDOW_END_H * 60 - Math.floor(rand(0, EDGE_JITTER_MIN + 1)),
      };
    }
    return dayJit;
  }
  function inWindow() { const e = edges(), m = etNow().min; return m >= e.start && m < e.end; }
  function msUntilOpen() { const e = edges(), m = etNow().min; return (m < e.start ? e.start - m : 1440 - m + e.start) * 60000; }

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
    pressAt = { x: r.left + p.fx * r.width + rand(-4, 4), y: r.top + p.fy * r.height + rand(-4, 4) };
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

  // Let go of the button. In latch mode autospin must also be switched off with a tap.
  async function disengage() {
    release();
    if (RELEASE_AFTER_MS > 0) { await sleep(300); try { await tap(); } catch (e) {} }
  }

  async function engage() {
    press();
    if (RELEASE_AFTER_MS > 0) { await sleep(RELEASE_AFTER_MS); release(); }
  }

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
  const sched = { phase: 'idle', breakUntil: 0, microUntil: 0, nextBreakAt: 0, nextMicroAt: 0 };
  let ui = null;

  function setStatus(msg) { if (ui) ui.status.textContent = msg; }

  function planBreak() {
    sched.nextBreakAt = Date.now() + rand(BREAK_EVERY_MIN[0], BREAK_EVERY_MIN[1]) * 60000;
    store.set('nextBreakAt', sched.nextBreakAt);
  }
  function planMicro() { sched.nextMicroAt = Date.now() + rand(MICRO_EVERY_MIN[0], MICRO_EVERY_MIN[1]) * 60000; }

  async function stop(reason) {
    if (!state.running) return;
    state.running = false;
    state.token++;
    store.set('armed', false);
    if (sched.phase === 'running') await disengage(); else release();
    sched.phase = 'idle';
    if (ui) { ui.start.disabled = false; ui.stop.disabled = true; }
    setStatus('Stopped: ' + reason);
    console.log(LOG, 'stopped:', reason);
  }

  async function runLoop(token) {
    const alive = () => state.running && token === state.token;

    // After a reload the game may still be loading: wait for it to show a balance.
    const w0 = Date.now();
    while (alive() && readBal('GC') === null && Date.now() - w0 < 30000) await sleep(500);
    if (!alive()) return;
    const startGC = readBal('GC');
    if (startGC === null) return stop('could not read GC balance');
    let startSC = readBal('SC');
    let lastGC = startGC, lastMove = Date.now(), stallLimit = rand(STALL_SEC[0], STALL_SEC[1]) * 1000;
    state.rounds = 0; state.rehold = 0; state.t0 = Date.now();

    // Keep the break clock across reloads if it is still sensible, else start a new one.
    const nb = store.get('nextBreakAt', 0);
    if (nb > Date.now() && nb <= Date.now() + 3.5 * 3600000) sched.nextBreakAt = nb; else planBreak();
    planMicro();
    sched.phase = inWindow() ? 'engage' : 'sleep';

    while (alive()) {
      await sleep(500);
      if (!alive()) return;
      const now = Date.now();

      // ---- schedule ----
      if (!inWindow()) {
        if (sched.phase === 'running') await disengage();
        if (sched.phase !== 'sleep') console.log(LOG, 'outside window, sleeping');
        sched.phase = 'sleep';
        setStatus('Sleeping (7am-11pm ET only) | opens in ' + fmtMs(msUntilOpen()));
        continue;
      }
      if (sched.phase === 'sleep') { planBreak(); planMicro(); sched.phase = 'engage'; }
      if (sched.phase === 'break') {
        if (now < sched.breakUntil) { setStatus('Break | back in ' + fmtMs(sched.breakUntil - now)); continue; }
        planBreak(); planMicro(); sched.phase = 'engage';
      }
      if (sched.phase === 'micro') {
        if (now < sched.microUntil) continue;
        sched.phase = 'engage';
      }
      if (sched.phase === 'running') {
        if (now >= sched.nextBreakAt) {
          await disengage();
          sched.phase = 'break';
          sched.breakUntil = now + rand(BREAK_LEN_MIN[0], BREAK_LEN_MIN[1]) * 60000;
          console.log(LOG, 'break for', fmtMs(sched.breakUntil - now));
          continue;
        }
        if (now >= sched.nextMicroAt) {
          await disengage();
          sched.phase = 'micro';
          sched.microUntil = now + rand(MICRO_LEN_SEC[0], MICRO_LEN_SEC[1]) * 1000;
          planMicro();
          continue;
        }
      }
      if (sched.phase === 'engage') {
        startSC = readBal('SC'); // balance changes while we were not spinning (bonuses etc.) don't count
        try { await engage(); } catch (e) { return stop(e.message); }
        sched.phase = 'running';
        lastGC = readBal('GC') ?? lastGC;
        lastMove = Date.now();
        stallLimit = rand(STALL_SEC[0], STALL_SEC[1]) * 1000;
        continue;
      }

      // ---- running: guards + watchdog ----
      const gc = readBal('GC'), sc = readBal('SC');
      if (STOP_IF_SC_CHANGES && startSC !== null && sc !== null && sc !== startSC) return stop('SC balance changed');

      if (gc !== null && gc !== lastGC) { lastGC = gc; lastMove = now; state.rounds++; }

      // Autospin dropped (popup, bonus end, etc.) -> re-press. Skip while the tab is hidden.
      if (!document.hidden && now - lastMove > stallLimit) {
        release();
        await sleep(rand(400, 900));
        if (!alive()) return;
        try { await engage(); } catch (e) { return stop(e.message); }
        state.rehold++;
        lastMove = Date.now();
        stallLimit = rand(STALL_SEC[0], STALL_SEC[1]) * 1000;
      }

      setStatus('Running ' + fmtMs(now - state.t0) + ' | break in ' + fmtMs(sched.nextBreakAt - now) + ' | GC ' + (gc ?? '?') +
        ' (net ' + ((gc ?? startGC) - startGC) + ') | re-holds ' + state.rehold);
    }
  }

  function start() {
    if (state.running) return;
    if (!findFrame()) return setStatus('Game not ready yet');
    state.running = true;
    state.token++;
    store.set('armed', true);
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
    box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;background:rgba(15,15,30,.92);color:#eee;font:12px/1.4 system-ui,sans-serif;padding:8px;border-radius:8px;width:220px;box-shadow:0 2px 10px #000a';
    box.innerHTML =
      '<div style="font-weight:600;margin-bottom:4px">Auto-Spin (hold) &middot; 7am-11pm ET</div>' +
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
    else if (store.get('armed', false)) { setStatus('Resuming...'); setTimeout(() => { if (ui) start(); }, 3000); }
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
