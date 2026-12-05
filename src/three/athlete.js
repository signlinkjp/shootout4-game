/**
 * SHOOTOUT 4 — 本物の3D選手（GLB + Mixamo モーション）
 *
 * これまでの手続き型キャラクター（characters.js）と同じ「役」を務める:
 *   ・待機（idle）／助走〜キック（kick）／ゴールの喜び（celebrate）／悔しがり（dejected）
 *   ・キーパー: 構え（idle）／左右のダイビング（dive）／キャッチ（catch）／セーブの喜び（celebrate）
 *
 * ルール・確率・入力・通信にはいっさい触らない（見た目だけ）。
 * モデルが読めない環境では stadium.js が従来のキャラクターを使う。
 */

import * as THREE from '../../vendor/three.module.min.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '../../vendor/addons/utils/SkeletonUtils.js';
import { applyClip, restWorld, resetRig, loadClips, mirrorClip } from './retarget.js';
import { loadKitSources, kitTexture, hasKitSources } from './kit-texture.js';

/** モデル/クリップの置き場所 */
export const ASSETS = {
  player: 'assets/models/player_blue.glb',
  clips: 'assets/anim/clips.json',
  kit: 'assets/models/player-kit.jpg',
  mask: 'assets/models/kit-mask.png',
};

/* クリップの使い方（アクションごとの窓＝[開始秒, 終了秒] と、ゲーム内の時間の対応） */
const ACTIONS = {
  /* キッカー */
  kickerIdle:      { clip: 'kicker_idle', window: [0.0, 4.0], rate: 1 },
  kickerRun:       { clip: 'kicker_run', window: [0.0, 0.8], rate: 1.6, loop: true },
  kickerKick:      { clip: 'kicker_kick_fast', window: [0.02, 0.62], rate: 1 },
  kickerCelebrate: { clip: 'kicker_celebrate', window: [0.35, 3.2], rate: 1 },
  kickerDejected:  { clip: 'kicker_miss', window: [0.45, 2.6], rate: 1 },
  /* キーパー */
  keeperIdle:      { clip: 'keeper_idle', window: [0.0, 4.63], rate: 1 },
  keeperDiveL:     { clip: 'keeper_dive', window: [0.62, 1.92], rate: 1 },
  keeperDiveR:     { clip: 'keeper_dive2', window: [0.62, 1.92], rate: 1 },
  keeperCatch:     { clip: 'keeper_catch', window: [0.2, 1.6], rate: 1 },
  keeperCelebrate: { clip: 'keeper_celebrate', window: [0.0, 1.87], rate: 1 },
  keeperDejected:  { clip: 'keeper_miss', window: [0.3, 2.9], rate: 1 },
};

const loader = new GLTFLoader();
let source = null;
let clips = null;
let loading = null;

/** モデルとクリップを1回だけ読む（全選手で共有） */
export function loadAthletes() {
  if (loading) return loading;
  loading = (async () => {
    await loadKitSources(ASSETS.kit, ASSETS.mask).catch(() => null);
    const [gltf, bundle] = await Promise.all([
      loader.loadAsync(ASSETS.player),
      loadClips(ASSETS.clips),
    ]);
    const root = gltf.scene;
    root.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
        object.frustumCulled = false;
      }
    });
    source = root;
    clips = bundle;
    return { root, clips };
  })();
  return loading;
}

export function athletesReady() {
  return Boolean(source && clips);
}

function boneMap(root) {
  const bones = {};
  root.traverse((object) => {
    if (object.isBone) bones[object.name] = object;
  });
  const rest = {};
  for (const name in bones) rest[name] = { q: bones[name].quaternion.clone(), p: bones[name].position.clone() };
  return { bones, rest, root };
}

/** 低解像度にしてドット絵っぽくする（無料の「ブロック」スタイル用） */
function pixelTexture(texture, size = 384) {
  const source = texture.image;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.drawImage(source, 0, 0, size, size);
  const out = new THREE.CanvasTexture(canvas);
  out.flipY = texture.flipY;
  out.colorSpace = THREE.SRGBColorSpace;
  out.magFilter = THREE.NearestFilter;
  out.minFilter = THREE.NearestFilter;
  out.generateMipmaps = false;
  return out;
}

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 選手を1人つくる。見た目（キットの色・背番号）だけを受け取り、能力には触らない。
 *   kit    … { shirt, shorts, socks, boots }
 *   keeper … キーパー（グローブをつける）
 */
