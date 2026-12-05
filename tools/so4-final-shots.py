#!/usr/bin/env python3
"""SHOOTOUT 4 — 仕上げ確認のスクリーンショット（PRO / 無料）

    python3 tools/so4-final-shots.py OUTDIR pro
    python3 tools/so4-final-shots.py OUTDIR free

ホーム / ロッカー / キッカー構え / キック瞬間 / キーパーダイブ / キーパー正面 を撮る。
"""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/downloads/shootout-3d-preview'
MODE = sys.argv[2] if len(sys.argv) > 2 else 'pro'
os.makedirs(OUT, exist_ok=True)
PHONE = {'width': 393, 'height': 852}
PRO_KEY = 'shootout4.pro.v1'
PRO_ID = 'jp.signlink.Shootout4.pro'
errors = []


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def shot(page, name):
    path = os.path.join(OUT, f'{name}.png')
    page.screenshot(path=path, timeout=120000)
    print('SHOT', path, flush=True)


with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader',
                                      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
                                      '--disable-dev-shm-usage', '--mute-audio', '--no-sandbox'])
    context = browser.new_context(viewport=PHONE, device_scale_factor=2, locale='ja-JP',
                                  timezone_id='Asia/Tokyo', has_touch=True, is_mobile=True)
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on('console', lambda m: errors.append(f'console: {m.text}') if m.type == 'error' else None)
    page.goto(f'http://127.0.0.1:{port}/index.html', wait_until='load')
    page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=60000)
    if MODE == 'pro':
        page.evaluate("([k, i]) => localStorage.setItem(k, JSON.stringify({ entitled: true, productId: i, savedAt: Date.now() }))",
                      [PRO_KEY, PRO_ID])
        page.reload(wait_until='load')
        page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=60000)
    page.wait_for_timeout(1600)
    shot(page, f'{MODE}-01-home')
    page.evaluate("() => window.__SHOOTOUT__.go('locker')")
    page.wait_for_timeout(1800)
    shot(page, f'{MODE}-02-locker')
    if MODE == 'pro':
        page.click('[data-testid="character-stylized"]')
        page.wait_for_timeout(1800)
        shot(page, 'pro-03-locker-stylized')

    page.evaluate("""() => {
      window.__SHOOTOUT_FORCE_CPU__ = ['TL'];
      window.__SHOOTOUT__.startMatch();
      window.__SHOOTOUT__.handover();
      window.__SHOOTOUT__.hold();
    }""")
    page.wait_for_timeout(2600)
    shot(page, f'{MODE}-04-kicker-stance')
    page.evaluate("() => window.__SHOOTOUT__.cam([-2.0, 1.35, 1.2], [-0.78, 0.95, 3.95])")
    page.wait_for_timeout(900)
    shot(page, f'{MODE}-05-kicker-front')
    page.evaluate("() => window.__SHOOTOUT__.cam([0.1, 1.25, -6.2], [0, 0.95, -8.15])")
    page.wait_for_timeout(900)
    shot(page, f'{MODE}-06-keeper-front')
    # キック → 飛翔 → ゴール（/ セーブ）
    page.evaluate("() => window.__SHOOTOUT__.cam(...[[0, 3.3, 7.6], [0, 1.2, -7.4]])")
    page.evaluate("() => { window.__SHOOTOUT__.selectDirection('TL'); window.__SHOOTOUT__.confirmKick(); }")
    page.wait_for_timeout(260)
    shot(page, f'{MODE}-07-kick')
    page.wait_for_timeout(340)
    shot(page, f'{MODE}-08-flight')
    page.wait_for_timeout(900)
    shot(page, f'{MODE}-09-goal')
    print(json.dumps({'errors': errors[:10]}, ensure_ascii=False))
    browser.close()
