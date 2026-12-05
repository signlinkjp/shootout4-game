#!/usr/bin/env python3
"""Kick contact stepping (frozen clock) for Build 17 check.

  python3 tools/b17-kick.py OUTDIR pro 0,150,270,295
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/downloads/shootout-b17-preview'
MODE = sys.argv[2] if len(sys.argv) > 2 else 'pro'
STEPS = [int(v) for v in (sys.argv[3].split(',') if len(sys.argv) > 3 else '0,150,270,295,310,340,420,540,700,830'.split(','))]
os.makedirs(OUT, exist_ok=True)
PHONE = {'width': 240, 'height': 426}
DSF = float(os.environ.get('DSF', '2'))
PRO_KEY = 'shootout4.pro.v1'
PRO_ID = 'jp.signlink.Shootout4.pro'
SKIN = {"character": "stylized", "shirt": "chalk-home", "shorts": "navy-shorts",
        "socks": "white-socks", "boots": "classic-black"}
errors = []

CAM_SIDE = ([4.9, 1.35, 3.15], [0.0, 0.6, 2.75])
CAM_BACK = ([0.35, 1.75, 7.0], [0.0, 0.55, 2.4])
GAME_CAM_IN_STEPS = {270, 300, 310, 345}


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


socketserver.TCPServer.allow_reuse_address = True
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def snap(page):
    try:
        s = page.evaluate("() => window.__SHOOTOUT__.stadium()")
        return {k: s.get(k) for k in ('ball', 'keeper', 'runUp') if k in s}
    except Exception as exc:  # noqa: BLE001
        return {'error': str(exc)}


with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader',
                                      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
                                      '--disable-dev-shm-usage', '--mute-audio', '--no-sandbox'])
    context = browser.new_context(viewport=PHONE, device_scale_factor=DSF, locale='ja-JP',
                                  timezone_id='Asia/Tokyo', has_touch=True, is_mobile=True)
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on('console', lambda m: errors.append(f'console: {m.text}') if m.type == 'error' else None)
    page.goto(f'http://127.0.0.1:{port}/index.html', wait_until='load')
    page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=180000)
    if MODE == 'pro':
        page.evaluate("([k, i, s]) => { localStorage.setItem(k, JSON.stringify({ entitled: true, productId: i, savedAt: Date.now() })); localStorage.setItem('shootout4.skin.v1', JSON.stringify(s)); }",
                      [PRO_KEY, PRO_ID, SKIN])
        page.reload(wait_until='load')
        page.wait_for_function('window.__SHOOTOUT_READY__ === true', timeout=180000)
    page.wait_for_timeout(1000)
    page.evaluate("""() => {
      window.__SHOOTOUT__.go('home');
      window.__SHOOTOUT_FORCE_CPU__ = ['TL'];
      window.__SHOOTOUT__.startMatch();
      window.__SHOOTOUT__.handover();
      window.__SHOOTOUT__.hold();
    }""")
    page.wait_for_timeout(2200)
    canvas = page.query_selector('#scene')

    def shoot(name):
        path = os.path.join(OUT, f'{MODE}-{name}.png')
        canvas.screenshot(path=path, timeout=120000)
        print('SHOT', path, flush=True)

    page.evaluate("""() => {
      const real = performance.now.bind(performance);
      window.__fakeNow = real();
      performance.now = () => window.__fakeNow;
      window.__adv = (ms) => { window.__fakeNow += ms; return window.__fakeNow; };
    }""")
    if STEPS[0] == 0:
        page.evaluate("(v) => window.__SHOOTOUT__.cam(v[0], v[1])", [CAM_SIDE[0], CAM_SIDE[1]])
        page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
        shoot('sts-side')

    page.evaluate("() => { window.__SHOOTOUT__.selectDirection('TL'); window.__SHOOTOUT__.confirmKick(); }")
    page.wait_for_timeout(200)
    prev = 0
    log = []
    for step in STEPS:
        page.evaluate("(ms) => window.__adv(ms)", step - prev)
        prev = step
        if step in GAME_CAM_IN_STEPS:
            page.evaluate("(v) => window.__SHOOTOUT__.cam(v[0], v[1])", [CAM_BACK[0], CAM_BACK[1]])
            page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
            shoot(f'k{step:03d}-back')
        page.evaluate("(v) => window.__SHOOTOUT__.cam(v[0], v[1])", [CAM_SIDE[0], CAM_SIDE[1]])
        page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
        log.append({'t': step, 'ball': snap(page).get('ball')})
        shoot(f'k{step:03d}-side')
    print('KICKLOG', json.dumps(log, ensure_ascii=False), flush=True)
    print(json.dumps({'mode': MODE, 'errors': errors[:10]}, ensure_ascii=False), flush=True)
    browser.close()
srv.shutdown()
