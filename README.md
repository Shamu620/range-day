# Range Day: Aim Trainer

An aim trainer with Take-Out, Agility and Endless modes, three difficulty levels, light and dark themes, a shared online leaderboard, and game state that survives a page refresh.

**▶ Play it live: [shamu620.github.io/range-day](https://shamu620.github.io/range-day/)**

## Screenshots

### 1. Guide: how to play
![Guide page showing game modes, scoring rings and the difficulty table](docs/screenshots/01-guide.png)

The **Guide** page explains everything a new player needs before shooting:
- **Game modes**: what each of Take-Out, Agility and Endless asks of you.
- **Scoring**: the paper target's rings score 10 at the centre down to 6 at the edge. Points are the ring value × the difficulty multiplier, plus a streak bonus. It also explains the three measures used throughout the game: **accuracy** (hits ÷ shots), **precision** (how close hits land to the centre) and **reaction** (time from a target appearing to hitting it).
- **Difficulty**: a side-by-side table of what changes between Easy, Normal and Hard: target size, number of targets, time limit, miss penalty, how long a target stays, movement and points multiplier.
- **Controls and saving**: keyboard shortcuts, automatic pausing, and how results are saved and shared.

### 2. History: live feed and your sessions
![History page with the live feed from all players and the player's own sessions](docs/screenshots/02-history.png)

The **History** page has two tables:
- **Live feed**: the 30 latest sessions from *every* player, loaded from the Supabase database and refreshed every 20 seconds. Your own rows are highlighted in gold. The green **Live** badge shows the connection is working and when it last updated.
- **Your sessions**: your 30 most recent games on this device, with date, mode, difficulty, result, hits, misses, accuracy, precision, average time per target and score. **Clear my history** removes them from this device only; results already posted online stay.

### 3. Stats: leaderboard, top shooters and personal bests
![Stats page with the leaderboard, top shooters, personal bests and career totals](docs/screenshots/03-stats.png)

The **Stats** page brings the competition together:
- **Leaderboard**: the top 10 runs from all players for any mode and difficulty you pick from the two menus. Take-Out is ranked by fastest time; Agility and Endless by most targets hit. A small **you** tag marks your own entries.
- **Top shooters**: every player ranked by total targets hit, with their overall accuracy and number of sessions.
- **Personal bests**: your best result for each of the 9 mode and difficulty combinations.
- **Your career**: lifetime totals on this device: sessions, targets hit, accuracy, bullseyes, shots fired and time spent on the range.

### 4. Setup: choose how you want to play
![Setup page with name, game mode, difficulty, crosshair options and a live preview](docs/screenshots/04-setup.png)

On the **Setup** page you:
- enter your **shooter name**, which appears on the leaderboards;
- pick a **game mode** and a **difficulty**;
- choose a **crosshair style** (Cross, Dot or Ring) and **colour**, and set the **sound volume** with a **Test sound** button.

On the right, a **preview** shows the target at its true size with your crosshair on it, and a summary card lists the exact rules for your choice (targets, miss penalty, target size, movement, points) and your best score for that setup. **Start session** takes you straight to the firing lane. Your choices are remembered for next time.

### 5. Play: the results screen
![Results screen after a Take-Out session with time, personal best badge and detailed stats](docs/screenshots/05-results.png)

When a session ends, the **Play** page shows the results:
- the **headline result** in large gold figures: the total time for Take-Out, or targets hit for Agility and Endless, with the average time per target underneath;
- a **New personal best** badge when you beat your previous best for that setup;
- a full breakdown: hits, misses, accuracy, precision, average reaction, fastest hit, bullseyes, best streak and score;
- buttons to **Play again**, **Change setup** or **See stats**.

The bar underneath always shows the current shooter, mode, difficulty and your best for that setup. The result is uploaded to the shared leaderboard automatically, and the results screen stays put even if you refresh the page.

## Files
```
range-day/
├── index.html                  pages: Play, Setup, Stats, Awards, History, Guide
├── css/style.css               all styles, light and dark themes
├── js/config.js                your Supabase URL and key (online scores)
├── js/game.js                  game logic, sound, saving, online sync, names, badges, medals
├── supabase/schema.sql         run once in Supabase to create the database
└── docs/screenshots/           the images used in this README
```

## Run it locally (VS Code)
1. Open the `range-day` folder in VS Code.
2. Install the **Live Server** extension, right-click `index.html`, then **Open with Live Server**.

Without step 3 below, the game works fully but scores stay on each device.

## Turn on shared online scores (about 5 minutes, free)
1. Create a free account at https://supabase.com and click **New project**. Pick a name, a database password and the region closest to your players.
2. In the project, open **SQL Editor**, then **New query**. Paste in all of `supabase/schema.sql` and click **Run**.
3. Open **Project Settings → API** (or the **Connect** button). Copy the **Project URL** and the **anon public** key into `js/config.js`:
   ```js
   window.RANGE_CONFIG = {
     SUPABASE_URL: 'https://abcdefghijkl.supabase.co',
     SUPABASE_ANON_KEY: 'eyJhbGciOi...'
   };
   ```
4. Reload the game. The Stats page should show a green **Live** badge.

## Put it on the internet
The game is plain HTML, CSS and JavaScript with no build step, so any static host works:
- **GitHub Pages:** push the folder to a repository, then Settings → Pages → Deploy from branch → `main` / root.
- **Netlify or Vercel:** drag and drop the folder, or connect the repository.

## Shooter names
- **Letters only.** A name is 3 to 16 letters (A–Z, upper or lower case). Numbers, spaces and symbols are removed as you type, and the database checks the same rule with the pattern `^[A-Za-z]{3,16}$`.
- **Unique.** Names are compared without case, so `Shalom`, `shalom` and `SHALOM` count as one name. If a name is already taken, or was used by someone else before names could be claimed, the game says so and asks for another.
- **Locked.** Once claimed, the name field is replaced by a locked badge and can't be changed. The server also stamps each result with the owner's name, so changing it in the browser has no effect.
- **Recovery code.** Each player gets a private 32-character code, shown on the Setup page. Entering your name and code under "Already have a name on another device?" restores your name, and your history, badges and level download with it.

## Touch screens and no-shoot targets
With a mouse you have to move to each target; on a phone you simply tap where it is. To make touch play as demanding, sessions played on a touch screen use their own rules:

| | Easy | Normal | Hard |
|---|---|---|---|
| Movement, mouse | static | slow drift | fast drift |
| Movement, touch | slow, wanders | drifts, changes direction | fast, changes direction |
| Shrinks while waiting (touch) | no | to 70% in 1.6 s | to 55% in 1.6 s |
| No-shoot targets, mouse | none | none | 15% |
| No-shoot targets, touch | none | 20% | 30% |

A session switches to touch rules for good the moment the screen is touched, so you can't start with a mouse and finish by tapping. A small mouse or phone icon next to every result shows how it was played.

**No-shoot targets** are paper discs with a red prohibition sign that can appear next to the real target. Hitting one costs more than a miss: +2 targets in Take-Out, double the time penalty in Agility, or a life in Endless.

## Levels, badges and champion medals
- **XP and levels.** Every point you score is XP. Level *L* needs 250 × *L* × (*L* − 1) XP: 500 for level 2, 1,500 for level 3, 3,000 for level 4, and so on. Titles go Recruit → Cadet → Marksman → Sharpshooter → Expert → Elite → Legend.
- **23 badges** in bronze, silver and gold for milestones such as First Shot, Hot Streak, Flawless, Quick Draw, Speed Demon, Iron Will, Hardcore and Range Master. Each shows its progress until you earn it, and new ones appear on the results screen.
- **Hall of Champions.** The single best player in each mode and difficulty holds that spot's medal. The **Hard** medal is gold, with a laurel wreath, stars and a moving shine. **Normal** is silver with a ring of studs, and **Easy** is bronze. Each medal has its mode's symbol in the middle: a target for Take-Out, a stopwatch for Agility and an infinity sign for Endless. Champions also get a small medal next to their name on the leaderboard and in Top shooters.
- **One entry per player.** Leaderboards show each player once, with their best run (the `best_runs` view in the database). All other runs stay in History.

## How online scores work
- **The database.** Supabase gives you a hosted PostgreSQL database with a ready-made REST API, which the game uses with plain `fetch()` calls. `sessions` holds one row per finished session, and `usernames` holds the claimed names. The views `best_runs`, `champions` and `players` feed the leaderboard, the Hall of Champions and Top shooters.
- **Security.** The public key is meant to be public. Visitors can **read** results but cannot write to any table directly. Everything goes through three database functions:
  - `claim_username` checks the letters-only rule and that the name is free.
  - `submit_session` only accepts a result together with the player's secret, stamps the owner's locked name on it, rejects impossible values, and allows at most 12 results a minute per player.
  - `restore_player` returns a player's identity only for the right name and recovery code.

  The database stores only a SHA-256 hash of each secret. The `usernames` table can't be read with the public key at all.
- **Uploading.** A finished result is saved in the browser's localStorage in an "outbox" first, then sent to the database. If the connection fails, it waits and is retried on the next load, when the connection comes back, and every 20 seconds. Each result has a unique id, so a retry never counts twice.
- **Reading.** The Stats, Awards and History pages refresh every 20 seconds while open. The last download is cached, so they still show something offline.

### Upgrading the database from version 1
Run the new `supabase/schema.sql` once in the Supabase SQL Editor. It is safe to run on an existing project, and running it twice does no harm. It keeps every existing result, adds the `input` column, the `usernames` table, the three functions and the new views. It also removes the old rule that let visitors write results directly.

## How the refresh-proof state works
The whole game session (phase, timers, remaining time, lives, score, streak, the target's position, movement and lifetime, and the results screen) is one JavaScript object. It is saved to localStorage on every shot, on every phase change, every 250 ms while playing, and again as the page unloads. On load it is put back exactly as it was:
- **Playing:** it carries on at once, with the same target in the same place and the same time on the clock.
- **Countdown:** the countdown continues from where it was.
- **Paused (by you):** it stays paused.
- **Results screen:** the results stay on screen.

Switching tabs still pauses the game, but a refresh does not leave it paused. The few hundred milliseconds the browser spends reloading are not counted against you. Your settings, theme, chosen page, leaderboard filters, history and any results waiting to upload also survive a refresh.

## Limits to know
- Only a name's owner can post results under it, and impossible results are rejected. But a determined player with their own secret could still send a made-up result that looks possible. Proving a game was really played would need the game itself to run on a server.
- A player who loses both their browser data and their recovery code can't get their name back.