export function createAthlete({ kit = {}, number = 1, keeper = false, gloveColor = '#f4f8ff', retro = false, kitMode = 'region' } = {}) {
  if (!source) throw new Error('loadAthletes() を先に呼ぶ');
  const group = new THREE.Group();
  const model = cloneSkinned(source);
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    object.frustumCulled = false;
    const material = object.material.clone();
    material.map = (kitMode !== 'none' && hasKitSources()) ? kitTexture(kit, kitMode) : object.material.map;
    if (retro && material.map) {
      material.map = pixelTexture(material.map);
      material.flatShading = true;
      material.needsUpdate = true;
    }
    /* 元モデルは全身が自己発光テクスチャ（emissive）で、色を置き換えると
       青い光が乗って紫に見えた。発光は切って、キットの色は baseColor だけで見せる */
    material.emissive = new THREE.Color(0x000000);
    material.emissiveMap = null;
    material.emissiveIntensity = 0;
    material.roughness = 0.86;
    material.metalness = 0.02;
    /* 元モデルは specularColorFactor が 2 倍で、白いテカリが服に大きく出る。
       サッカーのユニフォームらしい落ち着いた反射にする */
    if (material.isMeshPhysicalMaterial) {
      material.specularIntensity = 0.25;
      material.specularColor.setScalar(0.3);
      material.ior = 1.4;
      material.clearcoat = 0;
    }
    material.map && (material.map.colorSpace = THREE.SRGBColorSpace);
    object.material = material;
  });
  group.add(model);

  const rig = boneMap(model);
  restWorld(rig);

  /* 影（足元の丸い影。実モデルの影だけだと草地に馴染みにくい） */
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.34, 20),
    new THREE.MeshBasicMaterial({ color: 0x05200f, transparent: true, opacity: 0.34, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  if (keeper && gloveColor) addGloves(group, rig, gloveColor);

  const athlete = {
    rig,
    keeper: Boolean(keeper),
    retro: Boolean(retro),
    kitMode,
    number,
    action: null,          /* { name, def, start, speed, loop, hold, from } */
    fade: null,
    frozen: false,
    idlePhase: Math.random() * 4,
    mirror: false,
    clips,
    group,
  };
  group.userData.athlete = athlete;
  /* 旧キャラクターと同じ持ち物（stadium.js / snapshot が読む） */
  group.userData.parts = { legs: [], arms: [] };
  group.userData.hands = { kind: keeper ? 'glove' : 'fist', count: 2 };
  group.userData.footed = 'right';
  group.userData.kickLeg = 0;
  group.userData.supportLeg = 1;
  group.userData.base = { hipY: 0 };
  group.userData.keeper = Boolean(keeper);
  group.userData.style = 'athlete';
  group.userData.home = new THREE.Vector3();

  setAction(athlete, keeper ? 'keeperIdle' : 'kickerIdle', { fade: 0 });
  applyAthlete(group, 0);
  return group;
}

/* ------------------------------------------------------------------ *
 * キーパーのグローブ（手のボーンに付ける）
 * ------------------------------------------------------------------ */

function addGloves(group, rig, color) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02 });
  ['LeftHand', 'RightHand'].forEach((name) => {
    const hand = rig.bones[name];
    if (!hand) return;
    const glove = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(5.2, 12, 10), material);
    palm.scale.set(1.05, 1.3, 0.78);
    glove.add(palm);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(1.7, 2.6, 4, 6), material);
    thumb.position.set(0, 1.8, 3.1);
    thumb.rotation.x = 0.6;
    glove.add(thumb);
    /* ボーンは手首。手のひらの中心まで少し先へ（ローカル単位は cm） */
    glove.position.set(0, 5.5, 0.4);
    glove.traverse((object) => { if (object.isMesh) object.castShadow = true; });
    hand.add(glove);
  });
}

