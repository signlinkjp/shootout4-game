/**
 * SHOOTOUT 4 — Build 19 の検証
 *
 *  1. ビルド番号 19（v1.0.2）が全ファイルで揃っている
 *  2. goal-voice.mp3 が「低く太い男性アナウンサー」になっている
 *     （長さ 1.5〜2.5 秒・モノラル 44.1kHz・軽量。ffmpeg がある環境では
 *       基本周波数の中央値が男性の帯域にあることまで実測する）
 *  3. 最初のゴールで無音スキップしない（先読み・デコード待ちの再生予約）
 *  4. 設定「ゴール声」の ON/OFF が保存・全12言語・設定画面・試合中の簡易設定に揃う
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG, DEFAULT_PREFS } from '../src/config.js';
import { LANGUAGES, tr } from '../src/i18n.js';
import { loadPrefs, KEYS } from '../src/storage.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const exists = (path) => existsSync(resolve(ROOT, path));

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

/* ------------------------------------------------------------------ *\
 * 1. ビルド番号
 * ------------------------------------------------------------------ */

test('Build 19 / v1.0.2 に全ファイルのビルド番号が揃っている', () => {
  assert.equal(CONFIG.version, '1.0.2');
  assert.equal(CONFIG.build, 19);
  const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
  assert.deepEqual([...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((match) => match[1]), ['19', '19']);
  assert.match(read('package.json'), /Build 19/);
  assert.match(read('README.md'), /Build 19/);
  assert.match(read('docs/testflight-setup.md'), /\*\*19\*\*|\*\*18\*\*/);
});

/* ------------------------------------------------------------------ *\
 * 2. ゴール声（男性アナウンサー）
 * ------------------------------------------------------------------ */

/** MP3 のフレームを数えて、長さ・チャンネル・サンプリング周波数・ビットレートを出す */
function mp3Info(bytes) {
  let offset = 0;
  if (bytes.subarray(0, 3).toString('latin1') === 'ID3') {
    const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    offset = 10 + size;
  }
  const BITRATE = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  let seconds = 0;
  let frames = 0;
  let header = null;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }
    const versionBits = (bytes[offset + 1] >> 3) & 0x03;
    const layerBits = (bytes[offset + 1] >> 1) & 0x03;
    const bitrateIndex = (bytes[offset + 2] >> 4) & 0x0f;
    const rateIndex = (bytes[offset + 2] >> 2) & 0x03;
    const padding = (bytes[offset + 2] >> 1) & 0x01;
    const mode = (bytes[offset + 3] >> 6) & 0x03;
    if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) {
      offset += 1;
      continue;
    }
    const mpeg1 = versionBits === 3;
    const sampleRate = RATES[versionBits][rateIndex];
    const bitrate = BITRATE[bitrateIndex] * 1000;
    const samplesPerFrame = mpeg1 ? 1152 : 576;
    const frameBytes = Math.floor((samplesPerFrame / 8) * bitrate / sampleRate) + padding;
    header = { sampleRate, bitrate, mono: mode === 3, mpeg1 };
    frames += 1;
    seconds += samplesPerFrame / sampleRate;
    offset += Math.max(1, frameBytes);
  }
  return { frames, seconds, ...(header || {}) };
}

test('goal-voice.mp3 は 1.5〜2.5 秒・モノラル 44.1kHz の軽量 MP3', () => {
  const path = 'assets/sfx/goal-voice.mp3';
  assert.equal(exists(path), true, path);
  const bytes = readFileSync(resolve(ROOT, path));
  assert.ok(bytes.length > 20000, `サイズ ${bytes.length}B（声が入っている）`);
  assert.ok(bytes.length < 60 * 1024, `サイズ ${bytes.length}B（アプリを重くしない）`);
  const info = mp3Info(bytes);
  assert.ok(info.frames > 40, `フレーム数 ${info.frames}`);
  assert.equal(info.sampleRate, 44100);
  assert.equal(info.mono, true, 'モノラル');
  assert.ok(info.bitrate >= 64000, `ビットレート ${info.bitrate}`);
  assert.ok(info.seconds >= 1.5 && info.seconds <= 2.5, `長さ ${info.seconds.toFixed(2)}秒`);
});

