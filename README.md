<div align="center">

# 🎯 Range Day

**A browser aim trainer set on an indoor shooting range: fast, precise, competitive.**

Paper bullseyes turn to face you. Shoot them quickly and as close to the centre as you can, then see where you rank against every other player.

[![Play live](https://img.shields.io/badge/play-live-e0571f?style=for-the-badge)](https://shamu620.github.io/range-day/)
![HTML](https://img.shields.io/badge/HTML5-2e2520?style=for-the-badge&logo=html5)
![CSS](https://img.shields.io/badge/CSS3-2e2520?style=for-the-badge&logo=css3)
![JavaScript](https://img.shields.io/badge/JavaScript-2e2520?style=for-the-badge&logo=javascript)
![Supabase](https://img.shields.io/badge/Supabase-2e2520?style=for-the-badge&logo=supabase)

**[▶ Play it at shamu620.github.io/range-day](https://shamu620.github.io/range-day/)**

![The Range Day firing lane, ready to start a session](images/06-play.png)

</div>

---

## Contents
- [Features](#features)
- [A tour of the game](#a-tour-of-the-game)
- [How to play](#how-to-play)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Run it locally](#run-it-locally)
- [Set up online scores](#set-up-online-scores)
- [Deploy](#deploy)
- [How it works](#how-it-works)
- [Known limits](#known-limits)
- [Author](#author)

---

## Features

- **Three game modes.** Take-Out (clear a set number of targets fast), Agility (beat the clock) and Endless (survive as targets speed up).
- **Three difficulty levels** that really change the game: target size, number of targets, time limit, miss penalties, movement, and how long a target waits for you.
- **Precision scoring.** Every hit is measured by its distance from the bullseye: rings score 10 at the centre down to 6 at the edge.
- **Fair on any device.** Touch screens get faster, direction-changing, shrinking targets, because tapping skips the cursor travel a mouse needs.
- **No-shoot targets.** On harder settings, a paper disc with a red prohibition sign can appear next to the real target. Hitting it costs more than a miss.
- **Shared online leaderboard.** Every player's results, one entry per player (their best run), stored in Supabase.
- **Locked, unique shooter names.** Letters only. Once claimed, a name is yours, with a private recovery code to use it on other devices.
- **Levels, 23 badges and a Hall of Champions** with bronze, silver and gold medals for the best player in every mode and difficulty.
- **Refresh-proof.** A refresh never changes your game: a session in progress carries on exactly where it was.
- **Light and dark themes**, synthesised sound effects with a volume control, and a choice of crosshair style and colour.

---

## A tour of the game

### Play: the firing lane
![Play page in light mode: the firing lane with the "Step up to the line" card](images/06-play.png)

The **Play** page is the range itself: a lit baffle wall, a floor with lane markings, and a brown fade towards the edges. A card invites you to **Start session** (or press <kbd>Enter</kbd>), showing the mode and difficulty you chose. The bar underneath shows the shooter (**Shalom**, with a level **4** chip), the current setup and your best score for it.

During a session, targets flip into view at random spots, and hits leave bullet holes and paper chips. A bar across the top shows the timer, targets left, accuracy and score, with Pause, Restart and Forfeit buttons.

### Setup: your name, mode and difficulty
![Setup page with the locked name Shalom, recovery code, mode, difficulty and crosshair options](images/05-setup.png)

On **Setup** you choose how you want to play:
- **Shooter name**: claimed once and then **Locked**. Your private **recovery code** sits underneath, hidden until you press **Show**, with a **Copy** button.
- **Game mode** and **Difficulty** (Take-Out · Hard is selected here).
- **Crosshair style and colour**, plus **sound volume** with a **Test sound** button.

On the right, the target is drawn **at true size** with your crosshair beside it. The rules card lists exactly what your choice means: 40 targets, +1 target per miss, a 42 px target, fast drift, 15% no-shoot targets and the points multiplier. It also shows which rules apply to your device ("Rules for mouse and trackpad").

### Stats: leaderboard, top shooters and personal bests
![Stats page with the Take-Out Hard leaderboard, top shooters with levels and medals, personal bests and career totals](images/04-stats.png)

**Stats** brings the competition together:
- **Leaderboard**: the top 10 players for any mode and difficulty, **each shown once with their best run**. The champion carries a gold medal, and a small icon shows whether each run was played with a mouse or on a touch screen.
- **Top shooters**: every player ranked by total targets hit, with their **level** and a mini medal for each championship they hold.
- **Personal bests**: your best result for all 9 mode and difficulty combinations.
- **Your career**: sessions, targets hit, accuracy, bullseyes, shots fired and time on the range.

The green **Live** badge shows the connection to the database is working and when it last updated.

### Awards: level, Hall of Champions and badges
![Awards page with Shalom at level 4 Cadet, the Hall of Champions and the badge collection](images/03-awards.png)

**Awards** is where effort is recognised:
- **Your level**: every point you score is XP. Here Shalom is **level 4 · Cadet** with 3,718 XP, and the bar shows the way to level 5 and the next title, *Marksman*.
- **Hall of Champions**: one column per mode and one medal per difficulty. **Bronze** for Easy, **silver** for Normal, and a laurelled **gold** with a moving shine for Hard. Each medal is struck with its mode's symbol: a target, a stopwatch or an infinity sign. Your own title is outlined (Shalom holds the **silver Endless** medal here).
- **Your badges**: 23 bronze, silver and gold badges. Earned ones show the date; locked ones show a progress bar, such as *Agile 24 / 30* or *Survivor 19 / 25*.

### History: the live feed
![History page showing the live feed of the 30 latest sessions from all players](images/02-history.png)

**History** shows the **live feed**: the 30 latest sessions from every player, with mode, difficulty, result, hits, misses, accuracy, precision, average time per target and score. Your own rows are highlighted in gold. Below it, **Your sessions** lists your own recent games. These follow your name to any device where you restore it.

### Guide: how to play
<img src="images/01-guide.png" alt="Guide page with game modes, scoring, difficulty table and no-shoot targets" width="620">

The **Guide** explains the game in one page:
- **Game modes** and **Scoring**, with an annotated target and definitions of accuracy, precision and reaction.
- The full **Difficulty** table, including how movement, shrinking and no-shoot targets differ between mouse and touch.
- **No-shoot targets** and their penalties.
- **Levels, badges and medals**, and **controls and saving**.

---

## How to play

| Mode | Goal | You win by | A miss costs |
|---|---|---|---|
| **Take-Out** | Clear a fixed number of targets | Fastest total time | +1 target to clear |
| **Agility** | Hit as many as you can before time runs out | Most targets hit | Time off the clock |
| **Endless** | Survive as targets vanish faster and faster | Most targets hit | 1 of your 3 lives |

| | Easy | Normal | Hard |
|---|---|---|---|
| Target diameter | 92 px | 64 px | 42 px |
| Take-Out targets | 20 | 30 | 40 |
| Agility time / miss penalty | 40 s / −0.5 s | 30 s / −1 s | 20 s / −1.5 s |
| Target lifetime (Agility) | none | 2.2 s | 1.4 s |
| Movement, mouse | static | slow drift | fast drift |
| Movement, touch | slow, wanders | drifts, changes direction | fast, changes direction |
| Shrinks while waiting (touch) | no | to 70% | to 55% |
| No-shoot targets (mouse / touch) | none / none | none / 20% | 15% / 30% |
| Points multiplier | ×1 | ×1.5 | ×2 |
| Champion medal | Bronze | Silver | Gold |

**Scoring.** Points = ring (6–10) × the difficulty multiplier, plus 5% for each hit in your current streak, up to +100%.
- **Accuracy** = hits ÷ shots fired.
- **Precision** = how close your hits land to the centre (100% is dead centre).
- **Reaction** = time from a target appearing to you hitting it.

**No-shoot targets.** Leave them alone. Hitting one costs **+2 targets** in Take-Out, **double the time penalty** in Agility, or **a life** in Endless.

**Controls.** <kbd>Enter</kbd> or <kbd>Space</kbd> starts a session, <kbd>Esc</kbd> or <kbd>P</kbd> pauses and resumes, and <kbd>R</kbd> restarts. Leaving the Play page or switching tabs pauses the game.

---

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Front end | Plain **HTML, CSS and JavaScript** | No build step or framework: open `index.html` and it runs |
| Graphics | Inline **SVG** and CSS | Targets, medals, badges and the range are all drawn in code, so there are no image files to load |
| Sound | **Web Audio API** | Shots, hits and fanfares are synthesised on the fly, so there are no audio files either |
| Saving | **localStorage** | Settings, history and the session in progress survive a refresh |
| Online data | **Supabase** (PostgreSQL + REST API) | Free, hosted, and callable from a static site with `fetch()` |
| Hosting | **GitHub Pages** | Free static hosting straight from the repository |

---

## Project structure

```
range-day/
├── index.html          # the six pages: Play, Setup, Stats, Awards, History, Guide
├── css/
│   └── style.css       # all styling, including the light and dark themes
├── js/
│   ├── config.js       # Supabase project URL and publishable key
│   └── game.js         # game loop, scoring, sound, saving, online sync, names, badges, medals
├── supabase/
│   └── schema.sql      # database tables, security rules, functions and views (run once)
├── images/             # screenshots used in this README
└── README.md
```

---

## Run it locally

1. Clone the repository and open the folder in **VS Code**:
   ```bash
   git clone https://github.com/Shamu620/range-day.git
   cd range-day
   ```
2. Install the **Live Server** extension, right-click `index.html`, then **Open with Live Server**.

Without a Supabase project, the game still works fully, with scores kept on each device. A browser treats `localhost` and the live site as separate places, so a name claimed on one has to be restored with its recovery code on the other.

---

## Set up online scores

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query**, paste in all of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. The script is safe to run again, and it upgrades an older version of the database without losing any results.
3. Open **Connect** (or **Project Settings → API Keys**) and copy the **Project URL** and the **publishable** key (`sb_publishable_…`) or the legacy **anon** key (`eyJ…`) into `js/config.js`:
   ```js
   window.RANGE_CONFIG = {
     SUPABASE_URL: 'https://your-project-id.supabase.co',
     SUPABASE_ANON_KEY: 'sb_publishable_...'
   };
   ```
   > ⚠️ Never put the **secret** / **service_role** key in this file. It skips every security rule.
4. Reload the game. The Stats page shows a green **Live** badge once it's connected.

### Starting a new season (full reset)
1. **Optional backup:** in the SQL Editor run `select * from public.sessions;` and click **Export → CSV**.
2. **Wipe the database** in the SQL Editor:
   ```sql
   truncate table public.sessions, public.usernames;
   ```
3. **Raise `SEASON`** in `js/config.js` (for example from `1` to `2`), then commit and push.

When a player next opens the game, their browser sees the new season and clears its saved copy: their claimed name, history, badges and level. They then claim a name again. Settings such as theme, sound and crosshair are kept.

---

## Deploy

The site is static, so any static host works. On **GitHub Pages**: open **Settings → Pages**, choose **Deploy from a branch → `main` / (root)** and click **Save**. It goes live at `https://<username>.github.io/range-day/` within a minute or two.

---

## How it works

**Shooter names.** A name is 3 to 16 letters, checked as you type and again in the database (`^[A-Za-z]{3,16}$`). Names are unique regardless of capitals, so *Shalom* and *shalom* count as one. Names used before claiming existed stay with their original players. Once claimed, a name is locked.

**Identity and security.** Each browser gets a random player id and a private 128-bit secret, shown to the player as their recovery code. The public key can **read** results but cannot write to any table directly. Everything goes through three database functions:
- `claim_username`: checks the name rule and that the name is free.
- `submit_session`: only accepts a result together with the owner's secret, stamps the owner's locked name on it, rejects impossible values (such as averaging under 0.08 s per target, or more bullseyes than hits), and allows at most 12 results a minute per player.
- `restore_player`: returns a player's identity only for the right name and recovery code.

The database stores only a SHA-256 hash of each secret, and the table of names can't be read with the public key.

**Leaderboards and champions.** The `best_runs` view keeps each player's single best run per mode and difficulty, so nobody can flood the board. `champions` picks the top run in each of the 9 categories, and `players` adds up totals and XP for Top shooters.

**Reliable uploads.** A finished result goes into an *outbox* in localStorage first, then uploads. If the connection fails, it is retried on the next load, when the connection returns, and every 20 seconds. Each result has a unique id, so a retry never counts twice.

**Refresh-proof sessions.** The whole session (timers, target and no-shoot positions, lives, score, streak and the results screen) is saved on every shot, every 250 ms and as the page unloads. On reload it is put back exactly as it was: a game in progress carries on, a countdown continues, and the results stay on screen. Switching tabs pauses the game, but a refresh never leaves it paused.

**Touch detection.** A session switches to touch rules for good the moment the screen is touched, so you can't start with a mouse and finish by tapping.

---

## Known limits

- Only a name's owner can post results under it, and impossible results are rejected. But someone could still send a made-up result that looks possible. Proving a game was really played would need the game itself to run on a server.
- A player who loses both their browser data and their recovery code can't get their name back.

---

## Author

**Shalom Mumo**: Computer Science student at the University of Nairobi.
GitHub: [@Shamu620](https://github.com/Shamu620)

Feedback and ideas are welcome: open an issue on this repository.