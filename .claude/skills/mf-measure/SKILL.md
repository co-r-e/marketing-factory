---
name: mf-measure
description: 公開した投稿の数字を集める。1日1回使う。
license: Apache-2.0
---

# 計測

**間隔**：1日1回。

1. 公開済みの投稿ごとに、`node factory.ts num <番号> views=… clicks=… signups=… firsts=… paid=… revenue=…` を実行する。数字は、公開からの累計で書く。
2. `node factory.ts log 計測 "<目立った変化>" "<取れなかった数字と、その理由>"`

| 名前 | 意味 |
|---|---|
| `views` | 再生や表示の回数 |
| `clicks` | リンクを開いた数 |
| `signups` | 登録 |
| `firsts` | 最初の1本（最初の成果）まで進んだ人 |
| `paid` | 有料になった人 |
| `revenue` | 売上（円） |

- 投稿の数字は、投稿に使った接続から取る（Postizなら `postAnalyticsTool`）。サイトの数字は、`utm_content` の番号で分ける。
- 公開から2日たった投稿の数字は、その日のうちに必ず取る。2日目の値が自動で別に残り、古い投稿と新しい投稿を公平に比べられる。
- 取れない数字は、0と書かずに省く。0と「不明」は違う。
- 30日より前の投稿は、集めなくてよい。
