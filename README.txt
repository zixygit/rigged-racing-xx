TIDE RUSH — ISLAND KART
========================

Active web racing game built with React 18, Three.js, and Vite (source in ./src/, static assets in ./public/).

NOTE: Legacy/prototype folders (TideRush/, TideRush.zip, godot/, tools/) are NOT the active web release target.

SETUP & COMMANDS
----------------
From the project root:
  npm install       Install dependencies
  npm run dev       Start local dev server (default http://127.0.0.1:5173/)
  npm test          Run Vitest unit & deterministic simulation test suite
  npm run build     Build production bundle into ./dist/
  npm run preview   Preview the production build locally

PowerShell note: If npm.ps1 is blocked by execution policy, use npm.cmd (e.g. npm.cmd run build, npm.cmd test).

CONTROLS (DEFAULT — ALL REMAPPABLE IN SETTINGS > CONTROLS)
----------------------------------------------------------
Keyboard:
  Accelerate:       W / Up Arrow
  Brake / Reverse:  S / Down Arrow
  Steer Left/Right: A / D or Left / Right Arrow
  Drift:            Shift / X
  Use Item:         Space
  Reset Car:        R
  Pause / Resume:   Escape (reserved, not bindable)

Gamepad:
  Steer:            Left Stick
  Accelerate:       RT / A
  Brake / Reverse:  LT / B
  Drift:            LB / RB
  Use Item:         X
  Reset Car:        Y
  Pause / Resume:   Menu / Start button (reserved)

Touch (on-screen):
  GAS, BRAKE, Left/Right Arrows, DRIFT, ITEM, RESET (optional toggle in Settings > Controls).

FEATURES & MODES
----------------
- Standard Race (1, 3, or 5 laps; 5 AI difficulty tiers: Rookie, Pro, Expert, Legend, Extreme).
- Time Trial with a translucent personal-best ghost (30 Hz sim-time interpolation, zero AI/items).
- Daily Challenge seeded deterministically from the current UTC date (local only — no online leaderboard).
- Cup Championships (4 cups x 3 rounds) with stable seeded AI rosters, points (10/7/5/3/2/1), tie-breaks, medals, and cosmetic paint unlocks.
- 6 original fictional vehicle classes (S/A/B/C tiers) and 10 selectable drivers with modest, symmetric perks.
- 7 tracks with data-driven gameplay identities (tide-wash strips, leaf litter, sand pockets, black ice, telegraphed ash vents, rolling logs, boost lines, braking boards).
- Weather & surface handling conditions (Clear, Rain, Storm) affecting player & AI equally. Time of day and wind are visual-only.
- Onboarding Rookie Run tutorial (skippable, replayable) and optional driving assists (Steering, Brake, Auto-Throttle, visual-only Racing Line). Auto-throttle never charges countdown launch boost.
- Camera presets: Chase, Far, and Bumper (all share FOV/lag/apex look-ahead/rumble).
- Drivetrain audio: 5-6 gear RPM model crossfading real CC0 WAV loops with automatic Web Audio synth fallback.
- Accessibility: colorblind palettes (protanopia/deuteranopia/tritanopia), high contrast, UI scale (100%/115%/130%), reduced motion (Auto/On/Off), ARIA tabs/dialogs, screen-reader live updates.
- Adaptive quality (Auto/Low/Medium/High/Ultra) and decoupled FPS cap (Display/30/60/90/120). Optional ?perf=1 diagnostic overlay.

RECORDS & LOCAL STORAGE
-----------------------
All progress, settings, ghosts, records, daily bests, and cups are stored locally in browser localStorage (no server, accounts, or online multiplayer).
Race records (tiderush.times.v3) separate Track + Laps + Difficulty + Car Class + Weather + Assisted state.
Time Trial records (tiderush.tt.v1) and ghosts (tiderush.ghost.v1.*) are stored separately from Race records.

CREDITS & RELEASE CHECKLIST
---------------------------
Libraries: React, Three.js, Vite, Vitest, Vanta.js (Halo backdrop).
Textures & HDRIs: Poly Haven (CC0 1K PBR sets & HDRIs).
Car Engine Audio: "Racing car engine sound loops" by domasx2 (OpenGameArt, CC0).

Release Checklist:
- Before public distribution, verify licensing and attribution for all 3D vehicle models, textures, fonts, audio loops, and third-party packages.
- Vehicle display names have been replaced with fictional brands; internal model IDs/asset paths remain unchanged for compatibility.
