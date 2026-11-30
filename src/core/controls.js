/**
 * SHOOTOUT 4 — 指の位置とキーパーの左右（Build 7）
 *
 * キーパー視点のカメラは、ゴールの真後ろ（x = 0, z = -20.5）からキッカー方向（+Z）を見ている。
 * この向きでは、画面の右がワールドの -X、画面の左がワールドの +X になる
 * （キッカー視点は +Z から -Z を見るので、画面の右が +X。二人は向かい合っている）。
 * Build 9 でカメラを斜め後ろ（x = 5.2）から真後ろ（x = 0）へ移したが、見ている向きは
 * 変わらない（+Z 方向）ので、符号の反転はそのまま必要で、そのまま正しい。
 *
 * そのため、指を右へ動かしたときにキーパーも「画面の右」へ動くようにするには、
 * 指の位置（-1〜+1）をそのままワールドの X に渡してはいけない。符号を反転する。
 *
 * 反転しても、通信で送る値は「ワールド座標のオフセット」のままなので、
 * キッカー側の画面では同じゴールポスト側に相手キーパーが見える（物理的に正しい）。
 */

/** 指の位置（画面の左端 0 〜 右端 1）を -1〜+1 に直す */
export function ratioFromClientX(clientX, rect, fallbackWidth = 1) {
  const left = Number(rect && rect.left) || 0;
  const width = Math.max(1, Number(rect && rect.width) || fallbackWidth);
  const ratio = ((Number(clientX) - left) / width) * 2 - 1;
  if (!Number.isFinite(ratio)) return 0;
  return Math.max(-1, Math.min(1, ratio));
}

/**
 * 指の位置（-1〜+1, 画面の右が +1）→ キーパーの左右オフセット（ワールド +X が +1）。
 * キーパー視点はゴール裏から見ているので符号を反転する。
 */
export function keeperOffsetFromRatio(ratio) {
  const value = Number(ratio);
  if (!Number.isFinite(value)) return 0;
  const flipped = -Math.max(-1, Math.min(1, value));
  return flipped === 0 ? 0 : flipped;
}

/** キッカー視点の相手キーパーは、ワールド座標のオフセットをそのまま使う */
export function remoteKeeperOffset(offset) {
  const value = Number(offset);
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

/* ------------------------------------------------------------------ *\
 * ゴールの直接タップ（Build 15・蹴る側だけ）
 *
 * 4方向ボタンに加えて、3Dスタジアムのゴール（🥅）の狙いたい場所を直接タップしても
 * 同じ方向を選べるようにする。タップ位置 → ゴール面（z = GOAL_Z）のワールド座標 →
 * 画面の4象限、の順に決める純粋な計算だけをここに置く（3Dの投影は stadium.js）。
 *
 * ゴールの外側を押したときは選ばない。ただしポストの外・クロスバーの上にも
 * 少しゆとりを持たせる（指で狙いやすいように）。
 *
 * キーパーの画面はキッカーと向かい合うので向きが反転するが、キーパーは左右の
 * 駆け引き（指でキーパーを動かす）を優先するため、直接タップは蹴る側だけの機能。
 * ------------------------------------------------------------------ */

/** ゴール直接タップの判定に足すゆとり（メートル） */
export const GOAL_PICK_MARGIN = Object.freeze({ side: 0.85, top: 0.85, bottom: 0.55 });

/** 画面のタップ位置（clientX / clientY）→ 正規化デバイス座標（-1〜1） */
export function clientToNdc(clientX, clientY, rect) {
  const left = Number(rect && rect.left) || 0;
  const top = Number(rect && rect.top) || 0;
  const width = Number(rect && rect.width);
  const height = Number(rect && rect.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const x = ((Number(clientX) - left) / width) * 2 - 1;
  const y = -(((Number(clientY) - top) / height) * 2 - 1);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

/**
 * ゴール面上の点（ワールド座標の x / y、蹴る側のカメラから見た座標）→ 4方向。
 * ゴールの外（ゆとりを含む）なら null。
 *   x < 0 が画面の左、y が高いほど上（蹴る側は +Z から -Z を見るので画面の向きと同じ）。
 */
export function goalZoneFromWorld(point, { halfWidth = 3.66, height = 2.44, margin = GOAL_PICK_MARGIN } = {}) {
  if (!point || typeof point !== 'object') return null;
  const x = Number(point.x);
  const y = Number(point.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const side = Number(margin && margin.side) || 0;
  const top = Number(margin && margin.top) || 0;
  const bottom = Number(margin && margin.bottom) || 0;
  if (Math.abs(x) > halfWidth + side) return null;
  if (y > height + top || y < -bottom) return null;
  return `${y > height / 2 ? 'T' : 'B'}${x < 0 ? 'L' : 'R'}`;
}
