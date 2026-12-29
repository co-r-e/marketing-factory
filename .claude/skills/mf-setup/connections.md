# つなぐ道具の一覧

2026年12月29日に、公式の文書とコネクタの一覧で確かめた内容。変わりやすいので、つなぐ直前に見直す。

## 選び方

1. その製品の会社が出している、公式のMCPかAPI。
2. なければ、claude.ai のコネクタ一覧にある、会社が運営するサービス。
3. それもなければ、つながない。公式のAPIを、AIが小さなプログラムで直接読む（見本は `site.ts`）。

**個人が作ったMCPは使わない。** 鍵とお客さんの情報を預けることになり、止まったときに直す人もいない。似た名前のものがあるので、発行元が会社かを、公式サイトからのリンクでたどって確かめる。
この一覧にない道具を足すときは、運営する会社、利用規約、データの保存先、費用の4つを調べ、`new ask` で頼む。つなぐのは人間だけで、番人もAIが足すのを止める。

**いっぺんに頼まない。** 最初は1〜3だけにする。4は記事か調査を始めるとき、5と6は無料の投稿で勝った見せ方が見つかってから、7は数字の置き場所が増えてから。

## 土台（どの会社でも）

| 順 | 道具 | つなぎ方 | 使う担当 | 気をつけること | 切れたときの代わり |
|---|---|---|---|---|---|
| 1 | Stripe（または会社の売上データ） | 公式MCP `https://mcp.stripe.com`。読むだけの権限の「agent API key」を使う | 計測、採点、初回体験 | 画面からのログインは14日で切れるので、無人では使わない。返金や値段の変更はしない | Google Analyticsの購入の数 |
| 2 | Microsoft Clarity | 公式MCP `npx -y @microsoft/clarity-mcp-server`、環境変数 `CLARITY_API_TOKEN` | Web誘導、初回体験 | 無料。1日に読める回数が少なく、見られるのは直近の数日。画面の録画なので、プライバシーポリシーへの記載と同意の扱いを会社に確かめる | `node site.ts` の「入口のページ」 |
| 3 | X | 公式MCP `https://api.x.com/mcp?read_only=true`。アプリの Bearer トークン | 検知、対応、調査 | 読むだけ。1件ごとにお金がかかるので、X側で上限を決める。APIから返信できるのは、話しかけてきた相手だけ | Web検索 |
| 3 | X以外のSNSと、Googleの口コミ | コネクタ「Windsor.ai for Social Media」 | 検知、対応 | Instagram、Facebook、TikTok、YouTube、LinkedIn、Threads、Googleビジネスプロフィールのコメントを読んで返せる。よその会社をデータが通る | 投稿サービスの画面、投稿先の公式API |
| 4 | Treg | 公式MCP `https://treg.to/mcp/`。下の「Tregの使い方」を読む | 調査、記事、戦略、企画、広告 | 検索回数、順位、競合の広告、SNSの流行、AIの回答での出方を、1回ごとの支払いで調べる | Web検索 |
| 4 | DataForSEO、Ahrefs、Semrush | DataForSEOは公式MCP `npx -y dataforseo-mcp-server`。ほかの2つはコネクタ | 調査、記事 | Tregで足りなくなってから、1つだけ選ぶ。番人は金額を数えられないので、サービスの側で上限を決める | Treg |
| 5 | Meta広告 | 公式MCP `https://mcp.facebook.com/ads` | 広告 | 出す、止める、配り直すができる。接続の名前に `ads` を入れる | 広告を止めて、投稿に戻す |
| 5 | TikTok広告 | コネクタ「TikTok for Business」 | 広告 | 同上。名前は `TikTok for Business` のままにする | 同上 |
| 5 | Google広告 | 公式MCP（`googleads/google-ads-mcp`）で数字を読む | 広告 | このMCPでは、予算や入札を変えられない。変えるのは公式のAPIから | 同上 |
| 6 | 成果を広告に返す | Google Data Manager API、Meta Conversions API | 広告 | 製品のサーバーに組み込むもの。AIは仕様を書いて `new ask` で頼む。送ってよいのは、同意した人の分だけ | 広告の画面の数字 |
| 7 | BigQuery | 公式MCP `https://bigquery.googleapis.com/mcp`、または同名のコネクタ | 工場長、採点 | 読むだけの役割を付ける。Google AnalyticsとSearch Consoleの書き出し先にすると、長い期間を比べられる | `node site.ts` と `tally` |

Google AnalyticsとSearch Consoleは、[analytics.md](analytics.md) の手順でつなぐ。

## 業種ごとに足すもの

番号は [types.md](types.md) の型。

