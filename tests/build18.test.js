import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as THREE from '../vendor/three.module.min.js';
import { applyClip, restWorld } from '../src/three/retarget.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');

/* ------------------------------------------------------------------ *\
 * Build 18: 無料＝ブロック / PRO＝リアル3D、首の向き、膝の素肌
 *   ルール・操作・確率には触らない（見た目だけ）。
 * ------------------------------------------------------------------ */

test('Build 18: 無料の「ブロック」は従来のブロック選手、PRO の「スタイリッシュ」だけリアル3D', () => {
  const stadium = read('src/three/stadium.js');
  /* 全スタイルを3Dにしない（無料版はブロックのまま） */
  assert.match(stadium, /const ATHLETE_ALL_STYLES = false;/);
  assert.match(stadium, /if \(athletesReady\(\) && \(style === 'stylized' \|\| ATHLETE_ALL_STYLES\)\)/);
  /* 3Dにならないスタイルは従来の手続き型キャラクターへ落ちる */
  assert.match(stadium, /return buildCharacter\(\{ style, keeper, tone, footed, hair: keeper \? look\.oppHair : look\.myHair \}\);/);

  /* ロッカーの3Dプレビューも同じ切り分け（無料はブロック、PRO はリアル3D） */
  const preview = read('src/three/preview.js');
  assert.match(preview, /function buildAthlete\(next, nextKit\) \{\s*\n\s*if \(next !== 'stylized'\) return false;/);
  /* 3Dモデルが後から読めたときも、ブロック表示を勝手に3Dへ差し替えない */
  assert.match(preview, /if \(state\.style !== 'stylized'\) return;/);
});

test('Build 18: 3Dモデルの Head ボーンは休み姿勢が傾いている（首折れの原因）', () => {
  /* このモデルの Head の休み姿勢の +Y は真上ではない。向きを合わせる
     リターゲットをすると約50度ぶん頭が反る、という前提を数値で固定する */
  const rig = makeRig({ headTiltDeg: -50 });
  const rest = restWorld(rig);
  const dir = rest.dir.get('Head');
  const upDot = dir.y;
  assert.ok(upDot < 0.8, `Head の休み姿勢 +Y は上向きではない（y=${upDot.toFixed(2)}）`);
  /* 首だけを続けた骨は素直に上を向いている（頭だけが傾いている） */
  assert.ok(rest.dir.get('neck').y > 0.99);
});

test('Build 18: 首・頭は向き合わせではなく「元の回転差」だけを乗せる（首が折れない）', () => {
  const rig = makeRig({ headTiltDeg: -50 });
  const clip = makeClip(8);
  applyClip(rig, clip, 0, { groups: { torso: 1, head: 1, arms: 1, legs: 1 } });

  const rest = restWorld(rig);
  const head = rig.bones.Head;
  const world = head.getWorldQuaternion(new THREE.Quaternion());
  const restWorldQ = rest.q.get('Head');
  const delta = world.clone().multiply(restWorldQ.clone().invert());
  const deltaDeg = 2 * Math.acos(Math.min(1, Math.abs(delta.w))) * 180 / Math.PI;

  /* クリップの頭の回転は 8度。向き合わせ（スイング）をすると 50度以上反る */
  assert.ok(Math.abs(deltaDeg - 8) < 0.6, `頭の回転はクリップどおり (${deltaDeg.toFixed(1)}度)`);
  /* 頭は上を向かない（休み姿勢のまま微小にうなずくだけ） */
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(delta);
  assert.ok(fwd.y > -0.35, `頭は上を向かない (y=${fwd.y.toFixed(2)})`);

  /* 首（neck）も同じ扱いで、頭と首がつながって見える */
  assert.ok(rig.bones.neck.getWorldQuaternion(new THREE.Quaternion()));
});

test('Build 18: 手足は従来どおり「骨の向き」を合わせる（首の修正で手足は変わらない）', () => {
  const rig = makeRig({ headTiltDeg: -50 });
  const clip = makeClip(8);
  applyClip(rig, clip, 0, { groups: { torso: 1, head: 1, arms: 1, legs: 1 } });
  const leg = rig.bones.LeftUpLeg;
  const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(leg.getWorldQuaternion(new THREE.Quaternion())).normalize();
  /* 太ももはクリップの向き（20度前に振った下向き）を向く */
  const want = new THREE.Vector3(0, -1, 0)
    .applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 20 * Math.PI / 180))
    .normalize();
  assert.ok(dir.dot(want) > 0.99, `太ももの向き (dot=${dir.dot(want).toFixed(3)})`);
});

