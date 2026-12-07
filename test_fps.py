import asyncio, sys, subprocess, time, os
from playwright.async_api import async_playwright

OUT = '/home/claude/tgame/shots'
os.makedirs(OUT, exist_ok=True)
LEVEL = int(sys.argv[1]) if len(sys.argv) > 1 else 0
VW = int(sys.argv[2]) if len(sys.argv) > 2 else 960
VH = int(sys.argv[3]) if len(sys.argv) > 3 else 540
TOUCH = (sys.argv[4] == 'touch') if len(sys.argv) > 4 else False
MAXT = float(sys.argv[5]) if len(sys.argv) > 5 else 160

BOT = """() => { const s = window.__sz; if (s.state!=='playing') return {state:s.state};
  const p = s.player; p.hp = p.maxHp;
  let best=null, bd=1e9;
  for (const e of s.enemies) { if (e.dead || e.rise>0) continue; const d=Math.hypot(e.x-p.x,e.z-p.z); if (d<bd){bd=d;best=e;} }
  s.keys.KeyW = !best || bd > 9; s.keys.KeyA=false; s.keys.KeyD=false;
  if (best) {
    const dx=best.x-p.x, dz=best.z-p.z; p.yaw=Math.atan2(-dx,-dz);
    const dy=(1.1*best.d.scale)-1.65; p.pitch=Math.atan2(dy, bd);
    s.input.fire = bd < 26;
    if (Math.random()<0.3) s.keys.KeyA = true;
  } else { s.input.fire=false; p.yaw = p.yaw*0.8; p.pitch=0; if (Math.abs(p.z-(window._lz||0))<0.1) p.x = (Math.random()<0.5?-1:1)*(3+Math.random()*4.5); window._lz=p.z; p.z -= 0.5; }
  const zs = s.level.zones.map(z=>z.state[0]).join('');
  return {state:s.state, z:p.z.toFixed(1), en:s.enemies.filter(e=>!e.dead).length, zs, mag:p.mag, gun:p.gun, kills: s.enemies.length};
}"""

async def main():
    srv = subprocess.Popen(['python3', '-m', 'http.server', '8765', '-d', '/home/claude/tgame/dist'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    errors = []
    tag = f'fps_L{LEVEL}_{VW}x{VH}{"_t" if TOUCH else ""}'
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': VW, 'height': VH}, device_scale_factor=1, has_touch=TOUCH, is_mobile=TOUCH)
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(f'PAGEERROR: {e}'))
        await page.route('**/telegram-web-app.js', lambda r: r.fulfill(body='', content_type='text/javascript'))
        t0 = time.time()
        await page.goto('http://localhost:8765/index.html')
        await page.wait_for_function("() => window.__sz && window.__sz.state === 'menu'", timeout=90000)
        print('loaded in', round(time.time() - t0, 1), 's')
        await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{OUT}/{tag}_00_menu.png')
        await page.evaluate(f'(window.__sz.save.up={{dmg:4,rate:4,hp:4}}, window.__sz.startLevel({LEVEL}))')
        await page.wait_for_function("() => window.__sz.state === 'playing'", timeout=90000)
        await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{OUT}/{tag}_01_start.png')
        if LEVEL % 5 == 4:
            await page.evaluate("() => { const s=window.__sz; s.level.zones.slice(0,4).forEach(z=>{z.state='clear'; z.bar.visible=false;}); s.player.z = s.level.zones[4].trigger + 2; s.player.x = 0; }")
        t0 = time.time(); shot = 0; info = {}
        while time.time() - t0 < MAXT:
            info = await page.evaluate(BOT)
            if info.get('state') != 'playing': break
            if info.get('en', 0) >= 2 and shot < 6 and (time.time() - t0) > 4 + shot * 6:
                await page.screenshot(path=f'{OUT}/{tag}_1{shot}_combat.png'); shot += 1
            await page.wait_for_timeout(200)
        print('final', info, 'time', round(time.time() - t0, 1))
        await page.wait_for_timeout(900)
        await page.screenshot(path=f'{OUT}/{tag}_20_end.png')
        await b.close()
    srv.terminate()
    print('ERRORS:', errors[:15])

asyncio.run(main())
