---
name: mf-measure
description: 公開した投稿の数字を集める。1日1回使う。
license: Apache-2.0
---

# 計測

**間隔**：1日1回。

1. `brand.md` の先頭に `ga4` か `gsc` があれば、`node site.ts` を実行する。Google Analyticsから、投稿ごとの `clicks`、`signups`、`paid`、`revenue` が自動で書き込まれる。出てきた「読めなかったもの」は直す。
2. 売上や受注は、Stripe、Shopify、HubSpotなど、つながっている自社の道具から取る。`revenue` は、返金を引いた累計にする。業種ごとの読み替えは、mf-setup の connections.md にある。
3. 残りの数字を書く。公開済みの投稿ごとに、`node factory.ts num <番号> views=… clicks=… signups=… firsts=… paid=… revenue=…` を実行する。数字は、公開からの累計で書く。
4. 使った道具ごとに `node factory.ts link <番号> ok`、使えなければ理由を残す。
5. `node factory.ts log 計測 "<目立った変化>" "<取れなかった数字と、その理由>"`

| 名前 | 意味 |
|---|---|
| `views` | 再生や表示の回数 |
| `clicks` | リンクを開いた数 |
| `signups` | 登録 |
| `firsts` | 最初の1本（最初の成果）まで進んだ人 |
| `paid` | 有料になった人 |
| `revenue` | 売上（円） |

- 投稿の数字は、投稿に使った接続から取る（Postizなら `postAnalyticsTool`）。サイトの数字は、`utm_content` の番号で分ける。
- 同じ数字が2か所から取れるときは、自社のデータベースや管理画面、Google Analytics、投稿サービスの順に信じる。Google Analyticsは、Cookieに同意した人だけを数えるサイトでは少なめに出る。実数ではなく、投稿どうしの比較に使う。
- サイトの数字を取る手段がなければ、`new ask` を1回だけ残す。登録が見えないと、改善が再生数だけに引っぱられる。
- 売上を投稿ごとに分けるには、登録のときに `utm_content` を顧客の情報に残しておく必要がある。残っていなければ、製品の側に `new ask` で1回頼む。
- 動画は、どこで見るのをやめたかも見る（YouTubeは公式の YouTube Analytics API）。最初の3秒で減っていれば、入り方を変える。
- 公開から2日たった投稿の数字は、その日のうちに必ず取る。2日目の値が自動で別に残り、古い投稿と新しい投稿を公平に比べられる。
- 取れない数字は、0と書かずに省く。0と「不明」は違う。
- 30日より前の投稿は、集めなくてよい。
