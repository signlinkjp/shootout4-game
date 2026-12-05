#!/usr/bin/env python3
"""首・頭の『休み姿勢からの回転』をクリップの元データと比べる

    python3 tools/head-probe.py [clip] [t] [extra-query]
"""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIP = sys.argv[1] if len(sys.argv) > 1 else 'kicker_idle'
T = sys.argv[2] if len(sys.argv) > 2 else '1.0'
EXTRA = sys.argv[3] if len(sys.argv) > 3 else ''


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.HTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

JS = """
() => {
  const { rig, THREE, clips } = window.LAB;
  const clip = clips[new URLSearchParams(location.search).get('clip')];
  const rest = rig._restWorld;
  const deg = (r) => (r * 180 / Math.PI).toFixed(1);
  const out = {};
  for (const name of ['Spine02', 'neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftUpLeg', 'LeftLeg']) {
    const bone = rig.bones[name];
    if (!bone) continue;
    const wq = bone.getWorldQuaternion(new THREE.Quaternion());
    const rq = rest.q.get(name);
    const delta = wq.clone().multiply(rq.clone().invert());
    const ang = 2 * Math.acos(Math.min(1, Math.abs(delta.w)));
    const axis = new THREE.Vector3(delta.x, delta.y, delta.z).normalize();
    const e = clip.bones[name];
    let src = null, srcAxis = null;
    if (e) {
      const d = new THREE.Quaternion(e.d[0], e.d[1], e.d[2], e.d[3]);
      src = deg(2 * Math.acos(Math.min(1, Math.abs(d.w))));
      srcAxis = new THREE.Vector3(d.x, d.y, d.z).normalize().toArray().map(v => v.toFixed(2));
    }
    out[name] = {
      modelDeltaDeg: deg(ang),
      modelAxis: axis.toArray().map(v => v.toFixed(2)),
      srcDeltaDeg: src,
      srcAxis,
      srcDir: e && e.dir ? e.dir.map(v => v.toFixed(2)) : null,
      ourDir: rest.dir.get(name).toArray().map(v => v.toFixed(2)),
    };
  }
  return out;
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                                '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'])
    pg = b.new_page(viewport={'width': 520, 'height': 640}, device_scale_factor=1)
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:{port}/tools/clip-lab.html?clip={CLIP}&t={T}&view=side&{EXTRA}', wait_until='load', timeout=60000)
    pg.wait_for_function('window.LAB_READY === true', timeout=120000)
    print(json.dumps(pg.evaluate(JS), indent=1))
    if errs:
        print('ERRORS', errs[:6])
    b.close()