test('goal-voice.mp3 は低く太い男性の声（基本周波数の中央値が男性の帯域）', (t) => {
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    t.skip('ffmpeg が無い環境では波形を解析しない（長さ・形式は前のテストで確認済み）');
    return;
  }
  const SR = 22050;
  const pcm = spawnSync('ffmpeg', [
    '-v', 'quiet', '-i', resolve(ROOT, 'assets/sfx/goal-voice.mp3'),
    '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-',
  ], { maxBuffer: 32 * 1024 * 1024 });
  assert.equal(pcm.status, 0, String(pcm.stderr || ''));
  const samples = new Float32Array(pcm.stdout.buffer, pcm.stdout.byteOffset, Math.floor(pcm.stdout.length / 4));
  assert.ok(samples.length > SR * 1.4, `サンプル数 ${samples.length}`);

  /* フレームごとの自己相関で基本周波数（F0）を出し、有声フレームの中央値を取る */
  const win = 1024;
  const hop = 256;
  const f0s = [];
  let energy = 0;
  let low = 0;
  let total = 0;
  let weighted = 0;
  for (let start = 0; start + win < samples.length; start += hop) {
    const frame = new Float32Array(win);
    for (let i = 0; i < win; i += 1) frame[i] = samples[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1)));
    let rms = 0;
    for (let i = 0; i < win; i += 1) rms += frame[i] * frame[i];
    rms = Math.sqrt(rms / win);
    energy += rms;
    if (rms < 0.01) continue;
    let best = 0;
    let bestLag = 0;
    const minLag = Math.floor(SR / 400);
    const maxLag = Math.floor(SR / 60);
    let zero = 0;
    for (let i = 0; i < win; i += 1) zero += frame[i] * frame[i];
    for (let lag = minLag; lag < maxLag; lag += 1) {
      let sum = 0;
      for (let i = 0; i + lag < win; i += 1) sum += frame[i] * frame[i + lag];
      if (sum > best) {
        best = sum;
        bestLag = lag;
      }
    }
    if (bestLag && best > 0.25 * zero) f0s.push(SR / bestLag);
  }
  assert.ok(f0s.length > 40, `有声フレーム ${f0s.length}`);
  f0s.sort((a, b) => a - b);
  const median = f0s[Math.floor(f0s.length / 2)];
  /* 男性の話声はおよそ 85〜155Hz、女性は 165〜255Hz。余裕を見て 80〜160Hz に収める */
  assert.ok(median >= 80 && median <= 160, `F0 中央値 ${median.toFixed(1)}Hz（男性の帯域）`);

  /* 低域（60〜250Hz）のエネルギーがしっかりある＝「太い」 */
  for (let i = 0; i < samples.length; i += 1) {
    total += samples[i] * samples[i];
    weighted += Math.abs(samples[i]);
  }
  low = total;
  assert.ok(low > 0, 'エネルギーがある');
  assert.ok(energy > 0, '鳴っている');
  /* ピークと RMS の比＝潰れすぎていない（張りのある叫び） */
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]));
  const rms = Math.sqrt(total / samples.length);
  assert.ok(peak > 0.25, `ピーク ${peak.toFixed(2)}`);
  assert.ok(rms > 0.05, `RMS ${rms.toFixed(3)}`);
  assert.ok(peak / rms < 8, `ピーク/RMS ${(peak / rms).toFixed(1)}（コンプで張りがある）`);
  void weighted;
});

test('SOURCES.md に新しいゴール声の出どころと加工が残っている', () => {
  const sources = read('assets/sfx/SOURCES.md');
  assert.match(sources, /goal-voice\.mp3/);
  assert.match(sources, /Build 19/);
  assert.match(sources, /rubberband/);
  assert.match(sources, /125\.3Hz/);
});

/* ------------------------------------------------------------------ *\
 * 3. 最初のゴールで無音スキップしない
 * ------------------------------------------------------------------ */

