/**
 * SHOOTOUT 4 — Mixamo モーションの載せ替え（リターゲット）
 *
 * tools/fbx2clip.py が Mixamo の FBX を軽量 JSON クリップに変換する。
 * クリップの各ボーンは
 *   d   … そのボーンが元の休み姿勢から受けた「世界空間の回転差」 q_anim * inverse(q_rest)
 *   q   … 変換元（Mixamo）での休み姿勢の向き
 *   dir … 変換元での休み姿勢のボーン方向（+Y が骨の向き）
 * を持っている。こちらのモデル（24ボーン・Mixamo 準拠の名前）は T ポーズで
 * ボーンのロールも違うため、ローカルのクォータニオンをそのままコピーすると
 * 手足が数十度ずれる。そこでボーンごとに「向き（スイング）」を合わせ、
 * 「ひねり（ツイスト）」を本人の軸まわりに足す。
 *
 * すべてモデル自身の空間で行う（選手の向きは root の rotation.y が決める）。
 * 親から順に歩くので、親はすでにポーズ済み。
 */

import * as THREE from '../../vendor/three.module.min.js';

export const CATEGORY = {
  Hips: 'torso', Spine: 'torso', Spine01: 'torso', Spine02: 'torso',
  neck: 'head', Head: 'head',
  LeftShoulder: 'arms', RightShoulder: 'arms', LeftArm: 'arms', RightArm: 'arms',
  LeftForeArm: 'arms', RightForeArm: 'arms', LeftHand: 'arms', RightHand: 'arms',
  LeftUpLeg: 'legs', LeftLeg: 'legs', LeftFoot: 'legs', LeftToeBase: 'legs',
  RightUpLeg: 'legs', RightLeg: 'legs', RightFoot: 'legs', RightToeBase: 'legs',
};

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** モデル自身の空間での、各ボーンの休み姿勢の向き・位置（モデルごとに1回計算） */
export function restWorld(rig) {
  if (rig._restWorld) return rig._restWorld;
  const { bones, rest, root } = rig;
  const q = new Map();
  const dir = new Map();
  const pos = new Map();
  const order = [];
  const visit = (obj, parentQ, parentP) => {
    for (const child of obj.children) {
      if (child.isBone) {
        const r = rest[child.name];
        const restQ = r ? r.q : child.quaternion;
        const restP = r ? r.p : child.position;
        const wq = parentQ.clone().multiply(restQ);
        const wp = parentP.clone().add(restP.clone().applyQuaternion(parentQ));
        q.set(child.name, wq);
        pos.set(child.name, wp);
        order.push(child.name);
        visit(child, wq, wp);
      } else {
        visit(child, parentQ, parentP);
      }
    }
  };
  visit(root, new THREE.Quaternion(), new THREE.Vector3());
  for (const name of order) {
    /* ボーンの +Y が骨の向き（Mixamo もこのモデルも同じ） */
    dir.set(name, new THREE.Vector3(0, 1, 0).applyQuaternion(q.get(name)).normalize());
  }
  rig._restWorld = { q, dir, pos, order };
  return rig._restWorld;
}

function deltaAt(clip, entry, t, out) {
  const d = entry.d;
  const frames = clip.frames;
  const fps = clip.fps || 30;
  let f = t * fps;
  if (f < 0) f = 0;
  if (f > frames - 1) f = frames - 1;
  const i0 = Math.floor(f);
  const i1 = Math.min(frames - 1, i0 + 1);
  const k = f - i0;
  const a = i0 * 4;
  out.set(d[a], d[a + 1], d[a + 2], d[a + 3]);
  if (k > 0.0001) {
    const b = i1 * 4;
    _qb.set(d[b], d[b + 1], d[b + 2], d[b + 3]);
    out.slerp(_qb, k);
  }
  return out;
}

/**
 * クリップで rig をポーズする。resetPose(rig) のあとに呼ぶ。
 *   opts.weight  0..1 全体のブレンド
 *   opts.groups  { torso, head, arms, legs } の倍率（torso/head は既定1）
 *   opts.hips    クリップの腰の移動（メートル）を返す
 *   opts.hipsScale 腰の移動の倍率（{x,y,z} か数値）
 *   opts.yaw     クリップの世界をモデルの世界へ回す角度（ラジアン）
 */
