# サイトの数字をつなぐ

工場は、サイトの数字を2つの場所から読む。どちらも読むだけで、設定やデータは変えない。

| 場所 | 分かること | 使う担当 |
|---|---|---|
| Google Analytics（GA4） | 投稿ごとの訪問、登録、有料化、売上。来た道。入口のページごとの登録の率 | 計測、工場長、採点、Web誘導 |
| Google Search Console | 検索された言葉、表示、順位。あと少しで伸びるページ | 記事、調査 |

## つなぎ方

**基本：`node site.ts`**。外のサービスを挟まず、Googleの公式のAPIを直接読む。無料。人間が最初に1回だけ、次の用意をする。

1. Google Cloudでプロジェクトを1つ選び、「Google Analytics Data API」と「Google Search Console API」を有効にする。
2. サービスアカウントを作り、JSONの鍵を1つ作る。プロジェクトの役割は付けない。
3. GA4の「管理 → プロパティのアクセス管理」に、サービスアカウントのメールアドレスを**閲覧者**で足す。
4. Search Consoleの「設定 → ユーザーと権限」に、同じアドレスを**制限付き**で足す。
5. 鍵のJSONを、動かす環境の環境変数 `GOOGLE_KEY` に入れる。ファイル、カード、チャットには書かない。その環境を使える人は鍵を読めるので、工場専用の環境にする。
6. 通信先を絞っている環境なら、`oauth2.googleapis.com`、`analyticsdata.googleapis.com`、`www.googleapis.com` を許可する。Claude Codeのクラウド環境は、初めの設定のままなら `*.googleapis.com` に届く。

あとはAIが、`brand.md` の先頭に次を書く。

```
ga4: 123456789                       # GA4のプロパティの番号（G- で始まる番号ではない）
gsc: sc-domain:example.com           # Search Consoleのプロパティ。URLの形なら https://example.com/
events: signups=sign_up, firsts=最初の成果のイベント名, paid=purchase
```

`node site.ts` を実行し、「読めなかったもの」が出ないことを確かめる。

**会社の決まりで鍵を作れないとき**：Google AnalyticsやSearch Consoleにつながるコネクタ（MCP）を使い、数字は `num` で書く。Google公式のMCPがあるのは、2026年12月の時点でGoogle Analyticsだけ。Search Consoleは、よその会社のサービスを挟むことになる。

## つないだあとに確かめること

- 登録のイベントが、本当に登録が終わったときに1回だけ記録されるか。ボタンを押しただけで数えていないか。
- 投稿のリンクに付けた `utm_content` が、登録のページまで消えずに残るか。途中で別のドメインに移ると切れやすい。
- 数字が、自社のデータベースの登録数とどれくらい違うか。Cookieに同意した人だけを数えるサイトでは、少なく出る。違いの割合を `brand.md` の「数字の取り方」に書いておく。
- 投稿、広告、検索の3つが、「来た道ごとの訪問」で別々に見えるか。
