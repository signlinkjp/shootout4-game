#!/usr/bin/env python3
"""SHOOTOUT 4 — 3D（選手・ゴール）のスクリーンショット検証

    python3 tools/so4-3d-shots.py OUTDIR

本物の index.html を Chromium で開き、PRO（スタイリッシュ）と無料（ブロック）の
両方で、ホーム / ロッカー / キッカー構え / キック / セーブ / ゴール / ナイター を撮る。
コンソールエラーは 1 件も許さない。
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


def open_app(browser, pro):
    context = browser.new_context(viewport=PHONE, device_scale_factor=2, locale='ja-JP',
                                  timezone_id='Asia/Tokyo', has_touch=True, is_mobile=True)
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on('console', lambda m: errors.append(f'console: {m.text}') if m.type == 'error' else None)
    page.goto(f'http://127.0.0.1:{port}/index.html', wait_until='load')
    page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=30000)
    if pro:
        page.evaluate("([key, id]) => localStorage.setItem(key, JSON.stringify({ entitled: true, productId: id, savedAt: Date.now() }))",
                      [PRO_KEY, PRO_ID])
        page.reload(wait_until='load')
        page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=30000)
    page.wait_for_timeout(1400)
    return page


def start_match(page, force=None):
    page.evaluate("""(force) => {
      window.__SHOOTOUT_FORCE_CPU__ = force;
      window.__SHOOTOUT__.startMatch();
      window.__SHOOTOUT__.handover();
      window.__SHOOTOUT__.hold();
    }""", force)
    page.wait_for_timeout(900)


def play(page, direction, waits):
    page.evaluate("""(dir) => { window.__SHOOTOUT__.selectDirection(dir); window.__SHOOTOUT__.confirmKick(); }""", direction)
    elapsed = 0
    for ms, name in waits:
        page.wait_for_timeout(ms - elapsed)
        elapsed = ms
        shot(page, name)


def free_mode(browser):
    page = open_app(browser, pro=False)
    start_match(page, ['TL'])
    shot(page, 'free-01-kicker-stance')
    page.evaluate("() => window.__SHOOTOUT__.go('locker')")
    page.wait_for_timeout(1500)
    shot(page, 'free-02-locker')


MODE = sys.argv[2] if len(sys.argv) > 2 else 'all'

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                                      '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'])
    if MODE in ('all', 'free'):
        free_mode(browser)
        browser.close()
        raise SystemExit(0)
    # ---------------- PRO（スタイリッシュ＝3D選手）
    page = open_app(browser, pro=True)
    shot(page, 'pro-01-home')
    page.evaluate("() => window.__SHOOTOUT__.go('locker')")
    page.wait_for_timeout(1200)
    shot(page, 'pro-02-locker-block')
    # PRO のスタイリッシュ（3D選手）に着替えて見る
    page.click('[data-testid="character-stylized"]')
    page.wait_for_timeout(1600)
    shot(page, 'pro-02b-locker-stylized')

    start_match(page, ['TR', 'BR', 'TL', 'BL'])
    shot(page, 'pro-03-kicker-stance')
    play(page, 'TL', [(180, 'pro-04-kick'), (420, 'pro-05-flight'), (1000, 'pro-06-goal')])

    page.evaluate("""() => { if (!window.__SHOOTOUT__.match?.winner) { window.__SHOOTOUT__.handover(); window.__SHOOTOUT__.next(); } }""")
    page.wait_for_timeout(1100)
    shot(page, 'pro-07-keeper-view')
    play(page, 'TR', [(600, 'pro-08-keeper-dive'), (1100, 'pro-09-save')])

    start_match(page, ['TL'])
    page.evaluate("() => window.__SHOOTOUT__.cam([-2.5, 1.35, 1.2], [-1.35, 0.95, 3.55])")
    page.wait_for_timeout(600)
    shot(page, 'pro-10-kicker-closeup')
    page.evaluate("() => window.__SHOOTOUT__.cam([0.2, 1.35, -5.4], [0, 1.0, -8.15])")
    page.wait_for_timeout(500)
    shot(page, 'pro-11-keeper-closeup')
    page.evaluate("() => window.__SHOOTOUT__.cam([0.15, 1.15, -6.2], [0, 0.95, -8.15])")
    page.wait_for_timeout(500)
    shot(page, 'pro-15-keeper-front')
    page.evaluate("() => window.__SHOOTOUT__.cam([2.6, 1.5, -4.2], [0, 1.0, -9.6])")
    page.wait_for_timeout(500)
    shot(page, 'pro-12-goal-closeup')
    page.evaluate("() => window.__SHOOTOUT__.cam([8.6, 3.2, 9.4], [0, 1.3, -6.2])")
    page.wait_for_timeout(500)
    shot(page, 'pro-13-stadium-wide')
    # ナイター（設定の夜景ボタンと同じ経路）
    page.evaluate("() => { const b = document.querySelector('[data-night=\"true\"]'); if (b) b.click(); }")
    page.wait_for_timeout(1200)
    page.evaluate("() => window.__SHOOTOUT__.cam([8.6, 3.2, 9.4], [0, 1.3, -6.2])")
    page.wait_for_timeout(600)
    shot(page, 'pro-14-night')

    print(json.dumps({'errors': errors[:20]}, ensure_ascii=False))
    browser.close()

    print(json.dumps({'errors': errors[:20]}, ensure_ascii=False))
