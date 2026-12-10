import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mirrorClip, CATEGORY } from '../src/three/retarget.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const clips = JSON.parse(read('assets/anim/clips.json'));

/* ------------------------------------------------------------------ *\
 * Build 16: 3D選手（Mixamo）とゴール・ネット・ピッチ
 *   ルール・操作・UI はそのまま。3D の見た目だけを刷新したことの確認。
 * ------------------------------------------------------------------ */

test('Build 16: Mixamo クリップ一式が同梱されている（キッカー5種・キーパー7種）', () => {
  const names = Object.keys(clips).sort();
  assert.deepEqual(names, [
    'keeper_catch', 'keeper_celebrate', 'keeper_dive', 'keeper_dive2',
    'keeper_idle', 'keeper_miss', 'keeper_sidestep', 'kicker_celebrate',
    'kicker_idle', 'kicker_kick_fast', 'kicker_miss', 'kicker_pk', 'kicker_run',
  ]);
  for (const [name, clip] of Object.entries(clips)) {
    assert.ok(clip.frames > 5, `${name}: フレーム数`);
    assert.ok(clip.duration > 0.1, `${name}: 長さ`);
    assert.equal(clip.fps, 30, `${name}: 30fps`);
    assert.ok(Object.keys(clip.bones).length >= 20, `${name}: ボーン数`);
    for (const [bone, entry] of Object.entries(clip.bones)) {
      assert.equal(entry.d.length, clip.frames * 4, `${name}/${bone}: フレームぶんの回転`);
    }
    assert.equal(clip.hips.length, clip.frames, `${name}: 腰の移動`);
  }
  /* キッカー待機・PKキック・喜び・悔しがり／キーパー構え・左右ダイブ・キャッチ・喜び・ミス */
  assert.ok(clips.kicker_kick_fast.duration < 1.0, 'キックは短く（ゲームの0.78秒に収まる）');
  /* 12/09 受領: 助走付き PK（1.5秒・46コマ）／ジョグ／キーパーの横移動（0.53秒） */
  assert.equal(clips.kicker_pk.frames, 46);
  assert.ok(Math.abs(clips.kicker_pk.duration - 1.5) < 0.02, `${clips.kicker_pk.duration}`);
  assert.equal(clips.kicker_run.frames, 40, 'ジョグは Strike Forward Jog（1.3秒）');
  assert.equal(clips.keeper_sidestep.frames, 17);
  assert.ok(clips.keeper_sidestep.duration < 0.6);
  assert.ok(clips.keeper_idle.frames > 60);
  assert.ok(clips.keeper_dive.frames > 60);
  assert.ok(clips.keeper_dive2.frames > 60);
});

test('Build 16: 左右反転（左利き）は左右のボーンを入れ替え、x を鏡映する', () => {
  const clip = clips.kicker_kick_fast;
  const mirrored = mirrorClip(clip);
  assert.notEqual(mirrored, clip);
  assert.equal(mirrorClip(clip), mirrored, '同じクリップは1回だけ作る');
  /* 左右が入れ替わる */
  assert.ok(mirrored.bones.RightUpLeg && mirrored.bones.LeftUpLeg);
  const leftLeg = clip.bones.LeftUpLeg.d.slice(0, 8);
  const rightLeg = mirrored.bones.RightUpLeg.d.slice(0, 8);
  assert.equal(rightLeg[0], leftLeg[0], 'x はそのまま');
  assert.equal(rightLeg[1], -leftLeg[1], 'y は反転');
  assert.equal(rightLeg[2], -leftLeg[2], 'z は反転');
  assert.equal(rightLeg[3], leftLeg[3], 'w はそのまま');
  /* 腰の左右も反転する */
  assert.equal(mirrored.hips[10][0], -clip.hips[10][0]);
  /* 元のクリップは壊さない */
  assert.notEqual(clip.bones.LeftUpLeg.d[1], 0);
});

test('Build 16: 3D選手のモデルとキットのテクスチャが同梱されている（軽い）', () => {
  const model = statSync(resolve(ROOT, 'assets/models/player.glb'));
  assert.ok(model.size > 800 * 1024 && model.size < 2600 * 1024, `${model.size} bytes`);
  const kit = statSync(resolve(ROOT, 'assets/models/player-kit.jpg'));
  assert.ok(kit.size > 200 * 1024 && kit.size < 900 * 1024);
  const region = statSync(resolve(ROOT, 'assets/models/kit-region.png'));
  assert.ok(region.size > 20 * 1024 && region.size < 400 * 1024);
  const keeper = statSync(resolve(ROOT, 'assets/models/kit-region-keeper.png'));
  assert.ok(keeper.size > 20 * 1024 && keeper.size < 400 * 1024);
  const bundle = statSync(resolve(ROOT, 'assets/anim/clips.json'));
  assert.ok(bundle.size < 800 * 1024, `${bundle.size} bytes`);
});

