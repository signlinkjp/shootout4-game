import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG } from '../src/config.js';
import { LANGUAGES, DICT, tr } from '../src/i18n.js';
import { newMatch } from '../src/core/rules.js';
import {
  GOAL_PICK_MARGIN, clientToNdc, goalZoneFromWorld,
} from '../src/core/controls.js';
import { matchView } from '../src/ui/match.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');

/* ------------------------------------------------------------------ *\
 * Build 15: ゴールの直接タップ（蹴る側だけ）
 * ------------------------------------------------------------------ */

test('Build 15: タップ位置 → 正規化デバイス座標（-1〜1）', () => {
  const rect = { left: 50, top: 100, width: 200, height: 300 };
  assert.deepEqual(clientToNdc(50, 100, rect), { x: -1, y: 1 });
  assert.deepEqual(clientToNdc(250, 400, rect), { x: 1, y: -1 });
  const center = clientToNdc(150, 250, rect);
  assert.ok(Math.abs(center.x) < 1e-9);
  assert.ok(Math.abs(center.y) < 1e-9);
  /* 画面外（キャンバスの外）も座標としては返る（判定側で弾く） */
  assert.equal(clientToNdc(0, 0, rect).x < -1, true);
  /* 幅・高さが無い（まだ描かれていない）ときは判定しない */
  assert.equal(clientToNdc(10, 10, { left: 0, top: 0, width: 0, height: 0 }), null);
  assert.equal(clientToNdc(10, 10, null), null);
  assert.equal(clientToNdc(NaN, 10, rect), null);
});

test('Build 15: ゴール面上の点 → 4方向（左上・右上・左下・右下）', () => {
  const go = { halfWidth: 3.66, height: 2.44 };
  assert.equal(goalZoneFromWorld({ x: -1.2, y: 2.0 }, go), 'TL');
  assert.equal(goalZoneFromWorld({ x: 1.2, y: 2.0 }, go), 'TR');
  assert.equal(goalZoneFromWorld({ x: -1.2, y: 0.6 }, go), 'BL');
  assert.equal(goalZoneFromWorld({ x: 1.2, y: 0.6 }, go), 'BR');
  /* ZONES の狙いどころ（3D のボールが行く場所）は、そのままの方向になる */
  for (const [dir, zone] of Object.entries({ TL: { x: -0.62, y: 0.62 }, TR: { x: 0.62, y: 0.62 }, BL: { x: -0.62, y: 0.18 }, BR: { x: 0.62, y: 0.18 } })) {
    const point = {
      x: zone.x * (go.halfWidth - 0.22),
      y: zone.y > 0.5 ? go.height * 0.8 : go.height * 0.28,
    };
    assert.equal(goalZoneFromWorld(point, go), dir, dir);
  }
  assert.equal(goalZoneFromWorld({ x: NaN, y: 1 }, go), null);
  assert.equal(goalZoneFromWorld(null, go), null);
});

test('Build 15: ゴールの外は選ばない。ポスト外・クロスバー上には少しゆとり', () => {
  const go = { halfWidth: 3.66, height: 2.44 };
  /* ポストのすぐ外・クロスバーのすぐ上は押せる */
  assert.equal(goalZoneFromWorld({ x: go.halfWidth + GOAL_PICK_MARGIN.side - 0.01, y: 1.8 }, go), 'TR');
  assert.equal(goalZoneFromWorld({ x: go.halfWidth + GOAL_PICK_MARGIN.side + 0.01, y: 1.8 }, go), null);
  assert.equal(goalZoneFromWorld({ x: 0.5, y: go.height + GOAL_PICK_MARGIN.top - 0.01 }, go), 'TR');
  assert.equal(goalZoneFromWorld({ x: 0.5, y: go.height + GOAL_PICK_MARGIN.top + 0.01 }, go), null);
  /* 芝生（ゴールラインの下）も少しだけ許す。それより下は選ばない */
  assert.equal(goalZoneFromWorld({ x: -0.5, y: -GOAL_PICK_MARGIN.bottom + 0.01 }, go), 'BL');
  assert.equal(goalZoneFromWorld({ x: -0.5, y: -GOAL_PICK_MARGIN.bottom - 0.01 }, go), null);
  /* ゴールから遠く離れたスタンドは選ばない */
  assert.equal(goalZoneFromWorld({ x: 12, y: 6 }, go), null);
  assert.equal(goalZoneFromWorld({ x: 0, y: 9 }, go), null);
});

