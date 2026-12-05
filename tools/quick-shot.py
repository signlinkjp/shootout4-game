#!/usr/bin/env python3
"""1枚だけ素早く撮る（撮影位置の調整用）

    python3 quick-shot.py OUT.png pro stance [camx,camy,camz,lx,ly,lz]
"""
import functools
import http.server
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = '/workspace/work/shootout4'
out = sys.argv[1]
mode = sys.argv[2] if len(sys.argv) > 2 else 'pro'
where = sys.argv[3] if len(sys.argv) > 3 else 'stance'
cam = sys.argv[4] if len(sys.argv) > 4 else None
PHONE = {'width': 393, 'height': 852}
PRO_KEY = 'shootout4.pro.v1'
PRO_ID = 'jp.signlink.Shootout4.pro'


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader',
                                      '--enable-unsafe-swiftshader', '--no-sandbox',
                                      '--disable-dev-shm-usage', '--mute-audio'])
    context = browser.new_context(viewport=PHONE, device_scale_factor=2, locale='ja-JP',
                                  timezone_id='Asia/Tokyo', has_touch=True, is_mobile=True)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(f'http://127.0.0.1:{port}/index.html', wait_until='load')
    page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=60000)
    if mode == 'pro':
        page.evaluate("([k, i]) => localStorage.setItem(k, JSON.stringify({ entitled: true, productId: i, savedAt: Date.now() }))",
                      [PRO_KEY, PRO_ID])
        page.evaluate("() => localStorage.setItem('shootout4.skin.v1', JSON.stringify({ character: 'stylized', shirt: 'chalk-home', shorts: 'navy-shorts', socks: 'white-socks', boots: 'classic-black' }))")
        page.reload(wait_until='load')
        page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=60000)
    page.wait_for_timeout(1500)
    if where != 'home':
        page.evaluate("""() => { window.__SHOOTOUT_FORCE_CPU__ = ['TL']; window.__SHOOTOUT__.startMatch(); window.__SHOOTOUT__.handover(); window.__SHOOTOUT__.hold(); }""")
        page.wait_for_timeout(2600)
    if cam:
        values = [float(v) for v in cam.split(',')]
        page.evaluate("(v) => window.__SHOOTOUT__.cam([v[0],v[1],v[2]], [v[3],v[4],v[5]])", values)
        page.wait_for_timeout(900)
    page.screenshot(path=out, timeout=180000)
    print('shot', out, 'errors', errors[:4])
    browser.close()
