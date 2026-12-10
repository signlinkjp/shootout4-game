#!/usr/bin/env python3
"""Mixamo FBX -> lightweight JSON animation clip for the IAI!! 3D stage.

Reads a binary FBX (7.x) as exported by Mixamo, walks the model hierarchy and
the baked rotation/translation curves, and writes a small JSON clip that the
browser plays on the Grab3D skeleton:

    {
      "name": "idle", "fps": 30, "duration": 2.0,
      "bones": { "Hips": [x,y,z,w, x,y,z,w, ...], ... },   # per frame
      "hips":  [[x,y,z], ...],                              # metres, from rest
      "ok": true
    }

Retarget: for every bone we keep the animated *world* rotation relative to that
bone's own rest world rotation,

    D = inverse(RestWorld) * AnimWorld

so the clip is independent of the source (Mixamo, T-pose, cm) rig. The browser
applies the same D on top of the Grab3D A-pose rest (`q = Rest * D`, then to the
bone's local frame in hierarchy order), which is the swing/twist transfer: the
swing (perpendicular) and the twist (about the bone) both land unchanged in the
target's own rest frame. Hips translation is converted to metres.
"""
import json
import math
import re
import struct
import sys
import zlib

import numpy as np

FBX_TIME = 46186158000.0  # FBX ticks per second


# ---------------------------------------------------------------------------
# FBX binary reader
# ---------------------------------------------------------------------------

def _read_prop(buf, off, typ):
    if typ == b'Y':
        return struct.unpack_from('<h', buf, off)[0], off + 2
    if typ == b'C':
        return bool(buf[off]), off + 1
    if typ == b'I':
        return struct.unpack_from('<i', buf, off)[0], off + 4
    if typ == b'F':
        return struct.unpack_from('<f', buf, off)[0], off + 4
    if typ == b'D':
        return struct.unpack_from('<d', buf, off)[0], off + 8
    if typ == b'L':
        return struct.unpack_from('<q', buf, off)[0], off + 8
    if typ in (b'S', b'R'):
        ln = struct.unpack_from('<I', buf, off)[0]
        raw = buf[off + 4:off + 4 + ln]
        return (raw.decode('utf8', 'replace') if typ == b'S' else raw), off + 4 + ln
    if typ in (b'f', b'd', b'l', b'i', b'b'):
        n, enc, clen = struct.unpack_from('<III', buf, off)
        off += 12
        raw = buf[off:off + clen]
        off += clen
        if enc == 1:
            raw = zlib.decompress(raw)
        dt = {b'f': '<f', b'd': '<d', b'l': '<q', b'i': '<i', b'b': '?'}[typ]
        return np.frombuffer(raw, dtype=np.dtype(dt), count=n), off
    raise ValueError('unknown FBX property type %r' % typ)


class Node:
    __slots__ = ('name', 'props', 'children')

    def __init__(self, name):
        self.name = name
        self.props = []
        self.children = []

    def find(self, name):
        return [c for c in self.children if c.name == name]

    def first(self, name):
        for c in self.children:
            if c.name == name:
                return c
        return None


def parse_fbx(path):
    buf = open(path, 'rb').read()
    if not buf.startswith(b'Kaydara FBX Binary'):
        raise ValueError('not a binary FBX: %s' % path)
    ver = struct.unpack_from('<I', buf, 23)[0]
    big = ver >= 7500
    null_len = 25 if big else 13

    def read_node(off):
        fmt = '<QQQ' if big else '<III'
        end, nprops, plen = struct.unpack_from(fmt, buf, off)
        head = 24 if big else 12
        if end == 0:
            return None, off + null_len
        nlen = buf[off + head]
        name = buf[off + head + 1:off + head + 1 + nlen].decode('ascii', 'replace')
        off += head + 1 + nlen
        props_end = off + plen
        node = Node(name)
        for _ in range(nprops):
            typ = buf[off:off + 1]
            try:
                v, off = _read_prop(buf, off + 1, typ)
            except Exception as err:
                raise ValueError('bad property in %r at %d (type %r): %s' % (name, off, typ, err))
            node.props.append(v)
        off = props_end
        while off < end:
            child, off = read_node(off)
            if child is not None:
                node.children.append(child)
        return node, end

    root = Node('')
    off = 27
    while off + null_len <= len(buf):
        node, off = read_node(off)
        if node is None:
            break
        root.children.append(node)
    return root, ver


