// ==UserScript==
// @name         Entry Request Text Extractor
// @namespace    https://payments.vgwgroup.net/
// @version      1.0.5
// @description  On the Chumba / LuckyLand / Global Poker (VGW) Entry Request scratch card: one button copies the card's text without scratching, another prints it as a handwritten 4x6 card through the Handwriting Composer
// @match        https://payments.vgwgroup.net/postal-request-codes*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js
// @run-at       document-idle
// @grant        GM_setClipboard
// @grant        GM.setClipboard
// @grant        GM_openInTab
// @grant        GM.openInTab
// ==/UserScript==

// The Entry Request card is a cross-origin iframe (payments.vgwgroup.net) inside the
// casino lobby. Its text is already in the page under the scratch-off layer, so this
// reads it straight from the DOM. Tampermonkey runs this inside that iframe, which is
// why the button shows at the top of the card's frame, not the top of the lobby.
// Also works on iPhone/iPad in Safari with the free "Userscripts" app.
//
// "Print card" opens the Handwriting Composer (a server on the home network) with the card
// text; the composer asks once per phone whose handwriting to use, writes the 4x6 card and
// prints it. Only works on the same Wi-Fi as that server.

(function () {
    'use strict';

    const COMPOSER = 'http://192.168.0.17:4173/';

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
            .bar { position: fixed; top: 8px; left: 50%; transform: translateX(-50%); z-index: 2147483647;
                   font: 600 14px/1.2 system-ui, Segoe UI, Arial, sans-serif; }
            button { cursor: pointer; border: 0; border-radius: 6px; padding: 8px 14px; font: inherit;
                     color: #fff; background: #1f6fd1; box-shadow: 0 2px 6px rgba(0,0,0,.25); }
            button:hover { background: #185bb0; }
            button.ghost { background: #6b7280; }
            button.print { background: #15803d; }
            .bar { display: flex; gap: 8px; white-space: nowrap; }
            .open { display: none; margin-top: 8px; font-weight: 600; color: #1f6fd1; }
            .panel { display: none; position: fixed; top: 52px; left: 50%; transform: translateX(-50%);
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
        </style>
        <div class="bar"><button id="go">📋 Extract Entry Text</button> <button id="print" class="print">🖨 Print card</button></div>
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

    const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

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
        const url = COMPOSER + '#card=' + encodeURIComponent(text);
        // The extension's own "open a new tab" always makes a fresh tab; Safari's window.open
        // from inside the card's frame sometimes replaced another open tab instead.
        let win = null;
        try {
            if (typeof GM !== 'undefined' && GM && typeof GM.openInTab === 'function') { GM.openInTab(url, false); win = true; }
            else if (typeof GM_openInTab === 'function') { GM_openInTab(url, { active: true, insert: true }); win = true; }
        } catch (e) { win = null; }
        if (!win) win = window.open(url, '_blank');
        show(text, '', false);
        const way = await copying;
        if (win) {
            try { if (win !== true) win.opener = null; } catch (e) {}
            $('status').textContent = (way ? 'Copied ✓ · ' : '') + 'Print page opened';
            $('status').className = 'status';
        } else {
            $('open').href = url;
            $('open').style.display = 'block';
            $('status').textContent = (way ? 'Copied ✓ · ' : '') + 'The print page was blocked';
            $('status').className = 'status err';
        }
    });

    $('go').addEventListener('click', async () => {
        const text = extractCardText();
        if (!text) {
            show('No card text found on this page yet. Wait for the card to load, then try again.', '', true);
            return;
        }
        show(text, 'Copying…', false);
        report(await copy(text));
    });

    $('copy').addEventListener('click', async () => {
        report(await copy($('text').value));
    });

    $('select').addEventListener('click', selectAll);

    $('close').addEventListener('click', () => { $('panel').style.display = 'none'; });
})();