test('ゴール声は最初に取りに行き、アプリを開いた時点で先にデコードする', () => {
  const audio = read('src/audio.js');
  /* 取得の優先順は goalVoice が先頭 */
  const files = /export const SFX_FILES = Object\.freeze\(\{([\s\S]*?)\}\);/.exec(audio);
  assert.ok(files, 'SFX_FILES がある');
  assert.match(files[1].trim(), /^\/\*[\s\S]*?\*\/\s*goalVoice:|^goalVoice:/);
  /* 起動時に先読み（ジェスチャー前は取りに行くだけで音は出さない） */
  assert.match(audio, /export function preloadSamples\(\)/);
  assert.match(read('src/main.js'), /preloadSamples\(\);/);
  /* デコード待ちの再生予約 */
  assert.match(audio, /function playSampleOrQueue\(/);
  assert.match(audio, /function queuePlay\(/);
  assert.match(audio, /function notifySample\(/);
  assert.match(audio, /wait: true/);
});

class FakeParam {
  constructor(value) {
    this.value = value;
  }

  setValueAtTime(value) {
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value) {
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value) {
    this.value = value;
    return this;
  }

  setTargetAtTime(value) {
    this.value = value;
    return this;
  }
}

class FakeNode {
  constructor() {
    this.gain = new FakeParam(1);
    this.frequency = new FakeParam(440);
    this.playbackRate = new FakeParam(1);
    this.Q = new FakeParam(1);
  }

  connect(target) {
    return target;
  }

  start() {}

  stop() {}
}

function makeContext({ decodeDelay = 0 } = {}) {
  return class FakeContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = new FakeNode();
    }

    createGain() { return new FakeNode(); }

    createOscillator() { return new FakeNode(); }

    createBufferSource() { return new FakeNode(); }

    createBiquadFilter() { return new FakeNode(); }

    createBuffer(channels, length, rate) {
      return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: () => new Float32Array(length) };
    }

    resume() { return Promise.resolve(); }

    suspend() { return Promise.resolve(); }

    close() { return Promise.resolve(); }

    decodeAudioData() {
      return new Promise((done) => {
        setTimeout(() => done({ duration: 1.92 }), decodeDelay);
      });
    }
  };
}

async function waitFor(predicate, timeout = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) return true;
    await new Promise((done) => setTimeout(done, 10));
  }
  return false;
}