# ---------------------------------------------------------------------------
# small quaternion helpers (x, y, z, w)
# ---------------------------------------------------------------------------

def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ])


def qinv(q):
    x, y, z, w = q
    return np.array([-x, -y, -z, w])


def qnorm(q):
    n = math.sqrt(float(q @ q))
    if n < 1e-12:
        return np.array([0.0, 0.0, 0.0, 1.0])
    return q / n


def euler_deg(x, y, z, order='XYZ'):
    """FBX euler (degrees, default order XYZ) -> quaternion."""
    rx, ry, rz = math.radians(x), math.radians(y), math.radians(z)
    cx, sx = math.cos(rx / 2), math.sin(rx / 2)
    cy, sy = math.cos(ry / 2), math.sin(ry / 2)
    cz, sz = math.cos(rz / 2), math.sin(rz / 2)
    qx = np.array([sx, 0, 0, cx])
    qy = np.array([0, sy, 0, cy])
    qz = np.array([0, 0, sz, cz])
    q = {'X': qx, 'Y': qy, 'Z': qz}
    seq = list(order)
    out = np.array([0.0, 0.0, 0.0, 1.0])
    for axis in seq:          # first axis is applied first (right-most product)
        out = qmul(q[axis], out)
    return qnorm(out)


def qrot(q, v):
    x, y, z, w = q
    qv = np.array([x, y, z])
    t = 2 * np.cross(qv, v)
    return v + w * t + np.cross(qv, t)


# ---------------------------------------------------------------------------
# models, curves, connections
# ---------------------------------------------------------------------------

def _pp70(model):
    """Properties70 -> {name: value/values}"""
    out = {}
    p70 = model.first('Properties70')
    if not p70:
        return out
    for p in p70.children:
        if p.name != 'P' or len(p.props) < 5:
            continue
        key = p.props[0]
        vals = p.props[4:]
        out[key] = vals[0] if len(vals) == 1 else vals
    return out


def read_scene(path):
    root, ver = parse_fbx(path)
    objs = root.first('Objects')
    conn = root.first('Connections')

    models = {}
    for m in objs.find('Model'):
        mid = m.props[0]
        name = m.props[1].split('\x00')[0]
        # Mixamo の書き出しによって接頭辞の数字が変わる（mixamorig: / mixamorig5:
        # / mixamorig2: …）。数字付きでも同じ骨格なので、まとめて外す。
        name = re.sub(r'^mixamorig\d*:', '', name)
        props = _pp70(m)
        models[mid] = {'id': mid, 'name': name, 'props': props}
    by_name = {m['name']: m for m in models.values()}

    # OO: child -> parent (models), OP: curve node -> model property
    parent = {}
    for c in conn.children:
        if c.props[0] == 'OO':
            child, par = c.props[1], c.props[2]
            if child in models and par in models:
                parent[child] = par

    acn_model = {}
    for c in conn.children:
        if c.props[0] == 'OP' and len(c.props) >= 4:
            child, par, prop = c.props[1], c.props[2], c.props[3]
            if par in models and not isinstance(prop, bytes):
                acn_model[child] = (par, prop)

    curves = {}
    for ac in objs.find('AnimationCurve'):
        cid = ac.props[0]
        times = vals = None
        for ch in ac.children:
            if ch.name == 'KeyTime':
                times = ch.props[0]
            elif ch.name == 'KeyValueFloat':
                vals = ch.props[0]
        if times is None or vals is None:
            continue
        curves[cid] = (np.asarray(times, dtype=np.float64) / FBX_TIME, np.asarray(vals, dtype=np.float64))

    # OP: curve -> curve node, property d|X / d|Y / d|Z
    channels = {}   # model id -> {'R': {'X': curve, ...}, 'T': {...}}
    for c in conn.children:
        if c.props[0] == 'OP' and len(c.props) >= 4:
            child, par, prop = c.props[1], c.props[2], c.props[3]
            if child not in curves or par not in acn_model:
                continue
            mid, kind = acn_model[par]
            ch = prop.split('|')[-1]
            group = 'R' if kind == 'Lcl Rotation' else 'T' if kind == 'Lcl Translation' else None
            if not group:
                continue
            channels.setdefault(mid, {}).setdefault(group, {})[ch] = curves[child]
    return models, by_name, parent, channels


