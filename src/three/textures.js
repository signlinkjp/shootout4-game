/**
 * SHOOTOUT 4 — 3D用のテクスチャを canvas で描く（画像ファイルを持たない）
 *
 * すべて普通の <canvas> なので、ネットワークも外部アセットも使わない。
 * 色はキットの指定から作るため、ロッカーで選んだ柄がそのまま3Dに出る。
 */

import { shirtSpec } from '../core/skins.js';

function canvas(width, height) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function shade(hex, amount) {
  const value = hex.replace('#', '');
  const num = parseInt(value.length === 3 ? value.split('').map((c) => c + c).join('') : value, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + amount));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + amount));
  const b = Math.min(255, Math.max(0, (num & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

/** 芝生: 縦縞の刈り跡・土のムラ・白線（ペナルティエリア・アーク・スポット） */
export function pitchTexture() {
  /* ピッチは 46m × 32m（中心 z=1.5）。3D のゴール（z=-9）に線が一致するように、
     メートルで描いてからテクスチャの画素へ変換する。 */
  const width = 1024;
  const height = 712;
  const planeWidth = 46;
  const planeDepth = 32;
  const centerZ = 1.5;
  const goalZ = -9;
  const goalHalf = 3.66;
  const spotZ = 2;

  const el = canvas(width, height);
  const ctx = el.getContext('2d');
  const px = (x) => ((x + planeWidth / 2) / planeWidth) * width;
  const py = (z) => ((z - (centerZ - planeDepth / 2)) / planeDepth) * height;

  ctx.fillStyle = '#1d6f3a';
  ctx.fillRect(0, 0, width, height);

  /* 刈り跡（横縞・5.5m 幅） */
  const band = 5.5;
  for (let z = centerZ - planeDepth / 2, i = 0; z < centerZ + planeDepth / 2; z += band, i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#277c45' : '#216b3c';
    ctx.fillRect(0, py(z), width, py(z + band) - py(z) + 1);
  }
  /* 細かいムラ */
  for (let i = 0; i < 2600; i += 1) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(x, y, 2 + Math.random() * 5, 10 + Math.random() * 26);
  }

  const line = (color = 'rgba(255,255,255,0.9)', w = 4) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = 'butt';
  };

  /* タッチライン（左右）・ゴールライン（奥） */
  line('rgba(255,255,255,0.82)', 5);
  ctx.beginPath();
  ctx.moveTo(px(-planeWidth / 2), py(centerZ - planeDepth / 2));
  ctx.lineTo(px(-planeWidth / 2), py(centerZ + planeDepth / 2));
  ctx.moveTo(px(planeWidth / 2), py(centerZ - planeDepth / 2));
  ctx.lineTo(px(planeWidth / 2), py(centerZ + planeDepth / 2));
  ctx.stroke();

  line('rgba(255,255,255,0.95)', 6);
  ctx.beginPath();
  ctx.moveTo(px(-planeWidth / 2), py(goalZ));
  ctx.lineTo(px(planeWidth / 2), py(goalZ));
  ctx.stroke();

  /* ペナルティエリア（ゴールラインから 16.5m・幅 40.32m） */
  line('rgba(255,255,255,0.92)', 5);
  ctx.strokeRect(px(-20.16), py(goalZ), px(20.16) - px(-20.16), py(goalZ + 16.5) - py(goalZ));
  /* ゴールエリア（5.5m・幅 18.32m） */
  ctx.strokeRect(px(-9.16), py(goalZ), px(9.16) - px(-9.16), py(goalZ + 5.5) - py(goalZ));

  /* ペナルティスポットはボールが乗るので描かない（近くで見ると白い塊に見えてしまう） */

  /* ペナルティアーク（スポットから 9.15m・エリアの外側だけ） */
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, py(goalZ + 16.5), width, height - py(goalZ + 16.5));
  ctx.clip();
  const r = (9.15 / planeWidth) * width;
  ctx.beginPath();
  ctx.arc(px(0), py(spotZ), r, 0, Math.PI * 2);
  line('rgba(255,255,255,0.9)', 5);
  ctx.stroke();
  ctx.restore();

  /* ゴール前の芝の濃淡（奥を少し暗く） */
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(0,0,0,0.16)');
  shade.addColorStop(0.28, 'rgba(0,0,0,0.03)');
  shade.addColorStop(1, 'rgba(0,0,0,0.10)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  return el;
}

/** ゴールネット: 透明地に白い網。alphaTest で抜く */
export function netTexture(cell = 26) {
  const el = canvas(512, 512);
  const ctx = el.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.4;
  for (let x = 0; x <= 512; x += cell) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y <= 512; y += cell) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  return el;
}

