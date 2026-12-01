// ==UserScript==
// @name         Entry Request Text Extractor
// @namespace    https://payments.vgwgroup.net/
// @version      1.0.2
// @description  On the Chumba (VGW) Entry Request scratch card, a button at the top copies the card's text (games, code, statement) to the clipboard, formatted, without scratching
// @match        https://payments.vgwgroup.net/postal-request-codes*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js
// @run-at       document-idle
// @grant        GM_setClipboard
// @grant        GM.setClipboard
// ==/UserScript==

// The Entry Request card is a cross-origin iframe (payments.vgwgroup.net) inside the
// casino lobby. Its text is already in the page under the scratch-off layer, so this
// reads it straight from the DOM. Tampermonkey runs this inside that iframe, which is
// why the button shows at the top of the card's frame, not the top of the lobby.
// Also works on iPhone/iPad in Safari with the free "Userscripts" app.

(function () {
    'use strict';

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
            .panel { display: none; position: fixed; top: 52px; left: 50%; transform: translateX(-50%);
                     width: min(520px, calc(100vw - 24px)); z-index: 2147483647; box-sizing: border-box;
                     background: #fffbea; color: #222; border: 1px solid #e8dca8; border-radius: 8px;
                     padding: 16px; box-shadow: 0 6px 20px rgba(0,0,0,.25);
                     font: 400 15px/1.45 system-ui, Segoe UI, Arial, sans-serif; }
            .text { white-space: pre-wrap; margin: 0 0 12px; max-height: 60vh; overflow: auto;
                    user-select: text; }
            .row { display: flex; gap: 8px; align-items: center; }
            .status { font-size: 13px; color: #15803d; margin-left: auto; }
            .status.err { color: #b91c1c; }
        </style>
        <div class="bar"><button id="go">📋 Extract Entry Text</button></div>
        <div class="panel" id="panel">
            <div class="text" id="text"></div>
            <div class="row">
                <button id="copy">Copy again</button>
                <button id="close" class="ghost">Close</button>
                <span class="status" id="status"></span>
            </div>
        </div>`;
    document.documentElement.appendChild(host);

    const $ = id => root.getElementById(id);

    // Tampermonkey has GM_setClipboard; the iPhone Userscripts app (Safari) has GM.setClipboard.
    // The plain-page copy runs first, while the tap still counts as the user's own action.
    function pageCopy(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
        document.documentElement.appendChild(ta);
        ta.focus();
        ta.setSelectionRange(0, text.length);
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) {}
        ta.remove();
        return ok;
    }

    async function copy(text) {
        if (typeof GM_setClipboard === 'function') {
            try { GM_setClipboard(text, 'text'); return true; } catch (e) {}
        }
        if (pageCopy(text)) return true;
        if (typeof GM !== 'undefined' && GM && typeof GM.setClipboard === 'function') {
            try { await GM.setClipboard(text); return true; } catch (e) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
        }
        return false;
    }

    const COPY_FAILED = 'Copy failed - select the text above and copy it';

    function show(text, status, isError) {
        $('text').textContent = text;
        $('status').textContent = status;
        $('status').className = 'status' + (isError ? ' err' : '');
        $('copy').style.display = isError ? 'none' : '';
        $('panel').style.display = 'block';
    }

    $('go').addEventListener('click', async () => {
        const text = extractCardText();
        if (!text) {
            show('No card text found on this page yet. Wait for the card to load, then try again.', '', true);
            return;
        }
        show(text, 'Copying…', false);
        const ok = await copy(text);
        $('status').textContent = ok ? 'Copied ✓' : COPY_FAILED;
        $('status').className = 'status' + (ok ? '' : ' err');
    });

    $('copy').addEventListener('click', async () => {
        const ok = await copy($('text').textContent);
        $('status').textContent = ok ? 'Copied ✓' : COPY_FAILED;
        $('status').className = 'status' + (ok ? '' : ' err');
    });

    $('close').addEventListener('click', () => { $('panel').style.display = 'none'; });
})();
