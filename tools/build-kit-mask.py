#!/usr/bin/env python3
"""assets/models/player_blue.glb -> assets/models/kit-mask.png

キットの色を塗り替えるための「どの UV 画素がシャツ／ショーツ／ソックスか」の
マスクを作る（R=シャツ, G=ショーツ, B=ソックス）。

- 各三角形の支配ボーン（スキンの重みの合計が最大のジョイント）で部位を決める
- 肌色の画素は除外する（半袖の腕・太もも・顔がキット色に染まらないように）
- ブーツ（足・つま先）は対象外（黒いスパイクのまま）

使い方: python3 tools/build-kit-mask.py
"""
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GLB = os.path.join(ROOT, 'assets', 'models', 'player_blue.glb')
OUT = os.path.join(ROOT, 'assets', 'models', 'kit-mask.png')

# 部位（ボーン名 -> チャンネル 0:R 1:G 2:B）
PART = {}
for bone in ('Spine', 'Spine01', 'Spine02', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm'):
    PART[bone] = 0
for bone in ('Hips', 'LeftUpLeg', 'RightUpLeg'):
    PART[bone] = 1
for bone in ('LeftLeg', 'RightLeg'):
    PART[bone] = 2


def read_glb(path):
    buf = open(path, 'rb').read()
    off = 12
    clen, _ = struct.unpack_from('<II', buf, off)
    doc = json.loads(buf[off + 8:off + 8 + clen])
    boff = off + 8 + clen
    blen, _ = struct.unpack_from('<II', buf, boff)
    return doc, buf[boff + 8:boff + 8 + blen]


COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def accessor(doc, bin_, index):
    acc = doc['accessors'][index]
    bv = doc['bufferViews'][acc['bufferView']]
    dtype = np.dtype(COMP[acc['componentType']])
    n = NCOMP[acc['type']]
    start = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride') or (dtype.itemsize * n)
    count = acc['count']
    out = np.zeros((count, n), dtype=np.float64 if dtype == np.float32 else np.int64)
    for i in range(count):
        chunk = bin_[start + i * stride:start + i * stride + dtype.itemsize * n]
        out[i] = np.frombuffer(chunk, dtype=dtype)
    return out


def main():
    doc, bin_ = read_glb(GLB)
    mesh = doc['meshes'][0]
    prim = mesh['primitives'][0]
    pos = accessor(doc, bin_, prim['attributes']['POSITION'])
    uv = accessor(doc, bin_, prim['attributes']['TEXCOORD_0'])
    joints = accessor(doc, bin_, prim['attributes']['JOINTS_0']).astype(int)
    weights = accessor(doc, bin_, prim['attributes']['WEIGHTS_0'])
    idx = accessor(doc, bin_, prim['indices']).reshape(-1).astype(int)
    skin = doc['skins'][0]
    names = [doc['nodes'][j].get('name', '') for j in skin['joints']]

    image = doc['images'][0]
    bv = doc['bufferViews'][image['bufferView']]
    img_bytes = bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
    tex = Image.open(__import__('io').BytesIO(img_bytes)).convert('RGB')
    W, H = tex.size
    tex_np = np.asarray(tex).astype(np.float32) / 255.0

    mask = np.zeros((H, W, 3), dtype=np.uint8)
    tri_parts = {}
    for t in range(0, len(idx), 3):
        tri = idx[t:t + 3]
        w = weights[tri].reshape(3, -1)
        j = joints[tri].reshape(-1)
        totals = {}
        for k in range(w.shape[1]):
            pass
        for vi in range(3):
            for k in range(4):
                ww = weights[tri[vi]][k]
                if ww <= 0:
                    continue
                name = names[joints[tri[vi]][k]]
                totals[name] = totals.get(name, 0.0) + ww
        if not totals:
            continue
        bone = max(totals, key=totals.get)
        part = PART.get(bone)
        if part is None:
            continue
        p0, p1, p2 = uv[tri[0]], uv[tri[1]], uv[tri[2]]
        xs = p0[0] * (W - 1), p1[0] * (W - 1), p2[0] * (W - 1)
        ys = (1 - p0[1]) * (H - 1), (1 - p1[1]) * (H - 1), (1 - p2[1]) * (H - 1)
        x0, x1 = int(np.floor(min(xs))), int(np.ceil(max(xs)))
        y0, y1 = int(np.floor(min(ys))), int(np.ceil(max(ys)))
        if x1 < x0 or y1 < y0:
            continue
        area = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0])
        if abs(area) < 1e-9:
            continue
        for py in range(max(0, y0), min(H - 1, y1) + 1):
            for px in range(max(0, x0), min(W - 1, x1) + 1):
                w0 = ((xs[1] - px) * (ys[2] - py) - (xs[2] - px) * (ys[1] - py)) / area
                w1 = ((xs[2] - px) * (ys[0] - py) - (xs[0] - px) * (ys[2] - py)) / area
                w2 = 1 - w0 - w1
                if w0 < -0.002 or w1 < -0.002 or w2 < -0.002:
                    continue
                mask[py, px, part] = 255

    # 肌色・髪の画素は除外（キット色に染めない）
    r, g, b = tex_np[:, :, 0], tex_np[:, :, 1], tex_np[:, :, 2]
    skin = (r > 0.55) & (r > g * 1.08) & (g > b * 1.10) & (b < 0.75)
    mask[skin] = 0

    # 白い部分（襟・袖のライン・背番号）は色の手がかりが無いので、
    # 各部位のマスクを数ピクセル広げて埋める（隣の部位へは広げない）
    def dilate(source, steps=7):
        out = source.copy()
        for _ in range(steps):
            grown = out.copy()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                grown |= np.roll(out, (dy, dx), (0, 1))
            out = grown
        return out

    covered = (mask[:, :, 0] > 0) | (mask[:, :, 1] > 0) | (mask[:, :, 2] > 0)
    for channel in (0, 1, 2):
        own = mask[:, :, channel] > 0
        grown = dilate(own) & ~covered
        mask[:, :, channel][grown] = 255
        covered = covered | grown

    # 焼き込まれた白い背番号「10」（シャツの上・ショーツの上）を alpha で消す
    white = (r > 0.66) & (g > 0.66) & (b > 0.66) & (tex_np.max(axis=2) - tex_np.min(axis=2) < 0.20)
    blue = (b > 0.35) & (b > r + 0.12) & (b > g + 0.08)
    erase = np.zeros((H, W), dtype=bool)
    visited = np.zeros((H, W), dtype=bool)
    for y0 in range(H):
        row = np.where(white[y0] & ~visited[y0])[0]
        for x0 in row:
            if visited[y0, x0]:
                continue
            stack = [(y0, x0)]
            blob = []
            visited[y0, x0] = True
            while stack:
                y, x = stack.pop()
                blob.append((y, x))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = y + dy, x + dx
                        if 0 <= ny < H and 0 <= nx < W and white[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            stack.append((ny, nx))
            if not (24 <= len(blob) <= 6000):
                continue
            ys = [p[0] for p in blob]
            xs = [p[1] for p in blob]
            y1, y2 = min(ys), max(ys)
            x1, x2 = min(xs), max(xs)
            if (y2 - y1) < 10 or (x2 - x1) < 4:
                continue
            pad = 6
            ring_y0, ring_y1 = max(0, y1 - pad), min(H - 1, y2 + pad)
            ring_x0, ring_x1 = max(0, x1 - pad), min(W - 1, x2 + pad)
            ring = blue[ring_y0:ring_y1 + 1, ring_x0:ring_x1 + 1]
            blobset = np.zeros_like(ring)
            for (y, x) in blob:
                if ring_y0 <= y <= ring_y1 and ring_x0 <= x <= ring_x1:
                    blobset[y - ring_y0, x - ring_x0] = True
            outside = ring & ~blobset
            if outside.sum() < 60:
                continue
            if outside.sum() / max(1, (~blobset).sum()) < 0.35:
                continue
            for (y, x) in blob:
                erase[y, x] = True

    rgba = np.dstack([mask, np.where(erase, 255, 0).astype(np.uint8)])
    Image.fromarray(rgba, 'RGBA').save(OUT)
    total = {0: int((mask[:, :, 0] > 0).sum()), 1: int((mask[:, :, 1] > 0).sum()), 2: int((mask[:, :, 2] > 0).sum())}
    print('erase(back number) px', int(erase.sum()))
    print('wrote %s  shirt=%d shorts=%d socks=%d' % (OUT, total[0], total[1], total[2]))
    return 0


if __name__ == '__main__':
    sys.exit(main())
