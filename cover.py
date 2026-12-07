import asyncio, subprocess, time
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8766','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(0.8)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':640,'height':360})
        await pg.route('**/telegram-web-app.js', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await pg.goto('http://localhost:8766/index.html'); await pg.wait_for_timeout(2000)
        await pg.evaluate("window.__sz.save.up={dmg:3,rate:3,hp:3}; window.__sz.startLevel(1); window.__sz.keys.KeyW=true")
        await pg.wait_for_timeout(4500)
        await pg.evaluate("window.__sz.keys.KeyW=false; window.__sz.player.inv=99")
        await pg.wait_for_timeout(1200)
        await pg.evaluate("""document.getElementById('hud').style.display='none';
          const d=document.createElement('div'); d.className='logo';
          d.style.cssText='position:fixed;left:28px;top:24px;font-size:56px;text-align:left';
          d.innerHTML='STRIKE<span>ZONE</span>'; document.body.appendChild(d);""")
        await pg.wait_for_timeout(200)
        await pg.screenshot(path='dist/cover_640x360.png')
        await b.close()
    srv.terminate()
asyncio.run(main())