/** キットの色を着せ替える（同じ色なら何もしない） */
export function setKit(group, colors = {}) {
  const athlete = group.userData.athlete;
  if (!athlete) return false;
  const key = `${colors.shirt}|${colors.shorts}|${colors.socks}|${colors.boots}|${athlete.retro ? 'r' : 's'}`;
  if (athlete.kitKey === key) return false;
  athlete.kitKey = key;
  if (!hasKitSources()) return false;
  let map = kitTexture(colors, athlete.kitMode || 'region');
  if (athlete.retro) map = pixelTexture(map);
  group.traverse((object) => {
    if (!object.isMesh || !object.material || !object.material.map) return;
    if (object === athlete.numberPlate) return;
    object.material.map = map;
    object.material.needsUpdate = true;
  });
  return true;
}

/* ------------------------------------------------------------------ *
 * 背番号（背中に貼る）
 * ------------------------------------------------------------------ */

export function setNumber(group, texture) {
  const athlete = group.userData.athlete;
  if (!athlete) return false;
  const spine = athlete.rig.bones.Spine02 || athlete.rig.bones.Spine01 || athlete.rig.bones.Spine;
  if (!spine) return false;
  let plate = athlete.numberPlate;
  if (!plate) {
    plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.34),
      new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    plate.rotation.y = Math.PI;
    plate.renderOrder = 2;
    athlete.numberPlate = plate;
    group.add(plate);
  }
  if (texture) {
    /* numberTexture() は Canvas を返すので、そのまま来たらテクスチャにする */
    const map = texture.isTexture
      ? texture
      : new THREE.CanvasTexture(texture);
    map.colorSpace = THREE.SRGBColorSpace;
    plate.material.map = map;
    plate.material.needsUpdate = true;
    plate.visible = true;
  } else {
    plate.visible = false;
  }
  /* 背中側（ローカル -Z）に少し浮かせる */
  athlete.numberAnchor = spine;
  return true;
}

/** 背番号を背骨の位置に合わせる（毎フレーム） */
function placeNumber(group) {
  const athlete = group.userData.athlete;
  const plate = athlete && athlete.numberPlate;
  const spine = athlete && athlete.numberAnchor;
  if (!plate || !spine || !plate.visible) return;
  spine.getWorldPosition(_v);
  group.worldToLocal(_v);
  plate.position.set(_v.x, _v.y + 0.04, _v.z - 0.19);
}

/* ------------------------------------------------------------------ *
 * アクション（クリップの再生）
 * ------------------------------------------------------------------ */

export function setAction(athlete, name, { speed, hold, loop, fade = 120, mirror = null } = {}) {
  const def = ACTIONS[name];
  if (!def || !clips || !clips[def.clip]) return false;
  const wantMirror = mirror == null ? athlete.mirror : Boolean(mirror);
  const now = performance.now();
  athlete.action = {
    name,
    def,
    mirror: wantMirror,
    start: now,
    speed: speed || def.rate || 1,
    loop: loop == null ? Boolean(def.loop) : loop,
    hold: hold == null ? true : hold,
  };
  if (fade > 0) {
    const from = new Map();
    for (const key in athlete.rig.bones) from.set(key, athlete.rig.bones[key].quaternion.clone());
    athlete.fade = { from, until: now + fade, ms: fade };
  }
  return true;
}

function clipTime(athlete, now) {
  const { action } = athlete;
  const def = action.def;
  const clip = clips[def.clip];
  const span = Math.max(0.05, def.window[1] - def.window[0]);
  const elapsed = Math.max(0, (now - action.start) / 1000) * action.speed;
  if (action.loop) {
    const phase = (elapsed * (span / Math.max(0.2, clip.duration))) % 1;
    return def.window[0] + phase * span;
  }
  return def.window[0] + Math.min(span, elapsed);
}

/** いまのアクションでポーズする（毎フレーム） */
export function applyAthlete(group, now = performance.now(), opts = {}) {
  const athlete = group.userData.athlete;
  if (!athlete || !athlete.action) return;
  const def = athlete.action.def;
  const base = clips[def.clip];
  if (!base) return;
  const clip = athlete.action.mirror ? mirrorClip(base) : base;
  resetRig(athlete.rig);
  applyClip(athlete.rig, clip, clipTime(athlete, now), {
    weight: 1,
    hips: false,
    groups: opts.groups || { torso: 1, head: 1, arms: 1, legs: 1 },
  });
  /* 切り替えのフェード（前のポーズから寄せる） */
  const fade = athlete.fade;
  if (fade) {
    const k = Math.min(1, Math.max(0, 1 - (fade.until - now) / fade.ms));
    if (k >= 1 || k <= 0) {
      athlete.fade = k >= 1 ? null : fade;
      if (k <= 0) {
        /* まだ始まっていない: 前のポーズのまま */
        for (const [name, q] of fade.from) {
          const bone = athlete.rig.bones[name];
          if (bone) bone.quaternion.copy(q);
        }
      }
    } else {
      for (const [name, q] of fade.from) {
        const bone = athlete.rig.bones[name];
        if (bone) bone.quaternion.slerp(q, 1 - k);
      }
    }
  }
  athlete.rig.root.updateMatrixWorld(true);
  placeNumber(group);
}

