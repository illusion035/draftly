# Draftly

**English** | [Български](README.bg.md)

A League of Legends companion for Windows. It follows the client from queue to post-game: picks and bans, runes and builds, a live view of the match, and a review that shows what to fix. The interface is in English and Bulgarian.

## 💙 100% free, no ads

**No ads, no paid version, no tracking, and no extra junk loading your PC while you play. Made for people who love the game.**

![Champion select in Draftly](docs/screenshots/draft-en.webp)

# 🕵️ Smurf detector

**Is the enemy mid really Gold? Draftly checks everyone in your match and tells you who looks like a smurf.**

<img src="docs/screenshots/smurf-en.webp" alt="Smurf detector showing 95% for an enemy Zed, with the reasons" width="760">

- **A percentage for every player** on both teams, live during the match and again in the review after it.
- **The reasons, not just a number:** account level, wins and KDA over the last 20 games, how many of those games they crushed, and a rank that is too high for a new account.
- **How to beat them:** when an enemy is likely a smurf, you get a short tip for your role.
- **Fewer false alarms:** a good player on an old account scores much lower, and you also see what speaks against it.

It is an estimate, not proof, so it never shows more than 99%. Players who hide their name can't be checked.

# ⭐ Like Draftly? Leave a star!

**If you enjoy the app and want me to keep making updates, star this repository.**

## Download

Get **Draftly-Setup** from the [latest release](https://github.com/illusion035/draftly/releases/latest) and run it. It needs 64-bit Windows and no administrator rights.

The installer is not code-signed, so Windows SmartScreen may show a warning the first time. Choose "More info", then "Run anyway".

Start the League client and open Draftly. It connects on its own; there is no account or password to enter.

The app opens in Bulgarian. Switch to English in Settings (bottom left).

## What it does

- **Play:** start a queue, accept the match automatically (off until you turn it on), and see your goal for the next game.
- **Champion select:** picks against your lane opponent, bans for the champion you play, and lock-in from the app. It can set runes, summoner spells and item sets for the matchup.
- **In game:** live score, rank and season win rate of the players, an approximate chance to win, and a plan for the lane.
- **Climb:** LP history, a forecast for the next division, win rates, and a death map with the mistakes you repeat more often than your opponents.
- **Matches:** who won each lane, MVP and SVP, team comparison, gold over time, and where you died.
- **Champions and players:** any matchup with counters and runes; profiles and match history of other players.

| | |
|---|---|
| ![Play screen](docs/screenshots/home-en.webp) | ![Live match](docs/screenshots/live-en.webp) |
| ![Death map](docs/screenshots/deaths-en.webp) | ![LP and win rate](docs/screenshots/climb-en.webp) |
| ![Match review](docs/screenshots/match-en.webp) | ![Teams with MVP and SVP](docs/screenshots/teams-en.webp) |

Player names in the screenshots are made up.

## Data and privacy

Draftly reads the local API of the League client, Riot's Live Client Data API while a match runs, Data Dragon for names and images, and OP.GG for matchup statistics. It does not read or change the game's memory or files.

Match history, notes and settings stay on your computer in `%APPDATA%/Draftly`. When you open another player's profile, or a match is running, their Riot ID and region are sent to OP.GG to get their season win rate.

Win chances, forecasts and the smurf score are estimates.

## Build from source

You need Node.js and npm.

```
npm install
npm run dev
npm test
npm run installer
```

Notes on the code are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (in Bulgarian).

## Legal

Draftly isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