def rest_local(model):
    """Rest local rotation (PreRotation ∘ Lcl Rotation) and translation."""
    p = model['props']
    pre = p.get('PreRotation', [0, 0, 0])
    rot = p.get('Lcl Rotation', [0, 0, 0])
    order = p.get('RotationOrder', 0)
    q = qmul(euler_deg(*[float(v) for v in pre]), euler_deg(*[float(v) for v in rot]))
    t = np.array([float(v) for v in p.get('Lcl Translation', [0, 0, 0])])
    return qnorm(q), t


def names_channel(channels, mid, group):
    """Take a group's X/Y/Z curves and resample them on a common time grid."""
    ch = channels.get(mid, {}).get(group)
    if not ch:
        return None
    xs = ch.get('X')
    if xs is None:
        return None
    t0, t1 = float(xs[0][0]), float(xs[0][-1])
    step = 1.0 / 30.0
    n = int(round((t1 - t0) / step)) + 1
    grid = t0 + np.arange(n) * step
    cols = []
    for axis in ('X', 'Y', 'Z'):
        c = ch.get(axis, xs)
        cols.append(np.interp(grid, c[0], c[1]))
    return grid, np.stack(cols, axis=1)


# ---------------------------------------------------------------------------
# convert
# ---------------------------------------------------------------------------

def convert(path, name=None, bones_filter=None):
    models, by_name, parent, channels = read_scene(path)

    # hierarchical order (root first)
    order = []
    def walk(mid):
        order.append(mid)
        for cid, pid in parent.items():
            if pid == mid:
                walk(cid)
    roots = [m for m in models if m not in parent]
    for r in roots:
        walk(r)

    # sample every animated channel on the 30 fps grid of the *animation*
    anim_ids = set(channels.keys())
    grids = {}
    for mid in anim_ids:
        g = names_channel(channels, mid, 'R')
        if g:
            grids[mid] = g
    if not grids:
        raise ValueError('no rotation curves in %s' % path)
    # one common grid: the longest curve of the file
    longest = max(grids.values(), key=lambda g: len(g[0]))
    t0, t1 = float(longest[0][0]), float(longest[0][-1])
    step = 1.0 / 30.0
    n = int(round((t1 - t0) / step)) + 1
    times = t0 + np.arange(n) * step

    def sample(mid, group):
        ch = channels.get(mid, {}).get(group)
        if not ch:
            return None
        base = ch.get('X') or ch.get('Y') or ch.get('Z')
        cols = []
        for axis in ('X', 'Y', 'Z'):
            c = ch.get(axis)
            cols.append(np.interp(times, c[0], c[1]) if c is not None else np.zeros(n))
        return np.stack(cols, axis=1)

    # world rest + world animated rotations
    rest_world = {}
    rest_world_pos = {}
    anim_world = {mid: [None] * n for mid in order}
    anim_world_pos = {mid: [None] * n for mid in order}

    for mid in order:
        m = models[mid]
        q_local_rest, t_local = rest_local(m)
        p = parent.get(mid)
        qpar_rest = rest_world.get(p, np.array([0.0, 0.0, 0.0, 1.0]))
        rest_world[mid] = qnorm(qmul(qpar_rest, q_local_rest))
        ppar_rest = rest_world_pos.get(p, np.zeros(3))
        rest_world_pos[mid] = ppar_rest + qrot(qpar_rest, t_local)

        pre = np.array([float(v) for v in m['props'].get('PreRotation', [0, 0, 0])])
        q_pre = euler_deg(*pre)
        rot = sample(mid, 'R')
        trans = sample(mid, 'T')
        for i in range(n):
            if rot is not None:
                q_anim_local = qmul(q_pre, euler_deg(*[float(v) for v in rot[i]]))
            else:
                q_anim_local = q_local_rest
            qpar = anim_world[p][i] if p is not None else np.array([0.0, 0.0, 0.0, 1.0])
            anim_world[mid][i] = qnorm(qmul(qpar, q_anim_local))
            tl = trans[i] if trans is not None else t_local
            ppar = anim_world_pos[p][i] if p is not None else np.zeros(3)
            anim_world_pos[mid][i] = ppar + qrot(qpar, np.array([float(v) for v in tl]))

    # rest bone direction (bone -> first child) in the source's world, used by
    # the browser to line the clip's swing up with the Grab3D A-pose
    children_of = {}
    for cid, pid in parent.items():
        children_of.setdefault(pid, []).append(cid)
    rest_dir = {}
    for mid in order:
        # the bone's own +Y (Mixamo and Grab3D both run the bone down local Y);
        # the first child is not reliable (Mixamo's Hips' first child is the
        # spine, Grab3D's is a leg)
        rest_dir[mid] = qrot(rest_world[mid], np.array([0.0, 1.0, 0.0]))

    out_bones = {}
    for mid in order:
        m = models[mid]
        nm = m['name']
        if bones_filter and nm not in bones_filter:
            continue
        if nm not in TARGET_BONES:
            continue
        inv_rest = qinv(rest_world[mid])
        flat = []
        prev = None
        for i in range(n):
            d = qnorm(qmul(anim_world[mid][i], inv_rest))
            if prev is not None and float(d @ prev) < 0:
                d = -d
            prev = d
            flat.extend([round(float(v), 4) for v in d])
        entry = {
            'd': flat,                                    # world-space delta, per frame
            'q': [round(float(v), 4) for v in rest_world[mid]],   # source rest orientation
        }
        if rest_dir[mid] is not None:
            entry['dir'] = [round(float(v), 4) for v in rest_dir[mid]]

        out_bones[TARGET_BONES[nm]] = entry

    # hips translation, metres, relative to the rest hips position
    hips = by_name.get('Hips')
    hips_series = None
    if hips:
        mid = hips['id']
        rest_pos = rest_world_pos[mid]
        hips_series = []
        for i in range(n):
            d = (anim_world_pos[mid][i] - rest_pos) / 100.0   # cm -> m
            hips_series.append([round(float(d[0]), 4), round(float(d[1]), 4), round(float(d[2]), 4)])

    return {
        'name': name or 'clip',
        'hipsRest': round(float(rest_world_pos[by_name['Hips']['id']][1]) / 100.0, 4) if 'Hips' in by_name else None,
        'fps': 30,
        'duration': round((t1 - t0), 4),
        'frames': n,
        'bones': out_bones,
        'hips': hips_series,
    }