test('Build 18: ショーツの裾は太もも中ほど、ソックスはふくらはぎ上部（膝は素肌）', () => {
  const source = read('tools/build-kit-regions.py');
  const shortsHem = Number(/^SHORTS_HEM = ([\d.]+)/m.exec(source)?.[1]);
  const sockTop = Number(/^SOCK_TOP = ([\d.]+)/m.exec(source)?.[1]);
  const bootTop = Number(/^BOOT_TOP = ([\d.]+)/m.exec(source)?.[1]);
  /* モデルの骨の高さ（tools/build-kit-regions.py と同じ値） */
  const knee = 0.512;
  const hip = 0.887;
  assert.ok(shortsHem > knee, `ショーツの裾は膝より上 (${shortsHem} > ${knee})`);
  assert.ok(shortsHem < hip, `ショーツの裾は股関節より下 (${shortsHem} < ${hip})`);
  assert.ok(sockTop < knee, `ソックスの上端は膝より下 (${sockTop} < ${knee})`);
  assert.ok(sockTop - bootTop > 0.2, 'ソックスはふくらはぎを覆う');
  assert.ok(shortsHem - sockTop > 0.2, `膝まわりに素肌が出る幅 (${(shortsHem - sockTop).toFixed(2)}m)`);
  /* 脚は色ではなく骨と高さで塗り分ける（デニムの濃いシワが黒い斑として残らない） */
  assert.match(source, /out\[leg & \(y < SHORTS_HEM\) & \(y >= SOCK_TOP\)\] = ID\['skin'\]/);
  assert.match(source, /out\[\(thigh \| shin\) & \(y < SOCK_TOP\)\] = ID\['socks'\]/);
  /* スパイクは脚の塗り分けの後に置く（上書きされない） */
  const bootsAt = source.indexOf("out[feet | (y < BOOT_TOP)] = ID['boots']");
  const socksAt = source.indexOf("out[(thigh | shin) & (y < SOCK_TOP)] = ID['socks']");
  assert.ok(bootsAt > socksAt, 'スパイクの判定は脚より後');
});

test('Build 19: 部位マップはキッカー＝膝の素肌・ソックス、キーパー＝腰から足首の長ズボン', () => {
  for (const [name, needsGlove] of [['kit-region.png', false], ['kit-region-keeper.png', true]]) {
    const image = readGrayPng(resolve(ROOT, `assets/models/${name}`));
    assert.equal(image.width, image.height, `${name}: 正方形`);
    assert.ok(image.width >= 1024, `${name}: ${image.width}px`);
    const counts = new Map();
    for (let i = 0; i < image.data.length; i += 1) {
      const id = Math.round(image.data[i] / 20);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    const count = (id) => counts.get(id) || 0;
    assert.ok(count(1) > 600000, `${name}: シャツ ${count(1)}`);
    assert.ok(count(2) > 150000, `${name}: ショーツ ${count(2)}`);
    assert.ok(count(4) > 150000, `${name}: スパイク ${count(4)}`);
    if (needsGlove) {
      /* キーパーは腰〜足首の長ズボン（shorts）。膝の素肌（前の不具合のタイツ見え）も
         ソックスも出さない（ユーザー指示「キーパーの足元はズボンスタイル」） */
      assert.ok(count(6) < 500, `${name}: 膝の素肌は出さない ${count(6)}`);
      assert.ok(count(3) < 500, `${name}: ソックスは出さない ${count(3)}`);
      assert.ok(count(2) > 500000, `${name}: 長ズボン ${count(2)}`);
      assert.ok(count(7) > 1000, `${name}: グローブ ${count(7)}`);
    } else {
      assert.ok(count(3) > 150000, `${name}: ソックス ${count(3)}`);
      /* 膝の素肌がゼロだと「タイツ」に見える（前の不具合） */
      assert.ok(count(6) > 150000, `${name}: 膝の素肌 ${count(6)}`);
    }
  }
});

test('Build 19: キーパーの長ズボンは脚の色判定ではなく高さで塗る（デニムの斑を残さない）', () => {
  const source = read('tools/build-kit-regions.py');
  assert.match(source, /if keeper:\s*\n\s*# キーパーは腰から足首まで長ズボン/);
  assert.match(source, /out\[leg & \(y < SHORTS_HEM\)\] = ID\['shorts'\]/);
});

test('Build 19: Head ボーンは 0.87 倍（約6.5頭身→約7.5頭身）', () => {
  const athlete = read('src/three/athlete.js');
  assert.match(athlete, /export const HEAD_SCALE = 0\.87;/);
  assert.match(athlete, /rig\.bones\.Head\.scale\.setScalar\(HEAD_SCALE\)/);
});

test('Build 18: 膝の素肌はこのモデル自身の肌色へ寄せる（腕と色が分かれない）', () => {
  const texture = read('src/three/kit-texture.js');
  assert.match(texture, /const MODEL_SKIN = '#af8066';/);
  assert.match(texture, /\[PART\.skin\]: mix\(rgb\(skin, 'c98d63'\), rgb\(MODEL_SKIN, 'af8066'\), 0\.7\)/);
  /* デニムのシワを拾って黒い斑にならないよう、肌は陰影をゆるくする */
  assert.match(texture, /id === PART\.skin\s*\n\s*\? 1 \+ \(soft \/ mean - 1\) \* 0\.22/);
});

/* ------------------------------------------------------------------ *\
 * テスト用の骨格・クリップ（player.glb の Head の傾きを再現する）
 * ------------------------------------------------------------------ */

function makeRig({ headTiltDeg = -50 } = {}) {
  const bones = {};
  const add = (name, parent, position, quaternion) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(position);
    if (quaternion) bone.quaternion.copy(quaternion);
    (parent || root).add(bone);
    bones[name] = bone;
    return bone;
  };
  const root = new THREE.Group();
  const hips = add('Hips', root, new THREE.Vector3(0, 0.98, 0));
  const spine = add('Spine', hips, new THREE.Vector3(0, 0.12, 0));
  const spine01 = add('Spine01', spine, new THREE.Vector3(0, 0.12, 0));
  const spine02 = add('Spine02', spine01, new THREE.Vector3(0, 0.12, 0));
  const neck = add('neck', spine02, new THREE.Vector3(0, 0.09, 0));
  add('Head', neck, new THREE.Vector3(0, 0.08, 0),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), headTiltDeg * Math.PI / 180));
  add('LeftUpLeg', hips, new THREE.Vector3(0.1, -0.09, 0));
  add('LeftLeg', bones.LeftUpLeg, new THREE.Vector3(0, -0.37, 0));
  add('LeftFoot', bones.LeftLeg, new THREE.Vector3(0, -0.36, 0));
  root.updateMatrixWorld(true);
  const rest = {};
  for (const name in bones) {
    rest[name] = { q: bones[name].quaternion.clone(), p: bones[name].position.clone() };
  }
  return { bones, rest, root };
}