| 型 | 道具 | すること | 数字の読み替え |
|---|---|---|---|
| 1、3、4、8、9（商談や相談で決まる） | HubSpot、Salesforce（どちらもコネクタ） | 問い合わせの質を見て、受注につながった投稿に寄せる | `signups`＝問い合わせ、`firsts`＝商談、`paid`＝受注、`revenue`＝受注額 |
| 2（自分で申し込むSaaS） | PostHog、Brevo（どちらもコネクタ） | どの機能で定着するかを見て、同意した人に案内を送る | そのまま |
| 5、6、7（通販） | Shopify、Klaviyo（どちらもコネクタ） | 商品別の売上、買い足し、カゴ落ちの連絡 | `signups`＝会員登録、`firsts`＝初回購入、`paid`＝2回目の購入 |
| 10（アプリ） | App Store Connect API、Google Play Developer API | 口コミを顧客の声にため、返信する | `signups`＝インストール、`firsts`＝最初の成果 |
| 11（店舗） | Googleビジネスプロフィール（上のWindsorから）、LINE公式アカウント | 口コミに返す。友だちに再来店の案内を送る | `signups`＝友だち追加か予約、`firsts`＝来店 |
| 12（モール） | モールの公式API | 公式MCPがあるかは、まだ確かめていない | `firsts`＝初回購入 |
| 13（メディア） | WordPress、Webflow（どちらもコネクタ）、YouTube Analytics API | 記事の公開。動画のどこで見るのをやめたか | `signups`＝会員やメルマガの登録 |

**LINE公式アカウント**：LINEヤフーの公式MCP `npx -y @line/line-bot-mcp-server`、環境変数 `CHANNEL_ACCESS_TOKEN`。まだ試験版。全員への配信は取り消せないので、先に自分に送って見た目を確かめ、`get_message_quota` で残りの通数を見る。通数でお金がかかる契約なら、`human.toml` の `paid` に `line` を足してもらう。

## Tregの使い方

1つの鍵で、たくさんの会社の有料データを1回ごとに買える窓口。運営はオーストラリアのSuperdesign社で、料金の上乗せはない。

1. `catalog_search` で、欲しいデータを言葉で探す。値段と成功率が出る。
2. 無料のもの（`daily_free`）があれば、番号の後ろに `:free` を付けて使う。お金の枠は要らない。
3. 有料なら、今日の枠を先に取る。`node factory.ts spend 100 データ`
4. `call` に、必ず `max_cost_usd` を付けて呼ぶ。検索で出た値段に合わせる。番人が1ドル200円で数え、枠を超える前に止める。
5. 分かったことは、出典と日付を付けてカードに残す。同じことを2回買わない。

- 答えが空でも料金はかかる。1件で試してから増やす。
- お客さんの名前、メール、社外に出せない情報を送らない。やりとりの記録と保存はアメリカで行われる。
- 人やメールアドレスを探す道具は使わない。頼まれていない相手への一斉連絡はしない決まりのため。
- SNSの取得元には、投稿先の公式でないものが混ざる。流行や競合を見るだけにし、自社のアカウントの操作は、公式の接続からする。
- 動きつづける保証がないサービスなので、Tregがないと進まない手順を作らない。

**人間がすること**：チームを作り、工場専用の鍵を作る（1日の回数の上限も決められる）。前払いは少額にし、**自動チャージは切っておく**。これが最後の歯止めになる。`human.toml` の `day` が0円のあいだは、無料のものしか使えない。

## 鍵の置き場所

ファイル、カード、チャットには書かない。工場専用の鍵を、いちばん弱い権限で作る。

| 動かす場所 | 置き場所 |
|---|---|
| Claude Codeのクラウド | 環境の設定の「Network secrets」。鍵が作業場所の外に置かれ、AIからも見えない。`treg.to`、`mcp.stripe.com`、`api.x.com` のどれも、見出しは `Authorization`、前置きは `Bearer`。`npx` で動く道具の鍵だけは、環境変数に入れる |
| claude.ai のコネクタ | 画面でログインする。行き先の許可は要らない。定期タスクには、工場で使うコネクタだけを残す |

コネクタにないものは、人間が `.mcp.json` に書いて commit する。使うものだけを残す。

```json
{
  "mcpServers": {
    "treg": { "type": "http", "url": "https://treg.to/mcp/" },
    "stripe": { "type": "http", "url": "https://mcp.stripe.com" },
    "x": { "type": "http", "url": "https://api.x.com/mcp?read_only=true" },
    "clarity": { "command": "npx", "args": ["-y", "@microsoft/clarity-mcp-server"] }
  }
}
```

`.mcp.json` と番人が働くのは、リポジトリを1つだけ選んで動かしたとき。Claudeの「プロジェクト」の中のスレッドでは、どちらも読み込まれない。

## つないだら

1. 1回読んでみて、使えることを確かめる。
2. カードを作る。`node factory.ts new link "Stripe" use=計測,採点 fallback="Google Analyticsの購入の数"`。期限のある鍵なら `due="<切れる日時>"` も付ける。
3. `node factory.ts link <番号> ok`

使うたびに、うまくいけば `link <番号> ok`、だめなら `link <番号> "<理由>"` を残す。切れたもの、3日以内に切れるもの、3日確かめていないものが `next` に出る。
だめだったときは、1回だけやり直し、直らなければカードの `fallback` で進める。人間のログインや支払いが要るときだけ `new ask` に残す。使わなくなったら `done` で閉じる。
