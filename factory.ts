// Copyright 2026 CORe Inc.
// SPDX-License-Identifier: Apache-2.0
// 工場の帳簿係。何をどの順でやるかはAIが決める。ここは、AIが忘れたり数え違えたりすると困ることだけを受け持つ。
//   やりかけの仕事の一覧（next）／二重投稿の防止（post, done, fail）／お金（spend）／足し算（num, tally）／観測ページ（STATUS.md）
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commit, pull, push, reason, shared, undo } from "./git.ts";
import { Denied, human, log, logs, now, read, room, ROOT, spent } from "./guard.ts";

type Fields = Record<string, string>;
type Card = { id: string; f: Fields; body: string };

const KINDS: Record<string, string> = {
  bet: "仮説", post: "投稿", task: "仕事", incident: "事故", change: "自分で変えたこと", guess: "仮に決めたこと", ask: "人間への依頼", lesson: "学んだこと", link: "つながり",
};
const POST: Record<string, string> = {
  idea: "企画済み", draft: "制作済み", checked: "検査済み", posting: "投稿中", posted: "公開済み", dropped: "見送り",
};
const DONE = ["done", "posted", "dropped"];
const ROLES = ["工場長", "調査", "戦略", "企画", "制作", "検査", "投稿", "広告", "記事", "Web誘導", "初回体験", "計測", "採点", "検知", "対応", "実績記録", "改善"];
const NUMBERS = ["views", "clicks", "signups", "firsts", "paid", "revenue"];

// ---- カード（work/<番号>.md）-------------------------------------------------
export function parse(text: string): { f: Fields; body: string } | null {
  const m = text.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const f: Fields = {};
  let last = "";
  for (const line of m[1].split("\n")) {
    const at = line.indexOf(":");
    if (/^\s|^- /.test(line) || at < 1) { // 前の行の続き。複数行で書かれた理由を、落とさずにつなぐ
      if (last && line.trim()) f[last] = `${f[last].replace(/^[>|][+-]?$/, "")} ${line.trim()}`.trim();
      continue;
    }
    last = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    try {
      f[last] = value.startsWith('"') ? String(JSON.parse(value)) : value;
    } catch {
      f[last] = value.replaceAll('"', "");
    }
  }
  return { f, body: m[2] };
}

/** 日時を「2026-12-28 09:00」にそろえる。文字のまま前後を比べるので、桁や区切りの違いを残さない。 */
export function when(text: string) {
  const m = text.normalize("NFKC").trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2})(?::(\d{2})(?::\d{2})?)?)?$/);
  if (!m || +m[2] > 12 || +m[3] > 31 || +(m[4] ?? 0) > 23) return "";
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")} ${(m[4] ?? "0").padStart(2, "0")}:${m[5] ?? "00"}`;
}

/** カードに書く前に、あとの工程で困る値を断る。 */
function sound(kind: string, now: Fields, extra: Fields) {
  if (["posting", "posted"].includes(extra.state)) throw new Denied("投稿は post と done で進めてください。二重に出さないためです。");
  if (extra.state && !known(kind, extra.state)) throw new Denied(`${KINDS[kind]}の state は ${(kind === "post" ? ["idea", "draft", "checked", "dropped"] : ["open", "done"]).join("、")} のどれかです。`);
  if (extra.due && !when(extra.due)) throw new Denied(`due は「2026-12-28 09:00」の形で書いてください（いまは「${extra.due}」）。`);
  if (kind === "lesson" && !((extra.why || now.why) && (extra.due || now.due))) throw new Denied("学んだことには、根拠（why=…）と、見直す日時（due=…）も要ります。根拠のない思い込みや、古くなった決まりを残さないためです。");
  if (kind === "link" && !((extra.use || now.use) && (extra.fallback || now.fallback))) throw new Denied("つながりには、使う担当（use=…）と、切れたときの代わり（fallback=…）も要ります。切れても工場を止めないためです。");
  if (extra.rest && !extra.due && !now.due) throw new Denied("rest には、再開する日時（due=…）も要ります。");
  return extra.due ? { ...extra, due: when(extra.due) } : extra;
}
const known = (kind: string, state = "") => (kind === "post" ? Object.hasOwn(POST, state) : ["open", "done"].includes(state));

