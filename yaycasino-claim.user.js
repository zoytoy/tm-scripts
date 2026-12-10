// ==UserScript==
// @name         Yay Casino Claim Limited Time Offer
// @namespace    https://www.yaycasino.com/
// @version      1.0.1
// @description  On yaycasino.com, clicks "Claim Now" on the free Limited Time / Special Offer popup after login, then closes the "Free Reward Claimed" dialog. Skips any offer that shows a price.
// @match        https://www.yaycasino.com/*
// @match        https://yaycasino.com/*
// @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/yaycasino-claim.user.js
// @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/yaycasino-claim.user.js
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    // Never run on the login page (nothing to claim until logged in).
    const clicked = new WeakSet();
    const log = (...a) => console.log('[Yay Claim]', ...a);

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
        if (/^\/(login|signup|forgot-password)/i.test(location.pathname)) return;

        // 1) The free offer popup: click "Claim Now" (only when no price/$ shows in the popup).
        const dlg = document.querySelector('.special-offer-dialog');
        const claim = dlg && dlg.querySelector('.special-offer-popup-btn');
        if (claim && !clicked.has(claim) && !claim.disabled && isVisible(claim) &&
            /^claim now$/i.test((claim.innerText || '').trim())) {
            if (/\$\s*\d/.test(dlg.innerText)) {
                log('Offer shows a price - not claiming');
                clicked.add(claim);
            } else {
                clicked.add(claim);
                log('Clicking Claim Now');
                setTimeout(() => realClick(claim), 800 + Math.random() * 700);
            }
        }

        // 2) "Free Reward Claimed" dialog: close it.
        const reward = document.querySelector('.reward-dialog');
        const close = reward && [...reward.querySelectorAll('button')].find(b => /^close$/i.test((b.innerText || '').trim()));
        if (close && !clicked.has(close) && isVisible(close)) {
            clicked.add(close);
            log('Reward claimed - closing dialog');
            setTimeout(() => realClick(close), 800 + Math.random() * 700);
        }
    }

    setInterval(scan, 1000);
})();