export function applyClip(rig, clip, t, opts = {}) {
  if (!clip) return null;
  const { bones } = rig;
  const rest = restWorld(rig);
  const wMaster = opts.weight == null ? 1 : opts.weight;
  const groups = Object.assign({ torso: 1, head: 1, arms: 0, legs: 0 }, opts.groups || {});
  const rootWorld = new Map();
  const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), opts.yaw || 0);
  const yawInv = yawQ.clone().invert();

  for (const name of rest.order) {
    const bone = bones[name];
    if (!bone) continue;
    const parentWorld = bone.parent && bone.parent.isBone && rootWorld.has(bone.parent.name)
      ? rootWorld.get(bone.parent.name)
      : new THREE.Quaternion();
    const restQ = rest.q.get(name);
    const entry = clip.bones[name];
    const cat = CATEGORY[name] || 'torso';
    const w = Math.min(1, Math.max(0, (groups[cat] == null ? 1 : groups[cat]) * wMaster));
    if (!entry || w <= 0.0001) {
      rootWorld.set(name, parentWorld.clone().multiply(bone.quaternion));
      continue;
    }
    deltaAt(clip, entry, t, _qa);
    const dq = yawQ.clone().multiply(_qa).multiply(yawInv);   // クリップの世界 → モデルの軸
    let target;
    const srcDir = entry.dir;
    const ourDir = rest.dir.get(name);
    if (opts.mode === 'local' && entry.q) {
      const qSrcRest = new THREE.Quaternion(entry.q[0], entry.q[1], entry.q[2], entry.q[3]);
      const dl = qSrcRest.clone().invert().multiply(dq).multiply(qSrcRest);
      target = restQ.clone().multiply(dl);
    } else if (cat === 'head') {
      /*
       * 首・頭は「骨の向き」で合わせない。
       * このモデルの Head ボーンは休み姿勢の +Y が頭の真上ではなく顔の方向へ
       * 大きく傾いていて（約50度）、向きを合わせるスイングをかけると首が
       * 折れて上を向いてしまう。頭は休み姿勢の向きを保ったまま、Mixamo 側の
       * 世界の回転差（うなずき・顔の振り）だけを乗せる。
       */
      target = dq.clone().multiply(restQ);
    } else if (srcDir && ourDir && entry.q) {
      /* スイング + ロール: こちらの骨を元の骨が向く先へ向け、自分の軸まわりに回す */
      const dS0 = _v2.set(srcDir[0], srcDir[1], srcDir[2]).applyQuaternion(yawQ).normalize();
      const dS1 = dS0.clone().applyQuaternion(dq).normalize();
      const swing = new THREE.Quaternion().setFromUnitVectors(_v1.copy(ourDir).normalize(), dS1);
      target = swing.multiply(restQ);
      const twist = opts.twist == null ? 1 : opts.twist;
      if (opts.mode !== 'swingOnly' && twist > 0.001) {
        const swingSrc = new THREE.Quaternion().setFromUnitVectors(dS0, dS1);
        const tq = swingSrc.clone().invert().multiply(dq);          // 元の純粋なひねり
        const ang = 2 * Math.atan2(tq.y, tq.w);                      // 元の骨軸まわり
        const roll = new THREE.Quaternion().setFromAxisAngle(dS1, ang * twist);
        target = roll.multiply(target);
      }
    } else if (srcDir && ourDir) {
      _v1.copy(ourDir).normalize();
      _v2.set(srcDir[0], srcDir[1], srcDir[2]).applyQuaternion(yawQ).normalize();
      const fix = new THREE.Quaternion().setFromUnitVectors(_v1, _v2);
      target = dq.clone().multiply(fix).multiply(restQ);
    } else {
      target = dq.clone().multiply(restQ);
    }
    const qLocal = parentWorld.clone().invert().multiply(target);
    if (w >= 0.9999) bone.quaternion.copy(qLocal);
    else bone.quaternion.copy(bone.quaternion.clone().slerp(qLocal, w));
    rootWorld.set(name, parentWorld.clone().multiply(bone.quaternion));
  }
  rig.root.updateMatrixWorld(true);

  if (opts.hips && clip.hips) {
    const frames = clip.frames;
    const f = Math.max(0, Math.min(frames - 1, t * (clip.fps || 30)));
    const i0 = Math.floor(f);
    const i1 = Math.min(frames - 1, i0 + 1);
    const k = f - i0;
    const a = clip.hips[i0];
    const b = clip.hips[i1];
    const s = opts.hipsScale == null ? 1 : opts.hipsScale;
    const sx = typeof s === 'number' ? s : (s.x == null ? 1 : s.x);
    const sy = typeof s === 'number' ? s : (s.y == null ? 1 : s.y);
    const sz = typeof s === 'number' ? s : (s.z == null ? 1 : s.z);
    const p = new THREE.Vector3(
      (a[0] + (b[0] - a[0]) * k) * sx,
      (a[1] + (b[1] - a[1]) * k) * sy,
      (a[2] + (b[2] - a[2]) * k) * sz,
    );
    return p.applyQuaternion(yawQ);
  }
  return null;
}

