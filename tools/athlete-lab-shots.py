#!/usr/bin/env python3
"""Athlete lab screenshots: python3 tools/athlete-lab-shots.py OUT "query" ..."""
import functools
import http.server
import os
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1]
PAGE = os.environ.get('PAGE', 'athlete-lab.html')
QUERIES = sys.argv[2:]
os.makedirs(OUT, exist_ok=True)


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                                '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'])
    pg = b.new_page(viewport={'width': 520, 'height': 640}, device_scale_factor=1)
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for q in QUERIES:
        name = q.replace('&', '_').replace('=', '-').replace('/', '_').replace('#', '').replace('%23', '') + '.png'
        pg.goto(f'http://127.0.0.1:{port}/tools/{PAGE}?{q}', wait_until='load', timeout=60000)
        try:
            pg.wait_for_function('window.LAB_READY === true', timeout=120000)
        except Exception as e:
            print('TIMEOUT', q, e)
        time.sleep(0.25)
        path = os.path.join(OUT, name)
        pg.screenshot(path=path, timeout=120000)
        print('SHOT', path, flush=True)
    if errs:
        print('ERRORS:')
        for e in errs[:15]:
            print(' ', e)
    b.close()