# Grab3D (Meshy) skeleton names, keyed by the Mixamo bone name.
TARGET_BONES = {
    'Hips': 'Hips',
    'Spine': 'Spine',
    'Spine1': 'Spine01',
    'Spine2': 'Spine02',
    'Neck': 'neck',
    'Head': 'Head',
    'LeftShoulder': 'LeftShoulder',
    'LeftArm': 'LeftArm',
    'LeftForeArm': 'LeftForeArm',
    'LeftHand': 'LeftHand',
    'RightShoulder': 'RightShoulder',
    'RightArm': 'RightArm',
    'RightForeArm': 'RightForeArm',
    'RightHand': 'RightHand',
    'LeftUpLeg': 'LeftUpLeg',
    'LeftLeg': 'LeftLeg',
    'LeftFoot': 'LeftFoot',
    'LeftToeBase': 'LeftToeBase',
    'RightUpLeg': 'RightUpLeg',
    'RightLeg': 'RightLeg',
    'RightFoot': 'RightFoot',
    'RightToeBase': 'RightToeBase',
}


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    src, dst = sys.argv[1], sys.argv[2]
    name = None
    if '--name' in sys.argv:
        name = sys.argv[sys.argv.index('--name') + 1]
    clip = convert(src, name)
    with open(dst, 'w') as f:
        json.dump(clip, f, separators=(',', ':'))
    print('wrote %s: %s frames, %.2fs, %d bones, %.1f KB' % (
        dst, clip['frames'], clip['duration'], len(clip['bones']),
        len(json.dumps(clip)) / 1024))
    return 0


if __name__ == '__main__':
    sys.exit(main())