/** ユニフォームの柄（色の指定から描く。キットIDでも相手国でも使う） */
export function kitTextureFromSpec(spec) {
  const el = canvas(512, 512);
  const ctx = el.getContext('2d');

  const base = ctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, shade(spec.primary, 18));
  base.addColorStop(0.55, spec.primary);
  base.addColorStop(1, shade(spec.primary, -22));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);

  const stripe = (color) => {
    ctx.fillStyle = color;
  };

  switch (spec.design) {
    case 'stripes': {
      stripe(spec.secondary);
      for (let i = 0; i < 6; i += 1) ctx.fillRect(i * 88 + 10, 0, 40, 512);
      break;
    }
    case 'hoops': {
      stripe(spec.secondary);
      for (let i = 0; i < 5; i += 1) ctx.fillRect(0, i * 104 + 24, 512, 46);
      break;
    }
    case 'sash': {
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate(-Math.PI / 5);
      ctx.fillStyle = spec.secondary;
      ctx.fillRect(-330, -58, 660, 116);
      ctx.fillStyle = spec.accent;
      ctx.fillRect(-330, 58, 660, 12);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(-330, -70, 660, 12);
      ctx.restore();
      break;
    }
    case 'bicolor': {
      ctx.fillStyle = spec.secondary;
      ctx.fillRect(256, 0, 256, 512);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(250, 0, 8, 512);
      break;
    }
    case 'gradient': {
      const fade = ctx.createLinearGradient(0, 0, 0, 512);
      fade.addColorStop(0, spec.primary);
      fade.addColorStop(1, spec.secondary);
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, 512, 512);
      break;
    }
    case 'gold': {
      ctx.fillStyle = spec.secondary;
      ctx.fillRect(0, 128, 512, 54);
      ctx.fillStyle = spec.accent;
      ctx.fillRect(0, 186, 512, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(0, 118, 512, 8);
      break;
    }
    case 'checker': {
      const size = 64;
      for (let y = 0; y < 512 / size; y += 1) {
        for (let x = 0; x < 512 / size; x += 1) {
          ctx.fillStyle = (x + y) % 2 === 0 ? spec.primary : spec.secondary;
          ctx.fillRect(x * size, y * size, size, size);
        }
      }
      break;
    }
    default:
      break;
  }

  /* 襟と袖口（どの柄でも同じ位置に入る） */
  ctx.fillStyle = spec.accent;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(0, 0, 512, 26);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 504, 504);
  /* 布の陰影 */
  const cloth = ctx.createLinearGradient(0, 0, 512, 0);
  cloth.addColorStop(0, 'rgba(0,0,0,0.22)');
  cloth.addColorStop(0.35, 'rgba(255,255,255,0.06)');
  cloth.addColorStop(0.7, 'rgba(0,0,0,0.04)');
  cloth.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = cloth;
  ctx.fillRect(0, 0, 512, 512);

  return el;
}

/** ユニフォームの柄（キットIDから） */

/** 背番号（透明地） */
export function numberTexture(number, shirt) {
  const spec = typeof shirt === 'string' ? shirtSpec(shirt) : (shirt || shirtSpec('chalk-home'));
  const el = canvas(256, 256);
  const ctx = el.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.font = 'bold 170px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 16;
  ctx.strokeStyle = spec.number;
  ctx.strokeText(String(number), 128, 132);
  ctx.fillStyle = spec.number;
  ctx.fillText(String(number), 128, 132);
  return el;
}

/** ボール（白地に黒い五角形） */
export function ballTexture() {
  const el = canvas(512, 512);
  const ctx = el.getContext('2d');
  ctx.fillStyle = '#f7f8f5';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#151b22';
  const pentagon = (cx, cy, radius, rotation = 0) => {
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const angle = rotation + (i / 5) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  };
  pentagon(128, 120, 52, 0.1);
  pentagon(384, 120, 52, 0.5);
  pentagon(70, 330, 46, 0.9);
  pentagon(256, 300, 56, 0.2);
  pentagon(440, 330, 46, 0.7);
  pentagon(180, 470, 44, 0.4);
  pentagon(350, 470, 44, 0.8);
  /* 継ぎ目 */
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 220);
  ctx.bezierCurveTo(150, 260, 360, 180, 512, 230);
  ctx.stroke();
  return el;
}

/** 広告ボード（IPKSF / SHOOTOUT 4 / WORLD ARENA） */
export function adTexture(label = 'IPKSF', accent = '#f2c24b') {
  const el = canvas(1024, 128);
  const ctx = el.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 1024, 0);
  bg.addColorStop(0, '#0b1a3a');
  bg.addColorStop(0.5, '#123a7a');
  bg.addColorStop(1, '#0b1a3a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 1024, 6);
  ctx.fillRect(0, 122, 1024, 6);
  ctx.font = 'bold 44px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 512, 66);
  return el;
}

/** 空（デイ/ナイター） */
export function skyTexture(night) {
  const el = canvas(64, 512);
  const ctx = el.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, 512);
  if (night) {
    sky.addColorStop(0, '#04060f');
    sky.addColorStop(0.45, '#0a1530');
    sky.addColorStop(0.8, '#12294f');
    sky.addColorStop(1, '#1b3b63');
  } else {
    sky.addColorStop(0, '#3aa0ea');
    sky.addColorStop(0.55, '#8fd0f5');
    sky.addColorStop(1, '#dff2ff');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 64, 512);
  return el;
}

/** フラッドライトの光（radial gradient スプライト） */
export function glowTexture(color = 'rgba(255,255,240,1)') {
  const el = canvas(128, 128);
  const ctx = el.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, color);
  grad.addColorStop(0.35, 'rgba(255,255,230,0.42)');
  grad.addColorStop(1, 'rgba(255,255,220,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return el;
}

/** 芝生の外側（タッチラインの外の地面） */
export function groundTexture() {
  const el = canvas(512, 512);
  const ctx = el.getContext('2d');
  ctx.fillStyle = '#14532c';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  return el;
}