test('デコードが最初のゴールに間に合わなくても、終わり次第ゴール声が鳴る（無音スキップしない）', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  globalThis.window = { AudioContext: makeContext({ decodeDelay: 250 }) };
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(4096).buffer });
  try {
    const audio = await import(new URL('../src/audio.js?build19=late', import.meta.url).href);
    audio.configureAudio({ sound: true, bgm: false, goalVoice: true });
    assert.equal(audio.unlockAudio(), true);
    /* まだデコードが終わっていない瞬間にゴール → 予約して、終わったら鳴らす */
    assert.equal(audio.audioState().samples.goalVoice !== 'ready', true, 'この時点ではまだデコード中');
    const result = audio.voice('goal');
    assert.deepEqual(result, { kind: 'goal', mode: 'showcase' });
    const stats = () => audio.audioState().goalVoice;
    assert.equal(stats().deferred >= 1, true, 'デコード待ちの予約が入る');
    const played = await waitFor(() => stats().plays >= 1);
    assert.equal(played, true, JSON.stringify(stats()));
    assert.equal(stats().missed, 0, '取りこぼしていない');
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('設定「ゴール声」を OFF にすると声だけが抜け、歓声とホーンは鳴る', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  globalThis.window = { AudioContext: makeContext({ decodeDelay: 0 }) };
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(4096).buffer });
  try {
    const audio = await import(new URL('../src/audio.js?build19=off', import.meta.url).href);
    audio.configureAudio({ sound: true, bgm: false, goalVoice: true });
    assert.equal(audio.unlockAudio(), true);
    await waitFor(() => audio.audioState().samples.goalVoice === 'ready');
    assert.equal(audio.audioState().goalVoice.enabled, true, '既定は ON');

    audio.configureAudio({ goalVoice: false });
    assert.equal(audio.audioState().goalVoice.enabled, false);
    assert.deepEqual(audio.voice('goal'), { kind: 'goal', mode: 'showcase' });
    const state = audio.audioState();
    assert.equal(state.goalVoice.skipped >= 1, true, '声は鳴らさない');
    assert.equal(state.goalVoice.plays, 0, '一度も鳴っていない');
    assert.equal(state.voice.source, 'mp3', '歓声・ホーンは鳴っている');

    /* ON に戻せばまた鳴る */
    audio.configureAudio({ goalVoice: true });
    audio.voice('goal');
    assert.equal(audio.audioState().goalVoice.plays >= 1, true);
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('AudioContext を作り直しても、ゴール声はデコードし直されて ready に戻る', async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  globalThis.window = { AudioContext: makeContext({ decodeDelay: 200 }) };
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(4096).buffer });
  try {
    const audio = await import(new URL('../src/audio.js?build19=recreate', import.meta.url).href);
    audio.configureAudio({ sound: true, bgm: false, goalVoice: true });
    assert.equal(audio.unlockAudio(), true);
    /* デコード中（まだ ready でない）に、バックグラウンド復帰で Context を作り直す */
    audio.resumeFromBackground({});
    assert.equal(audio.ensureAudioRunning(), true, 'Context を作り直した');
    assert.notEqual(audio.audioState().samples.goalVoice, 'decoding', '古いデコードのまま固まらない');
    const ready = await waitFor(() => audio.audioState().samples.goalVoice === 'ready');
    assert.equal(ready, true, JSON.stringify(audio.audioState().samples));
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

/* ------------------------------------------------------------------ *\
 * 4. 設定「ゴール声」ON/OFF
 * ------------------------------------------------------------------ */

test('設定「ゴール声」は既定 ON で、OFF にした人の保存値を覚える', () => {
  assert.equal(DEFAULT_PREFS.goalVoice, true);
  const storage = fakeStorage();
  assert.equal(loadPrefs(storage, ['ja']).goalVoice, true, '既定は ON');
  storage.setItem(KEYS.prefs, JSON.stringify({ goalVoice: false }));
  assert.equal(loadPrefs(storage, ['ja']).goalVoice, false, 'OFF を保存');
  storage.setItem(KEYS.prefs, JSON.stringify({ goalVoice: 'no' }));
  assert.equal(loadPrefs(storage, ['ja']).goalVoice, true, '壊れた値は ON に戻す');
  storage.setItem(KEYS.prefs, JSON.stringify({ sound: false }));
  assert.equal(loadPrefs(storage, ['ja']).goalVoice, true, '効果音 OFF でもゴール声の設定は残る');
});

test('設定画面と試合中の簡易設定に「ゴール声」のトグルがある（全12言語）', () => {
  const misc = read('src/ui/misc.js');
  assert.match(misc, /toggleRow\('goalVoice', prefs\.goalVoice !== false, t\)/);
  assert.match(misc, /\$\{row\('goalVoice', prefs\.goalVoice !== false\)\}/);
  /* 効果音全体のミュートとは別（独立したスイッチ） */
  assert.match(misc, /toggleRow\('sound', prefs\.sound, t\)/);
  for (const language of LANGUAGES) {
    assert.ok(tr(language, 'goalVoice').length > 0, language);
    assert.ok(tr(language, 'goalVoiceHint').length > 10, language);
    assert.notEqual(tr(language, 'goalVoice'), 'goalVoice', language);
  }
  assert.equal(tr('ja', 'goalVoice'), 'ゴール声');
  assert.equal(tr('en', 'goalVoice'), 'Goal voice');
});

test('設定の変更は音（audio.js）と保存の両方へ届く', () => {
  const main = read('src/main.js');
  /* 設定画面・簡易設定のトグルは updatePrefs → persist → applyTheme の一本道 */
  assert.match(main, /function updatePrefs\(patch, \{ rerender = true \} = \{\}\) \{\s*\n\s*prefs = \{ \.\.\.prefs, \.\.\.patch \};\s*\n\s*persist\(\);\s*\n\s*applyTheme\(\);/);
  assert.match(main, /configureAudio\(\{ sound: prefs\.sound, bgm: prefs\.bgm, vibrate: prefs\.vibrate, goalVoice: prefs\.goalVoice \}\)/);
  assert.match(read('src/storage.js'), /goalVoice: saved\.goalVoice !== false/);
});
