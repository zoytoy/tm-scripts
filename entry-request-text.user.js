// ==UserScript==
// @name         Entry Request Text Extractor
// @namespace    https://payments.vgwgroup.net/
// @version      1.5.5
// @description  On the Chumba / LuckyLand / Global Poker (VGW) Entry Request form: big step buttons for each page (SWIPE, Confirm, NEXT, CAPTURE, SUBMIT PHOTO), each shown only on its own page, and Print card on the scratch card page, which prints the card as a handwritten 4x6 card through the Handwriting Composer. On a phone it also logs in for you (Google or email, asked once per site), opens the Entry Request form right after a login (or with its "Entry Request" button), types your saved full name into it and opens the signature box.
// @match        https://payments.vgwgroup.net/postal-request-codes*
// @match        https://chumbacasino.com/*
// @match        https://*.chumbacasino.com/*
// @match        https://globalpoker.com/*
// @match        https://*.globalpoker.com/*
// @match        https://login.auth.poker/*
// @match        https://luckylandcasino.com/*
// @match        https://*.luckylandcasino.com/*
// @match        https://accounts.google.com/*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js
// @run-at       document-idle
// @grant        GM_setClipboard
// @grant        GM.setClipboard
// @grant        GM_openInTab
// @grant        GM.openInTab
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// ==/UserScript==

// The Entry Request form is a cross-origin iframe (payments.vgwgroup.net) inside the
// casino lobby. Tampermonkey runs this inside that iframe, which is why the buttons show
// at the top of the form's frame, not the top of the lobby. The card's text is already in
// the page under the scratch-off layer, so Print card reads it straight from the DOM.
// Each page of the form gets its own big step button (see STEP BUTTONS).
// Also works on iPhone/iPad in Safari with the free "Userscripts" app.
//
// "Print card" opens the Handwriting Composer (a server on the home network) with the card
// text; the composer asks once per phone whose handwriting to use, writes the 4x6 card and
// prints it. After the first print (in front, to pick the person) the print page opens in a
// tab behind the form and closes itself, and the text panel closes after a few seconds.
// Only works on the same Wi-Fi as that server. Each home runs its own (the
// card-print-kit in the SC Collector repo); the gear button sets which one this phone uses.
// On a PC it opens the server on that PC itself (localhost:4173) unless the gear says
// otherwise, e.g. a PC printing to Scott's printer over Remote Desktop.
//
// Phones only (iPhone / iPad / Android), the way the SC Collector extension does it on a PC:
// - In the Chumba / LuckyLand / Global Poker lobby, a "📝 Entry Request" button clicks through
//   the site's own menus to the Entry Request form.
// - On the form, the full name saved on this phone (asked the first time) is typed into the
//   "Type here" box and the signature box is opened. You still sign and swipe yourself (the
//   signature box only takes real touches - it is the form's human check).
// - On the login page it logs in for you: asked once per site, Google (which account) or
//   email + password, kept on this phone only. Right after a login the lobby goes on to the
//   Entry Request form by itself.
// Not on a PC: there the extension types the name itself, and two typists would garble it.

