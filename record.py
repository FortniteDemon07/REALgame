import asyncio, subprocess, time, os, shutil
from playwright.async_api import async_playwright

FR = '/home/claude/tgame/frames'
shutil.rmtree(FR, ignore_errors=True); os.makedirs(FR)
FPS = 25; STEP = 1000 / FPS

INIT = """(() => {
  let cbs = [], t = 0;
  window.requestAnimationFrame = (cb) => { cbs.push(cb); return cbs.length; };
  performance.now = () => t;
  window.__step = (ms) => { t += ms; const l = cbs; cbs = []; l.forEach(cb => cb(t)); };
})();"""

BOT = """() => {
  const s = window.__sz; if (!s || s.state !== 'playing') return s && s.state;
  const p = s.player; if (p.hp < 45) p.hp = Math.round(p.maxHp * 0.75);
  const la = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2*Math.PI; while (d < -Math.PI) d += 2*Math.PI; return a + d * t; };
  let best = null, bd = 1e9;
  for (const e of s.enemies) { if (e.dead || e.rise > 0) continue; const d = Math.hypot(e.x - p.x, e.z - p.z); if (d < bd) { bd = d; best = e; } }
  window._t = (window._t || 0) + 1;
  s.keys.KeyA = s.keys.KeyD = s.keys.KeyW = s.keys.KeyS = false;
  if (best && bd < 34) {
    const dx = best.x - p.x, dz = best.z - p.z, ty = Math.atan2(-dx, -dz);
    const tp = Math.atan2(1.15 * best.d.scale - 1.65, bd);
    p.yaw = la(p.yaw, ty, 0.16); p.pitch += (tp - p.pitch) * 0.16;
    let diff = ty - p.yaw; while (diff > Math.PI) diff -= 2*Math.PI; while (diff < -Math.PI) diff += 2*Math.PI;
    s.input.fire = Math.abs(diff) < 0.07 && bd < 24;
    if (bd > 13) s.keys.KeyW = true; else if (bd < 5) s.keys.KeyS = true;
    if (Math.floor(window._t / 50) % 2) s.keys.KeyA = true; else s.keys.KeyD = true;
  } else {
    s.input.fire = false;
    p.yaw = la(p.yaw, 0, 0.06); p.pitch *= 0.9; s.keys.KeyW = true;
    if (Math.abs(p.z - (window._lz || 0)) < 0.01) window._side = (Math.random() < 0.5 ? 1 : -1);
    if (window._side) { if (window._side > 0) s.keys.KeyD = true; else s.keys.KeyA = true; if (Math.random() < 0.02) window._side = 0; }
    window._lz = p.z;
  }
  const zs = s.level.zones.map(z => z.state[0]).join('');
  return s.state + ' z=' + p.z.toFixed(1) + ' ' + zs;
}"""

async def main():
    srv = subprocess.Popen(['python3', '-m', 'http.server', '8770', '-d', '/home/claude/tgame/dist'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    n = 0
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 960, 'height': 540})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script(INIT)
        await pg.route('**/telegram-web-app.js', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await pg.goto('http://localhost:8770/index.html')
        await pg.wait_for_function("() => window.__sz && window.__sz.state === 'menu'", timeout=90000, polling=300)

        async def rec(frames, label):
            nonlocal n
            info = ''
            for i in range(frames):
                info = await pg.evaluate(BOT)
                await pg.evaluate(f'window.__step({STEP})')
                await pg.screenshot(path=f'{FR}/f{n:05d}.jpg', type='jpeg', quality=85)
                n += 1
                if i % 100 == 0: print(label, i, info, flush=True)
            return info

        # menu shot (2 s)
        for i in range(50):
            await pg.evaluate(f'window.__step({STEP})'); await pg.screenshot(path=f'{FR}/f{n:05d}.jpg', type='jpeg', quality=85); n += 1
        await pg.evaluate("(window.__sz.save.up={dmg:3,rate:3,hp:3}, window.__sz.startLevel(0))")
        for _ in range(5): await pg.evaluate(f'window.__step({STEP})'); await pg.wait_for_timeout(50)
        await pg.evaluate("() => { window.__sz.player.z = 0; }")
        await rec(1050, 'L1-1')
        # boss fight
        await pg.evaluate("window.__sz.startLevel(4)")
        for _ in range(5): await pg.evaluate(f'window.__step({STEP})'); await pg.wait_for_timeout(50)
        await pg.evaluate("() => { const s=window.__sz; s.level.zones.slice(0,4).forEach(z=>{z.state='clear'; z.bar.visible=false;}); s.player.z = s.level.zones[4].trigger + 3; s.player.x = 0; }")
        await rec(600, 'BOSS')
        await b.close()
        print('frames', n, 'errors', errs[:5])
    srv.terminate()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', f'{FR}/f%05d.jpg', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '/home/claude/tgame/shots/StrikeZone_test_run.mp4'])
    print('video done', os.path.getsize('/home/claude/tgame/shots/StrikeZone_test_run.mp4'))

asyncio.run(main())
