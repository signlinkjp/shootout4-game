import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');

/* ------------------------------------------------------------------ *\
 * Build 17: 選手の見た目（リアル頭身・1人だけ表示・キーパーの色）
 *   ルール・操作・確率には触らない。
 * ------------------------------------------------------------------ */

test('Build 17: 選手モデルは自然な頭身の CC0 モデルで、キットの塗り分け地図が同梱されている', () => {
  const model = statSync(resolve(ROOT, 'assets/models/player.glb'));
  assert.ok(model.size > 800 * 1024 && model.size < 3200 * 1024, `${model.size} bytes`);
  const base = statSync(resolve(ROOT, 'assets/models/player-kit.jpg'));
  assert.ok(base.size > 200 * 1024 && base.size < 900 * 1024);
  for (const name of ['kit-region.png', 'kit-region-keeper.png']) {
    const file = statSync(resolve(ROOT, `assets/models/${name}`));
    assert.ok(file.size > 20 * 1024 && file.size < 400 * 1024, `${name}: ${file.size}`);
  }
  /* 以前のカートゥーン（4頭身）モデルとマスクは残さない */
  assert.throws(() => statSync(resolve(ROOT, 'assets/models/player_blue.glb')));
  assert.throws(() => statSync(resolve(ROOT, 'assets/models/kit-mask.png')));
});

test('Build 17: ユニフォームはシャツ／ショーツ／ソックス／スパイク／グローブを塗り分ける', () => {
  const texture = read('src/three/kit-texture.js');
  for (const part of ['shirt: 1', 'shorts: 2', 'socks: 3', 'boots: 4', 'accent: 5', 'skin: 6', 'glove: 7']) {
    assert.ok(texture.includes(part), part);
  }
  assert.match(texture, /kit-region\.png/);
  assert.match(texture, /kit-region-keeper\.png/);
  assert.match(texture, /export function kitTexture\(colors = \{\}, keeper = false\)/);
  /* 元テクスチャの背番号は無い（胸・背中に「10」が透けない） */
  const athlete = read('src/three/athlete.js');
  assert.match(athlete, /player: 'assets\/models\/player\.glb'/);
  assert.match(athlete, /kitTexture\(\{ \.\.\.DEFAULT_KIT/);
  assert.match(athlete, /export const SKIN_TONES/);
});

test('Build 17: 1球につき蹴る選手は1人だけ表示する', () => {
  const stadium = read('src/three/stadium.js');
  /* 待機中のキッカーは build/reset の時点で隠し、activeKicker だけを見せる */
  assert.match(stadium, /function showActiveKicker\(\)/);
  assert.match(stadium, /player\.visible = index === state\.activeKicker;/);
  assert.ok((stadium.match(/player\.visible = index === state\.activeKicker;/g) || []).length >= 3);
  assert.match(stadium, /state\.activeKicker = Math\.min\(4, Math\.max\(0, kicker - 1\)\);\s*\n\s*state\.role = role;\s*\n\s*showActiveKicker\(\);/);
  /* 助走の開始位置はカメラ（0, 3.3, 7.6）の画角に入る範囲に置く */
  const right = stadium.match(/right: \{[^}]*startX: (-?[\d.]+), startZ: ([\d.]+)/);
  assert.ok(right, 'RUN_UP.right');
  assert.ok(Math.abs(Number(right[1])) <= 0.9, `startX ${right[1]} は画面内`);
});

test('Build 17: キーパーはフィールド選手と違う色（緑）で、手にはグローブ', () => {
  const stadium = read('src/three/stadium.js');
  const gk = stadium.match(/const GK_SPEC = Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert.ok(gk, 'GK_SPEC');
  assert.match(gk[1], /primary: '#28c76f'/);
  const shorts = stadium.match(/shirt: GK_SPEC,\s*\n\s*shorts: \{ color: '([^']+)'/);
  assert.ok(shorts, 'キーパーのショーツ');
  assert.notEqual(shorts[1].toLowerCase(), '#28c76f', 'シャツと同じ色にしない');
  assert.match(stadium, /gloveColor: keeper \? '#f2f5fa' : null/);
  /* グローブはキットの塗り分け（glove）で描く */
  const texture = read('src/three/kit-texture.js');
  assert.match(texture, /glove: 7/);
});

test('Build 17: キットの色は元の陰影を残して塗り替える（縫い目を線にしない）', () => {
  const texture = read('src/three/kit-texture.js');
  assert.match(texture, /const SMALL = 24;/);
  assert.match(texture, /const shade = clamp\(1 \+ \(soft \/ mean - 1\)/);
  /* UV の島の外（黒）は色をにじませて埋める */
  assert.match(texture, /for \(let pass = 0; pass < 8; pass \+= 1\)/);
});
