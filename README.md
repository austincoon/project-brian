# Brian's Aggravation

A small, dependency-free web version of the marble board game for two to four players, using five marbles per player.

Live site: <https://austincoon.github.io/project-brian/>

## Run locally

The app uses native JavaScript modules, so serve it over HTTP rather than opening `index.html` directly.

From this directory, run any of:

```powershell
node scripts/serve.mjs
```

```powershell
python -m http.server 8000
```

or, on Windows when `python` points somewhere else:

```powershell
py -m http.server 8000
```

Then open <http://localhost:8000>. The Node server needs nothing beyond the Node.js already used for the tests.

No npm install or build step is required.

Run the browser-free checks with:

```powershell
node --test
```

## Firebase setup

The online lobby needs a Firebase project. The project owner must complete these console steps:

1. Create a Firebase project on the Spark plan and register a web app.
2. In **Authentication → Sign-in method**, enable **Anonymous**.
3. Create a **Realtime Database** and choose locked mode.
4. The registered web-app configuration is stored in `src/firebase.js`.
5. Copy `database.rules.json` into the Realtime Database **Rules** tab and publish it. The rules deny all unauthenticated access and constrain authenticated room changes.
6. Under **Authentication → Settings → Authorized domains**, add `localhost` for development. After GitHub Pages is deployed, add its domain there too.

Anonymous authentication is stored in local browser data, so refreshes and normal browser restarts preserve a seat. Clearing site data creates a new anonymous identity.

To test multiple players on one computer, use different browsers or separate browser profiles. Windows in the same browser profile intentionally share one identity.

## Release C — board and motion

The default board uses a walnut surround, maple inlay and recessed holes. Match the Base and scoreboard symbols to follow players in any theme. Red uses a diamond, blue a circle, green a triangle and yellow a square. A dashed ring marks a movable marble, white corners mark the current selection, an open diamond marks a destination and a × marks a capture.

Quick Play and the operating system's reduced-motion setting both use still dice. In either mode, choose Replay in Game options to see the numbered paths and results for the last recorded moves. Choose Done to return to play. If the 3D renderer fails, rolls continue with static dice for that page session.

Run `node --test` for the dependency-free checks. With Node 24 and jsdom on NODE_PATH as described in the optional integration setup below, run `node scripts/check-motion.mjs` to exercise system reduced motion, static replay and a simulated WebGL failure offline.

## Release B — choosing a move

Select a marble to see its routes. Hover over a move or focus it with Tab to emphasize the route. A × marks a capture. Pick a destination with the pointer or use Enter or Space. If different dice reach the same space, choose the die to spend or cancel with Escape. The move list also lets you spend a specific die directly.

Each option previews the remaining die and legal follow-up, a blocked die, a bonus roll, the next player or a win. Numbers prefixed with # identify playable marbles. These previews do not update the game or its save.

On small screens use the full-size move buttons when targets are close together. Open **Game options** for replay, save and menu controls. **Recent activity** lists previous actions.

## Release A — online recovery and Gambit rules

- Use **Resume online game** on the same browser profile to reopen the last active room. Its code or original invitation also works. A returning player keeps their name and seat. Local saves are independent. Clearing browser identity data can prevent recovery.
- While reconnecting, turn controls pause until a fresh room snapshot arrives. The host runs NPC turns, so keep the host in the game. A disconnected player keeps their turn. There is no automatic reassignment or skip.
- The presence indicator reports a disconnect for previously connected players. Older clients and players who have not yet connected may appear unconfirmed. Each tab registers separately.
- A marble must wait for a new roll to leave the Gambit. A doubles bonus qualifies.

### Rollout

Publish the updated `database.rules.json` in Firebase Realtime Database before deploying the site. The new `presence` branch is separate from room data. Without the rules, other players' connection indicators are unavailable. Refresh open game tabs together to avoid mixing old and new move rules.

### Optional integration check

Run `node --test` for the dependency-free suite. For the separate multiplayer check, start an isolated Firebase Realtime Database emulator on 127.0.0.1 port 9185. The check writes the rules and test rooms to its `demo-brian` namespace. From the repository root in PowerShell with Node 24, run

```powershell
$testDir = Join-Path $env:TEMP 'brian-a-test'
npm.cmd install --prefix $testDir --ignore-scripts firebase@12.17.1 eventsource@4 jsdom@26
$env:NODE_PATH = Join-Path $testDir 'node_modules'
node scripts/check-recovery.mjs
```

This uses a simulated host DOM and two additional Firebase identities. It exercises room creation, presence, rejection of nonmembers, seat recovery, a host reconnect during a bot turn and end-game cleanup. Anonymous login is mocked. No production credentials are needed.

## Current milestone

Milestones 9 through 11 synchronize the complete game through Firebase transactions, secure active room writes, restore games after refresh, and let the host restart a finished game. Local pass-and-play remains available from the home screen.

See [RULES.md](./RULES.md) for the frozen game rules.