(function () {
    'use strict';

    const NAME_KEY = 'entryRequestFullName';
    const COMPOSER_KEY = 'composerUrl';
    // Phone login (see LOG IN FOR YOU): login_<site> holds the saved login; these are notes
    // between pages: when the login page was seen, when a login was last tried, and which
    // Google account to pick on Google's page
    const JUST_LOGGED_IN = 'justLoggedIn_';
    const LOGIN_TRY = 'loginTry_';
    const GOOGLE_PICK = 'googlePick';

    const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const IS_PHONE = IS_IOS || /Android/i.test(navigator.userAgent);
    const IS_ANDROID = IS_PHONE && !IS_IOS;

    // Where Print card goes when the gear hasn't been set: phones use Scott's composer, a PC
    // uses the one running on itself. Other homes set their own address with the gear button.
    const DEFAULT_COMPOSER = IS_PHONE ? 'http://192.168.0.17:4173/' : 'http://localhost:4173/';

    if (location.hostname === 'accounts.google.com') {
        if (IS_PHONE && window === window.top) googleAccountPick();
        return;
    }
    if (location.hostname !== 'payments.vgwgroup.net') {
        if (IS_PHONE && window === window.top) { loginHelper(); lobbyButton(); }
        return;
    }

    // Headings and buttons around the card, not part of what gets copied
    const SKIP = /^(entry request|next|return to play|scratch here)$/i;

    function extractCardText() {
        const raw = (document.body && document.body.innerText) || '';
        return raw
            .split(/\n\s*\n/)                              // paragraphs = blocks separated by blank lines
            .map(p => p.split('\n')                        // "Next" and "Return to Play" share a block
                .map(line => line.replace(/\s+/g, ' ').trim())
                .filter(line => line && !SKIP.test(line))
                .join(' '))                                // a wrapped paragraph becomes one line
            .filter(p => p)
            .join('\n\n');
    }

    // ===== UI (attached to <html>, outside <body>, so body.innerText never includes it) =====

    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
        <style>
            .bar { position: fixed; top: var(--bar-top, 8px); left: 50%; transform: translateX(-50%); z-index: 2147483647;
                   font: 600 14px/1.2 system-ui, Segoe UI, Arial, sans-serif; }
            button { cursor: pointer; border: 0; border-radius: 6px; padding: 8px 14px; font: inherit;
                     color: #fff; background: #1f6fd1; box-shadow: 0 2px 6px rgba(0,0,0,.25); }
            button:hover { background: #185bb0; }
            button.ghost { background: #6b7280; }
            button.print { background: #15803d; }
            button.move { cursor: ns-resize; touch-action: none; padding: 8px 10px; }
            .steps { display: contents; }
            button.step { background: #d97706; font-size: 17px; padding: 10px 20px; }
            button.step:hover { background: #b45309; }
            .bar { display: flex; gap: 8px; white-space: nowrap; flex-wrap: wrap; justify-content: center;
                   width: max-content; max-width: calc(100vw - 16px); }
            .open { display: none; margin-top: 8px; font-weight: 600; color: #1f6fd1; }
            .panel { display: none; position: fixed; top: var(--panel-top, 52px); left: 50%; transform: translateX(-50%);
                     width: min(520px, calc(100vw - 24px)); z-index: 2147483647; box-sizing: border-box;
                     background: #fffbea; color: #222; border: 1px solid #e8dca8; border-radius: 8px;
                     padding: 16px; box-shadow: 0 6px 20px rgba(0,0,0,.25);
                     font: 400 15px/1.45 system-ui, Segoe UI, Arial, sans-serif; }
            .text { display: block; width: 100%; box-sizing: border-box; white-space: pre-wrap;
                    margin: 0 0 12px; max-height: 60vh; overflow: auto; resize: none; border: 0;
                    padding: 0; background: transparent; color: inherit; font: 400 16px/1.45 system-ui,
                    Segoe UI, Arial, sans-serif; user-select: text; -webkit-user-select: text; outline: none; }
            .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
            .status { font-size: 13px; color: #15803d; margin-left: auto; }
            .status.err { color: #b91c1c; }
            .name { display: none; position: fixed; top: var(--panel-top, 52px); left: 50%; transform: translateX(-50%);
                    width: min(420px, calc(100vw - 24px)); z-index: 2147483647; box-sizing: border-box;
                    background: #eef6ff; color: #222; border: 1px solid #b6d4f5; border-radius: 8px;
                    padding: 14px; box-shadow: 0 6px 20px rgba(0,0,0,.25);
                    font: 400 15px/1.4 system-ui, Segoe UI, Arial, sans-serif; }
            .name input { display: block; width: 100%; box-sizing: border-box; margin: 8px 0 10px;
                          padding: 8px 10px; border: 1px solid #9ca3af; border-radius: 6px;
                          font: 400 16px/1.3 system-ui, Segoe UI, Arial, sans-serif; color: #111; background: #fff; }
            /* Android: the bar sits where the lobby's 📝 Entry Request button was (see WHERE THE
               BUTTONS SIT); the panels open just above it, never off the top of the screen */
            :host(.dock) .bar { top: var(--bar-top); left: var(--bar-left); transform: none; justify-content: flex-start;
                                max-width: var(--bar-max, calc(100vw - 16px)); }
            :host(.dock) .panel, :host(.dock) .name, :host(.dock) .toast { top: auto; bottom: var(--panel-bottom); }
            :host(.dock) .panel, :host(.dock) .name { max-height: var(--panel-max); overflow: auto; }
            .toast { display: none; position: fixed; top: var(--panel-top, 52px); left: 50%; transform: translateX(-50%);
                     z-index: 2147483647; background: #15803d; color: #fff; border-radius: 6px; padding: 8px 14px;
                     font: 600 14px/1.2 system-ui, Segoe UI, Arial, sans-serif; box-shadow: 0 2px 6px rgba(0,0,0,.25); }
        </style>
        <div class="bar"><span id="steps" class="steps"></span><button id="print" class="print">🖨 Print card</button> <button id="gear" class="ghost" title="Settings">⚙</button> <button id="move" class="ghost move" title="Drag up or down to move these buttons">⇕</button></div>
        <div class="name" id="gearPanel">
            <b>Settings</b>
            <div id="gearNameRow" style="display:none;margin:8px 0 4px">
                <button id="gearName" class="ghost">✍️ Change my name</button>
            </div>
            <b style="display:block;margin-top:10px">Print server address</b>
            <span style="font-size:13px;color:#4b5563">The Card Print server, e.g. 192.168.1.50 (its setup shows the address). On a PC, localhost means this PC. Blank = the default. Saved on this device only.</span>
            <input id="gearInput" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false">
            <div class="row">
                <button id="gearSave">Save</button>
                <button id="gearCancel" class="ghost">Cancel</button>
                <span class="status" id="gearStatus"></span>
            </div>
        </div>
        <div class="name" id="namePanel">
            <b>Your full name, as it appears on your ID</b><br>
            <span style="font-size:13px;color:#4b5563">Saved on this phone only, and typed into the Entry Request form for you.</span>
            <input id="nameInput" type="text" autocomplete="name" autocapitalize="words" spellcheck="false">
            <div class="row">
                <button id="nameSave">Save and type it</button>
                <button id="nameCancel" class="ghost">Not now</button>
            </div>
        </div>
        <div class="toast" id="toast"></div>
        <div class="panel" id="panel">
            <textarea class="text" id="text" inputmode="none" spellcheck="false"></textarea>
            <div class="row">
                <button id="copy">Copy again</button>
                <button id="select" class="ghost">Select All</button>
                <button id="close" class="ghost">Close</button>
                <span class="status" id="status"></span>
            </div>
            <a class="open" id="open" target="_blank" rel="noopener">Tap here to open the print page</a>
        </div>`;
    document.documentElement.appendChild(host);

    const $ = id => root.getElementById(id);

    // ===== WHERE THE BUTTONS SIT =====
    // iPhone / iPad (Safari, Userscripts app) only: they start lower down the card (on a larger or
    // zoomed-in screen the very top was out of sight), and the ⇕ button drags them up or down; the
    // spot is remembered on this device. A PC (Tampermonkey) keeps them at the top, no ⇕.
    const BAR_TOP_KEY = 'barTop';
    const DEFAULT_BAR_TOP = IS_IOS ? 120 : 8;
    if (!IS_IOS) $('move').style.display = 'none';
    let barTop = DEFAULT_BAR_TOP;

    function placeBar(top) {
        const bar = root.querySelector('.bar');
        const maxTop = Math.max(0, window.innerHeight - bar.offsetHeight - 4);
        barTop = Math.round(Math.min(Math.max(0, top), maxTop));
        host.style.setProperty('--bar-top', barTop + 'px');
        host.style.setProperty('--panel-top', (barTop + bar.offsetHeight + 8) + 'px');
    }
    if (IS_IOS) {   // a PC keeps the stylesheet's own spots (top 8px, panels at 52px)
        placeBar(barTop);
        loadValue(BAR_TOP_KEY).then(v => { const n = parseInt(v, 10); if (!isNaN(n)) placeBar(n); });
        window.addEventListener('resize', () => placeBar(barTop));
    }

    // Android (Firefox, Tampermonkey): the form is a frame in the lobby, and the frame's top (where
    // the bar was) is often scrolled away or under the site's header. The lobby part of this script
    // tells the frame where its 📝 Entry Request button sits on the screen (and hides that button
    // while the form is open); the bar goes to that same spot, its panels just above it.
    let dock = null;   // where this frame is on the lobby's screen, sent by the lobby
    function placeDock() {
        if (!dock) return;
        const bar = root.querySelector('.bar');
        const s = dock.width > 0 && window.innerWidth > 0 ? dock.width / window.innerWidth : 1;
        const y = v => (v - dock.top) / s;   // lobby screen -> this frame
        const visTop = Math.max(0, y(0));
        const visBottom = Math.min(window.innerHeight, y(dock.vh));
        const visLeft = Math.max(0, -dock.left / s);
        const visRight = Math.min(window.innerWidth, (dock.vw - dock.left) / s);
        host.classList.add('dock');
        host.style.setProperty('--bar-max', Math.max(120, visRight - visLeft - 16) + 'px');
        const h = bar.offsetHeight, w = bar.offsetWidth;
        // Its bottom where the Entry Request button's bottom was (96px up from the screen's bottom)
        let top = y(dock.vh - 96) - h;
        top = Math.min(Math.max(top, visTop + 4), visBottom - h - 4);
        top = Math.round(Math.min(Math.max(0, top), window.innerHeight - h));
        let left = Math.min(Math.max(visLeft + 8, (8 - dock.left) / s), visRight - w - 8);
        left = Math.round(Math.max(0, left));
        host.style.setProperty('--bar-top', top + 'px');
        host.style.setProperty('--bar-left', left + 'px');
        host.style.setProperty('--panel-bottom', Math.round(window.innerHeight - top + 8) + 'px');
        host.style.setProperty('--panel-max', Math.round(Math.max(140, top - visTop - 16)) + 'px');
    }
    if (IS_ANDROID) {
        window.addEventListener('message', e => {
            if (e.source !== window.parent) return;
            if (!/^https:\/\/([a-z0-9-]+\.)*(chumbacasino|globalpoker|luckylandcasino)\.com$/.test(e.origin)) return;
            const d = e.data;
            if (!d || d.erDock !== 1) return;
            const next = { top: +d.top || 0, left: +d.left || 0, width: +d.width || 0, vw: +d.vw || 0, vh: +d.vh || 0 };
            if (!next.vw || !next.vh) return;
            dock = next;
            placeDock();
        });
        window.addEventListener('resize', placeDock);
    }

    (() => {
        const handle = $('move');
        let startY = 0, startTop = 0, dragging = false;
        handle.addEventListener('pointerdown', e => {
            dragging = true; startY = e.clientY; startTop = barTop;
            handle.setPointerCapture(e.pointerId);
            e.preventDefault();
        });
        handle.addEventListener('pointermove', e => { if (dragging) placeBar(startTop + e.clientY - startY); });
        const end = () => { if (!dragging) return; dragging = false; saveValue(BAR_TOP_KEY, String(barTop)); };
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    })();

    // Copy through a hidden textarea in the page. iPhone Safari won't select text in a
    // readonly textarea, so it is left editable (inputmode=none keeps the keyboard away)
    // and selected both ways iOS needs. Must run inside the tap, before any await.
    function pageCopy(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('inputmode', 'none');
        ta.contentEditable = 'true';
        ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0';
        document.documentElement.appendChild(ta);
        let ok = false;
        try {
            ta.focus();
            const range = document.createRange();
            range.selectNodeContents(ta);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            ta.setSelectionRange(0, text.length);
            ok = document.execCommand('copy');
        } catch (e) {}
        ta.blur();
        ta.remove();
        return ok;
    }

    // Returns the way it copied ('tm', 'page', 'gm', 'web'), or '' if every way failed.
    // Tampermonkey (PC) has GM_setClipboard; the iPhone Userscripts app has GM.setClipboard.
    async function copy(text) {
        const tm = () => {
            if (typeof GM_setClipboard !== 'function') return false;
            try { GM_setClipboard(text, 'text'); return true; } catch (e) { return false; }
        };
        if (!IS_IOS && tm()) return 'tm';
        if (pageCopy(text)) return 'page';
        if (typeof GM !== 'undefined' && GM && typeof GM.setClipboard === 'function') {
            try { await GM.setClipboard(text, 'text'); return 'gm'; } catch (e) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(text); return 'web'; } catch (e) {}
        }
        if (IS_IOS && tm()) return 'tm';
        return '';
    }

    const COPY_FAILED = IS_IOS
        ? "Couldn't copy - tap Select All, then tap the blue text and choose Copy"
        : 'Copy failed - tap Select All, then press Ctrl+C';

    function report(way) {
        $('status').textContent = way ? `Copied ✓ (${way})` : COPY_FAILED;
        $('status').className = 'status' + (way ? '' : ' err');
    }

    // Select the panel's text so a manual Copy is one tap away
    function selectAll() {
        const t = $('text');
        t.focus();
        t.setSelectionRange(0, t.value.length);
    }

    function show(text, status, isError) {
        keepPanel();   // a close still pending from an earlier print
        const t = $('text');
        t.value = text;
        $('status').textContent = status;
        $('status').className = 'status' + (isError ? ' err' : '');
        $('copy').style.display = isError ? 'none' : '';
        $('select').style.display = isError ? 'none' : '';
        $('open').style.display = 'none';
        $('panel').style.display = 'block';
        t.style.height = 'auto';
        t.style.height = t.scrollHeight + 'px';
    }

    // ===== PRINT SERVER ADDRESS (per phone) =====
    // Read when the page loads: the Print tap has to open its tab before any await.
    let composerUrl = DEFAULT_COMPOSER;
    loadValue(COMPOSER_KEY).then(v => { if (v) composerUrl = v; });
    // The print server address that has already had a print page opened in front on this device
    // (where whose handwriting was picked); prints to it open behind the form from then on
    const FRONT_OPENED_KEY = 'printFrontOpened';
    let frontOpened = '';
    loadValue(FRONT_OPENED_KEY).then(v => { if (v) frontOpened = v; });

    // "192.168.1.50" -> "http://192.168.1.50:4173/"
    function normalizeComposer(raw) {
        let v = String(raw || '').trim();
        if (!v) return '';
        if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
        try {
            const u = new URL(v);
            if (!u.port && u.protocol === 'http:') u.port = '4173';
            return u.origin + '/';
        } catch (e) { return ''; }
    }

    $('gear').addEventListener('click', () => {
        $('gearInput').value = composerUrl.replace(/^http:\/\//, '').replace(/:4173\/$/, '').replace(/\/$/, '');
        $('gearStatus').textContent = '';
        $('gearPanel').style.display = 'block';
    });
    $('gearCancel').addEventListener('click', () => { $('gearPanel').style.display = 'none'; });
    $('gearSave').addEventListener('click', async () => {
        const raw = $('gearInput').value;
        const url = raw.trim() ? normalizeComposer(raw) : DEFAULT_COMPOSER;
        if (!url) { $('gearStatus').textContent = "That isn't an address"; $('gearStatus').className = 'status err'; return; }
        composerUrl = url;
        await saveValue(COMPOSER_KEY, url === DEFAULT_COMPOSER ? '' : url);
        $('gearPanel').style.display = 'none';
        if (IS_PHONE) toastMsg('Print server: ' + url);
    });

    // Copies the text too, then opens the composer's print page with the text in the #hash
    // (the hash never reaches the server's logs). Both start inside the tap: the copy's
    // first try and window.open run before any await, which iPhone Safari requires.
    $('print').addEventListener('click', async () => {
        const text = extractCardText();
        if (!text) {
            show('No card text found on this page yet. Wait for the card to load, then try again.', '', true);
            return;
        }
        const copying = copy(text);
        const url = composerUrl + '#card=' + encodeURIComponent(text);
        // The print page opens BEHIND this one: it draws the card, prints it and closes itself, and
        // you stay on the form. Except the first print from this device to this print server: the
        // print page asks once whose handwriting to use, so that one opens in front.
        const background = frontOpened === composerUrl;
        // The extension's own "open a new tab" always makes a fresh tab; Safari's window.open
        // from inside the card's frame sometimes replaced another open tab instead.
        let win = null;
        try {
            if (typeof GM !== 'undefined' && GM && typeof GM.openInTab === 'function') { GM.openInTab(url, background); win = true; }
            else if (typeof GM_openInTab === 'function') { GM_openInTab(url, { active: !background, insert: true }); win = true; }
        } catch (e) { win = null; }
        if (!win) win = window.open(url, '_blank');   // a plain pop-up always comes to the front
        show(text, '', false);
        const way = await copying;
        if (win) {
            try { if (win !== true) win.opener = null; } catch (e) {}
            if (!background) { frontOpened = composerUrl; saveValue(FRONT_OPENED_KEY, composerUrl); }
            $('status').textContent = (way ? 'Copied ✓ · ' : '') +
                (background && win === true ? 'Printing in the background' : 'Print page opened');
            $('status').className = 'status';
            closePanelSoon();
        } else {
            $('open').href = url;
            $('open').style.display = 'block';
            $('status').textContent = (way ? 'Copied ✓ · ' : '') + 'The print page was blocked';
            $('status').className = 'status err';
        }
    });

    $('copy').addEventListener('click', async () => {
        report(await copy($('text').value));
    });

    $('select').addEventListener('click', selectAll);

    $('close').addEventListener('click', () => { $('panel').style.display = 'none'; });

    // After Print card the text panel closes itself a few seconds later. Touching the panel
    // (to copy or select the text) keeps it open.
    const PANEL_CLOSE_MS = 4000;
    let panelCloseTimer = null;
    function keepPanel() { clearTimeout(panelCloseTimer); panelCloseTimer = null; }
    function closePanelSoon() {
        keepPanel();
        panelCloseTimer = setTimeout(() => { panelCloseTimer = null; $('panel').style.display = 'none'; }, PANEL_CLOSE_MS);
    }
    $('panel').addEventListener('pointerdown', keepPanel);
    $('panel').addEventListener('focusin', keepPanel);

    function toastMsg(msg) {
        $('toast').textContent = msg;
        $('toast').style.display = 'block';
        clearTimeout(toastMsg.t);
        toastMsg.t = setTimeout(() => { $('toast').style.display = 'none'; }, 3000);
    }

    // ===== STEP BUTTONS (one per page of the form) =====
    // Big buttons in the bar for the form's own small controls. Each shows only while its
    // control is on screen. They press or scroll to the site's control; the signing, the
    // swipe and the picture puzzle stay yours (the form uses them to check you're a person).
    const visibleEl = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    // The smallest visible element whose own text matches (not a wrapper around the whole form)
    const byText = re => {
        const hits = [...document.querySelectorAll('button, a, [role="button"], div, span, p, label')]
            .filter(el => re.test((el.textContent || '').replace(/\s+/g, ' ').trim()) && visibleEl(el));
        return hits.find(el => !hits.some(other => other !== el && el.contains(other))) || null;
    };
    // The signature pad, open: a drawing canvas of a real size
    const padOpen = () => [...document.querySelectorAll('canvas')]
        .some(c => { const r = c.getBoundingClientRect(); return r.width >= 150 && r.height >= 50; });
    const signLink = () => byText(/^click here to (write|sign) your name/i);
    const swipeBar = () => byText(/^swipe to continue$/i);
    // Every match, also inside open shadow roots. The picture puzzle ("Let's confirm you are
    // human", Amazon's WAF captcha) draws its buttons inside one, out of reach of a plain
    // querySelectorAll. Our own bar is skipped.
    const deepAll = (sel, root = document) => {
        const out = [...root.querySelectorAll(sel)];
        for (const el of root.querySelectorAll('*')) {
            if (el.shadowRoot && el !== host) out.push(...deepAll(sel, el.shadowRoot));
        }
        return out;
    };
    // A real button whose whole label matches (not a sentence that happens to contain the word)
    const buttonByText = re => deepAll('button, [role="button"], input[type="button"], input[type="submit"]')
        .find(el => visibleEl(el) && re.test((el.textContent || el.value || '').replace(/\s+/g, ' ').trim())) || null;
    const pageSays = re => re.test(((document.body && document.body.innerText) || '').replace(/\s+/g, ' '));
    // The scratch card page (the entry text under a "Scratch Here" layer). The only page with
    // something to print, so Print card shows only here. "Scratch Here" is painted on a canvas
    // (not text) on a phone, so it is told apart by the card's own statement under the layer,
    // or failing that: the "Entry Request" heading, a canvas and a Next button.
    const onCardPage = () => {
        if (pageSays(/how to submit your request entry/i)) return false;
        if (pageSays(/scratch here|i wish to receive sweeps? coins/i)) return true;
        if (document.querySelector('[id^="scratch-ca"]')) return true;
        const heading = [...document.querySelectorAll('h1, h2, h3')].some(h => /^entry request$/i.test((h.textContent || '').trim()) && visibleEl(h));
        const canvas = [...document.querySelectorAll('canvas')].some(c => { const r = c.getBoundingClientRect(); return r.width >= 150 && r.height >= 80; });
        return heading && canvas && !!buttonByText(/^next$/i);
    };

    // The pad's own Done button (only while the pad is open, so a stray "Done" elsewhere
    // never shows it)
    const padDone = () => padOpen() ? (buttonByText(/^done$/i) || byText(/^done$/i)) : null;

    const STEPS = [
        // The signature pad, after you've signed: presses the pad's Done, which can sit low
        // or off screen on a zoomed-in phone. If the pad is still open a moment later (the
        // tap didn't take), scrolls to the pad's own Done and outlines it for a real tap.
        { id: 'sign-done', label: '✍️ DONE', find: () => padDone(),
          press: el => {
              uiTap(el);
              setTimeout(() => {
                  const still = padDone();
                  if (!still) return;
                  still.scrollIntoView({ block: 'center' });
                  still.style.outline = '3px solid #f59e0b';
                  still.style.outlineOffset = '4px';
                  setTimeout(() => { still.style.outline = ''; }, 4000);
                  toastMsg('Tap the outlined Done');
              }, 1200);
          } },
        { id: 'swipe', label: '👉 SWIPE', find: () => swipeBar(),
          press: el => {
              el.scrollIntoView({ block: 'center' });
              el.style.outline = '3px solid #f59e0b';
              el.style.outlineOffset = '4px';
              setTimeout(() => { el.style.outline = ''; }, 4000);
          } },
        // The picture puzzle after the swipe: presses the puzzle's own Confirm once you've
        // solved it, for a phone where it's hard to scroll down to it. Not seen on a PC yet
        // (Scott's PCs solve it automatically): matches any visible button labelled "Confirm".
        { id: 'confirm', label: '✅ Confirm', find: () => buttonByText(/^confirm$/i),
          press: el => uiTap(el) },
        // "How to submit your request entry" (prepare your card, pen, template...), then Next
        { id: 'next-howto', label: '➡️ NEXT', find: () => pageSays(/how to submit your request entry/i) && buttonByText(/^next$/i),
          press: el => uiTap(el) },
        // The scratch card itself (the entry text to copy), then Next
        { id: 'next-card', label: '➡️ NEXT', find: () => onCardPage() && buttonByText(/^next$/i),
          press: el => uiTap(el) },
        // "Submit Request": the camera view of your written card, then Capture
        { id: 'capture', label: '📸 CAPTURE', find: () => pageSays(/align your card within the rectangle/i) && buttonByText(/^capture$/i),
          press: el => uiTap(el) },
        // Same page after Capture: the photo, with Submit Photo / Retake Photo under it
        { id: 'submit-photo', label: '📤 SUBMIT PHOTO', find: () => buttonByText(/^submit photo$/i),
          press: el => uiTap(el) },
        // Selfie check tips ("fill the oval with your face..."), then Next. Its Next also gives
        // VGW's consent to the face check, the same as pressing the form's own Next.
        { id: 'next-selfie', label: '➡️ NEXT', find: () => pageSays(/fill the oval with your face/i) && buttonByText(/^next$/i),
          press: el => uiTap(el) }
    ];

    let shownSteps = '';
    $('print').style.display = 'none';
    setInterval(() => {
        const found = STEPS.map(s => ({ s, el: s.find() })).filter(x => x.el);
        const printHere = onCardPage();
        const key = found.map(x => x.s.id).join(',') + (printHere ? '+print' : '');
        $('print').style.display = printHere ? '' : 'none';
        if (key === shownSteps) return;
        shownSteps = key;
        const box = $('steps');
        box.textContent = '';
        for (const { s } of found) {
            const b = document.createElement('button');
            b.className = 'step';
            b.textContent = s.label;
            // Look again at tap time: the page may have redrawn the control since
            b.addEventListener('click', () => { const el = s.find(); if (el) s.press(el); });
            box.appendChild(b);
        }
        if (IS_IOS) placeBar(barTop);
        placeDock();
    }, 600);

    // ===== TYPE YOUR NAME INTO THE FORM (phones only) =====
    // Same field and same typing as the extension's typeSavedText step on a PC: the box with
    // placeholder "Type here", one character at a time through the native value setter so the
    // form's React state sees it. Each box is typed into once; if you clear it, it stays clear.

    if (IS_PHONE) {
        $('gearNameRow').style.display = '';
        const typedInto = new WeakSet();
        let asked = false;

        const findNameField = () => {
            const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const byPlaceholder = [...document.querySelectorAll('input[placeholder="Type here"]')].find(shown);
            if (byPlaceholder) return byPlaceholder;
            const texts = [...document.querySelectorAll('input[type="text"], input:not([type])')].filter(shown);
            return texts.length === 1 ? texts[0] : null;
        };

        const toast = (msg, ms) => {
            $('toast').textContent = msg;
            $('toast').style.display = 'block';
            clearTimeout(toast.t);
            toast.t = setTimeout(() => { $('toast').style.display = 'none'; }, ms || 3000);
        };

        const typeName = async (field, name) => {
            typedInto.add(field);
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            const pause = ms => new Promise(r => setTimeout(r, ms));
            field.focus();
            setValue.call(field, '');
            field.dispatchEvent(new Event('input', { bubbles: true }));
            let current = '';
            for (const ch of name) {
                field.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
                current += ch;
                setValue.call(field, current);
                field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
                field.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true, cancelable: true }));
                await pause(60 + Math.random() * 80);
            }
            field.dispatchEvent(new Event('change', { bubbles: true }));
            field.blur();
            toast(field.value === name ? 'Name typed ✓ - sign, tap DONE, then SWIPE' : "Couldn't type your name - tap the box and type it", 6000);
            // Open the signature pad for you. Signing itself stays a real finger: the pad checks
            // for real touches (isTrusted) as its human check, so a script can't sign for you.
            await pause(700);
            const sign = signLink();
            if (!sign || padOpen()) return;
            uiTap(sign);
            await pause(1500);
            if (!padOpen()) {   // the tap didn't open it: point at it
                sign.scrollIntoView({ block: 'center' });
                sign.style.outline = '3px solid #f59e0b';
                sign.style.outlineOffset = '3px';
                toast('Tap the outlined box to sign', 6000);
            }
        };

        const askName = async () => {
            $('nameInput').value = await loadName();
            $('namePanel').style.display = 'block';
        };

        $('nameSave').addEventListener('click', async () => {
            const name = $('nameInput').value.replace(/\s+/g, ' ').trim();
            if (!name) { $('nameInput').focus(); return; }
            await saveName(name);
            $('namePanel').style.display = 'none';
            const field = findNameField();
            if (field) typeName(field, name);
            else toast('Name saved ✓ - it will be typed when the form shows the name box');
        });
        $('nameCancel').addEventListener('click', () => { $('namePanel').style.display = 'none'; });
        $('gearName').addEventListener('click', () => { $('gearPanel').style.display = 'none'; askName(); });

        // The name box shows up after the page's own scripts load, and again on a later visit
        // to the form inside the same frame, so keep looking for as long as the page is open.
        setInterval(async () => {
            const field = findNameField();
            if (!field || typedInto.has(field) || field.value) return;
            typedInto.add(field);
            const name = await loadName();
            if (name) typeName(field, name);
            else if (!asked) { asked = true; askName(); }
        }, 800);
    }

    // ===== SAVED SETTINGS (this phone only): your name, the print server address =====
    // GM.getValue in the iPhone Userscripts app, GM_getValue in Tampermonkey. Kept out of the
    // script itself: the repo is public.

    async function loadValue(key) {
        try { if (typeof GM !== 'undefined' && GM && typeof GM.getValue === 'function') return String(await GM.getValue(key, '') || ''); } catch (e) {}
        try { if (typeof GM_getValue === 'function') return String(GM_getValue(key, '') || ''); } catch (e) {}
        try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
    }

    async function saveValue(key, value) {
        try { if (typeof GM !== 'undefined' && GM && typeof GM.setValue === 'function') { await GM.setValue(key, value); return; } } catch (e) {}
        try { if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; } } catch (e) {}
        try { localStorage.setItem(key, value); } catch (e) {}
    }

    function loadName() { return loadValue(NAME_KEY); }
    function saveName(name) { return saveValue(NAME_KEY, name); }

    // ===== LOBBY "ENTRY REQUEST" BUTTON (phones only) =====
    // Clicks through the casino's own menus to the Entry Request form, like the AMOE recipes
    // do on a PC. Each site's path is listed goal-first: every half second it clicks the
    // furthest step it can see, so it picks up wherever you already are (menu open or not)
    // and copes with the phone layout putting things in other places. Matching is by the
    // button's text first, then the selectors the PC recipes recorded.

    function lobbyButton() {
        const host = location.hostname;
        const SITES = [
            // The footer button (id from Chumba's own code; "Postal Request Code" on accounts
            // without the digital form). Its form opens in a pop-up of its own, and Chumba queues
            // pop-ups: a sale offer in front keeps the form from showing, so those are closed
            // first, the way the PC recipe does ("Maybe later").
            { test: /chumbacasino\.com$/, steps: [
                { name: 'Entry Request', sel: ['#footer__entry-request', '#footer__postal-request-code'],
                  text: ['Entry Request', 'Postal Request Code'] }
            ], dismiss: {
                text: ['Maybe later', 'No thanks', 'Not now'],
                sel: ['[role="dialog"] button[aria-label*="close" i]', '.ReactModal__Content button[aria-label*="close" i]',
                      'button[id$="-close-btn"]', '.ReactModal__Content button[class*="close"]']
            } },
            { test: /globalpoker\.com$/, steps: [
                { name: 'Click here', freePlayLink: true },
                { name: 'Play for Free', text: ['Play for Free'] },
                { name: 'Get Coins', text: ['Get Coins'], sel: ['#cashier-button'] }
            ] },
            { test: /luckylandcasino\.com$/, steps: [
                { name: 'Entry Request', text: ['Entry Request'] },
                { name: 'Settings', text: ['Settings'] },
                { name: 'My Account', text: ['My Account'] },
                { name: 'your account menu', sel: ['header button.h-\\[8cqh\\].absolute', 'button.h-\\[8cqh\\].absolute.w-full'],
                  aria: /account|profile|avatar|menu/i }
            ] }
        ];
        const site = SITES.find(s => s.test.test(host));
        if (!site) return;

        const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const shown = el => {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return false;
            const cs = getComputedStyle(el);
            return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0;
        };
        const CLICKABLE = 'button, a, [role="button"], [role="tab"], [role="menuitem"], li';
        // The smallest shown element whose whole text is one of `texts`
        const byText = (texts, scope) => {
            const want = texts.map(norm);
            let best = null, bestArea = Infinity;
            for (const el of (scope || document).querySelectorAll('button, a, [role="button"], [role="tab"], [role="menuitem"], li, span, div, p')) {
                if (el.children.length > 4 || !want.includes(norm(el.textContent)) || !shown(el)) continue;
                const r = el.getBoundingClientRect();
                if (r.width * r.height < bestArea) { best = el; bestArea = r.width * r.height; }
            }
            return best && (best.closest(CLICKABLE) || best);
        };
        // Global Poker: the "Click here" link on the cashier's Play for Free page
        const freePlayLink = () => {
            const links = [...document.querySelectorAll('#cashier-dialog a, [role="dialog"] a')]
                .filter(a => norm(a.textContent) === 'click here' && shown(a));
            return links.find(a => /request|mail|postal|free/i.test((a.closest('p') || a).textContent)) ||
                (links.length === 1 ? links[0] : null);
        };
        const findStep = step => {
            if (step.freePlayLink) return freePlayLink();
            // The site's own ids first (exact), then the text (copes with layout changes)
            for (const sel of (step.sel || [])) {
                try { const el = [...document.querySelectorAll(sel)].find(shown); if (el) return el; } catch (e) {}
            }
            if (step.text) { const el = byText(step.text); if (el) return el; }
            if (step.aria) {
                return [...document.querySelectorAll('header button, header [role="button"], nav button')]
                    .find(el => shown(el) && step.aria.test(el.getAttribute('aria-label') || el.title || '')) || null;
            }
            return null;
        };
        // The form is VGW's payments page in a frame; its first address can be a session link
        // that redirects (the src attribute keeps the first one), so any payments frame counts
        const formOpen = () => [...document.querySelectorAll('iframe')]
            .some(f => /payments\.vgwgroup\.net\//.test(f.src || ''));
        // A pop-up in front of the lobby (sites that list some): close it before the last tap
        const dismissPopup = () => {
            if (!site.dismiss || formOpen()) return false;
            let el = byText(site.dismiss.text);
            for (const sel of site.dismiss.sel) {
                if (el) break;
                try { el = [...document.querySelectorAll(sel)].find(shown) || null; } catch (e) {}
            }
            if (!el) return false;
            tap(el);
            return true;
        };

        // A tap the way a finger makes it: pointer + mouse + click, at the element's middle
        const tap = el => {
            el.scrollIntoView({ block: 'center', inline: 'center' });
            const r = el.getBoundingClientRect();
            // No `view: window`: in Tampermonkey (Firefox on Android) the script's `window` is a sandbox
            // proxy that the event constructors reject, which threw before anything was tapped. And the
            // click goes last on its own, so it still happens if a browser refuses the pointer events.
            const o = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
            const P = window.PointerEvent || MouseEvent;
            try {
                el.dispatchEvent(new P('pointerdown', Object.assign({ pointerType: 'touch', isPrimary: true }, o)));
                el.dispatchEvent(new MouseEvent('mousedown', o));
                el.dispatchEvent(new P('pointerup', Object.assign({ pointerType: 'touch', isPrimary: true }, o)));
                el.dispatchEvent(new MouseEvent('mouseup', o));
            } catch (e) {}
            el.click();
        };

        const box = document.createElement('div');
        const ui = box.attachShadow({ mode: 'open' });
        ui.innerHTML = `
            <style>
                .wrap { position: fixed; left: 8px; bottom: 96px; z-index: 2147483647; display: flex;
                        flex-direction: column; align-items: flex-start; gap: 6px;
                        font: 600 14px/1.25 system-ui, Segoe UI, Arial, sans-serif; }
                button { border: 0; border-radius: 18px; padding: 8px 14px; font: inherit; color: #fff;
                         background: #1f6fd1; box-shadow: 0 2px 6px rgba(0,0,0,.35); opacity: .92; }
                .msg { display: none; max-width: min(320px, calc(100vw - 24px)); padding: 8px 12px; border-radius: 8px;
                       background: #111827; color: #fff; font-weight: 400; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
            </style>
            <div class="wrap"><div class="msg" id="msg"></div><button id="er">📝 Entry Request</button></div>`;
        document.documentElement.appendChild(box);

        // Android: while the form is open, its buttons (steps, Print card, gear) take this spot.
        // The form's frame is told where the spot is on the screen (placeDock in the form part).
        if (IS_ANDROID) {
            const tellForm = () => {
                const frames = [...document.querySelectorAll('iframe')]
                    .filter(f => /payments\.vgwgroup\.net\//.test(f.src || '') && shown(f));
                box.style.display = frames.length ? 'none' : '';
                for (const f of frames) {
                    const r = f.getBoundingClientRect();
                    try {
                        f.contentWindow.postMessage({ erDock: 1, top: r.top + f.clientTop, left: r.left + f.clientLeft,
                            width: f.clientWidth * (r.width / (f.offsetWidth || r.width || 1)),
                            vw: window.innerWidth, vh: window.innerHeight }, 'https://payments.vgwgroup.net');
                    } catch (e) {}
                }
            };
            setInterval(tellForm, 400);
            let queued = false;
            const soon = () => {
                if (queued) return;
                queued = true;
                requestAnimationFrame(() => { queued = false; tellForm(); });
            };
            window.addEventListener('scroll', soon, { capture: true, passive: true });
            window.addEventListener('resize', soon);
        }
        const msg = (text, ms) => {
            const m = ui.getElementById('msg');
            m.textContent = text;
            m.style.display = text ? 'block' : 'none';
            clearTimeout(msg.t);
            if (text && ms) msg.t = setTimeout(() => { m.style.display = 'none'; }, ms);
        };

        let running = false;
        const walk = async () => {
            if (running) return;
            running = true;
            const sleep = ms => new Promise(r => setTimeout(r, ms));
            const clicks = new Map(), lastClick = new Map();
            const started = Date.now();
            let lastProgress = Date.now();
            let goalClickedAt = 0;
            msg('Opening Entry Request…');
            try {
                while (true) {
                    if (formOpen()) { msg('Entry Request is open ✓', 4000); return; }
                    if (Date.now() - started > 60000 || Date.now() - lastProgress > 10000) {
                        const first = site.steps[site.steps.length - 1].name;
                        msg(`Couldn't find the way there. Tap "${first}" yourself, then 📝 again.`, 12000);
                        return;
                    }
                    if (goalClickedAt) {
                        // After the last tap, wait for the form before anything else
                        if (Date.now() - goalClickedAt < 7000) { await sleep(500); continue; }
                        // It didn't open: close whatever pop-up is in front and tap again (3 at most)
                        goalClickedAt = 0;
                        if ((clicks.get(0) || 0) >= 3) {
                            msg(`${site.steps[0].name} didn't open after 3 taps. Close any pop-up and tap ${site.steps[0].name} yourself.`, 15000);
                            return;
                        }
                        lastClick.set(0, 0);
                        lastProgress = Date.now();
                    }
                    if (dismissPopup()) { msg('Closing a pop-up…'); lastProgress = Date.now(); await sleep(1500); continue; }
                    let acted = false;
                    for (let i = 0; i < site.steps.length; i++) {
                        const step = site.steps[i];
                        // A step tapped a moment ago is usually still showing while its menu opens:
                        // tapping it again would close the menu
                        if ((clicks.get(i) || 0) >= 3 || Date.now() - (lastClick.get(i) || 0) < 4000) continue;
                        const el = findStep(step);
                        if (!el) continue;
                        clicks.set(i, (clicks.get(i) || 0) + 1);
                        lastClick.set(i, Date.now());
                        msg(`Tapping "${step.name}"…`);
                        tap(el);
                        if (i === 0 && !goalClickedAt) goalClickedAt = Date.now();
                        lastProgress = Date.now();
                        acted = true;
                        break;
                    }
                    await sleep(acted ? 1500 : 500);
                }
            } finally {
                running = false;
            }
        };
        ui.getElementById('er').addEventListener('click', walk);

        // Right after a login (this script's or your own) the lobby goes straight on to the
        // form, once: the login page leaves a note (see loginHelper) that this picks up.
        // Watched for a few minutes, not just at load: LuckyLand logs in on the same page
        // without reloading, so the lobby appears where the login form was.
        (async () => {
            const key = siteKeyFor(host);
            // Not on login pages or the logged-out front pages: no lobby there
            if (!key || /^login\./.test(host) || /^(www\.)?(luckylandcasino|chumbacasino|globalpoker)\.com$/.test(host)) return;
            const sleep = ms => new Promise(r => setTimeout(r, ms));
            // A login form or LuckyLand's "Login with Email/Google" buttons: not logged in yet
            const loginShowing = () => [...document.querySelectorAll('input[type="password"]')].some(isShown) ||
                [...document.querySelectorAll('button, a, [role="button"]')]
                    .some(el => isShown(el) && /^(log ?in|sign ?in|continue) with (email|google)$/.test(normText(el.textContent)));
            const started = Date.now();
            while (Date.now() - started < 4 * 60000) {
                await sleep(2000);
                const since = Number(await loadValue(JUST_LOGGED_IN + key)) || 0;
                if (!since || Date.now() - since > 5 * 60000 || loginShowing()) continue;
                await sleep(4000); // let the lobby and its pop-ups settle
                if (loginShowing()) continue;
                await saveValue(JUST_LOGGED_IN + key, '');
                await saveValue(LOGIN_TRY + key, '');
                msg('Logged in ✓ - opening Entry Request…', 4000);
                walk();
                return;
            }
        })();
    }

    // ===== LOG IN FOR YOU (phones only) =====
    // On the site's login page, the first time: "How do you log in to <site>?" Google (the
    // Google email, to pick the account) or email + password. Kept on this phone only
    // (Userscripts app storage, like the full name), never in this public script. After that,
    // every login page fills in and presses Log in by itself, or for Google presses the Google
    // button and picks the account on Google's page. The 🔑 button changes or forgets it.
    // Chumba / LuckyLand put Google's own button in a Google frame that only a real tap opens,
    // so there it points at the button and the account is picked after your tap.
    // A login that comes straight back to the login page isn't retried for 2 minutes, so a
    // changed password can't make it loop. After any login, the lobby opens Entry Request.

    function siteKeyFor(host) {
        if (/chumbacasino\.com$/.test(host)) return 'chumba';
        if (/luckylandcasino\.com$/.test(host)) return 'luckyland';
        if (/globalpoker\.com$|(^|\.)auth\.poker$/.test(host)) return 'globalpoker';
        return null;
    }

    function loginHelper() {
        const key = siteKeyFor(location.hostname);
        if (!key) return;
        const SITE_NAME = { chumba: 'Chumba', luckyland: 'LuckyLand', globalpoker: 'Global Poker' }[key];
        const STORE = 'login_' + key;

        const box = document.createElement('div');
        const ui = box.attachShadow({ mode: 'open' });
        ui.innerHTML = `
            <style>
                * { box-sizing: border-box; }
                .wrap { position: fixed; left: 8px; bottom: 150px; z-index: 2147483647; display: flex; flex-direction: column;
                        align-items: flex-start; gap: 6px; font: 600 14px/1.3 system-ui, Segoe UI, Arial, sans-serif; }
                button { border: 0; border-radius: 18px; padding: 8px 14px; font: inherit; color: #fff; background: #1f6fd1;
                         box-shadow: 0 2px 6px rgba(0,0,0,.35); }
                button.alt { background: #4b5563; }
                .msg { display: none; max-width: min(320px, calc(100vw - 24px)); padding: 8px 12px; border-radius: 8px;
                       background: #111827; color: #fff; font-weight: 400; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
                .panel { display: none; position: fixed; left: 50%; top: 12%; transform: translateX(-50%); z-index: 2147483647;
                         width: min(340px, calc(100vw - 24px)); padding: 14px; border-radius: 12px; background: #fff; color: #111827;
                         box-shadow: 0 8px 30px rgba(0,0,0,.45); font: 400 15px/1.35 system-ui, Segoe UI, Arial, sans-serif; }
                .panel h3 { margin: 0 0 8px; font-size: 16px; }
                .panel label { display: block; margin: 8px 0 2px; font-size: 13px; color: #374151; }
                .panel input[type=email], .panel input[type=password], .panel input[type=text] { width: 100%; padding: 9px 10px;
                         border: 1px solid #9ca3af; border-radius: 8px; font-size: 16px; }
                .choice { display: flex; gap: 8px; margin: 6px 0 4px; }
                .choice button { flex: 1; background: #e5e7eb; color: #111827; box-shadow: none; }
                .choice button.on { background: #1f6fd1; color: #fff; }
                .row { display: flex; gap: 8px; margin-top: 12px; justify-content: flex-end; }
                .note { font-size: 12px; color: #6b7280; margin-top: 8px; }
            </style>
            <div class="wrap"><div class="msg" id="msg"></div><button id="key" class="alt" style="display:none">🔑 Login</button></div>
            <div class="panel" id="panel">
                <h3>How do you log in to ${SITE_NAME}?</h3>
                <div class="choice"><button id="tGoogle">Google</button><button id="tEmail">Email</button></div>
                <div id="fGoogle" style="display:none">
                    <label>Your Google email (to pick the account)</label>
                    <input type="email" id="gEmail" autocomplete="off" autocapitalize="off" spellcheck="false">
                </div>
                <div id="fEmail" style="display:none">
                    <label>${SITE_NAME} email</label>
                    <input type="email" id="eEmail" autocomplete="off" autocapitalize="off" spellcheck="false">
                    <label>${SITE_NAME} password</label>
                    <input type="password" id="ePass" autocomplete="off">
                </div>
                <div class="note">Saved on this phone only. Logs in by itself from now on; 🔑 changes it.</div>
                <div class="row"><button class="alt" id="forget">Forget</button><button class="alt" id="cancel">Cancel</button><button id="save">Save &amp; log in</button></div>
            </div>`;
        document.documentElement.appendChild(box);
        const $l = id => ui.getElementById(id);
        const msg = (text, ms) => {
            const m = $l('msg');
            m.textContent = text;
            m.style.display = text ? 'block' : 'none';
            clearTimeout(msg.t);
            if (text && ms) msg.t = setTimeout(() => { m.style.display = 'none'; }, ms);
        };

        const loadLogin = async () => { try { return JSON.parse(await loadValue(STORE) || 'null'); } catch (e) { return null; } };
        let type = '';
        const pick = t => {
            type = t;
            $l('tGoogle').classList.toggle('on', t === 'google');
            $l('tEmail').classList.toggle('on', t === 'email');
            $l('fGoogle').style.display = t === 'google' ? '' : 'none';
            $l('fEmail').style.display = t === 'email' ? '' : 'none';
        };
        $l('tGoogle').addEventListener('click', () => pick('google'));
        $l('tEmail').addEventListener('click', () => pick('email'));
        const openPanel = async () => {
            const saved = await loadLogin();
            pick(saved ? saved.type : '');
            $l('gEmail').value = saved && saved.type === 'google' ? saved.email : '';
            $l('eEmail').value = saved && saved.type === 'email' ? saved.email : '';
            $l('ePass').value = saved && saved.type === 'email' ? saved.password : '';
            $l('panel').style.display = 'block';
        };
        $l('key').addEventListener('click', openPanel);
        $l('cancel').addEventListener('click', () => { $l('panel').style.display = 'none'; });
        $l('forget').addEventListener('click', async () => {
            await saveValue(STORE, '');
            $l('panel').style.display = 'none';
            msg(`Saved ${SITE_NAME} login forgotten`, 4000);
        });
        $l('save').addEventListener('click', async () => {
            let saved;
            if (type === 'google') {
                const email = $l('gEmail').value.trim();
                if (!email) { $l('gEmail').focus(); return; }
                saved = { type, email };
            } else if (type === 'email') {
                const email = $l('eEmail').value.trim(), password = $l('ePass').value;
                if (!email) { $l('eEmail').focus(); return; }
                if (!password) { $l('ePass').focus(); return; }
                saved = { type, email, password };
            } else return;
            await saveValue(STORE, JSON.stringify(saved));
            await saveValue(LOGIN_TRY + key, ''); // a fresh login: try it now
            $l('panel').style.display = 'none';
            attempted = false;
        });

        const findLogin = () => {
            const pw = [...document.querySelectorAll('input[type="password"]')].find(isShown);
            if (!pw) return null;
            const scope = pw.form || document;
            const email = [...scope.querySelectorAll('input[type="email"], input[name="email"], input[name="username"], input[autocomplete="username"]')].find(isShown);
            const submit = [...scope.querySelectorAll('button, input[type="submit"]')]
                .find(b => isShown(b) && /^(log ?in|sign ?in)\b/.test(normText(b.textContent || b.value)));
            return email ? { pw, email, submit } : null;
        };
        // Google: a plain link/button (Global Poker) can be pressed; Google's own button
        // (Chumba, LuckyLand) is a frame from accounts.google.com that only opens on a real tap
        const findGoogle = () => {
            const link = [...document.querySelectorAll('a[data-provider="google-oauth2"], button, a, [role="button"]')]
                .find(el => isShown(el) && (el.getAttribute('data-provider') === 'google-oauth2' ||
                    /^(continue|sign in|log ?in) with google$/.test(normText(el.textContent))));
            if (link) return { link };
            const frame = [...document.querySelectorAll('iframe')].find(f => /accounts\.google\.com\/gsi\/button/.test(f.src || '') && isShown(f));
            return frame ? { frame } : null;
        };
        const fill = (input, value) => {
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            input.focus();
            setValue.call(input, value);
            input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            input.blur();
        };

        // The front pages (chumbacasino.com, globalpoker.com, luckylandcasino.com), logged out:
        // a LOG IN link at the top leads to the login page
        const frontPageLogIn = () => /^(www\.)?(luckylandcasino|chumbacasino|globalpoker)\.com$/.test(location.hostname)
            ? [...document.querySelectorAll('a, button')].find(el => isShown(el) && /^(log ?in|sign ?in)$/.test(normText(el.textContent)))
            : null;

        // LuckyLand (play.luckylandcasino.com, logged out): no form at first, just "Login with
        // Email" / "Login with Google" buttons. Email opens the form on the same page; Google
        // goes to Google's page.
        const emailChooser = () => [...document.querySelectorAll('button, a, [role="button"]')]
            .find(el => isShown(el) && /^(log ?in|sign ?in|continue) with email$/.test(normText(el.textContent)));

        let attempted = false, asked = false, notedLoginPage = false, choseEmail = false;
        const started = Date.now();
        const tick = async () => {
            if (Date.now() - started > 3 * 60000) return clearInterval(timer);
            if ($l('panel').style.display === 'block') return;
            const form = findLogin();
            const chooser = !form && emailChooser();
            const front = !form && !chooser && frontPageLogIn();
            if (!form && !chooser && !front) return;
            $l('key').style.display = '';
            if ((form || chooser) && !notedLoginPage) {
                // Whoever logs in from here (this script or you), the lobby opens Entry Request after
                notedLoginPage = true;
                await saveValue(JUST_LOGGED_IN + key, String(Date.now()));
            }
            if (attempted) return;
            // Front page: always on to the login page (it asks there if nothing is saved yet)
            if (front) { attempted = true; msg('Going to the login page…', 4000); uiTap(front); return; }
            const saved = await loadLogin();
            if (!saved) {
                if ((form || chooser) && !asked) { asked = true; openPanel(); }
                return;
            }
            // Email login behind a "Login with Email" button: open the form, fill it next tick
            if (saved.type === 'email' && chooser) {
                if (!choseEmail) { choseEmail = true; uiTap(chooser); }
                return;
            }
            const lastTry = Number(await loadValue(LOGIN_TRY + key)) || 0;
            if (Date.now() - lastTry < 2 * 60000) {
                attempted = true;
                msg(`The last automatic login didn't get in. Log in yourself, or tap 🔑 to fix the saved ${SITE_NAME} login.`);
                return;
            }
            if (saved.type === 'email') {
                attempted = true;
                await saveValue(LOGIN_TRY + key, String(Date.now()));
                msg('Logging in…', 6000);
                fill(form.email, saved.email);
                await new Promise(r => setTimeout(r, 400 + Math.random() * 300));
                fill(form.pw, saved.password);
                await new Promise(r => setTimeout(r, 500 + Math.random() * 400));
                if (form.submit) uiTap(form.submit);
                else (form.pw.form && form.pw.form.requestSubmit) ? form.pw.form.requestSubmit() : msg('Filled in - tap Log in');
            } else {
                const g = findGoogle();
                if (!g) return; // not drawn yet
                attempted = true;
                await saveValue(LOGIN_TRY + key, String(Date.now()));
                await saveValue(GOOGLE_PICK, JSON.stringify({ email: saved.email, at: Date.now() }));
                if (g.link) { msg('Logging in with Google…', 6000); uiTap(g.link); }
                else {
                    g.frame.scrollIntoView({ block: 'center' });
                    g.frame.style.outline = '3px solid #f59e0b';
                    g.frame.style.outlineOffset = '3px';
                    msg('Tap "Continue with Google" (the outlined button) - the account is picked for you after that.');
                }
            }
        };
        const timer = setInterval(tick, 700);
    }

    // Google's account page, opened by the login above: tap the saved account, then Continue.
    // Only within 3 minutes of this script pressing Google for a casino, and never a password.
    async function googleAccountPick() {
        let want;
        try { want = JSON.parse(await loadValue(GOOGLE_PICK) || 'null'); } catch (e) { want = null; }
        if (!want || !want.email || Date.now() - want.at > 3 * 60000) return;
        const email = normText(want.email);
        let picked = false, continued = false;
        const started = Date.now();
        const timer = setInterval(async () => {
            if (Date.now() - started > 60000) { clearInterval(timer); return; }
            // Each Google page is its own load: the account list, then (sometimes) a Continue page
            if (!picked) {
                const el = [...document.querySelectorAll('[data-identifier], [data-email]')]
                    .find(e => isShown(e) && normText(e.getAttribute('data-identifier') || e.getAttribute('data-email')) === email) ||
                    [...document.querySelectorAll('li, [role="link"], [role="button"], div')]
                        .find(e => isShown(e) && e.children.length < 6 && normText(e.textContent).includes(email) &&
                            normText(e.textContent).length < email.length + 60);
                if (el) { picked = true; uiTap(el.closest('[role="link"], li, [data-identifier]') || el); return; }
                // Not signed in to Google on this phone: the "Email or phone" page. Type the
                // account's email and press Next; the password page after it is yours.
                const id = document.getElementById('identifierId');
                if (id && isShown(id) && !id.value) {
                    picked = true;
                    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    id.focus();
                    setValue.call(id, want.email);
                    id.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: want.email }));
                    id.dispatchEvent(new Event('change', { bubbles: true }));
                    await new Promise(r => setTimeout(r, 500));
                    const next = [...document.querySelectorAll('button, [role="button"]')].find(b => isShown(b) && normText(b.textContent) === 'next');
                    if (next) uiTap(next);
                    return;
                }
            }
            if (!continued) {
                const btn = [...document.querySelectorAll('button, [role="button"]')].find(b => isShown(b) && normText(b.textContent) === 'continue');
                if (btn) { continued = true; uiTap(btn); await saveValue(GOOGLE_PICK, ''); clearInterval(timer); }
            }
        }, 700);
    }

    // ===== SHARED HELPERS =====
    function normText(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
    function isShown(el) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0;
    }
    // A tap the way a finger makes it: pointer + mouse + click, at the element's middle
    function uiTap(el) {
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
        // No `view: window`: in Tampermonkey (Firefox on Android) the script's `window` is a sandbox
        // proxy that the event constructors reject, which threw before anything was tapped. And the
        // click goes last on its own, so it still happens if a browser refuses the pointer events.
        const o = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
        const P = window.PointerEvent || MouseEvent;
        try {
            el.dispatchEvent(new P('pointerdown', Object.assign({ pointerType: 'touch', isPrimary: true }, o)));
            el.dispatchEvent(new MouseEvent('mousedown', o));
            el.dispatchEvent(new P('pointerup', Object.assign({ pointerType: 'touch', isPrimary: true }, o)));
            el.dispatchEvent(new MouseEvent('mouseup', o));
        } catch (e) {}
        el.click();
    }
})();
