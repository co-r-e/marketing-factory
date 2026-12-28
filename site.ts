// Copyright 2026 CORe Inc.
// SPDX-License-Identifier: Apache-2.0
// サイトの数字を読む。読むだけで、何も変えない。
//   Google Analytics（GA4）から、投稿ごとの訪問、登録、売上。Search Consoleから、検索された言葉とページ。
//   使い方： node site.ts [日数]
//   要るもの： 環境変数 GOOGLE_KEY（サービスアカウントの鍵のJSON）と、brand.md の ga4、gsc、events。つなぎ方は mf-setup
import { createSign } from "node:crypto";
import { cards, parse, run } from "./factory.ts";
import { Denied, now, read } from "./guard.ts";

type Row = Record<string, string | number>;
const b64 = (x: string | Buffer) => Buffer.from(x).toString("base64url");
const day = (ago: number) => new Date(Date.parse(now().slice(0, 10)) - ago * 864e5).toISOString().slice(0, 10);

async function call(url: string, init: RequestInit) {
  const host = new URL(url).hostname;
  const res = await fetch(url, { ...init, method: "POST", signal: AbortSignal.timeout(60_000) }).catch((e: Error) => { throw new Denied(`${host} につながりません（${e.message}）。クラウドで動かしているなら、環境の設定でこの行き先を許可してください。`); });
  const text = await res.text();
  if (res.ok) return JSON.parse(text);
  let why = text.slice(0, 200);
  try { const e = JSON.parse(text); why = e.error_description ?? e.error?.message ?? why; } catch {}
  throw new Denied(`${host} が ${res.status} を返しました（${why}）。鍵のメールアドレスに閲覧の権限があるか、APIが有効か、行き先が許可されているかを確かめてください。`);
}

