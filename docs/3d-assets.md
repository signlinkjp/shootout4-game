# SHOOTOUT 4 — 3D選手・ゴール（Mixamo）の素材と作り方

ルール・操作・UI・通信・課金はこれまでどおり。ここは **見た目だけ** の話。

## 同梱している素材

| ファイル | 中身 | ライセンス |
| --- | --- | --- |
| `assets/models/player.glb` | 選手モデル（実寸 1.78m・自然な頭身・24ボーン・Mixamo 準拠の bone 名・約 62k 三角形・2.5MB・量子化） | **CC0 1.0**（Grab3D「Man in T-Shirt and Jeans」の rigged 版） |
| `assets/models/player-kit.jpg` | 上記モデルの焼き込みテクスチャ（2048px）。T シャツのグレーとジーンズの紺が写っている | 同上 |
| `assets/models/kit-region.png` | フィールド選手の塗り分け地図（R チャンネル ÷ 20 が部位 ID） | 自作（`tools/build-kit-regions.py`） |
| `assets/models/kit-region-keeper.png` | キーパー用（前腕まで長袖・手はグローブ） | 同上 |
| `assets/anim/clips.json` | Mixamo のサッカーモーション 13 本を 30fps の軽量 JSON に変換したもの（約 650KB） | Mixamo（Adobe）の無料アニメーション |
| `tools/models/player-plain.glb` | 塗り分け地図を作るための元モデル（量子化なし・UV そのまま） | 同上（CC0） |

**12/09〜12/10 に受領した素材（Build 18 で組み込み）**

- **モーション3種**（`Soccer Penalty Kick`／`Strike Foward Jog`／`Goalkeeper Sidestep`）
  - 助走〜踏込〜キックが1本につながった **PK（1.5秒）** を `kicker_pk` として採用。
    ゲームの「助走0.3秒の終わり＝接触」にクリップの踏み込み（1.20秒）が重なるよう、
    `athlete.js` の `clipTimeForPose()` で時間を2段に割り振る。
  - **左利き**は `mirrorClip()` で左右反転（Mixamo の左足版と平均 0.53度まで一致することを実測）。
    立ち位置も `RUN_UP.left` で左右対称（右利きは画面左スタート・右足、左利きは画面右スタート・左足）。
  - **腰の上下動は体の高さに乗せる**（`applyAthlete()` の `dip`）。接触フレームで腰が
    0.14m 下がるため、これを無視すると踏み込みの瞬間に両足が浮いて見える（12/10 実測）。
    前後の移動はゲーム側の `RUN_UP` が決めるので、上下だけを使う。
  - ジョグは `kicker_run` を `Strike Foward Jog`（1.3秒）に差し替え、キーパーの横移動は
    `keeper_sidestep`（0.53秒。蹴られる前の「間」を埋める。セーブ方向は見せないよう左右ランダム）。
- **「ゴーーール！」の声**（トモアキさん本人・`assets/sfx/goal-voice.mp3`）
  - ゴール演出の主役として最初に鳴らし、ホーンとファンファーレは声のあとへずらす。
- **選手モデルは差し替えない**（12/09 に試した Ch38 の7メッシュモデルは不採用。12/10 の判断）。
  今の `player.glb`（24ボーン）とキットの塗り分け・ソックスの帯・頭身（Head 0.87 倍）をそのまま使う。

背番号は元テクスチャに無いので、胸や背中に数字が透けることはない（背番号は背中にデカールで貼る）。

3D選手（リアルな選手）は **PRO の「スタイリッシュ」だけ**。無料の「ブロック」は
従来どおり `characters.js` の手続き型ブロック選手を出す（ロッカーのプレビューも同じ）。
モデルが読めない環境では、PRO でも手続き型キャラクターに戻る（`athletesReady()` が false のあいだ）。

## 部位 ID（塗り分け地図）

| ID | 部位 | 塗る色 |
| --- | --- | --- |
| 0 | そのまま（顔・髪・手） | 元テクスチャのまま |
| 1 | シャツ（キーパーは長袖） | `shirt` |
| 2 | ショーツ | `shorts` |
| 3 | ソックス | `socks` |
| 4 | スパイク | `boots` |
| 5 | アクセント（ソックスの帯） | `accent`（シャツのアクセント色） |
| 6 | 素肌（膝。ショーツの裾からソックス上端まで） | `skin`（このモデル自身の肌色へ寄せる） |
| 7 | グローブ（キーパーの手） | `glove` |