test('Build 15: 3Dスタジアムはタップ位置からゴール面へレイを当てて判定する', () => {
  const stadium = read('src/three/stadium.js');
  assert.match(stadium, /import \{ clientToNdc, goalZoneFromWorld \} from '\.\.\/core\/controls\.js';/);
  assert.match(stadium, /const goalPickPlane = new THREE\.Plane\(new THREE\.Vector3\(0, 0, 1\), -GOAL_Z\)/);
  assert.match(stadium, /setFromCamera\(goalPickNdc, camera\)/);
  assert.match(stadium, /intersectPlane\(goalPickPlane, goalPickHit\)/);
  assert.match(stadium, /function pickGoalZone\(clientX, clientY\)/);
  /* 返す API に入っている */
  assert.match(stadium, /\n    pickGoalZone,\n/);
  assert.match(stadium, /\n    goalScreenPoints,\n/);
});

test('Build 15: ゴール直接タップは蹴る側（キッカー）だけ。決定後・交代中・演出中は受けない', () => {
  const main = read('src/main.js');
  assert.match(main, /function attachGoalTap\(\)/);
  assert.match(main, /match\.role !== 'shoot'\) return;/);
  assert.match(main, /match\.confirmed \|\| match\.handover\) return;/);
  assert.match(main, /stadium\.state && stadium\.state\.busy/);
  assert.match(main, /const dir = stadium\.pickGoalZone\(event\.clientX, event\.clientY\);/);
  assert.match(main, /selectDirection\(dir\)/);
  assert.match(main, /attachGoalTap\(\);/);
  /* キーパーの駆け引き（横スライド）はそのまま残す */
  assert.match(main, /function attachKeeperDrag\(\)/);
  assert.match(main, /zone\.addEventListener\('pointermove'/);
});

test('Build 15: 試合画面にゴール直接タップの案内（蹴る番だけ出す）', () => {
  for (const language of LANGUAGES) {
    const state = newMatch({ first: 'me' });
    const prefs = { country: 'JP', opponent: 'BR', sound: true, bgm: true };
    const view = matchView({ t: (key) => tr(language, key), prefs, state, language });
    assert.match(view, /id="goal-tap-hint"/, language);
    assert.match(view, /data-testid="goal-tap-hint"/, language);
    assert.ok(view.includes(tr(language, 'goalTapHint')), language);
  }
  const main = read('src/main.js');
  /* 案内の表示・非表示は蹴る番（shoot）で切り替える */
  assert.match(main, /tapHint\.hidden = !\(match && match\.role === 'shoot' && !match\.confirmed && !match\.handover && Boolean\(stadium\)\);/);
});

test('Build 15: 遊び方（12言語）とストア説明文にゴール直接タップを追記', () => {
  const tapWords = {
    ja: /直接タップ/,
    en: /tapping the spot/,
    'zh-Hans': /直接点按/,
    'zh-Hant': /直接點按/,
    ko: /직접 눌러도/,
    es: /tocando directamente/,
    pt: /tocando direto/,
    fr: /touchant directement/,
    de: /direkt auf die gewünschte Stelle/,
    it: /toccando direttamente/,
    th: /แตะตำแหน่ง/,
    id: /mengetuk langsung/,
  };
  for (const language of LANGUAGES) {
    const hint = tr(language, 'goalTapHint');
    assert.ok(hint && hint.trim().length > 0, `${language} goalTapHint`);
    assert.notEqual(hint, 'goalTapHint', language);
    const rules = tr(language, 'rulesText');
    assert.match(rules, tapWords[language], `${language} rulesText`);
  }
  /* キーパー側はボタンで選ぶと明記（言語ごとの言い回しがある） */
  assert.match(tr('ja', 'rulesText'), /キーパーは4方向ボタンで選びます/);
  assert.match(tr('en', 'rulesText'), /as keeper you choose with the four buttons/i);

  const store = read('docs/app-store.md');
  assert.match(store, /ゴール（🥅）の狙いたい場所を直接タップしても選べます/);
  assert.match(store, /tap the spot you want on the goal \(🥅\) itself/);
});

test('Build 18 / v1.0.1 に全ファイルのビルド番号が揃っている', () => {
  assert.equal(CONFIG.version, '1.0.1');
  assert.equal(CONFIG.build, 18);

  const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
  const builds = [...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((match) => match[1]);
  assert.deepEqual(builds, ['18', '18']);

  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '1.0.1');
  assert.match(pkg.description, /Build 18/);
  assert.match(read('src/config.js'), /build: 18/);
  assert.match(read('README.md'), /v1\.0\.1 \/ Build 18/);
  assert.match(read('docs/testflight-setup.md'), /\*\*18\*\*/);
  assert.match(read('docs/ios-testflight.yml'), /TestFlight Build 18/);
  assert.match(read('docs/android-play.yml'), /versionCode 15/);
});