function save({ id, f, body }: Card) {
  // 記号を含む値は引用符で囲む。GitHubで開いたときに、表として読めるようにするため
  const lines = Object.entries(f).map(([k, v]) => `${k}: ${/^[^\s"'#:{}[\],&*!|>%@`-][^"#:]*$/.test(v) || v === "" ? v : JSON.stringify(v)}`);
  mkdirSync(join(ROOT, "work"), { recursive: true });
  writeFileSync(join(ROOT, "work", `${id}.md`), `---\n${lines.join("\n")}\n---\n${body}`);
}

/** work/ のカードを番号順に読む。形の崩れたものは broken に分けて、直す仕事として見せる。 */
export function cards() {
  const good: Card[] = [], broken: string[] = [];
  const names = existsSync(join(ROOT, "work")) ? readdirSync(join(ROOT, "work")).filter((n) => n.endsWith(".md")).sort((a, b) => a.localeCompare(b, "en", { numeric: true })) : [];
  for (const name of names) {
    const card = parse(readFileSync(join(ROOT, "work", name), "utf8"));
    const { kind, state, title } = card?.f ?? {};
    if (card?.f.due) card.f.due = when(card.f.due);
    if (card && title && Object.hasOwn(KINDS, kind) && known(kind, state) && card.f.due !== "") good.push({ id: name.slice(0, -3), ...card });
    else broken.push(`work/${name}（kind、state、title、due のどれかが読めません）`);
  }
  return { good, broken };
}

function find(id: string) {
  const card = cards().good.find((c) => c.id === id);
  if (!card) throw new Denied(`${id} というカードが見つからないか、形が崩れています。`);
  return card;
}

const label = (c: Card) => KINDS[c.f.kind] + (c.f.kind === "post" ? `・${POST[c.f.state]}` : "");
const posts = (list: Card[]) => list.filter((c) => c.f.kind === "post");
/** 投稿文だけを取り出す。リンクと空白の違いは無視して比べられるようにする。 */
const words = (c: Card) => text(c).replace(/https?:\/\/\S+/g, "").normalize("NFKC").replace(/\s+/g, "");

const text = (c: Card) => (c.body.split(/^## 投稿文\s*$/m)[1] ?? "").split(/^## /m)[0].trim();
/** 検査した中身の印。文、リンク、素材、投稿先のどれが変わっても、違う印になる。 */
const seal = (c: Card) => createHash("sha256").update([text(c), c.f.channel, c.f.media].join("\n")).digest("hex").slice(0, 8);

/** Xの数え方での長さ。全角と絵文字は2、半角は1、URLは23。 */
export const weigh = (s: string) => [...new Intl.Segmenter("ja").segment(s.normalize("NFC").replace(/https?:\/\/\S+/g, "x".repeat(23)))]
  .reduce((n, { segment: g }) => n + (/\p{Extended_Pictographic}/u.test(g) ? 2 : [...g].reduce((m, c) => m + (/[\0-\u10ff\u2000-\u200d\u2010-\u201f\u2032-\u2037]/.test(c) ? 1 : 2), 0)), 0);

export function create(kind: string, title: string, extra: Fields = {}) {
  if (!Object.hasOwn(KINDS, kind)) throw new Denied(`種類は ${Object.keys(KINDS).join("、")} のどれかです。`);
  // 番号は、時刻＋何枚目か＋でたらめな2文字。2つの周回が同じ時刻に作っても、同じ番号にならないため
  const stamp = now().replace(/[-:]/g, "").replace(" ", "-");
  const made = existsSync(join(ROOT, "work")) ? readdirSync(join(ROOT, "work")).filter((x) => x.startsWith(stamp)).length : 0;
  const id = `${stamp}-${made + 1}${Array.from({ length: 2 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
  const f: Fields = { kind, state: kind === "post" ? "idea" : "open", title: title.replace(/\s+/g, " "), made: now(), ...sound(kind, {}, extra) };
  const landing = URL.parse(parse(read("brand.md"))?.f.landing || human().site);
  if (kind === "post" && landing) {
    for (const [k, v] of [["utm_source", f.channel ?? "social"], ["utm_medium", "social"], ["utm_content", id]]) landing.searchParams.set(k, v);
    f.link = landing.href;
  }
  save({ id, f, body: kind === "post" ? "\n## 台本\n\n\n## 投稿文\n\n" : "\n" });
  return id;
}

export function change(id: string, extra: Fields) {
  const card = find(id), add = sound(card.f.kind, card.f, extra);
  if (card.f.state === "posting" && add.state) throw new Denied(`${id} は投稿中です。出たかどうかを確かめてから、done か fail で進めてください。`);
  if (card.f.kind === "post" && DONE.includes(card.f.state) && add.state) throw new Denied(`${id} は「${label(card)}」なので、戻せません。新しい投稿を作ってください。`);
  save({ ...card, f: { ...card.f, ...add, ...(add.state === "checked" && { seal: seal(card) }) } });
}

// ---- 二重に出さない -----------------------------------------------------------
export function post(id: string) {
  const card = find(id), { f } = card;
  if (human().stop) throw new Denied("人間が工場を停止しています。");
  if (f.kind !== "post" || f.state !== "checked") throw new Denied(`${id} はいま「${label(card)}」です。出せるのは、検査済みの投稿だけです。`);
  if (!words(card)) throw new Denied("「## 投稿文」が空です。");
  if (f.seal !== seal(card)) throw new Denied(`検査のあとで、文面、リンク、素材、投稿先のどれかが変わっています。set ${id} state=draft にして、検査からやり直してください。`);
  const same = posts(cards().good).find((c) => c.id !== id && c.f.channel === f.channel && ["posting", "posted"].includes(c.f.state) && words(c) === words(card));
  if (same) throw new Denied(`${same.id} と同じ文面を、同じ投稿先に出しています。書き直してください。`);
  save({ ...card, f: { ...f, state: "posting", posting_at: now() } });
}

export function done(id: string, result: string) {
  const card = find(id), { f } = card;
  if (f.kind !== "post") return save({ ...card, f: { ...f, state: "done", result, done_at: now() } });
  if (f.state !== "posting") throw new Denied(`${id} はいま「${label(card)}」です。先に post ${id} を実行してください。`);
  if (!/^https:\/\/\S+$/.test(result) && result !== "URL不明") throw new Denied("公開ページのURL（https://…）を指定してください。公開できたのは確かで、URLだけが分からないときは URL不明 と書きます。");
  save({ ...card, f: { ...f, state: "posted", url: result, posted_at: now() } });
  log("投稿", `公開：${f.title}`, { card: id, why: result });
}

export function fail(id: string, why: string) {
  const card = find(id);
  if (card.f.state !== "posting") throw new Denied(`${id} は投稿中ではありません。`);
  const fails = String((Number(card.f.fails) || 0) + 1);
  save({ ...card, f: { ...card.f, state: "checked", fails, last_fail: why } });
  log("投稿", `失敗（${fails}回目）：${card.f.title}`, { card: id, why });
}

/** つながりが使えたか。使えなかったら理由を残し、次に使えるまで、代わりのやり方を見せ続ける。 */
function link(id: string, result: string) {
  const card = find(id), { bad, bad_at, ...f } = card.f;
  if (f.kind !== "link") throw new Denied(`${id} は「${KINDS[f.kind]}」です。つながりのカードの番号を指定してください。`);
  const ok = /^ok$/i.test(result);
  save({ ...card, f: ok ? { ...f, ok: now() } : { ...f, bad: result, bad_at: bad_at ?? now() } });
  if (ok === !!bad) log("つながり", `${f.title}：${ok ? "直った" : "使えない"}`, { card: id, ...(!ok && { why: result }) });
}

/** 切れたもの、もうすぐ切れるもの、3日使えたと確かめていないもの。 */
const ailing = (list: Card[]) => list.filter((c) => c.f.kind === "link" && c.f.state === "open").flatMap((c) => {
  const why = c.f.bad ? `${short(c.f.bad_at)}から使えない：${c.f.bad}` : c.f.due && c.f.due < now(72) ? `${short(c.f.due)}に切れる` : !c.f.ok ? "使えるかを、まだ確かめていない" : c.f.ok < now(-72) ? "3日以上、使えたと確かめていない" : "";
  return why ? [{ c, why }] : [];
});

// ---- 数える ------------------------------------------------------------------
export function spend(yen: number, what: string, card?: string) {
  if (!Number.isInteger(yen) || yen < 1) throw new Denied("金額は1円以上の整数で書いてください。");
  if (card) find(card);
  if (yen > room()) throw new Denied(`今日使えるのは、あと${room().toLocaleString()}円です。お金のかからない作り方に変えて進めてください。`);
  log("支出", what, { yen, card });
}

const median = (a: number[]) => { const s = a.toSorted((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** 公開から2日目（40〜88時間）の数字を別に残す。1日1回の計測でも、必ず1回は当たる幅にしている。累計のままだと、古い投稿ほど大きく見えて、公平に比べられない。 */
function count(id: string, f: Fields) {
  const { f: c } = find(id), age = (Date.parse(now().replace(" ", "T") + "Z") - Date.parse(c.posted_at?.replace(" ", "T") + "Z")) / 36e5;
  if (age >= 40 && age < 88) for (const k of ["views", "clicks"]) if (f[k] && !c[`day2_${k}`]) f[`day2_${k}`] = f[k];
  change(id, f);
}

export function tally(by = "bet", from = "", to = "9999"): Record<string, any>[] {
  const day2 = new Map<string, number[]>();
  const list = cards().good, rows = new Map<string, Record<string, number>>(), cost: Record<string, number> = {};
  for (const x of logs()) if (x.card && x.yen) cost[x.card] = (cost[x.card] ?? 0) + Number(x.yen);
  for (const c of posts(list)) {
    const at = c.f.posted_at ?? "";
    if (c.f.state !== "posted" || at < from || at.slice(0, to.length) > to) continue;
    const key = by === "id" ? c.id : c.f[by] || "（なし）";
    const row = rows.get(key) ?? { posts: 0, cost: 0, ...Object.fromEntries(NUMBERS.map((n) => [n, 0])) };
    row.posts++;
    row.cost += cost[c.id] ?? 0;
    for (const n of NUMBERS) row[n] += Number(c.f[n]) || 0;
    rows.set(key, row);
    if (c.f.day2_views) day2.set(key, [...(day2.get(key) ?? []), Number(c.f.day2_views)]);
  }
  const rate = (a: number, b: number) => (b ? Number(((a / b) * 100).toFixed(2)) : null);
  return [...rows].map(([key, r]) => ({
    key, title: list.find((c) => c.id === key)?.f.title, ...r,
    "開いた率%": rate(r.clicks, r.views), "最初の1本の率%": rate(r.firsts, r.clicks), 粗利: r.revenue - r.cost,
    ...(day2.has(key) && { "2日目の表示（中央値）": median(day2.get(key)!), "2日目を測れた本数": day2.get(key)!.length }),
  }));
}

// ---- 見せる ------------------------------------------------------------------
const short = (at = "") => at.slice(5).replace("-", "/");
const resting = (list: Card[]) => list.filter((c) => c.f.rest && c.f.due > now()).map((c) => `${c.f.rest}（${short(c.f.due)}まで：${c.f.title}）`);

export function next() {
  const h = human(), at = now(), { good, broken } = cards(), out: string[] = [];
  if (h.stop) return "人間が工場を停止しています（human.toml の stop）。何もせずに終わってください。";
  if (!h.site) return "まだ始められません。human.toml の site に、売りたいもののURLを入れてください。";
  const list = (title: string, rows: string[]) => rows.length && out.push("", title, ...rows.map((x) => `・${x}`));
  const line = (c: Card) => `${c.id} ${label(c)}「${c.f.title}」${c.f.channel ? ` ${c.f.channel}` : ""}${c.f.due ? ` ${short(c.f.due)}` : ""}${c.f.fails ? ` 失敗${c.f.fails}回` : ""}`;
  const open = good.filter((c) => !DONE.includes(c.f.state));
  // 出す時刻を待つのは検査済みの投稿だけ。企画や制作は、時刻の前に進める
  const later = (c: Card) => c.f.due > at && c.f.kind !== "incident" && (c.f.kind !== "post" || c.f.state === "checked");
  // 学んだことは、見直す日が来たときだけ仕事になる
  const work = open.filter((c) => !["bet", "guess", "ask", "link"].includes(c.f.kind) && (c.f.kind !== "lesson" || c.f.due <= at));
  const last = logs().reduce<Fields>((all, x) => ({ ...all, [x.who]: x.at }), {});
  if (h.policy) out.push(`持ち主の方針（必ず守る。仮説、投稿、サイトの直しのすべてに効く）：${h.policy}\n`);
  out.push(`いま ${at}　今日使えるお金：あと${room().toLocaleString()}円　目的：${h.goal || "AIが決める（brand.md）"}`);
  if (!parse(read("brand.md"))?.f.name) out.push("", "商材のことがまだ分かりません。先に mf-setup のスキルで brand.md を埋めてください。");
  list("最後にした時刻（間隔は各スキルに書いてある）", [[...new Set([...ROLES, ...Object.keys(last).filter((r) => !["操作", "支出", "つながり"].includes(r))])].map((r) => `${r} ${last[r] ? short(last[r]) : "まだ"}`).join("、")]);
  list("学んだこと（仮説、企画、制作の前に必ず見る）", open.filter((c) => c.f.kind === "lesson").map((c) => `${c.id}【${c.f.sure || "仮"}】${c.f.title}（${c.f.why}）`));
  list("形が崩れているカード（先に直す）", broken);
  list("やりかけの仕事（どれからやるかは自分で決める）", work.filter((c) => !later(c)).map(line));
  list("時刻を待っている", work.filter(later).map(line));
  const today = posts(good).filter((c) => (c.f.posted_at || c.f.posting_at || "").startsWith(at.slice(0, 10)));
  list("今日もう出した本数（1日の本数は brand.md）", Object.entries(Object.groupBy(today, (c) => c.f.channel || "（投稿先なし）")).map(([k, v]) => `${k} ${v!.length}本`));
  list("休ませている投稿先", resting(good));
  const ill = ailing(good);
  list("つながりの不調（代わりのやり方で進め、直ったら link <番号> ok）", ill.map(({ c, why }) => `${c.id} ${c.f.title}（${c.f.use}）：${why}。代わり：${c.f.fallback}`));
  list("使えるつながり", [open.filter((c) => c.f.kind === "link" && !ill.some((x) => x.c === c)).map((c) => `${c.f.title}（${c.f.use}）`).join("、")].filter(Boolean));
  list("試している仮説", open.filter((c) => c.f.kind === "bet").map((c) => `${c.id}「${c.f.title}」`));
  list("人間への依頼（済んでいたら done で閉じる。待たずに、ほかを進める）", open.filter((c) => c.f.kind === "ask").map((c) => `${c.id}「${c.f.title}」`));
  return out.join("\n");
}

/** 人間が見るページ。GitHubで開けば、そのまま読める。 */
export function status() {
  const h = human(), { good, broken } = cards(), all = posts(good), journal = logs();
  const esc = (s = "") => s.replace(/\s+/g, " ").replace(/[\\|<>[\]*_`]/g, "\\$&");
  const of = (kind: string, state?: string) => good.filter((c) => c.f.kind === kind && (!state || c.f.state === state)).reverse();
  const sum = (n: string) => all.reduce((x, c) => x + (Number(c.f[n]) || 0), 0).toLocaleString();
  const url = (c: Card) => (/^https:\/\/[^\s()<>]+$/.test(c.f.url ?? "") ? `[開く](${c.f.url})` : "");
  const out = [`# ${esc(parse(read("brand.md"))?.f.name || "マーケティングファクトリー")}の工場`, "",
    `**${h.stop ? "⏸ 人間が停止中" : "▶ 稼働中"}**　最後に動いた時刻 ${now()}`, "",
    "| 公開した投稿 | 再生 | 登録 | 最初の1本 | 有料化 | 今日の支出 |", "|---|---|---|---|---|---|",
    `| ${all.filter((c) => c.f.state === "posted").length}本 | ${sum("views")} | ${sum("signups")} | ${sum("firsts")} | ${sum("paid")} | ${spent(now().slice(0, 10)).toLocaleString()}円／上限${h.day.toLocaleString()}円 |`];
  const list = (title: string, rows: string[]) => rows.length && out.push("", `## ${title}`, "", ...rows.map((x) => `- ${x}`));
  const why = (c: Card) => `**${esc(c.f.title)}**${c.f.why ? `：${esc(c.f.why)}` : ""}`;
  const lead = journal.findLast((x) => x.who === "工場長");
  list("人間にしかできないこと", of("ask", "open").reverse().map((c) => `${why(c)}（[カード](work/${encodeURIComponent(c.id)}.md)）`)); // 頼んだ順
  list("使えなくなっている道具", ailing(good).filter(({ c }) => c.f.bad || c.f.due).map(({ c, why }) => `**${esc(c.f.title)}**：${esc(why)}。いまは「${esc(c.f.fallback)}」で進めています`));
  list("工場長の判断", lead ? [`**${esc(lead.what)}**：${esc(lead.why)}（${short(lead.at)}）`] : []);
  list("対応中の事故", of("incident", "open").map(why));
  list("休ませている投稿先", resting(good).map(esc));
  list("試している仮説", of("bet", "open").map(why));
  list("学んだこと", of("lesson", "open").map((c) => `【${esc(c.f.sure || "仮")}】${why(c)}`));
  if (all.length) out.push("", "## 投稿", "", "| 状態 | 投稿先 | 内容 | 時刻 | 再生 | |", "|---|---|---|---|---|---|",
    ...all.reverse().slice(0, 30).map((c) => `| ${c.f.removed ? "下げた" : POST[c.f.state]} | ${esc(c.f.channel)} | ${esc(c.f.title)} | ${short(c.f.posted_at || c.f.due)} | ${esc(c.f.views)} | ${url(c)} |`));
  list("聞かずに仮に決めたこと", of("guess", "open").slice(0, 10).map(why));
  list("自分で変えたこと", of("change").slice(0, 10).map((c) => `${why(c)}${c.f.result ? ` → ${esc(c.f.result)}` : "（答え合わせ待ち）"}`));
  list("判断と操作の記録", journal.slice(-30).reverse().map((x) => `${short(x.at)} **${esc(x.who)}**：${esc(x.what)}${x.yen ? ` ${x.yen.toLocaleString()}円` : ""}${x.why ? `（${esc(x.why)}）` : ""}`));
  list("形が崩れているカード", broken.map(esc));
  writeFileSync(join(ROOT, "STATUS.md"), out.join("\n") + "\n");
}

// ---- コマンド ----------------------------------------------------------------
const HELP = `node factory.ts <コマンド>
  next                               やりかけの仕事と、いまの状況を見る
  new <種類> <題> [名前=値 …]         カードを作る。種類：${Object.entries(KINDS).map(([k, v]) => `${k}（${v}）`).join("、")}
  set <番号> <名前=値 …>              カードの項目を変える
  post <番号>                        投稿を始める。出す直前に必ず実行する
  done <番号> <公開URLか結果>          終わりを記録する
  fail <番号> <理由>                  投稿の失敗を記録する
  spend <円> <使いみち> [番号]         使う金額を記録する。使う前に実行する。使いみちが「データ」なら、その日にデータを買う枠になる
  link <番号> <ok|使えない理由>        つながりが使えたかを残す
  num <番号> <views=1 …>             投稿の数字を書く。${NUMBERS.join("、")}。公開からの累計
  tally [bet|channel|hook|make|id] [から] [まで]  数字をまとめて比べる
  sync                               ここまでの記録を、GitHubに残す
  log <担当> <したこと> [理由]          判断を残す`;

export function run([cmd, ...a]: string[]): string {
  const need = (n: number) => { if (a.length < n || a.slice(0, n).some((x) => !x.trim())) throw new Denied(`書き方が違います。\n${HELP}`); };
  const pairs = (list: string[]) => Object.fromEntries(list.map((x) => {
    const m = x.match(/^([a-z_]+)=([\s\S]*)$/);
    if (!m) throw new Denied(`「${x}」は、名前=値 の形で書いてください。`);
    return [m[1], m[2].replace(/\s+/g, " ").trim()];
  }));
  switch (cmd) {
    case "next": return next();
    case "new": need(2); return `work/${create(a[0], a[1], pairs(a.slice(2)))}.md を作りました。`;
    case "set": {
      need(2);
      change(a[0], pairs(a.slice(1)));
      const card = find(a[0]);
      return `変えました。${card.f.channel === "x" && ["draft", "checked"].includes(card.f.state) ? `投稿文の長さは、Xの数え方で${weigh(text(card))}（ふつうのアカウントの上限は280）。` : ""}`;
    }
    case "post": need(1); post(a[0]); return `投稿してください。終わったら done ${a[0]} <公開URL>、だめだったら fail ${a[0]} <理由>。`;
    case "done": need(2); done(a[0], a[1]); return "記録しました。";
    case "fail": need(2); fail(a[0], a[1]); return "記録しました。もう一度出すか、別の投稿先に変えるか、休ませるかを決めてください。";
    case "link": need(2); link(a[0], a[1]); return "記録しました。";
    case "spend": need(2); spend(Number(a[0]), a[1], a[2]); return `記録しました。今日使えるのは、あと${room().toLocaleString()}円です。`;
    case "num": {
      need(2);
      const f = pairs(a.slice(1)), bad = Object.entries(f).find(([k, v]) => !NUMBERS.includes(k) || !/^-?\d+$/.test(v));
      if (bad) throw new Denied(`「${bad.join("=")}」は書けません。${NUMBERS.join("、")} に整数を入れます。取れない数字は書かないでください。`);
      if (find(a[0]).f.state !== "posted") throw new Denied(`${a[0]} は、まだ公開していません。`);
      count(a[0], f);
      return "記録しました。";
    }
    case "tally": return JSON.stringify(tally(a[0], a[1], a[2]), null, 1);
    case "sync": return "残しました。";
    case "log": need(2); log(a[0], a[1], { why: a[2] }); return "残しました。";
    default: return HELP;
  }
}

/** コマンドを実行し、忘れると困ることは、その場でGitHubに残す。 */
export function cli(args: string[]): string {
  const cmd = args[0], github = shared(), message = `工場：${args.slice(0, 2).join(" ")}`;
  const hold = cmd === "post" || cmd === "spend"; // 先に取り置くもの。残せないうちは、出さないし使わない
  let out = "";
  if (github && ["next", "post", "spend", "sync"].includes(cmd)) {
    try {
      pull();
    } catch (e) {
      if (cmd !== "next") throw e;
      out = `【先に直す】${(e as Error).message}\n\n`;
    }
  }
  const act = () => { const said = run(args); status(); return said; };
  out += act();
  if (cmd === "next" && !github) out += "\n\nGitHubにつながっていないので、記録はこのフォルダの中だけに残ります。";
  if (!github || out.startsWith("【") || !["next", "post", "done", "fail", "spend", "sync"].includes(cmd)) return out;
  const lost = (why: string) => {
    if (cmd === "next") return `${out}\n\n【気をつける】GitHubに残せていません（${why}）。直るまでは、投稿も支出もできません。`;
    throw new Denied(cmd === "post" ? `投稿の印をGitHubに残せないので、出しませんでした（${why}）。残せないまま出すと、次の1周が同じものをもう一度出します。`
      : cmd === "spend" ? `使う金額をGitHubに残せないので、記録を取り消しました（${why}）。お金のかからない作り方で進めてください。`
      : `手元には記録しましたが、GitHubに残せませんでした（${why}）。周回を終える前に sync を成功させてください。`);
  };
  try {
    commit(message);
  } catch (e) {
    if (hold) undo(0);
    return lost((e as Error).message);
  }
  for (let n = 1; !push(); n++) {
    const why = reason();
    if (hold) undo(1); // 印だけが手元に残って止まるのを防ぐ
    if (n === 3) return lost(why);
    try { pull(); } catch (e) { return lost((e as Error).message); }
    if (hold) { out = act(); commit(message); } // 取り込んだ内容で、もう出されていないか、上限を超えないかを確かめ直す
  }
  return out;
}

if (import.meta.main ?? process.argv[1]?.endsWith("factory.ts")) {
  try {
    console.log(cli(process.argv.slice(2)));
  } catch (e) {
    if (!(e instanceof Denied)) throw e;
    console.error(`できませんでした：${e.message}`);
    process.exitCode = 1;
  }
}
