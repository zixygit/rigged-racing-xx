TIDE RUSH - ISLAND KART
=======================

This folder holds all files of the project.

HOW TO PLAY (no setup needed)
-----------------------------
1. Open the folder "TideRush".
2. Double-click "start.cmd".
   A local web server starts and your browser opens the game.
3. Keep the black window open while you play.

QUICK PLAY (no server)
----------------------
Open "TideRush/index.html" in a browser.
Some browsers block files loaded from disk, so start.cmd is better.

FOLDERS
-------
TideRush/       Ready-to-play build. Use this to play.
TideRush.zip    The same build as a zip file.
dist/           Build output of the source code.
src/            All game source code (React + Three.js).
public/         Static files: HDR environment, icons.
node_modules/   Installed dependencies. Needed to build or run the dev version.
index.html      Entry page for the dev version.
package.json    Project name, scripts and dependencies.

DEVELOPMENT VERSION
-------------------
1. Open a terminal in this folder.
2. Run: npm run dev
3. Open http://127.0.0.1:5173/ in your browser.

TO BUILD AGAIN
--------------
Run: npm run build
The new files go into "dist".

SCREENSHOTS
-----------
shot-road.png, shot-road2.png, shot-night.png show the game scenes.

CONTROLS
--------
Drive:     W A S D or arrow keys, or a gamepad
Nitro:     Space
Pause:     Escape
Touch:     On-screen buttons on phones and tablets

GRAPHICS SETTINGS
-----------------
In the game, open Settings > Graphics to change:
- Quality: Low, Medium, High, Ultra
- Time of day: Auto, Day, Sunset, Night
- Weather: Clear, Rain, Storm
- Wind strength
