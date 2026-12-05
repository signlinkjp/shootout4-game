# SHOOTOUT 4 — 3D選手・ゴール（Mixamo）の素材と作り方

ルール・操作・UI・通信・課金はこれまでどおり。ここは **見た目だけ** の話。

## 同梱している素材

| ファイル | 中身 | ライセンス |
| --- | --- | --- |
| `assets/models/player.glb` | 選手モデル（実寸 1.78m・自然な頭身・24ボーン・Mixamo 準拠の bone 名・約 62k 三角形・2.5MB・量子化） | **CC0 1.0**（Grab3D「Man in T-Shirt and Jeans」の rigged 版） |
| `assets/models/player-kit.jpg` | 上記モデルの焼き込みテクスチャ（2048px）。T シャツのグレーとジーンズの紺が写っている | 同上 |
| `assets/models/kit-region.png` | フィールド選手の塗り分け地図（R チャンネル ÷ 20 が部位 ID） | 自作（`tools/build-kit-regions.py`） |
| `assets/models/kit-region-keeper.png` | キーパー用（前腕まで長袖・手はグローブ） | 同上 |
| `assets/anim/clips.json` | Mixamo のサッカーモーション 11 本を 30fps の軽量 JSON に変換したもの（約 600KB） | Mixamo（Adobe）の無料アニメーション |
| `tools/models/player-plain.glb` | 塗り分け地図を作るための元モデル（量子化なし・UV そのまま） | 同上（CC0） |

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
  （待機／キック／ダイブ／キャッチ／喜び／悔しがり）の時間割り。肌の色は tone 0〜5。
- `src/three/kit-texture.js` … 塗り分け地図を見て、元の陰影を残したままチームの色へ塗り替える。
- `src/three/stadium.js` … 選手の生成・入れ替え、キック／ダイブ／喜びの再生、ゴールのフレーム、
  ネットの波、ボールの回転。**1球につき蹴る選手は1人だけ表示**（`showActiveKicker()`）。
  キーパーは `GK_SPEC`（緑）で、フィールド選手と色が被らない。