test('Build 16: スタジアムは3D選手を使い、読めない環境では従来のキャラクターに戻る', () => {
  const stadium = read('src/three/stadium.js');
  assert.match(stadium, /import \{[\s\S]*loadAthletes[\s\S]*\} from '\.\/athlete\.js';/);
  assert.match(stadium, /function spawnPlayer\(style, \{ keeper = false/);
  assert.match(stadium, /if \(athletesReady\(\) && \(style === 'stylized' \|\| ATHLETE_ALL_STYLES\)\)/);
  assert.match(stadium, /return buildCharacter\(\{ style, keeper, tone, footed, hair: keeper \? look\.oppHair : look\.myHair \}\);/);
  /* キック・ダイブ・喜び・悔しがりは選手のアニメーション */
  assert.match(stadium, /if \(shooter\.userData\.athlete\) kickAthlete\(shooter, pose\);\s*\n\s*else poseKick\(shooter, pose\);/);
  assert.match(stadium, /if \(keeper\.userData\.athlete\) diveAthlete\(keeper, sideX\);/);
  assert.match(stadium, /poseDive\(keeper, eased, now\)/);
  assert.match(stadium, /startEmote\(goal\)/);
  /* 選手の作り直しで位置・向きを引き継ぐ */
  assert.match(stadium, /function rebuildPlayers\(\)/);
  assert.match(stadium, /kickerWasVisible|keeperVisible/);
});

test('Build 16: ゴールは後ろのフレームでネットを支え、ネットは当たった場所が波打つ', () => {
  const stadium = read('src/three/stadium.js');
  assert.match(stadium, /const rearZ = GOAL_Z - 1\.8;/);
  assert.match(stadium, /rearTopBar\.position\.set\(0, rearTop, rearZ\);/);
  assert.match(stadium, /position\.setZ\(i, -\(push \* 0\.42 \+ fall \* decay \* wave\.energy \* 0\.16\)\);/);
  assert.match(stadium, /const netSegmentsX = 28;/);
  /* ボールは進行方向に垂直な軸で回る */
  assert.match(stadium, /ball\.rotateOnWorldAxis\(spinAxis/);
});

test('Build 16: ピッチの白線は3Dのゴールの位置に合わせてある', () => {
  const textures = read('src/three/textures.js');
  assert.match(textures, /const goalZ = -9;/);
  assert.match(textures, /const goalHalf = 3\.66;/);
  assert.match(textures, /ctx\.strokeRect\(px\(-20\.16\), py\(goalZ\), px\(20\.16\) - px\(-20\.16\), py\(goalZ \+ 16\.5\) - py\(goalZ\)\);/);
  assert.match(textures, /ctx\.strokeRect\(px\(-9\.16\), py\(goalZ\), px\(9\.16\) - px\(-9\.16\), py\(goalZ \+ 5\.5\) - py\(goalZ\)\);/);
  /* スポットは描かない（近くで白い塊に見えるため） */
  assert.match(textures, /ペナルティスポットはボールが乗るので描かない/);
});

test('Build 16: 選手のモーションはゲームの時間割りに合わせてある', () => {
  const athlete = read('src/three/athlete.js');
  /* キックは助走300ms＋飛翔520ms の中の接触（0.78秒）に合わせる */
  assert.match(athlete, /kickerKick:      \{ clip: 'kicker_pk', window: \[0\.69, 1\.46\], rate: 1, contact: \{ pose: 0\.33, at: 1\.2 \}, dip: true \}/);
  assert.match(athlete, /kickerIdle:      \{ clip: 'kicker_idle'/);
  assert.match(athlete, /keeperDiveL:     \{ clip: 'keeper_dive'/);
  assert.match(athlete, /keeperDiveR:     \{ clip: 'keeper_dive2'/);
  /* 3D選手の骨格の名前（Mixamo 準拠） */
  for (const name of ['Hips', 'Spine', 'Spine01', 'Spine02', 'neck', 'Head', 'LeftUpLeg', 'RightToeBase']) {
    assert.ok(CATEGORY[name], name);
  }
});
