# 同梱している効果音（Build 8 / Build 19）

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
| `goal-voice.mp3` | 「GOOOAAAL!!」男性アナウンサー（Build 19 生成・加工） | ゴールの主役 | 23,867 B |

合計 367,887 B（約359KB）。すべて MP3。外部素材ではないのでクレジットは不要です
（効果音ラボの6本はライセンス上クレジット不要、`goal-voice.mp3` はこのアプリのために新規に作った音声）。

## `goal-voice.mp3` について（Build 19）

Build 19 で、ゴールの主役を**低く太い熱い男性スポーツアナウンサーの「GOOOAAAL!!」**に作り直しました。

- 元の声: 音声生成（`speech`）で作った男性ナレーション「GOOOAAAL!!」（1.92秒）
- 加工: `rubberband` でピッチとフォルマントを 0.58 倍へ下げ（＝体格の大きい男性の声）、
  85Hz ハイパス → 180Hz +5dB（胸の厚み）／520Hz −3dB（こもり取り）／2.8kHz +4dB（抜け）→
  コンプレッサー → リミッターで軽く潰して「張り」を出し → 55ms のスタジアム残響 → ラウドネス −13 LUFS
- 出力: MP3 96kbps / 44.1kHz モノラル / 1.92秒 / 23,867 B / ピーク −5.7dBFS / RMS −13dBFS
- 声質の確認（実測）: 基本周波数の中央値 **125.3Hz**（男性の話声の中心帯。女性の話声は 165〜255Hz）、
  60〜250Hz の低域エネルギー 24%、スペクトル重心 936Hz。
  Build 18 までの本人録音版は中央値 289Hz・重心 2996Hz で、加工前は高く明るい声でした。
- 再生: `src/audio.js` の `goalShowcase()` が最初に鳴らします。ホーンとファンファーレは
  声が終わってから重ねます。設定「ゴール声」を OFF にすると、この声だけが抜けます。

再生成コマンド（`scratch` 側の元音声 `c1-charon.mp3` から）:

```
ffmpeg -i c1-charon.mp3 -af "rubberband=pitch=0.58:formant=shifted:pitchq=quality,\
highpass=f=80,equalizer=f=180:t=q:w=1.1:g=5,equalizer=f=520:t=q:w=1.4:g=-3,\
equalizer=f=2800:t=q:w=1.2:g=4,acompressor=threshold=-20dB:ratio=5:attack=4:release=110:makeup=8dB,\
volume=5dB,alimiter=limit=0.62:attack=2:release=60,aecho=0.86:0.7:55:0.12,\
loudnorm=I=-13:TP=-1.5:LRA=8" -ac 1 -ar 44100 -codec:a libmp3lame -b:a 96k -map_metadata -1 assets/sfx/goal-voice.mp3
```

読み込みに失敗した環境（オフライン・デコード非対応など）では、`src/audio.js` が
従来の Web Audio シンセ音へ自動で切り替わります（エラーは出しません）。
