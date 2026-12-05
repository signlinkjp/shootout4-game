#!/usr/bin/env python3
"""部位マップの診断: 脚の頂点がどの ID のテクセルを指しているか数える"""
import importlib.util
import sys
import numpy as np
from PIL import Image

spec = importlib.util.spec_from_file_location('bkr', 'tools/build-kit-regions.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

js, bin_ = m.load_glb('tools/models/player-plain.glb')
prim = js['meshes'][0]['primitives'][0]
pos = m.read_accessor(js, bin_, prim['attributes']['POSITION'])
uv = m.read_accessor(js, bin_, prim['attributes']['TEXCOORD_0'])
joints = m.read_accessor(js, bin_, prim['attributes']['JOINTS_0']).astype(int)
w = m.read_accessor(js, bin_, prim['attributes']['WEIGHTS_0'])
names = [js['nodes'][j].get('name') for j in js['skins'][0]['joints']]
dom = np.array(names, dtype=object)[joints[np.arange(len(joints)), w.argmax(axis=1)]]

region = np.asarray(Image.open('assets/models/kit-region.png')).astype(int)
size = region.shape[1]
cols = np.clip((uv * (size - 1)).astype(int), 0, size - 1)
ids = np.round(region[cols[:, 1], cols[:, 0]] / 20).astype(int)

bands = [(0.45, 0.55, 'knee'), (0.55, 0.70, 'low thigh'), (0.70, 0.85, 'upper thigh')]
for lo, hi, label in bands:
    for bone in ('LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'):
        sel = (dom == bone) & (pos[:, 1] >= lo) & (pos[:, 1] < hi)
        if sel.sum() == 0:
            continue
        vals, counts = np.unique(ids[sel], return_counts=True)
        total = counts.sum()
        desc = ' '.join(f'{int(v)}:{int(c)}({c * 100 // total}%)' for v, c in zip(vals, counts))
        print(f'{label:12s} {bone:12s} n={total:4d}  {desc}')
    print()
