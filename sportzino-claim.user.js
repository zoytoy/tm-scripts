// ==UserScript==
// @name         Sportzino Claim Limited Time Gift
// @namespace    https://sportzino.com/
// @version      1.0.0
// @description  On sportzino.com, clicks "Claim Now" on the free "Limited-Time Gift!" popup, then closes the rewards-claimed dialog that follows. Skips any offer that shows a price.
// @match        https://sportzino.com/*
// @match        https://www.sportzino.com/*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/sportzino-claim.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/sportzino-claim.user.js
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    const clicked = new WeakSet();
    let claimedAt = 0; // when this script last pressed Claim Now
    const log = (...a) => console.log('[Sportzino Claim]', ...a);

    function isVisible(el) {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && s.pointerEvents !== 'none' && s.opacity !== '0';
    }

    function realClick(el) {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width * (0.3 + Math.random() * 0.4);
        const y = r.top + r.height * (0.3 + Math.random() * 0.4);
        const o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
        el.dispatchEvent(new MouseEvent('mousemove', o));
        el.dispatchEvent(new MouseEvent('mousedown', o));
        setTimeout(() => {
            el.dispatchEvent(new MouseEvent('mouseup', o));
            el.dispatchEvent(new MouseEvent('click', o));
        }, 80 + Math.random() * 120);
    }

    function scan() {
        // 1) The free gift popup (.base-dialog with the free-offer amount section): click "Claim Now",
        //    but only when no price/$ shows in it (a paid offer looks the same).
        for (const dlg of document.querySelectorAll('.base-dialog__content')) {
            if (!dlg.querySelector('.free-offer-dialog-amount-section')) continue;
            const claim = [...dlg.querySelectorAll('button.base-dialog__button')]
                .find(b => /^claim now!?$/i.test((b.innerText || '').trim()));
            if (!claim || clicked.has(claim) || claim.disabled || !isVisible(claim)) continue;
            clicked.add(claim);
            if (/\$\s*\d/.test(dlg.innerText)) {
                log('Offer shows a price - not claiming');
                continue;
            }
            log('Clicking Claim Now');
            claimedAt = Date.now();
            setTimeout(() => realClick(claim), 800 + Math.random() * 700);
        }

        // 2) The rewards-claimed dialog that follows ("START PLAYING"): close it, but only right after our own claim.
        if (Date.now() - claimedAt < 30000) {
            const done = document.querySelector('.rewards-claimed-dialog-wrapper-button');
            if (done && !clicked.has(done) && isVisible(done)) {
                clicked.add(done);
                log('Reward claimed - closing dialog');
                setTimeout(() => realClick(done), 800 + Math.random() * 700);
            }
        }
    }

    setInterval(scan, 1000);
})();
