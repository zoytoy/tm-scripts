# tm-scripts

Tampermonkey userscripts that auto-update on every installed browser.
This repo is **public** - never put passwords, tokens or other secrets in any file here.

## Scripts

| Script | What it does | Install link |
|---|---|---|
| Casino Google Form Input (`casino-form.user.js`) | Reads the SC balance on casino sites, auto-submits it to the Google Form, and offers a manual form, element picker and API picker. Dormant on sites not in its list. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/casino-form.user.js |
| Contest Comment Helper (`contestcomment.user.js`) | On Instagram and Facebook contest posts from listed accounts/pages, finds the most common answer and types it into the comment box. Never clicks Post. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/contestcomment.user.js |
| Auto Login to Casinos (`auto-login.user.js`) | On a casino's login page, waits for the captcha to be solved, then logs in. Each user chooses per site whether they use Google or email/password. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/auto-login.user.js |
| LuckyParty Auto Claim Now + Close Popups (`auto-claim.user.js`) | On luckparty.com and americanluck.com, clicks the "Claim Now" button when it appears and closes the retarget / welcome-back popups. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/auto-claim.user.js |
| Entry Request Text Extractor (`entry-request-text.user.js`) | On the Chumba / LuckyLand / Global Poker (VGW) Entry Request form, big step buttons at the top press the form's own small controls, each only on its own page: **SWIPE**, **Confirm** (puzzle), **NEXT**, **CAPTURE**, **SUBMIT PHOTO**. On the scratch card page, **Print card** prints the card as a handwritten 4x6 card through the Handwriting Composer on the home network. On a phone it also logs in for you (Google or email, asked once per site), opens the form right after a login (or with its **Entry Request** button), types your saved full name into it and opens the signature box. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/entry-request-text.user.js |
| CrownCoins App Check Guard (`crowncoins-appcheck-guard.user.js`) | On crowncoinscasino.com and crownrips.com (same Firebase backend), detects when Google's App Check (reCAPTCHA) keeps returning 403 so login can't work, stops the page's retry loop, and pauses the site on a cooldown (1h, doubling to 12h). Tabs opened during the cooldown (SC Collector or giveaway links) are stopped before the site loads, and the giveaway links are saved to retry later. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/crowncoins-appcheck-guard.user.js |
| LuckyLand Auto-Spin (`luckyland-autospin.user.js`) | On a LuckyLand game page (`play.luckylandcasino.com/game/...`), adds a small Auto-Spin panel. Press Start and it holds the game's spin button for the game's own hold-to-autospin, re-pressing if the Gold Coin balance stalls. Only runs 7am-11pm Eastern, takes a 10-20 min break about every 3 hours, and lets go of the button for a few seconds every few minutes. No spin/loss/win limits; stops on Stop, on leaving the game, or if the SC balance changes. Does nothing until Start is pressed. | https://raw.githubusercontent.com/zoytoy/tm-scripts/main/luckyland-autospin.user.js |

## Onboarding a new user

1. Install the **Tampermonkey** extension in their browser.
2. Open each install link above in that browser and click **Install**.
3. Casino form only: when the **Owner** prompt appears (first time the script needs it), enter that person's name. It is stored on that computer and never overwritten by updates. Change it later from the Tampermonkey menu -> "Change Owner name".
   Auto login only: the first time they open a listed casino's login page, a box asks **"Sign in with Google"** or **"Email & password"** for that site. The answer is stored on that computer per site (each person can choose differently) and is never overwritten by updates. Change it any time: Tampermonkey menu -> "Change login method for <site>". Choosing email/password on a popup-login site (Lonestar, RealPrize) also asks once for the email and password, which are stored locally in Tampermonkey.
4. Remove or disable any **old copies** of the same scripts so two versions don't run at once. (Installing from the link over a script with the same name replaces it in place and keeps its saved settings.)
5. Check it works:
   - Casino form: open a listed casino; an "Open Casino Form" button appears bottom-right.
   - Contest helper: open a contest post from a listed account; a small box appears bottom-left after a few seconds.
6. Clients do **not** need a GitHub token. They get updates automatically (see below).