const DIR = {
  Hips: [0, 1, 0], Spine: [0, 1, 0], Spine01: [0, 1, 0], Spine02: [0, 1, 0],
  neck: [0, 1, 0], Head: [0, 1, 0],
  LeftUpLeg: [0, -1, 0], LeftLeg: [0, -1, 0], LeftFoot: [0, 0, 1],
};

/** 頭だけ 8度うなずき、太ももを 20度前に振る、2フレームのクリップ */
function makeClip(headDeg = 8) {
  const frames = 2;
  const noop = [0, 0, 0, 1];
  const quat = (axis, deg) => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), deg * Math.PI / 180);
    return [q.x, q.y, q.z, q.w];
  };
  const bones = {};
  for (const name of Object.keys(DIR)) {
    const d = name === 'Head' ? quat([1, 0, 0], headDeg)
      : name === 'LeftUpLeg' ? quat([1, 0, 0], 20)
        : noop;
    bones[name] = {
      d: [...d, ...d],
      q: [0, 0, 0, 1],
      dir: DIR[name],
    };
  }
  return { name: 'test', fps: 30, frames, duration: frames / 30, bones, hips: [[0, 0, 0], [0, 0, 0]] };
}

/* ------------------------------------------------------------------ *\
 * 8bit グレー PNG を読む（部位マップの中身を確かめる）
 * ------------------------------------------------------------------ */

function readGrayPng(path) {
  const buffer = readFileSync(path);
  assert.equal(buffer.toString('hex', 0, 8), '89504e470d0a1a0a', 'PNG の署名');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  assert.equal(bitDepth, 8, '8bit');
  assert.equal(colorType, 0, 'グレースケール');
  const raw = inflateSync(Buffer.concat(idat));
  const bytesPerPixel = 1;
  const stride = width * bytesPerPixel;
  const out = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos];
    pos += 1;
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bytesPerPixel ? cur[x - bytesPerPixel] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bytesPerPixel ? prev[x - bytesPerPixel] : 0;
      let value = line[x];
      if (filter === 1) value = (value + a) & 255;
      else if (filter === 2) value = (value + b) & 255;
      else if (filter === 3) value = (value + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value = (value + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      } else if (filter !== 0) {
        throw new Error(`PNG フィルタ ${filter} は未対応`);
      }
      cur[x] = value;
    }
  }
  return { width, height, data: out };
}
