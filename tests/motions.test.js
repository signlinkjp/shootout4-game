import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mirrorClip } from '../src/three/retarget.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const clips = JSON.parse(read('assets/anim/clips.json'));

/* ------------------------------------------------------------------ *\
 * 12/09〜12/10 受領素材の組み込み（Build 18）
 *  ・助走付き PK・ジョグ・キーパーの横移動のモーション（選手モデルは今のまま）
 *  ・左利き設定（左足で蹴る・画面右から助走する）
 *  ・「ゴーーール！」の声
 * ------------------------------------------------------------------ */

test('新モーション: 助走付きPK・ジョグ・GKサイドステップがクリップに入っている', () => {
  for (const name of ['kicker_pk', 'kicker_run', 'keeper_sidestep']) {
    assert.ok(clips[name], name);
  }
  assert.equal(clips.kicker_pk.frames, 46, 'PK は 46コマ（1.5秒）');
  assert.equal(clips.kicker_pk.fps, 30);
  assert.equal(clips.kicker_run.frames, 40, 'ジョグは Strike Forward Jog（1.3秒）');
  assert.ok(Object.keys(clips.kicker_pk.bones).length >= 20);
  /* 助走〜踏込〜キックが1本（助走で前に進み、踏み込みで止まる） */
  const hips = clips.kicker_pk.hips;
  assert.ok(hips[0][2] < 0.5 && hips[hips.length - 1][2] > 2.5, '助走で前に進む');
  assert.ok(clips.keeper_sidestep.frames >= 15 && clips.keeper_sidestep.frames <= 20);
  /* 元モデル（24ボーン）に無い骨を混ぜない：既存クリップと同じ骨の並び */
  const base = Object.keys(clips.kicker_idle.bones).sort();
  for (const name of ['kicker_pk', 'kicker_run', 'keeper_sidestep']) {
    assert.deepEqual(Object.keys(clips[name].bones).sort(), base, `${name} の骨`);
  }
});

test('新モーション: キックは助走付きPKの1本で、接触フレームをゲームの0.3秒に合わせる', () => {
  const athlete = read('src/three/athlete.js');
  assert.match(athlete, /kickerKick:\s*\{ clip: 'kicker_pk', window: \[0\.69, 1\.46\], rate: 1, contact: \{ pose: 0\.33, at: 1\.2 \}, dip: true \}/);
  /* ゲーム側は助走0.3秒の終わり（pose 0.33）を接触として渡す（stadium.js） */
  const stadium = read('src/three/stadium.js');
  assert.match(stadium, /const pose = Math\.min\(1, elapsed \* 0\.33 \/ flight\.runUp\);/);
  /* pose → クリップ時刻の変換（接触で折れる2段の時間割り） */
  assert.match(athlete, /function clipTimeForPose\(def, pose\)/);
  assert.match(athlete, /return start \+ \(c\.at - start\) \* k;/);
});

test('新モーション: 右利きは画面左スタート・右足、左利きは画面右スタート・左足（ミラー）', () => {
  const athlete = read('src/three/athlete.js');
  const stadium = read('src/three/stadium.js');
  /* 利き足の設定が athlete.mirror に入り、キックがそのまま反転する */
  assert.match(stadium, /group\.userData\.athlete\.mirror = foot === 'left';/);
  assert.match(athlete, /setAction\(athlete, 'kickerKick', \{ fade: 90, mirror: athlete\.mirror \}\)/);
  /* 助走の立ち位置は左右で入れ替わる（画面 +X が右） */
  const right = stadium.match(/right: \{[^}]*startX: (-?[\d.]+)[^}]*plantX: (-?[\d.]+)/);
  const left = stadium.match(/left: \{[^}]*startX: (-?[\d.]+)[^}]*plantX: (-?[\d.]+)/);
  assert.ok(right && left, 'RUN_UP の左右');
  assert.ok(Number(right[1]) < 0 && Number(left[1]) > 0, '右利きは画面左・左利きは画面右から');
  assert.equal(Number(right[1]), -Number(left[1]), '左右対称');
  assert.equal(Number(right[2]), -Number(left[2]), '踏み込みも左右対称');
  /* 実際に捻る: PK の左右反転は左右の骨を入れ替え、腰の左右も反転する */
  const mirrored = mirrorClip(clips.kicker_pk);
  assert.ok(mirrored.bones.RightUpLeg && mirrored.bones.LeftUpLeg);
  assert.equal(mirrored.hips[20][0], -clips.kicker_pk.hips[20][0]);
  for (let i = 0; i < 8; i += 1) {
    const base = clips.kicker_pk.bones.LeftUpLeg.d[i];
    const want = i % 4 === 1 || i % 4 === 2 ? -base : base;
    assert.equal(mirrored.bones.RightUpLeg.d[i], want, `component ${i}`);
  }
  /* 接触フレームで左右の脚は別の姿勢（片足だけが振り抜かれる） */
  const kick = clips.kicker_pk.bones.RightUpLeg.d.slice(36 * 4, 36 * 4 + 4);
  const other = clips.kicker_pk.bones.LeftUpLeg.d.slice(36 * 4, 36 * 4 + 4);
  const dot = Math.abs(kick[0] * other[0] + kick[1] * other[1] + kick[2] * other[2] + kick[3] * other[3]);
  assert.ok(dot < 0.999, '接触フレームで左右の脚は別の姿勢');
});

