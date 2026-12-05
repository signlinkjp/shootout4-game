/**
 * SHOOTOUT 4 — 3D選手のキット（ユニフォーム）の色
 *
 * assets/models/player-kit.jpg は CC0 モデル（Grab3D "Man in T-Shirt and Jeans"）の
 * 焼き込みテクスチャ。T シャツのグレーとジーンズの紺がそのまま服として写っている。
 *
 * assets/models/kit-region.png は「どのテクセルが体のどの部位か」を示す地図で、
 * tools/build-kit-regions.py がモデルのボーンと元テクスチャの色から作る。
 *   R チャンネル ÷ 20 が ID
 *     0 そのまま（顔・髪・手） 1 シャツ  2 ショーツ  3 ソックス
 *     4 スパイク  5 アクセント（袖口・ソックスの帯）  6 素肌（膝）
 *
 * 塗るときは元の陰影（シワ・縫い目）を明るさとして残し、色相だけチームの色に替える。
 * 元テクスチャに背番号は無いので、塗り替えた胸・背中に数字が透けることはない。
 */

import * as THREE from '../../vendor/three.module.min.js';

const BASE_URL = 'assets/models/player-kit.jpg';
const REGION_URL = 'assets/models/kit-region.png';
const REGION_KEEPER_URL = 'assets/models/kit-region-keeper.png';

export const PART = Object.freeze({
  keep: 0, shirt: 1, shorts: 2, socks: 3, boots: 4, accent: 5, skin: 6, glove: 7,
});

const ID_SCALE = 20;
const TEX_SIZE = 1024;   /* 実行時のキットは 1024px（元テクスチャは 2048px） */

const _cache = new Map();
let sources = null;
let basePromise = null;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`image ${url}`));
    image.src = url;
  });
}

/** 元テクスチャと部位マップ（フィールド／キーパー）を1回だけ読む */
export function loadKitSources(base = BASE_URL, region = REGION_URL, keeperRegion = REGION_KEEPER_URL) {
  if (!basePromise) {
    basePromise = Promise.all([loadImage(base), loadImage(region), loadImage(keeperRegion)])
      .then(([baseImage, regionImage, keeperImage]) => {
        sources = { baseImage, regionImage, keeperImage };
        return sources;
      });
  }
  return basePromise;
}

export function hasKitSources() {
  return Boolean(sources);
}

const HEX = /^#?([0-9a-f]{6})$/i;
function rgb(hex, fallback) {
  const m = HEX.exec(String(hex || ''));
  const value = m ? m[1] : fallback;
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

const LUMA = [0.299, 0.587, 0.114];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/* 元モデルの肌の平均色（player-kit.jpg の肌テクセルの平均）。
   膝の素肌をこの色に寄せると、塗り替えていない腕・顔とつながって見える */
const MODEL_SKIN = '#af8066';
const mix = (a, b, k) => [
  a[0] * (1 - k) + b[0] * k,
  a[1] * (1 - k) + b[1] * k,
  a[2] * (1 - k) + b[2] * k,
];

/** 部位マップを ImageData として読む（1回だけ） */
function regionData(image) {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  /* 部位 ID をなめらかに混ぜない（補間すると境目が別の部位になる） */
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, TEX_SIZE, TEX_SIZE);
  return context.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
}

const _regionCache = new Map();
function regionOf(keeper) {
  const key = keeper ? 'keeper' : 'outfield';
  if (!_regionCache.has(key)) {
    const image = keeper ? sources.keeperImage : sources.regionImage;
    _regionCache.set(key, regionData(image));
  }
  return _regionCache.get(key);
}

/**
 * キットのテクスチャを作る。
 *   colors = { shirt, shorts, socks, boots, accent, skin }
 *   keeper = true でキーパー用（前腕まで長袖の地図）
 */
