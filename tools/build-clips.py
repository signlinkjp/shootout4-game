#!/usr/bin/env python3
"""Mixamo FBX (Soccer Game Pack + 添付の Victory など) -> assets/anim/clips.json

使い方:
    python3 tools/build-clips.py [--src DIR] [--out FILE]

DIR には Mixamo から落とした FBX を置く（ファイル名は下の SOURCES のとおり）。
アプリはこの JSON だけを読み、FBX は同梱しない。
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fbx2clip import convert  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# name: (fbx file, start sec, end sec or None)
SOURCES = {
    # ---- キッカー ----
    'kicker_idle':      ('offensive_idle.fbx', 0.0, 4.0),
    'kicker_run':       ('strike_jog.fbx', None, None),
    'kicker_kick_fast': ('kick_soccerball.fbx', None, None),
    # 12/09受領: 助走〜踏込〜キックが1本につながったPK（左右の左足版は mirrorClip で作る）
    'kicker_pk':        ('penalty_kick_runup.fbx', None, None),
    'kicker_celebrate': ('victory.fbx', 0.0, 3.2),
    'kicker_miss':      ('knocked_out.fbx', 0.0, 2.6),
    # ---- キーパー ----
    'keeper_idle':      ('goalkeeper_idle.fbx', None, None),
    'keeper_dive':      ('goalkeeper_diving_save.fbx', None, None),
    'keeper_dive2':     ('goalkeeper_diving_save_(2).fbx', None, None),
    'keeper_catch':     ('goalkeeper_catch.fbx', None, None),
    'keeper_miss':      ('goalkeeper_miss.fbx', None, None),
    'keeper_celebrate': ('victory_idle.fbx', None, None),
    # 12/09受領: 蹴る前の横移動（いままで待機だけだった「間」を埋める）
    'keeper_sidestep':  ('goalkeeper_sidestep.fbx', None, None),
}


def trim(clip, start, end):
    if start is None and end is None:
        return clip
    fps = clip['fps']
    frames = clip['frames']
    i0 = 0 if start is None else max(0, min(frames - 1, int(round(start * fps))))
    i1 = frames - 1 if end is None else max(i0 + 1, min(frames - 1, int(round(end * fps))))
    out = dict(clip)
    out['frames'] = i1 - i0 + 1
    out['duration'] = round((i1 - i0) / fps, 4)
    out['bones'] = {}
    for name, entry in clip['bones'].items():
        entry = dict(entry)
        entry['d'] = entry['d'][i0 * 4:(i1 + 1) * 4]
        out['bones'][name] = entry
    if clip.get('hips'):
        out['hips'] = clip['hips'][i0:i1 + 1]
    return out


def main():
    src = os.path.join('/workspace/tmp-so4/fbx')
    out = os.path.join(ROOT, 'assets', 'anim', 'clips.json')
    args = sys.argv[1:]
    for i, a in enumerate(args):
        if a == '--src':
            src = args[i + 1]
        if a == '--out':
            out = args[i + 1]
    bundle = {}
    total = 0
    for name, (fbx, start, end) in SOURCES.items():
        path = os.path.join(src, fbx)
        if not os.path.exists(path):
            print('SKIP (missing) %-16s %s' % (name, fbx))
            continue
        clip = trim(convert(path, name), start, end)
        clip['name'] = name
        bundle[name] = clip
        size = len(json.dumps(clip, separators=(',', ':')))
        total += size
        print('%-16s %5d frames %6.2fs %6.1f KB  <- %s' % (name, clip['frames'], clip['duration'], size / 1024, fbx))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as f:
        json.dump(bundle, f, separators=(',', ':'))
    print('wrote %s: %d clips, %.1f KB' % (out, len(bundle), os.path.getsize(out) / 1024))
    return 0


if __name__ == '__main__':
    sys.exit(main())