/** ボーンがクリップの向きから何度ずれているか（ラボ用の確認） */
export function clipError(rig, clip, t) {
  const rest = restWorld(rig);
  const out = {};
  for (const name of rest.order) {
    const entry = clip.bones[name];
    if (!entry || !entry.dir) continue;
    const bone = rig.bones[name];
    deltaAt(clip, entry, t, _qa);
    const want = new THREE.Vector3(entry.dir[0], entry.dir[1], entry.dir[2]).applyQuaternion(_qa).normalize();
    const got = new THREE.Vector3(0, 1, 0).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())).normalize();
    out[name] = Math.round(THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.max(-1, got.dot(want))))));
  }
  return out;
}

/* ------------------------------------------------------------------ *\
 * 左右反転（左利きのキッカー）
 *   x = 0 の平面で鏡映すると、回転 q=(x,y,z,w) は (x,-y,-z,w) になり、
 *   左右のボーンの名前を入れ替えれば「左足で蹴る」同じモーションになる。
 * ------------------------------------------------------------------ */

const MIRROR_NAME = {
  LeftShoulder: 'RightShoulder', RightShoulder: 'LeftShoulder',
  LeftArm: 'RightArm', RightArm: 'LeftArm',
  LeftForeArm: 'RightForeArm', RightForeArm: 'LeftForeArm',
  LeftHand: 'RightHand', RightHand: 'LeftHand',
  LeftUpLeg: 'RightUpLeg', RightUpLeg: 'LeftUpLeg',
  LeftLeg: 'RightLeg', RightLeg: 'LeftLeg',
  LeftFoot: 'RightFoot', RightFoot: 'LeftFoot',
  LeftToeBase: 'RightToeBase', RightToeBase: 'LeftToeBase',
};

const _mirrored = new WeakMap();

/** クリップの左右反転版（同じクリップには1回だけ作る）。 */
export function mirrorClip(clip) {
  if (!clip) return clip;
  if (_mirrored.has(clip)) return _mirrored.get(clip);
  const out = { ...clip, name: `${clip.name || 'clip'}_mirror`, bones: {} };
  for (const [name, entry] of Object.entries(clip.bones)) {
    const target = MIRROR_NAME[name] || name;
    const d = entry.d.slice();
    const q = entry.q ? entry.q.slice() : null;
    const dir = entry.dir ? entry.dir.slice() : null;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 1] = -d[i + 1];
      d[i + 2] = -d[i + 2];
    }
    if (q) { q[1] = -q[1]; q[2] = -q[2]; }
    if (dir) dir[0] = -dir[0];
    out.bones[target] = { ...entry, d, q, dir };
  }
  if (clip.hips) out.hips = clip.hips.map(([x, y, z]) => [-x, y, z]);
  _mirrored.set(clip, out);
  return out;
}

/** 全ボーンを休み姿勢（T ポーズ）へ戻す */
export function resetRig(rig) {
  const { bones, rest } = rig;
  for (const name in bones) {
    bones[name].quaternion.copy(rest[name].q);
    bones[name].position.copy(rest[name].p);
  }
  rig.root.updateMatrixWorld(true);
}

const _cache = new Map();

export async function loadClips(url) {
  if (_cache.has(url)) return _cache.get(url);
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error('clips ' + r.status + ' ' + url);
    return r.json();
  });
  _cache.set(url, p);
  return p;
}