/** 待機（時間でゆれる） */
export function idleAthlete(group, time, index = 0) {
  const athlete = group.userData.athlete;
  if (!athlete) return;
  if (!athlete.action || !['kickerIdle', 'keeperIdle'].includes(athlete.action.name)) {
    setAction(athlete, athlete.keeper ? 'keeperIdle' : 'kickerIdle', { fade: 260 });
  }
  /* 全員が同じ動きにならないように、位相と小さな上下動をずらす */
  const phase = (time * 0.23 + index * 0.61 + athlete.idlePhase) % 1;
  athlete.action.start = performance.now() - phase * 1000 * (athlete.action.speed || 1);
  group.position.y = Math.sin(time * 1.7 + index * 0.9) * 0.012;
  group.rotation.z = Math.sin(time * 1.2 + index * 1.7) * 0.01;
  applyAthlete(group, performance.now());
}

/** 助走〜キック（pose: 0〜1） */
export function kickAthlete(group, pose) {
  const athlete = group.userData.athlete;
  if (!athlete) return;
  if (!athlete.action || athlete.action.name !== 'kickerKick') {
    setAction(athlete, 'kickerKick', { fade: 90, mirror: athlete.mirror });
  }
  const def = ACTIONS.kickerKick;
  const span = def.window[1] - def.window[0];
  const t = Math.min(1, Math.max(0, pose));
  athlete.action.start = performance.now() - (t * span) * 1000;
  applyAthlete(group, performance.now());
}

/** 喜び / 悔しがり（顔の向きはそのまま、その場で） */
export function emoteAthlete(group, kind) {
  const athlete = group.userData.athlete;
  if (!athlete) return false;
  const name = kind === 'dejected'
    ? (athlete.keeper ? 'keeperDejected' : 'kickerDejected')
    : (athlete.keeper ? 'keeperCelebrate' : 'kickerCelebrate');
  return setAction(athlete, name, { fade: 200 });
}

/** キーパーのダイビング（side: +1 = 画面右 / -1 = 画面左） */
export function diveAthlete(group, side) {
  const athlete = group.userData.athlete;
  if (!athlete) return false;
  return setAction(athlete, side > 0 ? 'keeperDiveL' : 'keeperDiveR', { fade: 70 });
}

/** ダイビングの進み具合（0〜1）でクリップの時刻を決める（ゲームの470msに合わせる） */
export function poseDive(group, progress, now = performance.now()) {
  const athlete = group.userData.athlete;
  if (!athlete || !athlete.action) return;
  const def = athlete.action.def;
  const span = def.window[1] - def.window[0];
  const t = Math.min(1, Math.max(0, progress));
  athlete.action.loop = false;
  athlete.action.start = now - (t * span) * 1000 / (athlete.action.speed || 1);
  applyAthlete(group, now);
}

/** その場でキャッチ（真ん中のコース） */
export function catchAthlete(group) {
  const athlete = group.userData.athlete;
  if (!athlete) return false;
  return setAction(athlete, 'keeperCatch', { fade: 90 });
}

/** いまのアクションをその場で止める（ダイブの最後の姿勢を保つ） */
export function freezeAthlete(group) {
  const athlete = group.userData.athlete;
  if (!athlete || !athlete.action) return;
  athlete.action.loop = false;
  athlete.action.speed = 0.0001;
}

export function athleteClipInfo(name) {
  const def = ACTIONS[name];
  return def ? { ...def } : null;
}

export function disposeAthlete(group) {
  group.traverse((object) => {
    object.geometry?.dispose?.();
    const material = object.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose?.());
    else material?.dispose?.();
  });
}
