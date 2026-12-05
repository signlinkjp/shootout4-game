#!/usr/bin/env python3
"""SHOOTOUT 4 — 3D選手のユニフォーム塗り分けマップを作る

    python3 tools/build-kit-regions.py
    python3 tools/build-kit-regions.py --preview out.jpg --shirt '#1b3fa0' ...

モデル（Grab3D "Man in T-Shirt and Jeans" rigged, CC0）は T シャツ＋ジーンズを着ている。
その焼き込みテクスチャの UV を、体の部位ごとの「塗り分け ID」に置き換えた地図を作る。
実行時（src/three/kit-texture.js）はこの地図を見て、元の陰影（シワ）を残したまま
チームの色へ塗り替える。背番号は元テクスチャに無いので透けない。

ID（R チャンネル）
    0  そのまま（肌・髪・顔）
    1  シャツ（半袖／キーパーは長袖）
    2  ショーツ（キーパーは腰〜足首の長ズボン）
    3  ソックス（キーパーは出さない）
    4  スパイク
    5  アクセント（ソックスの帯）
    6  素肌（膝）
    7  グローブ（キーパーの手）

服と肌の境目は「元テクスチャの色」（グレーの T シャツ／紺のデニム／肌色）で見分ける。
だからシャツの裾や袖口の形がそのまま残る。膝から下とスパイクは高さで切る。
キッカーは半ズボン＋素肌の膝＋ハイソックス、キーパーは腰から足首まで長ズボン
（素肌もソックスも出さず、スパイクだけ見える）。
"""
import argparse
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

