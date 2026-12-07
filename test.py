import asyncio, sys, subprocess, time, os
from playwright.async_api import async_playwright

OUT = '/home/claude/tgame/shots'
os.makedirs(OUT, exist_ok=True)
LEVEL = int(sys.argv[1]) if len(sys.argv) > 1 else 0

async def main():
    srv = subprocess.Popen(['python3', '-m', 'http.server', '8765', '-d', '/home/claude/tgame/dist'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 780}, device_scale_factor=1, has_touch=True, is_mobile=True)
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        page.on('pageerror', lambda e: errors.append(f'PAGEERROR: {e}'))
        await page.route('**/telegram-web-app.js', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await page.goto('http://localhost:8765/index.html')
        await page.wait_for_timeout(2500)
        await page.screenshot(path=f'{OUT}/L{LEVEL}_01_title.png')
        await page.click('#btnLevels'); await page.wait_for_timeout(300)
        await page.screenshot(path=f'{OUT}/L{LEVEL}_02_levels.png')
        await page.click('#btnLevelsBack'); await page.click('#btnUpgrades'); await page.wait_for_timeout(300)
        await page.screenshot(path=f'{OUT}/L{LEVEL}_03_upgrades.png')
        await page.click('#btnUpBack')
        await page.evaluate(f'(window.__sz.save.up={{dmg:8,rate:8,hp:8}}, window.__sz.startLevel({LEVEL}))')
        await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{OUT}/L{LEVEL}_04_start.png')
        # god mode auto-play: hold W, keep hp topped up
        await page.evaluate("window.__sz.keys.KeyW = true")
        t0 = time.time(); shot = 0; last_state = None
        while time.time() - t0 < 150:
            info = await page.evaluate("""() => { const s = window.__sz; s.player.hp = s.player.maxHp; s.player.inv = 5;
                const zs = s.level.zones.map(z => z.state[0]).join('');
                // strafe a bit to get around cover
                s.keys.KeyA = Math.sin(performance.now()/700) > 0.5; s.keys.KeyD = Math.sin(performance.now()/700) < -0.5;
                return {state: s.state, z: s.player.z.toFixed(1), en: s.enemies.length, zs}; }""")
            if info != last_state and (shot < 8) and info['en'] > 2:
                await page.screenshot(path=f'{OUT}/L{LEVEL}_10_play_{shot}.png'); shot += 1
            last_state = info
            if info['state'] != 'playing':
                break
            await page.wait_for_timeout(1500)
        print('final', info, 'time', round(time.time() - t0, 1))
        await page.wait_for_timeout(800)
        await page.screenshot(path=f'{OUT}/L{LEVEL}_20_end.png')
        # desktop viewport check
        await page.set_viewport_size({'width': 1280, 'height': 720})
        await page.evaluate(f'(window.__sz.save.up={{dmg:8,rate:8,hp:8}}, window.__sz.startLevel({LEVEL}))')
        await page.evaluate("window.__sz.keys.KeyW = true")
        await page.wait_for_timeout(5000)
        await page.evaluate("window.__sz.keys.KeyW = false")
        await page.screenshot(path=f'{OUT}/L{LEVEL}_30_desktop.png')
        await b.close()
    srv.terminate()
    print('ERRORS:', errors[:20])

asyncio.run(main())
