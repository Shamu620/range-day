# Range Day: Aim Trainer

An aim trainer with Take-Out, Agility and Endless modes, three difficulty levels, light and dark themes, a shared online leaderboard, and game state that survives a page refresh.

**▶ Play it live: [shamu620.github.io/range-day](https://shamu620.github.io/range-day/)**

## Screenshots

### 1. Guide: how to play
![Guide page showing game modes, scoring rings and the difficulty table](images/screenshots/01-guide.png)

The **Guide** page explains everything a new player needs before shooting:
- **Game modes**: what each of Take-Out, Agility and Endless asks of you.
- **Scoring**: the paper target's rings score 10 at the centre down to 6 at the edge. Points are the ring value × the difficulty multiplier, plus a streak bonus. It also explains the three measures used throughout the game: **accuracy** (hits ÷ shots), **precision** (how close hits land to the centre) and **reaction** (time from a target appearing to hitting it).
- **Difficulty**: a side-by-side table of what changes between Easy, Normal and Hard: target size, number of targets, time limit, miss penalty, how long a target stays, movement and points multiplier.
- **Controls and saving**: keyboard shortcuts, automatic pausing, and how results are saved and shared.

### 2. History: live feed and your sessions
![History page with the live feed from all players and the player's own sessions](images/screenshots/02-history.png)

The **History** page has two tables:
- **Live feed**: the 30 latest sessions from *every* player, loaded from the Supabase database and refreshed every 20 seconds. Your own rows are highlighted in gold. The green **Live** badge shows the connection is working and when it last updated.
- **Your sessions**: your 30 most recent games on this device, with date, mode, difficulty, result, hits, misses, accuracy, precision, average time per target and score. **Clear my history** removes them from this device only; results already posted online stay.

### 3. Stats: leaderboard, top shooters and personal bests
![Stats page with the leaderboard, top shooters, personal bests and career totals](images/screenshots/03-stats.png)

The **Stats** page brings the competition together:
- **Leaderboard**: the top 10 runs from all players for any mode and difficulty you pick from the two menus. Take-Out is ranked by fastest time; Agility and Endless by most targets hit. A small **you** tag marks your own entries.
- **Top shooters**: every player ranked by total targets hit, with their overall accuracy and number of sessions.
- **Personal bests**: your best result for each of the 9 mode and difficulty combinations.
- **Your career**: lifetime totals on this device: sessions, targets hit, accuracy, bullseyes, shots fired and time spent on the range.

### 4. Setup: choose how you want to play
![Setup page with name, game mode, difficulty, crosshair options and a live preview](images/screenshots/04-setup.png)

On the **Setup** page you:
- enter your **shooter name**, which appears on the leaderboards;
- pick a **game mode** and a **difficulty**;
- choose a **crosshair style** (Cross, Dot or Ring) and **colour**, and set the **sound volume** with a **Test sound** button.

On the right, a **preview** shows the target at its true size with your crosshair on it, and a summary card lists the exact rules for your choice (targets, miss penalty, target size, movement, points) and your best score for that setup. **Start session** takes you straight to the firing lane. Your choices are remembered for next time.

### 5. Play: the results screen
![Results screen after a Take-Out session with time, personal best badge and detailed stats](images/screenshots/05-results.png)

When a session ends, the **Play** page shows the results:
- the **headline result** in large gold figures: the total time for Take-Out, or targets hit for Agility and Endless, with the average time per target underneath;
- a **New personal best** badge when you beat your previous best for that setup;
- a full breakdown: hits, misses, accuracy, precision, average reaction, fastest hit, bullseyes, best streak and score;
- buttons to **Play again**, **Change setup** or **See stats**.

The bar underneath always shows the current shooter, mode, difficulty and your best for that setup. The result is uploaded to the shared leaderboard automatically, and the results screen stays put even if you refresh the page.

## Files
```
range-day/
├── index.html                  pages: Play, Setup, Stats, History, Guide
├── css/style.css               all styles, light and dark themes
├── js/config.js                the Supabase URL and key (online scores)
├── js/game.js                  game logic, sound, saving, online sync
├── supabase/schema.sql         run once in Supabase to create the database
└── images/screenshots/           the images used in this README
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

## How online scores work
- **The database.** Supabase gives you a hosted PostgreSQL database with a ready-made REST API. The game talks to it with plain `fetch()` calls, so no extra library is needed. Each finished session is one row in the `sessions` table. The `players` view adds up each player's totals for the "Top shooters" table.
- **Security.** The anon key is meant to be public, because it ships inside the web page. What protects the data is Row Level Security (set up in `schema.sql`): visitors can only **read** results and **add** new ones. They cannot edit or delete anyone's results. Check constraints also reject impossible values, for example a Take-Out averaging under 0.08 s per target, or more bullseyes than hits.
- **Uploading.** When a session ends, the result is first saved in the browser's localStorage in an "outbox", then sent to Supabase. If the player is offline or the server can't be reached, it stays in the outbox. It is retried when the page loads, when the connection comes back, and every 20 seconds. Each result carries a unique id made in the browser, so a retry can never count the same game twice.
- **Reading.** The Stats and History pages download the top 10 for the chosen mode and difficulty, the top players, and the 30 latest sessions from everyone. They refresh every 20 seconds while open. The last download is cached, so the pages still show something when offline.
- **Who is "you".** Each browser gets a random player id the first time it runs. Your own rows are highlighted using that id, so two players who choose the same name are still told apart.

## How the refresh-proof state works
The whole game session (phase, timers, remaining time, lives, score, streak, the target's position, movement and lifetime, and the results screen) is one JavaScript object. It is saved to localStorage on every shot, on every phase change, every 250 ms while playing, and again as the page unloads. On load it is put back exactly as it was:
- **Playing:** it carries on at once, with the same target in the same place and the same time on the clock.
- **Countdown:** the countdown continues from where it was.
- **Paused (by you):** it stays paused.
- **Results screen:** the results stay on screen.

Switching tabs still pauses the game, but a refresh does not leave it paused. The few hundred milliseconds the browser spends reloading are not counted against you. Your settings, theme, chosen page, leaderboard filters, history and any results waiting to upload also survive a refresh.

## Limits to know
- A determined player could send a fake score straight to the API using the public key. The database checks stop impossible values but cannot prove that a game was really played. A competition with prizes would need sign-in and server-side checks.
- Usernames are not reserved, so anyone can type any name.