CT = {5120: ('<i1', 1), 5121: ('<u1', 1), 5122: ('<i2', 2), 5123: ('<u2', 2),
      5125: ('<u4', 4), 5126: ('<f4', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = os.path.join(HERE, 'tools/models/player-plain.glb')
BASE = os.path.join(HERE, 'assets/models/player-kit.jpg')
OUT = os.path.join(HERE, 'assets/models/kit-region.png')
OUT_KEEPER = os.path.join(HERE, 'assets/models/kit-region-keeper.png')

# 高さの目安（メートル）。骨の位置から決めた値（股関節 0.887 / 膝 0.512 / 足首 0.149）
SHORTS_HEM = 0.70     # ショーツの裾（太ももの中ほど）
SOCK_TOP = 0.44       # ソックスの上端（ふくらはぎの上部）
SOCK_BAND = 0.045     # ソックス上端のアクセント帯
BOOT_TOP = 0.105      # スパイクの甲

FEET = {'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'}
SHINS = {'LeftLeg', 'RightLeg'}
THIGHS = {'LeftUpLeg', 'RightUpLeg'}
FORE_ARMS = {'LeftForeArm', 'RightForeArm'}

ID = {'keep': 0, 'shirt': 1, 'shorts': 2, 'socks': 3, 'boots': 4, 'accent': 5, 'skin': 6, 'glove': 7}


def load_glb(path):
    blob = open(path, 'rb').read()
    magic, version, length = struct.unpack('<III', blob[:12])
    assert magic == 0x46546C67, 'not a GLB'
    off = 12
    js = None
    bin_ = None
    while off < length:
        clen, ctype = struct.unpack('<II', blob[off:off + 8])
        chunk = blob[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode('utf-8'))
        elif ctype == 0x004E4942:
            bin_ = chunk
        off += 8 + clen + ((4 - clen % 4) % 4 if clen % 4 else 0)
    return js, bin_


def read_accessor(js, bin_, index):
    acc = js['accessors'][index]
    dtype, size = CT[acc['componentType']]
    n = NC[acc['type']]
    count = acc['count']
    if 'bufferView' not in acc:
        return np.zeros((count, n), dtype='<f8')
    bv = js['bufferViews'][acc['bufferView']]
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride') or (size * n)
    if stride == size * n:
        arr = np.frombuffer(bin_, dtype=dtype, count=count * n, offset=base)
        out = arr.reshape(count, n).astype('<f8')
    else:
        out = np.zeros((count, n), dtype='<f8')
        for i in range(count):
            out[i] = np.frombuffer(bin_, dtype=dtype, count=n, offset=base + i * stride)
    if acc.get('normalized') and dtype != '<f4':
        info = np.iinfo(np.dtype(dtype))
        out = out / max(abs(info.min), info.max)
    return out


def node_world(js):
    nodes = js['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i
    cache = {}

    def local(i):
        n = nodes[i]
        t = np.array(n.get('translation', [0, 0, 0]), dtype=float)
        x, y, z, w = np.array(n.get('rotation', [0, 0, 0, 1]), dtype=float)
        s = np.array(n.get('scale', [1, 1, 1]), dtype=float)
        rot = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ])
        m = np.eye(4)
        m[:3, :3] = rot * s[None, :]
        m[:3, 3] = t
        return m

    def world(i):
        if i in cache:
            return cache[i]
        m = local(i)
        if i in parent:
            m = world(parent[i]) @ m
        cache[i] = m
        return m

    return {nodes[i].get('name'): world(i) for i in range(len(nodes))}


def classify(bones, y, rgb, keeper=False):
    """bones: ボーン名の配列 / y: メートル / rgb: 元テクスチャの色（0-255）

    戻り値は ID。テクスチャの色で「服か肌か」を見分けるので、UV が重なっている
    テクセルでも、そのテクセル自身の色に合う部位しか選ばれない（斑にならない）。
    """
    bones = np.asarray(bones, dtype=object)
    y = np.asarray(y, dtype=float)
    rgb = np.asarray(rgb, dtype=float)
    out = np.full(y.shape, ID['keep'], dtype=np.uint8)

    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    skinlike = (r > g + 4) & (r - b > 24) & (r > 80)
    denim = (b - r > 12) & (b >= g - 2) & (luma < 150) & ~skinlike
    grey = (np.abs(r - g) < 20) & (np.abs(g - b) < 28) & (luma > 10) & (luma < 205) & (b - r < 8) & ~denim & ~skinlike
    feet = np.isin(bones, list(FEET))
    shin = np.isin(bones, list(SHINS))
    thigh = np.isin(bones, list(THIGHS))
    hips = np.isin(bones, list({'Hips'}))
    fore = np.isin(bones, list(FORE_ARMS))
    torso = np.isin(bones, list({'Hips', 'Spine', 'Spine01', 'Spine02', 'LeftShoulder', 'RightShoulder'}))
    upper = np.isin(bones, list({'LeftArm', 'RightArm'}))
    head = np.isin(bones, list({'Head', 'neck', 'head_end', 'headfront'}))

    # 脚（太もも・すね・腰）はデニムしか履いていないので、色ではなく高さと骨で切る。
    #   太もも中ほどから上 = ショーツ / 膝まわり = 素肌 / ふくらはぎ上部から下 = ソックス
    # 色で判定すると、デニムの濃いシワや縫い目が「服でも肌でもない」と抜けて
    # 膝に黒い斑として残るため、脚は高さで塗り分ける。
    leg = thigh | shin | hips
    out[leg & (y >= SHORTS_HEM)] = ID['shorts']
    if keeper:
        # キーパーは腰から足首まで長ズボン。膝の素肌もソックスも出さない
        # （スパイクの甲より下は、このあとの boots が上書きする）
        out[leg & (y < SHORTS_HEM)] = ID['shorts']
    else:
        out[leg & (y < SHORTS_HEM) & (y >= SOCK_TOP)] = ID['skin']
        out[(thigh | shin) & (y < SOCK_TOP)] = ID['socks']
        band = (thigh | shin) & (y < SOCK_TOP) & (y >= SOCK_TOP - SOCK_BAND)
        out[band] = ID['accent']

    # グレーの T シャツ = シャツ（袖口にアクセント）。
    #   太ももは股関節より上（シャツの裾がかかる所）だけ。膝のあたりの
    #   デニムの明るい縫い目をグレーと間違えると、素肌の上に白い筋が残るため
    thigh_shirt = thigh & (y >= 0.88)
    shirt = grey & (torso | upper | thigh_shirt) & ~head & ~feet
    out[shirt] = ID['shirt']

    # スパイク（足のボーン／甲より下）。脚の塗り分けより後に置いて、上書きされないようにする
    out[feet | (y < BOOT_TOP)] = ID['boots']

    # キーパーは肩から手首まで長袖、手にはグローブ
    if keeper:
        out[(fore | upper) & (out == ID['keep'])] = ID['shirt']
        hands = np.isin(bones, list({'LeftHand', 'RightHand'}))
        out[hands] = ID['glove']
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default=MODEL)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--keeper-out', default=OUT_KEEPER)
    ap.add_argument('--preview', default=None)
    ap.add_argument('--base', default=BASE)
    ap.add_argument('--shirt', default='#1b3fa0')
    ap.add_argument('--shorts', default='#f2f5fa')
    ap.add_argument('--socks', default='#1b3fa0')
    ap.add_argument('--boots', default='#111820')
    ap.add_argument('--accent', default='#f2c24b')
    ap.add_argument('--skin', default='#c98d68')
    args = ap.parse_args()

    js, bin_ = load_glb(args.model)
    prim = js['meshes'][0]['primitives'][0]
    pos = read_accessor(js, bin_, prim['attributes']['POSITION'])
    uv = read_accessor(js, bin_, prim['attributes']['TEXCOORD_0'])
    joints = read_accessor(js, bin_, prim['attributes']['JOINTS_0']).astype(int)
    weights = read_accessor(js, bin_, prim['attributes']['WEIGHTS_0'])
    idx = read_accessor(js, bin_, prim['indices']).astype(int).reshape(-1).reshape(-1, 3)
    skin = js['skins'][0]
    names = [js['nodes'][j].get('name') for j in skin['joints']]
    dominant = np.array(names, dtype=object)[joints[np.arange(len(joints)), weights.argmax(axis=1)]]
    height = pos[:, 1].max()
    print('verts', len(pos), 'tris', len(idx), 'height', round(height, 3), 'tris_ok', len(idx) > 1000)

    base = Image.open(args.base).convert("RGB")
    base_np = np.asarray(base).astype(float)
    size = base_np.shape[0]

    region = np.zeros((size, size), dtype=np.uint8)
    keeper_region = np.zeros((size, size), dtype=np.uint8)
    filled = np.zeros((size, size), dtype=bool)
    for t in idx:
        p = pos[t]
        tex = uv[t]
        px = tex * (size - 1)
        x0, y0 = np.floor(px.min(axis=0)).astype(int)
        x1, y1 = np.ceil(px.max(axis=0)).astype(int)
        x0 = max(0, x0); y0 = max(0, y0)
        x1 = min(size - 1, x1); y1 = min(size - 1, y1)
        if x1 < x0 or y1 < y0:
            continue
        xs = np.arange(x0, x1 + 1)
        ys = np.arange(y0, y1 + 1)
        gx, gy = np.meshgrid(xs, ys)
        ax, ay = px[0]; bx, by = px[1]; cx, cy = px[2]
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-9:
            continue
        l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
        l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
        l3 = 1.0 - l1 - l2
        inside = (l1 >= -0.002) & (l2 >= -0.002) & (l3 >= -0.002)
        if not inside.any():
            continue
        y = l1 * p[0, 1] + l2 * p[1, 1] + l3 * p[2, 1]
        pick = np.where((l1 >= l2) & (l1 >= l3), 0, np.where(l2 >= l3, 1, 2))
        bones = np.array([dominant[t[0]], dominant[t[1]], dominant[t[2]]], dtype=object)
        bones = bones[pick]
        rgb = base_np[gy, gx]
        ids = classify(bones[inside], y[inside], rgb[inside])
        region[gy[inside], gx[inside]] = ids
        keeper_region[gy[inside], gx[inside]] = classify(bones[inside], y[inside], rgb[inside], keeper=True)
        filled[gy[inside], gx[inside]] = True

    # 島の外側へ少し広げる（ミップマップで色がにじまないように）
    for target in (region, keeper_region):
        filled_here = filled.copy()
        for _ in range(5):
            pad = np.pad(target, 1, mode='edge')
            pad_f = np.pad(filled_here, 1, mode='constant')
            grow = (~filled_here) & pad_f[1:-1, 1:-1] & (
                (pad[:-2, 1:-1] != pad[1:-1, 1:-1]) | (pad[2:, 1:-1] != pad[1:-1, 1:-1]) |
                (pad[1:-1, :-2] != pad[1:-1, 1:-1]) | (pad[1:-1, 2:] != pad[1:-1, 1:-1]))
            target[grow] = pad[1:-1, 1:-1][grow]
            filled_here |= grow

    # 縫い目などで色判定から漏れた細い線（ID 0）を、まわりの部位で埋める
    def close_holes(target):
        for _ in range(4):
            for shift_y, shift_x in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                rolled = np.roll(np.roll(target, shift_y, axis=0), shift_x, axis=1)
                fill = (target == 0) & (rolled != 0)
                target[fill] = rolled[fill]
        return target

    close_holes(region)
    close_holes(keeper_region)

    Image.fromarray((region * 20).astype(np.uint8), mode='L').save(args.out)
    Image.fromarray((keeper_region * 20).astype(np.uint8), mode='L').save(args.keeper_out)
    print('wrote', args.out, args.keeper_out)
    for name, rid in ID.items():
        print(f'  {name:7s} {int((region == rid).sum()):8d} texels')

    if args.preview:
        data = base_np.copy()
        colors = {
            ID['shirt']: args.shirt, ID['shorts']: args.shorts, ID['socks']: args.socks,
            ID['boots']: args.boots, ID['accent']: args.accent, ID['skin']: args.skin,
        }
        out = data.copy()
        for rid, hexcolor in colors.items():
            sel = region == rid
            if not sel.any():
                continue
            rgb = np.array([int(hexcolor[i:i + 2], 16) for i in (1, 3, 5)], dtype=float)
            luma = (data[sel] @ np.array([0.299, 0.587, 0.114]))
            mean = luma.mean() or 128.0
            shade = np.clip(1 + (luma / mean - 1) * 0.55, 0.55, 1.3)
            out[sel] = np.clip(rgb[None, :] * shade[:, None], 0, 255)
        Image.fromarray(out.astype(np.uint8)).save(args.preview)
        print('wrote preview', args.preview)


if __name__ == '__main__':
    main()