/** 鍵で署名して、1時間だけ使える読み取り専用の札をもらう。 */
async function token() {
  const raw = process.env.GOOGLE_KEY?.trim();
  if (!raw) throw new Denied("環境変数 GOOGLE_KEY がありません。つなぎ方は mf-setup にあります。");
  let key: { client_email: string; private_key: string };
  try {
    key = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString());
    if (!key.client_email || !key.private_key) throw 0;
  } catch {
    throw new Denied("GOOGLE_KEY を読めません。サービスアカウントの鍵のJSONを、そのままか、base64にして入れてください。");
  }
  const at = Math.floor(Date.now() / 1000), aud = "https://oauth2.googleapis.com/token";
  const scope = ["analytics.readonly", "webmasters.readonly"].map((s) => `https://www.googleapis.com/auth/${s}`).join(" ");
  const head = `${b64('{"alg":"RS256","typ":"JWT"}')}.${b64(JSON.stringify({ iss: key.client_email, scope, aud, iat: at, exp: at + 3600 }))}`;
  const assertion = `${head}.${b64(createSign("RSA-SHA256").update(head).sign(key.private_key))}`;
  const got = await call(aud, { body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  return { authorization: `Bearer ${got.access_token}`, "content-type": "application/json" };
}

export async function site(days = 28) {
  if (!Number.isInteger(days) || days < 1 || days > 480) throw new Denied("日数は、1から480の整数で書いてください。");
  const f = parse(read("brand.md"))?.f ?? {}, out: Record<string, unknown> = {}, trouble: string[] = [];
  if (!f.ga4 && !f.gsc) throw new Denied("brand.md の先頭に、ga4（プロパティの番号）か gsc（sc-domain:example.com など）を書いてください。");
  const headers = await token();
  const attempt = async (name: string, act: () => Promise<void>) => { try { await act(); } catch (e) { trouble.push(`${name}：${(e as Error).message}`); } };

  if (f.ga4) await attempt("Google Analytics", async () => {
    const id = f.ga4.replace(/\D/g, "");
    const ga = async (dimensions: string[], metrics: string[], from: number, more = {}): Promise<Row[]> => {
      const r = await call(`https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, { headers, body: JSON.stringify({
        dimensions: dimensions.map((name) => ({ name })), metrics: metrics.map((name) => ({ name })), dateRanges: [{ startDate: day(from), endDate: day(0) }], currencyCode: "JPY", limit: "10000", ...more }) });
      return (r.rows ?? []).map((x: any) => Object.fromEntries([...dimensions.map((n, i) => [n, x.dimensionValues[i].value]), ...metrics.map((n, i) => [n, Number(x.metricValues[i].value)])]));
    };
    // 投稿ごと。リンクに入れた番号（utm_content）で分け、公開から30日以内のカードに書き込む
    const events = Object.fromEntries((f.events || "signups=sign_up, paid=purchase").split(",").map((x) => x.split("=").map((s) => s.trim())).filter(([k, v]) => ["signups", "firsts", "paid"].includes(k) && v));
    const visits = await ga(["sessionManualAdContent"], ["sessions", "purchaseRevenue"], 35);
    const acts = await ga(["sessionManualAdContent", "eventName"], ["eventCount"], 35, { dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: Object.values(events) } } } });
    let wrote = 0;
    for (const c of cards().good.filter((c) => c.f.kind === "post" && c.f.state === "posted" && c.f.posted_at >= day(30))) {
      const v = visits.find((x) => x.sessionManualAdContent === c.id);
      const n = { clicks: v?.sessions ?? 0, revenue: Math.round(Number(v?.purchaseRevenue ?? 0)), ...Object.fromEntries(Object.entries(events).map(([k, e]) => [k, acts.find((x) => x.sessionManualAdContent === c.id && x.eventName === e)?.eventCount ?? 0])) };
      run(["num", c.id, ...Object.entries(n).map(([k, x]) => `${k}=${x}`)]);
      wrote++;
    }
    out["数字を書き込んだ投稿"] = wrote;
    out["来た道ごとの訪問"] = (await ga(["sessionDefaultChannelGroup"], ["sessions", "keyEvents"], days)).slice(0, 12);
    const pages = await ga(["landingPage"], ["sessions"], days), signed = events.signups ? await ga(["landingPage"], ["eventCount"], days, { dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: events.signups } } } }) : [];
    out["入口のページ"] = pages.toSorted((a, b) => Number(b.sessions) - Number(a.sessions)).slice(0, 12).map((p) => { const s = Number(signed.find((x) => x.landingPage === p.landingPage)?.eventCount ?? 0); return { ...p, 登録: s, "登録の率%": Number(p.sessions) ? Number(((s / Number(p.sessions)) * 100).toFixed(1)) : null }; });
  });

  if (f.gsc) await attempt("Search Console", async () => {
    // 確定した数字だけを使う。直近3日はまだ動くので外す
    const gsc = async (dimensions: string[], from: number, to: number, rowLimit = 5000): Promise<Row[]> => {
      const r = await call(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(f.gsc)}/searchAnalytics/query`, { headers, body: JSON.stringify({ startDate: day(from), endDate: day(to), dimensions, rowLimit }) });
      return (r.rows ?? []).map((x: any) => ({ ...Object.fromEntries(dimensions.map((n, i) => [n, x.keys[i]])), 開いた数: x.clicks, 表示: x.impressions, "率%": Number((x.ctr * 100).toFixed(1)), 順位: Number((x.position ?? 0).toFixed(1)) }));
    };
    const [total] = await gsc([], days + 2, 3), [before] = await gsc([], days * 2 + 2, days + 3);
    out["検索の合計"] = { 今回: total ?? null, 前の同じ期間: before ?? null };
    out["検索された言葉"] = (await gsc(["query"], days + 2, 3)).slice(0, 25);
    out["あと少しで伸びるページ"] = (await gsc(["page", "query"], days + 2, 3)).filter((x) => Number(x.順位) >= 4 && Number(x.順位) <= 20 && Number(x.表示) >= 30).toSorted((a, b) => Number(b.表示) - Number(a.表示)).slice(0, 15);
  });
  if (trouble.length) out["読めなかったもの"] = trouble;
  if (!Object.keys(out).some((k) => k !== "読めなかったもの")) throw new Denied(trouble.join("\n"));
  return out;
}

if (import.meta.main ?? process.argv[1]?.endsWith("site.ts")) {
  try {
    console.log(JSON.stringify(await site(Number(process.argv[2] ?? 28)), null, 1));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