服と肌の境目は **元テクスチャの色**（グレーの T シャツ・紺のデニム・肌色）で見分けるので、
シャツの裾・袖口・ショーツの形がそのまま残る。
脚（太もも・すね）はデニムしか履いていないので、色ではなく **骨と高さ（m）** で切る:
ショーツの裾 0.70（太もも中ほど）／そこから 0.44（ふくらはぎ上部）までが素肌の膝／
0.44 からスパイクまでがソックス（上端にアクセントの帯）。デニムの濃いシワを色で判定すると
「服でも肌でもない」と抜けて膝に黒い斑として残るため。
色を置き換えるときは、元のシワの明るさを残す（細い縫い目が線に見えないよう、
明るさは 24px にぼかした「大きなシワ」を主に使い、細部はわずかだけ混ぜる）。

## 変換の流れ

```sh
# 0) ツール（Node 22）
npm i @gltf-transform/cli          # モデルの簡略化・量子化に使う（リポジトリには入れない）

# 1) Grab3D の rigged モデルを取ってきて軽くする
curl -L -o /tmp/mit-rigged.glb https://grab3d.com/dl/man-in-t-shirt-rigged/man-in-t-shirt-rigged.glb
npx gltf-transform optimize /tmp/mit-rigged.glb tools/models/player-plain.glb \
  --compress false --texture-compress false --texture-size 1024 \
  --simplify-error 0.0002 --simplify-lock-border false
node tools/smooth-normals.mjs tools/models/player-plain.glb /tmp/plain-smooth.glb
npx gltf-transform optimize /tmp/plain-smooth.glb assets/models/player.glb \
  --compress quantize --simplify false --join false --instance false --texture-compress false

# 2) 塗り分け地図を作る（モデルを差し替えたとき）
python3 tools/build-kit-regions.py                 # → assets/models/kit-region(.png / -keeper.png)

# 3) Mixamo の FBX（Soccer Game Pack + Victory など）からクリップを作り直す
python3 tools/build-clips.py --src /path/to/fbx    # → assets/anim/clips.json
#   12/09 受領の3種は penalty_kick_runup.fbx / strike_jog.fbx / goalkeeper_sidestep.fbx
#   （Mixamo の書き出しで骨の接頭辞が mixamorig5: になっても fbx2clip.py が外す）

# 4) 目で確認（本物のアプリで通し）
python3 tools/so4-verify-shots.py /workspace/downloads/shootout-3d-preview pro
python3 tools/so4-verify-shots.py /workspace/downloads/shootout-3d-preview free
```

`tools/head-probe.py` は首・頭の向き（休み姿勢からの回転）をクリップの元データと比べる、
`tools/diag-region.py` は脚の頂点が部位マップのどの ID を指しているかを数える確認用。

## 仕組み

- `tools/fbx2clip.py` … Mixamo FBX → 軽量 JSON。ボーンごとに「休み姿勢からの世界回転差」を保存する。
- `src/three/retarget.js` … その差を 24 ボーンのモデルへ載せ替える（向き＝スイング、ひねり＝ツイスト）。
  首・頭（`neck` / `Head`）だけは向きを合わせず、元の世界回転差だけを乗せる。このモデルの
  `Head` は休み姿勢の +Y が顔の方向へ約50度傾いていて、向きを合わせると首が折れて上を向くため。
  左利きは `mirrorClip()` で左右反転したクリップを使う。
- `src/three/athlete.js` … GLB の読み込み・複製・キットの着せ替え・背番号・アクション
  （待機／PKキック／ダイブ／キャッチ／喜び／悔しがり／キーパーの横移動）の時間割り。肌の色は tone 0〜5。
- `src/three/kit-texture.js` … 塗り分け地図を見て、元の陰影を残したままチームの色へ塗り替える。
- `src/three/stadium.js` … 選手の生成・入れ替え、キック／ダイブ／喜びの再生、ゴールのフレーム、
  ネットの波、ボールの回転。**1球につき蹴る選手は1人だけ表示**（`showActiveKicker()`）。
  キーパーは `GK_SPEC`（緑）で、フィールド選手と色が被らない。