export function kitTexture(colors = {}, keeper = false) {
  const shirt = String(colors.shirt || '#2fe08a');
  const shorts = String(colors.shorts || '#0d1b2a');
  const socks = String(colors.socks || '#ffffff');
  const boots = String(colors.boots || '#14181f');
  const accent = String(colors.accent || '#f2c24b');
  const skin = String(colors.skin || '#c98d63');
  const glove = String(colors.glove || '#f2f5fa');
  const key = `${shirt}|${shorts}|${socks}|${boots}|${accent}|${skin}|${glove}|${keeper ? 'k' : 'f'}`;
  if (_cache.has(key)) return _cache.get(key);

  const baseImage = sources.baseImage;
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(baseImage, 0, 0, TEX_SIZE, TEX_SIZE);
  const image = context.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
  const data = image.data;
  const region = regionOf(keeper);

  /* 大きなシワだけを使うための、ぼかした明るさ（細い縫い目を線として浮かせない） */
  const SMALL = 24;
  const small = document.createElement('canvas');
  small.width = SMALL;
  small.height = SMALL;
  const smallContext = small.getContext('2d', { willReadFrequently: true });
  smallContext.imageSmoothingEnabled = true;
  smallContext.imageSmoothingQuality = 'high';
  smallContext.drawImage(baseImage, 0, 0, SMALL, SMALL);
  const smallData = smallContext.getImageData(0, 0, SMALL, SMALL).data;
  const softLuma = (p) => {
    const x = Math.min(SMALL - 1, Math.max(0, Math.floor(((p % TEX_SIZE) / TEX_SIZE) * SMALL)));
    const y = Math.min(SMALL - 1, Math.max(0, Math.floor((Math.floor(p / TEX_SIZE) / TEX_SIZE) * SMALL)));
    const i = (y * SMALL + x) * 4;
    return smallData[i] * LUMA[0] + smallData[i + 1] * LUMA[1] + smallData[i + 2] * LUMA[2];
  };

  const targets = {
    [PART.shirt]: rgb(shirt, '2fe08a'),
    [PART.shorts]: rgb(shorts, '0d1b2a'),
    [PART.socks]: rgb(socks, 'ffffff'),
    [PART.boots]: rgb(boots, '14181f'),
    [PART.accent]: rgb(accent, 'f2c24b'),
    /* 膝の素肌は、このモデル自身の肌（腕・顔）の色へ寄せる。
       チームの肌色をそのまま置くと腕と色が分かれて見えるため */
    [PART.skin]: mix(rgb(skin, 'c98d63'), rgb(MODEL_SKIN, 'af8066'), 0.7),
    [PART.glove]: rgb(glove, 'f2f5fa'),
  };

  /* 1回目: 部位ごとの平均の明るさ（シワの陰影を残すための基準） */
  const sums = new Map();
  const counts = new Map();
  const parts = new Uint8Array(data.length / 4);
  const softs = new Float32Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const id = Math.round(region[i] / ID_SCALE);
    if (!targets[id]) continue;
    parts[p] = id;
    const luma = softLuma(p);
    softs[p] = luma;
    sums.set(id, (sums.get(id) || 0) + luma);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const means = new Map();
  for (const [id, sum] of sums) means.set(id, sum / Math.max(1, counts.get(id)));

  /* 2回目: 明るさは残して色だけ替える */
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const id = parts[p];
    if (!id) continue;
    const target = targets[id];
    const mean = Math.max(20, means.get(id) || 128);
    const soft = softs[p];
    const detail = (data[i] * LUMA[0] + data[i + 1] * LUMA[1] + data[i + 2] * LUMA[2]) - soft;
    /* 膝の素肌は、下のデニムのシワ・縫い目を拾うと黒い斑になる。
       肌は陰影をゆるくして、なめらかに見せる */
    const raw = id === PART.skin
      ? 1 + (soft / mean - 1) * 0.22 + (detail / mean) * 0.012
      : 1 + (soft / mean - 1) * 0.45 + (detail / mean) * 0.03;
    const shade = clamp(raw, id === PART.skin ? 0.92 : 0.8, id === PART.skin ? 1.1 : 1.16);
    data[i] = clamp(target[0] * shade, 0, 255);
    data[i + 1] = clamp(target[1] * shade, 0, 255);
    data[i + 2] = clamp(target[2] * shade, 0, 255);
  }
  /* UV の島の外は真っ黒（元テクスチャの余白）。そのままだと島の輪郭に
     黒い線が出るので、色を外側へにじませて埋める */
  const painted = new Uint8Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    painted[p] = (data[i] + data[i + 1] + data[i + 2] > 12) ? 1 : 0;
  }
  for (let pass = 0; pass < 8; pass += 1) {
    const before = painted.slice();
    for (let y = 0; y < TEX_SIZE; y += 1) {
      for (let x = 0; x < TEX_SIZE; x += 1) {
        const p = y * TEX_SIZE + x;
        if (before[p]) continue;
        const neighbours = [];
        if (x > 0 && before[p - 1]) neighbours.push(p - 1);
        if (x < TEX_SIZE - 1 && before[p + 1]) neighbours.push(p + 1);
        if (y > 0 && before[p - TEX_SIZE]) neighbours.push(p - TEX_SIZE);
        if (y < TEX_SIZE - 1 && before[p + TEX_SIZE]) neighbours.push(p + TEX_SIZE);
        if (!neighbours.length) continue;
        let r = 0, g = 0, b = 0;
        for (const q of neighbours) {
          r += data[q * 4]; g += data[q * 4 + 1]; b += data[q * 4 + 2];
        }
        const n = neighbours.length;
        data[p * 4] = r / n;
        data[p * 4 + 1] = g / n;
        data[p * 4 + 2] = b / n;
        data[p * 4 + 3] = 255;
        painted[p] = 1;
      }
    }
  }
  context.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  /* glTF のテクスチャは flipY=false（上下が逆さま）。同じ向きで使う */
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  _cache.set(key, texture);
  return texture;
}

/** 使い終わったテクスチャを捨てる（アプリを閉じるとき） */
export function disposeKitTextures() {
  _cache.forEach((texture) => texture.dispose?.());
  _cache.clear();
}
