#!/usr/bin/env python3
"""SHOOTOUT 4 — 3D選手の確認写真（PRO / 無料）

    python3 tools/so4-verify-shots.py OUTDIR pro [step...]
    python3 tools/so4-verify-shots.py OUTDIR free [step...]

step を省くと既定の一式。PRO は「スタイリッシュを選んで保存」まで行う。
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
STEPS = set(sys.argv[3:]) if len(sys.argv) > 3 else None
os.makedirs(OUT, exist_ok=True)
PHONE = {'width': 393, 'height': 852}
PRO_KEY = 'shootout4.pro.v1'
PRO_ID = 'jp.signlink.Shootout4.pro'
SKIN = {"character": "stylized", "shirt": "chalk-home", "shorts": "navy-shorts",
        "socks": "white-socks", "boots": "classic-black"}
errors = []

CAM = {
    'stance': None,
    'front': ([-2.0, 1.35, 1.2], [-0.78, 0.95, 3.95]),
    'knees': ([-1.5, 0.75, 3.05], [-0.62, 0.6, 3.9]),
    'head': ([-1.25, 1.45, 3.25], [-0.7, 1.42, 3.9]),
    'keeper': ([0.1, 1.25, -6.2], [0, 0.95, -8.15]),
    'keeper-head': ([0.35, 1.5, -6.4], [0, 1.45, -8.1]),
    'kickcam': ([-1.3, 1.05, 4.7], [0.05, 0.4, 2.62]),
    'wide': ([0, 3.3, 7.6], [0, 1.2, -7.4]),
}

PRO_STEPS = ['stance', 'front', 'knees', 'head', 'keeper', 'keeper-head', 'kick', 'flight', 'goal']
FREE_STEPS = ['locker', 'stance', 'front', 'kick']
ALL_STEPS = ['locker'] + PRO_STEPS
DEFAULT = PRO_STEPS if MODE == 'pro' else FREE_STEPS
wanted = list(DEFAULT) if STEPS is None else [s for s in ALL_STEPS if s in STEPS]
if 'locker' in wanted:
    wanted = ['locker'] + [s for s in wanted if s != 'locker']
if any(s in wanted for s in ('kick', 'flight', 'goal')) and wanted[-1] != 'goal':
    wanted = [s for s in wanted if s not in ('kick', 'flight', 'goal')] + ['kick']


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

INDEX = {'locker': '02', 'stance': '04', 'front': '05', 'knees': '05b', 'head': '05c',
         'keeper': '06', 'keeper-head': '06b', 'kick': '07', 'flight': '08', 'goal': '09'}


def shot(page, step):
    path = os.path.join(OUT, f'{MODE}-{INDEX[step]}-{step}.png')
    page.screenshot(path=path, timeout=180000)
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
        page.evaluate("([k, i, s]) => { localStorage.setItem(k, JSON.stringify({ entitled: true, productId: i, savedAt: Date.now() })); localStorage.setItem('shootout4.skin.v1', JSON.stringify(s)); }",
                      [PRO_KEY, PRO_ID, SKIN])
        page.reload(wait_until='load')
        page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=60000)
    page.wait_for_timeout(1200)

    if 'locker' in wanted:
        page.evaluate("() => window.__SHOOTOUT__.go('locker')")
        page.wait_for_timeout(2600)
        shot(page, 'locker')

    needs_match = any(s != 'locker' for s in wanted)
    if needs_match:
        page.evaluate("() => window.__SHOOTOUT__.go('home')")
        page.wait_for_timeout(600)
        page.evaluate("""() => {
          window.__SHOOTOUT_FORCE_CPU__ = ['TL'];
          window.__SHOOTOUT__.startMatch();
          window.__SHOOTOUT__.handover();
          window.__SHOOTOUT__.hold();
        }""")
        page.wait_for_timeout(2600)
        if 'stance' in wanted:
            shot(page, 'stance')
        for step in ('front', 'knees', 'head', 'keeper', 'keeper-head'):
            if step not in wanted:
                continue
            cam = CAM[step]
            page.evaluate("(v) => window.__SHOOTOUT__.cam([v[0], v[1], v[2]], [v[3], v[4], v[5]])", cam[0] + cam[1])
            page.wait_for_timeout(1000)
            shot(page, step)
        if 'kick' in wanted:
            # 描画が遅いので、キック開始から数フレームで描画ループを止めて、
            # その瞬間の絵を撮る（時計には触らない）。
            # ゲームは蹴り始めにカメラをゴール側へ切り替えるので、
            # ここに写るのはキーパーのダイブとボール（キックの結果）。
            frames = int(os.environ.get('KICK_FRAMES', '7'))
            page.wait_for_timeout(300)
            page.evaluate("""(frames) => new Promise((done) => {
              window.__SHOOTOUT__.selectDirection('TL');
              window.__SHOOTOUT__.confirmKick();
              let n = 0;
              const raf = window.requestAnimationFrame.bind(window);
              const step = () => {
                n += 1;
                if (n >= frames) { window.requestAnimationFrame = () => 0; done(n); return; }
                raf(step);
              };
              raf(step);
            })""", frames)
            shot(page, 'kick')
    print(json.dumps({'mode': MODE, 'shots': wanted, 'errors': errors[:8]}, ensure_ascii=False))
    browser.close()
