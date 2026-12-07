# Strike Zone

First-person street shooter for the Telegram Mini App @realarcadebot (Three.js).
Every model in `src/assets/` was built and textured in Blender (source file: `C:\nik\strikezone\StrikeZone_Assets.blend`).

- `src/` – source (game.js, index.html, style.css, assets/*.glb)
- `dist/` – built game, published by Netlify
- `bash build.sh` – rebuild `dist/` (run `npm install` first)
- `test_fps.py` – automated playtest bot (Playwright)

5 worlds × 5 levels: Main Street, Suburbs, Industrial Zone, Desert Outskirts, Downtown Night.
Hidden waves, barricades, boss on every 5th level, pump shotgun, upgrades, Telegram cloud save.