test('新モーション: キーパーは蹴られる前に横移動で間を埋める（セーブ方向は見せない）', () => {
  const athlete = read('src/three/athlete.js');
  const stadium = read('src/three/stadium.js');
  assert.match(athlete, /keeperShuffle:\s*\{ clip: 'keeper_sidestep', window: \[0\.0, 0\.53\], rate: 1, dip: true \}/);
  assert.match(athlete, /export function shuffleAthlete\(group, side\)/);
  assert.match(athlete, /setAction\(athlete, 'keeperShuffle', \{ fade: 110, mirror: side < 0 \}\)/);
  /* 待機中に数秒おき、左右ランダム（セーブ方向とは無関係） */
  assert.match(stadium, /shuffleAthlete\(keeper, Math\.random\(\) < 0\.5 \? 1 : -1\)/);
});

test('新モーション: 助走の踏み込みで足が浮かないよう、腰の上下動を体の高さに乗せる', () => {
  const athlete = read('src/three/athlete.js');
  /* クリップの腰の上下（踏み込みで -0.14m）を使う（前後の移動はゲーム側の助走） */
  assert.match(athlete, /if \(def\.dip && clip\.hips\)/);
  assert.match(athlete, /athlete\.model\.position\.y = clip\.hips\[i0\]\[1\] \+ \(clip\.hips\[i1\]\[1\] - clip\.hips\[i0\]\[1\]\) \* k;/);
  const dip = clips.kicker_pk.hips[36][1];
  assert.ok(dip < -0.1, `接触フレームの腰は ${dip}m 下がる（これがないと両足が10cm以上浮く）`);
});

test('ゴール音声: 「ゴーーール！」の声をゴール演出の主役に置く', () => {
  const path = resolve(ROOT, 'assets/sfx/goal-voice.mp3');
  assert.equal(existsSync(path), true);
  const bytes = readFileSync(path);
  assert.ok(bytes.length > 12000 && bytes.length < 60 * 1024, `${bytes.length}B（軽い）`);
  const id3 = bytes.subarray(0, 3).toString('latin1') === 'ID3';
  const sync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  assert.ok(id3 || sync, 'MP3 として読める');
  const audio = read('src/audio.js');
  assert.match(audio, /goalVoice: 'goal-voice\.mp3'/);
  /* 声 → 歓声 → ホーン → ファンファーレ の順（声が埋もれない） */
  const showcase = audio.match(/function goalShowcase\(\) \{[\s\S]*?\n\}/)[0];
  const order = ['goalVoice', 'cheer', 'horn', 'fanfare'].map((key) => showcase.indexOf(`key: '${key}'`));
  assert.ok(order.every((index) => index > 0), '4つの音が入っている');
  assert.deepEqual([...order].sort((a, b) => a - b), order, '声がいちばん先');
  assert.match(read('assets/sfx/SOURCES.md'), /goal-voice\.mp3/);
});
