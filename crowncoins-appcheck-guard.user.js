// ==UserScript==
// @name         CrownCoins App Check Guard
// @namespace    scott.crowncoins.guard
// @version      1.2.0
// @description  Detects CrownCoins / CrownRips Firebase App Check and sign-in reCAPTCHA failures, stops the page's retry loop, and puts the site on a cooldown so automation and giveaway links stop re-hitting it. Saves giveaway links opened during cooldown so you can claim them later.
// @match        https://crowncoinscasino.com/*
// @match        https://*.crowncoinscasino.com/*
// @match        https://crownrips.com/*
// @match        https://*.crownrips.com/*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/crowncoins-appcheck-guard.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/crowncoins-appcheck-guard.user.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ───────────────────────── CONFIG ─────────────────────────
  const CFG = {
    FAIL_THRESHOLD: 2,            // App Check 403s in one page load before tripping (Firebase retries ~30s after the first)
    BASE_COOLDOWN_MIN: 60,        // first cooldown length
    MAX_COOLDOWN_MIN: 720,        // cap (doubles each consecutive block: 60 → 120 → 240 → 480 → 720)
    LOGGED_OUT_CHECK_SEC: 45,     // after this long, logged out + no good App Check = blocked (0 disables)
    CLOSE_TAB_WHEN_BLOCKED: true, // try to close the tab (works for tabs opened by an extension/script)
    CLOSE_DELAY_SEC: 8,           // countdown before closing; any click/keypress cancels it
    MAX_SAVED_LINKS: 50,          // giveaway links remembered while blocked
  };

  // Same Firebase project + reCAPTCHA key on both sites. Cooldown is per site (localStorage is per origin).
  const SITE = /crownrips\.com$/i.test(location.hostname) ? 'CrownRips' : 'CrownCoins';
  const KEY = 'cccGuard.v1';
  const TAG = '[CCC Guard]';
  const log = (...a) => console.log(TAG, ...a);

  // ───────────────────────── STATE ─────────────────────────
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
  const isBlocked = () => Date.now() < (load().blockedUntil || 0);
  const fmt = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function saveLink(url) {
    const u = new URL(url);
    u.searchParams.delete('ccc_reset');
    if (!u.search && (u.pathname === '/' || !u.pathname)) return; // plain homepage, nothing to remember
    const s = load();
    s.savedLinks = (s.savedLinks || []).filter((l) => l.url !== u.href);
    s.savedLinks.unshift({ url: u.href, at: Date.now() });
    s.savedLinks = s.savedLinks.slice(0, CFG.MAX_SAVED_LINKS);
    save(s);
  }

  function clearCooldown(resetStrikes) {
    const s = load();
    s.blockedUntil = 0;
    if (resetStrikes) s.strikes = 0;
    save(s);
  }

  function markOk() {
    const s = load();
    if (s.strikes || s.blockedUntil) log('App Check OK — clearing strikes');
    s.strikes = 0;
    s.blockedUntil = 0;
    s.lastOk = Date.now();
    save(s);
  }

  // ───────────────────────── MANUAL RESET (?ccc_reset=1) ─────────────────────────
  const here = new URL(location.href);
  if (here.searchParams.has('ccc_reset')) {
    clearCooldown(true);
    here.searchParams.delete('ccc_reset');
    history.replaceState(null, '', here.href);
    log('Cooldown + strikes reset via URL');
  }

  // ───────────────────────── UI ─────────────────────────
  const CSS = `
    #ccc-guard{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;
      background:rgba(10,12,20,.92);font:15px/1.45 system-ui,Segoe UI,Arial,sans-serif;color:#e8eaf0}
    #ccc-guard .box{max-width:620px;width:calc(100% - 40px);background:#171a26;border:1px solid #2c3145;border-radius:12px;padding:22px 24px;box-shadow:0 10px 40px rgba(0,0,0,.5)}
    #ccc-guard h2{margin:0 0 8px;font-size:19px;color:#ffb4a8}
    #ccc-guard p{margin:6px 0}
    #ccc-guard code{background:#0e1018;padding:1px 5px;border-radius:4px;font-size:13px}
    #ccc-guard .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
    #ccc-guard button{cursor:pointer;border:1px solid #3a4160;background:#232842;color:#e8eaf0;border-radius:8px;padding:7px 12px;font:inherit;font-size:14px}
    #ccc-guard button:hover{background:#2d3354}
    #ccc-guard .muted{color:#9aa1b8;font-size:13px}
    #ccc-guard ul{margin:8px 0 0;padding:0;list-style:none;max-height:200px;overflow:auto}
    #ccc-guard li{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:4px 0;border-top:1px solid #23283a;font-size:13px}
    #ccc-guard li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  `;

  function buildBox(reason, s) {
    const links = s.savedLinks || [];
    const linkList = links.length
      ? `<p class="muted">Links opened while blocked (${links.length}):</p><ul>${links.map((l, i) =>
          `<li><span title="${esc(l.url)}">${esc(fmt(l.at))} — ${esc(l.url.replace(/^https?:\/\/[^/]+/, ''))}</span>
           <button data-open="${i}">Retry this link</button></li>`).join('')}</ul>`
      : '';
    return `
      <div class="box">
        <h2>${esc(SITE)} paused</h2>
        <p>${esc(reason)}</p>
        <p>Cooldown until <b>${esc(fmt(s.blockedUntil))}</b> (block #${s.strikes || 1}). Tabs opened before then are stopped before the site loads.</p>
        <p class="muted">Cause: Google's reCAPTCHA check (Firebase App Check) is returning 403, so login can't work from here right now.</p>
        ${linkList}
        <div class="row">
          <button id="ccc-retry">Retry now</button>
          ${links.length ? '<button id="ccc-clear-links">Clear saved links</button>' : ''}
          <button id="ccc-reset">Reset strikes</button>
        </div>
        <p class="muted" id="ccc-count"></p>
      </div>`;
  }

  function wire(root) {
    root.querySelector('#ccc-retry')?.addEventListener('click', () => { clearCooldown(false); location.reload(); });
    root.querySelector('#ccc-reset')?.addEventListener('click', () => { clearCooldown(true); location.reload(); });
    root.querySelector('#ccc-clear-links')?.addEventListener('click', () => {
      const s = load(); s.savedLinks = []; save(s);
      root.querySelector('ul')?.remove();
      root.querySelector('#ccc-clear-links')?.remove();
    });
    root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
      const s = load();
      const link = (s.savedLinks || [])[+b.dataset.open];
      if (!link) return;
      s.savedLinks.splice(+b.dataset.open, 1);
      s.blockedUntil = 0;
      save(s);
      location.href = link.url;
    }));
  }

  function scheduleClose(root) {
    if (!CFG.CLOSE_TAB_WHEN_BLOCKED) return;
    const el = root.querySelector('#ccc-count');
    let left = CFG.CLOSE_DELAY_SEC;
    const show = () => { if (el) el.textContent = `Closing this tab in ${left}s — click anywhere to keep it open.`; };
    show();
    const t = setInterval(() => {
      left--;
      show();
      if (left <= 0) {
        clearInterval(t);
        window.close();
        setTimeout(() => { if (el) el.textContent = "Couldn't close this tab (Chrome only allows it for tabs a script opened)."; }, 300);
      }
    }, 1000);
    const cancel = () => {
      clearInterval(t);
      if (el) el.textContent = 'Kept open.';
      window.removeEventListener('pointerdown', cancel, true);
      window.removeEventListener('keydown', cancel, true);
    };
    window.addEventListener('pointerdown', cancel, true);
    window.addEventListener('keydown', cancel, true);
  }

  function markDom(reason) {
    // Hook for SC Collector / other automation: check document.documentElement.dataset.cccGuard === 'blocked'
    const de = document.documentElement;
    if (!de) return;
    de.dataset.cccGuard = 'blocked';
    de.dataset.cccGuardReason = reason;
    de.dataset.cccGuardUntil = String(load().blockedUntil || 0);
  }

  // Full stop: used when a tab opens during cooldown — site never loads.
  function renderNoticePage(reason) {
    try { window.stop(); } catch {}
    const s = load();
    document.documentElement.innerHTML =
      `<head><meta charset="utf-8"><title>${SITE} paused</title><style>${CSS}</style></head>` +
      `<body style="margin:0;background:#0a0c14"><div id="ccc-guard">${buildBox(reason, s)}</div></body>`;
    markDom(reason);
    const root = document.getElementById('ccc-guard');
    wire(root);
    scheduleClose(root);
  }

  // Overlay: used when the block trips on a page that's already loading/loaded.
  function showOverlay(reason) {
    const go = () => {
      if (document.getElementById('ccc-guard')) return;
      const style = document.createElement('style');
      style.textContent = CSS;
      document.head.appendChild(style);
      const root = document.createElement('div');
      root.id = 'ccc-guard';
      root.innerHTML = buildBox(reason, load());
      document.body.appendChild(root);
      markDom(reason);
      wire(root);
      scheduleClose(root);
    };
    if (document.body) go();
    else document.addEventListener('DOMContentLoaded', go, { once: true });
  }

  // ───────────────────────── COOLDOWN GATE (runs before the site loads) ─────────────────────────
  if (isBlocked()) {
    saveLink(location.href);
    log('Cooldown active until', fmt(load().blockedUntil), '— stopping page load');
    renderNoticePage('This tab was opened during an active cooldown, so the site was not loaded.');
    return;
  }

  // ───────────────────────── LIVE DETECTION ─────────────────────────
  let tripped = false;
  let appCheckFails = 0;
  let appCheckOkSeen = false;

  function trip(reason) {
    if (tripped) return;
    tripped = true;
    const s = load();
    s.strikes = (s.strikes || 0) + 1;
    const mins = Math.min(CFG.BASE_COOLDOWN_MIN * Math.pow(2, s.strikes - 1), CFG.MAX_COOLDOWN_MIN);
    s.blockedUntil = Date.now() + mins * 60000;
    s.reason = reason;
    save(s);
    saveLink(location.href);
    log(`TRIPPED: ${reason} — cooldown ${mins} min (strike ${s.strikes})`);
    showOverlay(reason);
  }

  const isAppCheck = (u) => /firebaseappcheck\.googleapis\.com\/.*:exchange/i.test(u);
  const isAuth = (u) => /identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com/i.test(u);
  const urlOf = (input) => (typeof input === 'string' ? input : (input && input.url) || String(input));

  const nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = urlOf(input);
    const watched = isAppCheck(url) || isAuth(url);

    // Once tripped (here or in another tab), stop the page's App Check / login retries cold.
    if (watched && (tripped || isBlocked())) {
      return Promise.reject(new TypeError(`CCC Guard: ${SITE} paused (App Check cooldown)`));
    }

    const p = nativeFetch.apply(window, arguments);
    if (!watched) return p;

    p.then((res) => {
      if (isAppCheck(url)) {
        if (res.status === 403 || res.status === 401) {
          appCheckFails++;
          log(`App Check exchange ${res.status} (${appCheckFails}/${CFG.FAIL_THRESHOLD})`);
          if (appCheckFails >= CFG.FAIL_THRESHOLD) trip('Google rejected the App Check (reCAPTCHA) token repeatedly.');
        } else if (res.ok) {
          appCheckFails = 0;
          appCheckOkSeen = true;
          markOk();
        }
      } else if (res.status === 400 || res.status === 401 || res.status === 403) {
        res.clone().text().then((body) => {
          if (/APP[_-]?CHECK/i.test(body)) trip('Login was rejected: App Check token invalid.');
          else if (/CAPTCHA[_-]?CHECK[_-]?FAILED/i.test(body)) trip("Login was rejected: Firebase's reCAPTCHA check on sign-in failed (auth/captcha-check-failed).");
        }).catch(() => {});
      }
    }).catch(() => {});

    return p;
  };

  // Another tab tripped → stop this one too.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY && isBlocked() && !tripped) {
      tripped = true;
      log('Blocked from another tab — stopping retries here');
      showOverlay(`${SITE} was paused from another tab.`);
    }
  });

  // Logged-out check: login button still showing and App Check never succeeded.
  function looksLoggedOut() {
    const els = document.querySelectorAll('button, a, [role="button"]');
    for (const el of els) {
      const t = (el.innerText || '').trim().toUpperCase();
      if (/^(LOG ?IN|SIGN ?IN)$/.test(t) && el.offsetParent !== null) return true;
    }
    return false;
  }

  if (CFG.LOGGED_OUT_CHECK_SEC > 0) {
    setTimeout(() => {
      if (tripped || appCheckOkSeen) return;
      if (looksLoggedOut() && appCheckFails > 0) {
        trip(`Still logged out after ${CFG.LOGGED_OUT_CHECK_SEC}s and App Check never succeeded.`);
      } else if (looksLoggedOut()) {
        log('Logged out, but App Check has not failed — leaving page alone so you can log in');
      }
    }, CFG.LOGGED_OUT_CHECK_SEC * 1000);
  }

  log('Armed', isBlocked() ? '(blocked)' : '(clear)');
})();
