# Ultimate Card Arena

Multiplayer character-stat card game for 2-4 friends. Two ways to run it from this one repo:

## A) Play in the browser on GitHub Pages (no server, no bot)

`docs/` is a static web game. Players connect to each other directly (WebRTC via PeerJS); the host's browser tab deals the cards and runs the rules, and each player is only sent their own top card.

1. Create a new GitHub repo (e.g. `card-arena`) and push this whole folder to the `main` branch:
   ```
   git init && git add . && git commit -m "Ultimate Card Arena"
   git branch -M main
   git remote add origin https://github.com/YOUR_USER/card-arena.git
   git push -u origin main
   ```
2. On GitHub: **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch -> Branch: `main`, folder `/docs` -> Save**.
3. After about a minute the game is live at `https://YOUR_USER.github.io/card-arena/`.
4. One person taps **Create room** and shares the code or invite link; friends open the link and tap **Join**.

Notes: the host must keep their tab open for the whole match (if the host leaves, the room closes). Joining needs the public PeerJS broker (free); on very strict networks/VPNs WebRTC can fail because there is no TURN relay.

## B) Telegram bot (needs a always-on Node process, see below)

### Run it (5 minutes)

1. Install Node.js 20.6 or newer (https://nodejs.org).
2. In Telegram open @BotFather, send `/newbot`, follow the prompts, copy the token.
3. In this folder:
   ```
   cp .env.example .env        # Windows: copy .env.example .env
   ```
   Open `.env` and paste your token after `BOT_TOKEN=`.
4. ```
   npm install
   npm test      # optional: engine + full-match tests
   npm start
   ```
5. Open your bot in Telegram, send `/start`, tap **Create room**, forward the invite link to friends.

Everyone must chat with the bot privately (that is how your top card stays hidden). Keep `npm start` running (a VPS, Railway, Render or Fly worker all work). Match state is saved to `data/state.json`, so a restart does not lose running games.

## How it plays
- Lobby: host picks the universe, others tap Ready, host taps Start.
- Each round the challenger gets 10 stat buttons for their top card; everyone else sees their own top card privately.
- Highest value wins every revealed card. Ties go to tie-breakers, pot is split if nobody can continue.
- Idle challenger: auto-plays best stat after 60s, then 5s while "away". `/status` brings you back.
- Commands: /create /join CODE /status /leave /rules

## Add a universe
Open `src/themes.js`, add one array of exactly 52 rows `['Name', strength, speed, endurance, durability, iq, battleIq, powers, combat, stamina, agility]` (0–100) and register it in `THEMES` with `build('id','Name','emoji',rows)`. Startup validates the count and uniqueness. Ratings are the equal-weight average of the 10 stats.

## Files
- `docs/` – browser version (index.html, style.css, js/engine.js, js/themes.js, js/app.js)
- `src/engine.js` – secure shuffle (Fisher–Yates + crypto), dealing, round and tie resolution
- `src/themes.js` – Naruto (52) and Original Fantasy (52) card data
- `src/bot.js` – Telegram flow (lobby, rounds, timers, persistence)
- `src/index.js` – entry point
- `test/` – engine and full simulated-match tests