## How updates reach people

Each script header has `@version`, `@updateURL` and `@downloadURL` pointing at the raw file in this repo. Tampermonkey re-checks about once a day and installs the file when `@version` is higher.

To update right now: Tampermonkey dashboard -> **Installed Userscripts**, tick the script, choose **Update** from the dropdown at the bottom. Or just open the script's install link and click **Update/Reinstall**.

## Admin notes (only the admin's computer needs these)

### Publishing a change

Edit the script in `C:\scripts\tm-scripts`, then:

```
.\publish.ps1 "what changed"
```

It bumps the patch `@version` of every changed `.user.js`, commits and pushes. Always bump the version, or nobody gets the update.

### GitHub token

Needed only on the admin's machine, only for the menu features that edit the shared lists from inside the browser.

- Create: github.com/settings/personal-access-tokens -> fine-grained token, **Only select repositories** -> `zoytoy/tm-scripts`, **Contents: Read and write**.
- Keep it in the password manager (Bitwarden). Lost it? Open the token on that page and **Regenerate token**, then paste the new one everywhere.
- Paste it once **per script, per browser**: Tampermonkey menu -> "Set GitHub token (also tests it)". Tampermonkey storage is per script, so each script needs it separately.
- A 403 when pushing means the token isn't set to Contents: Read and write on this repo.

### Adding a site (casino form)

Open the site, then Tampermonkey menu -> "Add <site> to Casino Form" (or click the blue button that appears on unlisted pages when a token is set). It saves locally, pushes to the shared `SITES` list and reloads the page. Clients get it at their next update.
Casinos embedded as iframes (e.g. `game.*` hosts) can't be added from the parent page: use "Add a site by typing..." with the hostname.
Selectors saved with the Pick SC Element / API Picker buttons stay on that one computer. To share one, add it to `siteConfigs` in `casino-form.user.js` and publish.

### Adding a site (auto login)

Open the site's login page, then Tampermonkey menu -> "Add <site> to Auto Login" (or the teal button that appears on login-looking pages when a token is set). It saves locally, pushes the domain to the shared `SITES` list and reloads. The script is dormant on any domain not in that list.
A newly added site only gets generic handling (a "Sign in with Google" button, or a form with a password field and a Login/Sign in submit button) and is only acted on at `/login...` URLs. If a site needs specific selectors or is a popup login with no `/login` page, add an entry for it to `CUSTOM_SITES` or `FORM_FLOW_SITES` in `auto-login.user.js` and publish. Each user's Google vs email/password choice is local and not part of the shared list.

### Adding a poster/page (contest helper)

On the post's page: Tampermonkey menu -> "Add this post's poster/page". It pushes to `POSTERS_IG` / `POSTERS_FB`. Or edit those lines by hand and publish.

### Adding a new script to this repo

1. Create `name.user.js` with a `@version` and these header lines (use the new filename):
   ```
   // @updateURL    https://raw.githubusercontent.com/zoytoy/tm-scripts/main/name.user.js
   // @downloadURL  https://raw.githubusercontent.com/zoytoy/tm-scripts/main/name.user.js
   ```
2. `.\publish.ps1 "add name"`.
3. **Add it to the Scripts table above** (what it does + install link) and push the README, so the onboarding list stays complete.
4. Send existing users its install link.

## Per-script notes