## September 2026 experience update

- A warmer default table, responsive board, readable player cards, and a prominent local-play option. All five skins remain available.
- Visible turn instructions, numbered marbles, and large move buttons showing the exact die to spend. Board selection remains available.
- Local games save after each action; **Resume game** restores the current turn, including an unused die, after refresh or returning to the menu. One local save is kept per browser. Starting another local game asks before replacing it; ending a game clears it.
- **How to play** and **Settings** are available during play. **Quick play** skips 3D dice and move animations; device reduced-motion preferences apply to marble and decorative animation. Computer players wait between actions while either dialog is open.
- Press **R** to roll and **Esc** to clear a selection. Marbles and move choices also work with Tab and Enter/Space.
- Recent activity, saved names, explicit connection status, and a retry button for failed online sign-in.
- Dice values use unbiased Web Crypto sampling. The existing physics renderer animates those results; a static dice display keeps the game playable without WebGL.

There is still no build step or new dependency. `polish.css` contains the layout improvements and default-skin refinements; `styles.css` retains the original skins. Core movement rules remain unchanged; host turn skipping has been removed. Its legacy data field remains only for compatibility with existing online rooms and database rules.

Validation: `node --test` covers the existing rules, physical dice replay, themes, database boundaries, and saved-game validation. Browser checks cover local setup, computer turns, both die actions, refresh/resume, keyboard movement and rolling, in-game help/settings, all five skins, and phone/desktop layouts. Multi-browser online play still needs a live multiplayer check; no database rules or Firebase configuration were changed.

## October 2026 gameplay update

- **Smarter computer players.** NPCs now look ahead across both dice and weigh progress, captures, Home, the Gambit, and the risk of being captured. **Settings → NPC skill** offers Easy (close to the old random play), Normal (default), and Hard. In simulation, Hard wins about 89% of two-player games against the old random bot. Online, the host's setting drives the room's NPCs.
- **Fresh dice every roll.** Each roll is a new physical throw, rotated so the face the game rolled lands on top, instead of replaying one of 36 canned animations. Throws settle faster (about 1.8 s), one WebGL renderer is reused for the whole session, and a roll finishes instantly if the tab is hidden so games never stall in the background.
- **Clearer moves.** Every destination carries a badge in the mover's colour with the die it spends, hovering one previews its path, and marbles that would be captured are marked. In the default skin, destinations are rings in the mover's colour instead of gold dots that looked like yellow marbles. Marbles waiting in Base share a single **Base** choice, the only movable marble is selected automatically, and <kbd>1</kbd>–<kbd>5</kbd> pick marbles. Capture moves name the player being sent back.
- **Bigger board.** Each scoreboard row now shows that player's latest dice, replacing the separate dice cards, so the board fills the available height (521 px at 1366×657 and 891 px at 1920×1080). On tablets and phones the dice tray slides over the board while rolling, so the board and Roll button fit on one screen. Fixed: at about 760–830 px wide the turn header was hidden behind the controls and the Roll button floated over the page.
- **Better endings.** The winning move plays on the board before the results appear, **Play again** starts a rematch with the same players, and won games are no longer offered under **Resume game**.
- **Sound effects** for dice, moves, captures, Home, your turn, and wins, synthesized in the browser with no audio files. Turn them off in Settings.
- **Dark mode.** Settings now lists a **Dark** skin: the default layout on a dark table, remembered per browser like the other skins.
- **Richer skins.** `skins.css` adds a finishing pass on top of the original skins. **Medieval** has parchment and oak textures, Cinzel and IM Fell English lettering, illuminated capitals, a gilt-framed board, and a wine-leather dice tray. **Gothic** has carved-stone panels, a marble board in an iron frame, a crimson velvet tray, and a candle flicker on the active player (off with reduced motion). Every skin now styles the top bar. The 3D dice tray takes its felt, rail, and die colours from the skin through `--dice-*` properties: Pixel renders it at low resolution for a sprite look, and switching skins repaints dice already on the table.
- **Faster pacing.** Computer turns wait less between actions, and moves animate a little quicker.
- **NPC naming.** Computer players are called NPCs everywhere: the setup checkbox, Settings, and default names such as "NPC 1". Names that already say NPC skip the extra NPC tag.

Every module previously imported its neighbours with a different `?v=` string, so browsers downloaded and ran `board.js` three times and `game.js` twice. Internal imports now have no query strings; the import map in `index.html` gives every module one shared version. **When releasing, bump every `v=` value in `index.html` together.**

Validation: `node --test` adds checks that every throw lands on the rolled dice and that computer players capture, head Home, release marbles, weigh danger, and always pick legal moves at every skill. Browser checks covered resume, Base release, Gambit entry, NPC captures, the winning-move flow, rematches, scripted full games, and layouts at 375×812, 768×1024, 1024×768, 1366×657, 1440×900, and 1920×1080. Online play was not tested live; no database rules, Firebase configuration, or saved-game shapes changed.
