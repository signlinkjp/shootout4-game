/**
 * SHOOTOUT 4 — 3D選手のキット（ユニフォーム）の色
 *
 * assets/models/player-kit.jpg は CC0 のサッカー選手モデルの焼き込みテクスチャ。
 * シャツとソックスが青、ショーツが白で描かれている。
 *
 * 塗り替えの決め方（見た目だけ）:
 *   1. 画素の色が「青い」（ユニフォーム）なら、マスク
 *      assets/models/kit-mask.png（R=シャツ / G=ショーツ / B=ソックス）で
 *      シャツかソックスかを決めて、チームの色にする。
 *   2. 画素の色が「白い」なら、マスクがショーツの場所だけショーツの色にする
 *      （背番号や襟の白はそのまま残す）。
 *   3. 肌・髪・スパイクなどは色を変えない。
 *   色を置き換えるときも、元の明るさ（シワ・陰影）は残す。
 *
 * 1つのキットにつき 1024×1024 の Canvas を1枚だけ作り、色の組み合わせでキャッシュする。
 */

import * as THREE from '../../vendor/three.module.min.js';

const _cache = new Map();
let baseImage = null;
let maskImage = null;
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

export function loadKitSources(base = 'assets/models/player-kit.jpg', mask = 'assets/models/kit-mask.png') {
  if (!basePromise) {
    basePromise = Promise.all([loadImage(base), loadImage(mask)]).then(([a, b]) => {
      baseImage = a;
      maskImage = b;
      return { base: a, mask: b };
    });
  }
  return basePromise;
}

export function hasKitSources() {
  return Boolean(baseImage && maskImage);
}

const HEX = /^#?([0-9a-f]{6})$/i;
function rgb(hex, fallback) {
  const m = HEX.exec(String(hex || ''));
  const value = m ? m[1] : fallback;
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

const LUMA = [0.299, 0.587, 0.114];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* 画素が「ユニフォームの青」か「白」か（肌・髪・ブーツを巻き込まないための門番） */
function classify(r, g, b) {
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  if (b > r * 1.10 + 10 && b > g * 1.02 + 6 && b - lo > 26) return 'blue';
  if (lo > 148 && hi - lo < 46) return 'white';
  return null;
}

/**
 * キットのテクスチャを作る。
 *   colors = { shirt: '#2fe08a', shorts: '#0d1b2a', socks: '#ffffff', boots: '#14181f' }
 */
export function kitTexture(colors = {}, mode = 'region') {
  const shirt = String(colors.shirt || '#2fe08a');
  const shorts = String(colors.shorts || '#0d1b2a');
  const socks = String(colors.socks || '#ffffff');
  const boots = String(colors.boots || '#14181f');
  const key = `${shirt}|${shorts}|${socks}|${boots}|${mode}`;
  if (_cache.has(key)) return _cache.get(key);

  const width = baseImage.width;
  const height = baseImage.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(baseImage, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true });
  maskContext.drawImage(maskImage, 0, 0);
  const mask = maskContext.getImageData(0, 0, width, height).data;

  const targets = [rgb(shirt, '2fe08a'), rgb(shorts, '0d1b2a'), rgb(socks, 'ffffff')];
  const sums = [0, 0, 0];
  const counts = [0, 0, 0];
  const parts = new Uint8Array(data.length / 4);

  /* 1回目: どの画素をどの部位として塗るか決めて、平均の明るさを測る */
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const kind = classify(data[i], data[i + 1], data[i + 2]);
    if (!kind) continue;
    let part = -1;
    if (mask[i + 3] > 120) {
      /* 焼き込まれた白い背番号「10」: キットの色で塗りつぶす */
      if (mode !== 'color') part = mask[i + 1] > 120 ? 1 : 0;
    } else if (mode === 'region') {
      /* マスクの部位をそのまま塗る（肌・髪は build-kit-mask.py で除外済み） */
      if (mask[i] > 120) part = 0;
      else if (mask[i + 1] > 120) part = 1;
      else if (mask[i + 2] > 120) part = 2;
    } else if (mode === 'blue') {
      if (kind === 'blue') part = 0;
    } else if (kind === 'blue') {
      /* 青＝シャツかソックス（マスクで分ける） */
      part = mask[i + 2] > 120 ? 2 : 0;
    } else if (kind === 'white') {
      /* 白＝ショーツ／シャツの白い部分（背番号・襟）は塗り替える。それ以外の白は残す */
      if (mask[i + 1] > 120) part = 1;
      else if (mode !== 'color' && mask[i] > 120) part = 0;
    }
    if (part < 0) continue;
    parts[p] = part + 1;
    const luma = data[i] * LUMA[0] + data[i + 1] * LUMA[1] + data[i + 2] * LUMA[2];
    sums[part] += luma;
    counts[part] += 1;
  }
  const means = [0, 1, 2].map((part) => (counts[part] ? sums[part] / counts[part] : 150));

  /* 2回目: 元の陰影を残したまま色を置き換える */
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const part = parts[p] - 1;
    if (part < 0) continue;
    const erased = mask[i + 3] > 120 || Math.min(data[i], data[i + 1], data[i + 2]) > 148;
    const luma = erased
      ? means[part]
      : data[i] * LUMA[0] + data[i + 1] * LUMA[1] + data[i + 2] * LUMA[2];
    const shade = clamp(1 + (luma / Math.max(20, means[part]) - 1) * 0.55, 0.52, 1.28);
    const target = targets[part];
    data[i] = clamp(target[0] * shade, 0, 255);
    data[i + 1] = clamp(target[1] * shade, 0, 255);
    data[i + 2] = clamp(target[2] * shade, 0, 255);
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