- **casino-form**: runs on all https pages but does nothing on unlisted sites. The Google Form URL and field IDs are in the file (public); if someone spams the sheet, make the repo private and clean the rows - note auto-update stops while the repo is private.
- **auto-login**: installed on every https page but does nothing on unlisted domains. Keeps per-site login method (`method:<domain>`) and saved popup-login credentials (`creds:<domain>`) in each computer's Tampermonkey storage. Its token is entered separately from the other scripts' tokens. Keep the original `@name`/`@namespace` unchanged so installing over an older copy preserves saved logins.
- **crowncoins-appcheck-guard**: state (cooldown, strikes, saved links) is in each site's localStorage on each computer, so CrownCoins and CrownRips cool down separately. Reset with the Retry now / Reset strikes buttons or by adding `?ccc_reset=1` to any CrownCoins URL. Blocked tabs get `data-ccc-guard="blocked"` on `<html>` so automation can detect them.
- **contestcomment**: never submits anything; you always click Post yourself.
- **luckyland-autospin**: Unity WebGL games are one canvas, so the spin button is clicked by position. First time per game, press **Set spin btn** in the panel and click the game's spin button once (stored per game in that browser's localStorage). Press **Start**; it holds the button, and if the GC balance (read from the page header) doesn't move for 15-30s it releases and re-presses. Schedule (Eastern, `TZ` at the top of the file; use `Etc/GMT+5` for fixed EST): spins only 7:00-23:00 with the edges moved 0-15 min inward each day, a 10-20 min break after 2.5-3.5h of running, and a 5-45s let-go every 4-20 min. After Start it stays armed and resumes by itself after a page reload; Stop or leaving the game page disarms it. Stops if the **SC** balance changes while spinning (`STOP_IF_SC_CHANGES`), so make sure you are on Gold Coins before Start. `RELEASE_AFTER_MS` (top of file): set ~1500 if a game latches autospin after a long press instead of needing the button held. Keep the tab visible. Automation is very likely against LuckyLand's terms of service: accounts can be suspended and prizes forfeited.
- **entry-request-text**: also runs on iPhone/iPad. Install the free **Userscripts** app (App Store), turn it on in Settings -> Apps -> Safari -> Extensions and allow it on `payments.vgwgroup.net`, then open the install link above in Safari and save the script in Userscripts. Covers Chumba, LuckyLand and Global Poker (all use the same VGW form). **Step buttons** (at the top, ⇕ moves them), each shown only on its page: **👉 SWIPE** on Entry Acknowledgement (scrolls to "Swipe to continue"; the swipe is yours), **✅ Confirm** on the picture puzzle (press it after solving it yourself), **➡️ NEXT** on "How to submit your request entry", on the scratch card and on the selfie tips (that Next also gives VGW's consent to the face check), **📸 CAPTURE** on the card photo page and **📤 SUBMIT PHOTO** after it. **Print card** shows only on the scratch card page; it opens the Handwriting Composer (`COMPOSER` at the top of the script) with the card text; it asks once per phone whose handwriting to use, then prints the card. Needs the phone on the same network as that server. **Phone login:** allow Userscripts on `*.chumbacasino.com`, `*.globalpoker.com`, `*.luckylandcasino.com`, `login.auth.poker` and `accounts.google.com` too. Opening a site's logged-out front page (chumbacasino.com, globalpoker.com, luckylandcasino.com) presses its LOG IN link; on LuckyLand's "Login with Email / Google" page it picks the saved way. The first login page per site asks **Google** (the Google email, to pick the account) or **Email** (email + password); it is kept in the Userscripts app on that phone only, and the 🔑 button changes or forgets it. On Chumba and LuckyLand, Google's button only opens on a real tap, so the script outlines it and picks the account after you tap. A login that comes back to the login page is not retried for 2 minutes. After any login the lobby opens the Entry Request form and the name is typed; signing and the swipe stay yours (the signature box only accepts real touches).
  On a phone (only - on a PC the SC Collector extension does this), the lobbies of Chumba, LuckyLand and Global Poker get a
  **📝 Entry Request** button (bottom left) that taps through the site's menus to the Entry Request form. On the form, the
  name box is filled with your full name: asked the first time, saved on that phone only (never in the script), changed
  with **⚙ -> ✍️ Change my name**. Then the signature box opens by itself (outlined instead if it didn't). You still sign
  and swipe yourself.
  **⚙ (print server address):** Print card goes to Scott's composer unless a phone sets its own home's Card Print
  server here (the `card-print-kit` installer in the SC Collector repo prints the address to enter). On a PC (Tampermonkey) it goes to `localhost:4173`, the Card Print server on that PC itself (`cardprint.ps1 install -RemoteDesktop` prints on a printer forwarded over Remote Desktop); enter `192.168.0.17` in the gear to use Scott's instead. In Settings -> Apps -> Safari -> Extensions -> Userscripts,
  allow it on those casino sites too.
