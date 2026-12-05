# SHOOTOUT 4 — 3D選手・ゴール（Mixamo）の素材と作り方

ルール・操作・UI・通信・課金はこれまでどおり。ここは **見た目だけ** の話。

## 同梱している素材

| ファイル | 中身 | ライセンス |
| --- | --- | --- |
| `assets/models/player_blue.glb` | サッカー選手モデル（24ボーン・Mixamo 準拠の bone 名・T ポーズ・1.8m・約 8k 三角形・512KB） | **CC0 1.0**（vibeassets「Cartoon Soccer Player - Blue Kit (rigged)」） |
| `assets/models/player-kit.jpg` | 上記モデルの焼き込みテクスチャ（1024px） | 同上 |
| `assets/models/kit-mask.png` | キットの塗り分けマスク（R=シャツ / G=ショーツ / B=ソックス / A=焼き込み背番号） | 自作（`tools/build-kit-mask.py`） |
| `assets/anim/clips.json` | Mixamo のサッカーモーション 11 本を 30fps の軽量 JSON に変換したもの（約 600KB） | Mixamo（Adobe）の無料アニメーション |

Mixamo のアニメーションは、Mixamo から書き出した FBX をこのリポジトリ内で変換して使う
（FBX 自体は同梱しない）。CC0 のモデルはクレジット不要。

## 変換の流れ

```sh
# 1) Mixamo の FBX（Soccer Game Pack + Victory など）を tmp に置いて
python3 tools/build-clips.py --src /path/to/fbx     # → assets/anim/clips.json

# 2) モデルからキットのマスクを作り直す（モデルを差し替えたとき）
python3 tools/build-kit-mask.py                     # → assets/models/kit-mask.png

# 3) 目で確認（リターゲットのラボ）
python3 tools/athlete-lab-shots.py /tmp/lab "action=kickerIdle&t=0.8&view=front"

# 4) 本物のアプリで通し確認（PRO / 無料）
python3 tools/so4-3d-shots.py /workspace/downloads/shootout-3d-preview pro
python3 tools/so4-3d-shots.py /workspace/downloads/shootout-3d-preview free
```

## 仕組み

- `tools/fbx2clip.py` … Mixamo FBX → 軽量 JSON。ボーンごとに「休み姿勢からの世界回転差」を保存する。
- `src/three/retarget.js` … その差を 24 ボーンのモデルへ載せ替える（向き＝スイング、ひねり＝ツイスト）。
  左利きは `mirrorClip()` で左右反転したクリップを使う。
- `src/three/athlete.js` … GLB の読み込み・複製・キットの着せ替え・背番号・グローブ・
  アクション（待機／キック／ダイブ／キャッチ／喜び／悔しがり）の時間割り。
- `src/three/kit-texture.js` … 焼き込みテクスチャをチームの色へ塗り替える（陰影は残す）。
- `src/three/stadium.js` … 選手の生成・入れ替え、キック／ダイブ／喜びの再生、ゴールのフレーム、
  ネットの波、ボールの回転。

3D モデルが読めない環境では、これまでどおり `characters.js` の手続き型キャラクターに戻る
（`athletesReady()` が false のあいだ）。
