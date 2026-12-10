# 同梱している効果音（Build 8）

出典: **効果音ラボ** — https://soundeffect-lab.info/

ライセンス: 個人・法人問わず商用利用無料、クレジット表記不要。ゲームアプリ内の演出音として
組み込む使い方は再配布に当たりません（配布しているのはアプリであって音源単体ではありません）。

| ファイル | 元の音 | 用途 | サイズ |
| --- | --- | --- | --- |
| `people-stadium-cheer1.mp3` | スタジアムの大歓声＋拍手 | ゴール・優勝 | 115,982 B |
| `air-horn1.mp3` | エアーホーン | ゴール | 44,352 B |
| `trumpet1.mp3` | ラッパのファンファーレ | ゴール・優勝 | 47,019 B |
| `mens-yeah1.mp3` | 男衆の「イエーイ！」 | ゴール・優勝 | 38,242 B |
| `people-shout-oo1.mp3` | 男声の「オーッ！」 | セーブ・ミス・決着 | 12,537 B |
| `people-performance-uwaa1.mp3` | 「わぁーーっ♪」 | セーブ（小さめ） | 85,888 B |
| `goal-voice.mp3` | 「ゴーーール！」（トモアキさんの声・Build 19 加工） | ゴールの主役 | 19,165 B |

合計 363,185 B（約355KB）。すべて MP3。

## `goal-voice.mp3` について

12/10 11:45 にトモアキさん本人から送られた「ゴーーール！」（`downloads/shootout4-goal-voice.mp3`）を、
ffmpeg でゴール演出向けに加工したもの（外部素材ではないのでクレジットは不要）。

- 元音声: MP3 192kbps / 44.1kHz モノラル / 1.43秒 / RMS -17.4dBFS
- 加工: 85Hz ハイパス → コンプレッサー（threshold -20dB・ratio 3）→ +3.5dB → リミッター 0.82 → 110ms の短い残響
- 出力: MP3 96kbps / 44.1kHz モノラル / 1.54秒 / RMS -15.6dBFS / ピーク -6.9dBFS（歓声と重ねても声が埋もれない）
- 再生: `src/audio.js` の `goalShowcase()` が最初に鳴らし、ホーンとファンファーレは声が終わってから重ねる

再生成コマンド:

```
ffmpeg -i downloads/shootout4-goal-voice.mp3 -af "highpass=f=85,acompressor=threshold=-20dB:ratio=3:attack=5:release=140:makeup=4dB,volume=3.5dB,alimiter=limit=0.82:attack=3:release=60,aecho=0.9:0.9:110:0.14" -ac 1 -ar 44100 -codec:a libmp3lame -b:a 96k -map_metadata -1 assets/sfx/goal-voice.mp3
```

読み込みに失敗した環境（オフライン・デコード非対応など）では、`src/audio.js` が
従来の Web Audio シンセ音へ自動で切り替わります（エラーは出しません）。
