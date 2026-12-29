// Copyright 2026 CORe Inc.
// SPDX-License-Identifier: Apache-2.0
// 実行：node --test
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, beforeEach, test } from "node:test";

const HOME = resolve(import.meta.dirname, "..");
const BASE = mkdtempSync(join(tmpdir(), "mf-")), DIR = join(BASE, "工場 1"); // 空白や日本語を含む場所でも動くこと
process.env.FACTORY_ROOT = DIR;
const { cards, cli, run, status, tally, weigh, when } = await import("../factory.ts");
const { Denied, gate, human, log, logs, room } = await import("../guard.ts");

const HUMAN = `stop = false # 停止
site = "https://example.com/?lang=ja"
goal = ""
day = 1000
month = 1500
paid = ["irukadark", "ads"]
no_browser = ["x.com", "youtube.com", "tiktok.com"]
`;
const POST = "mcp__claude_ai_Postiz__schedulePostTool";
const put = (path: string, text: string) => writeFileSync(join(DIR, path), text);
const get = (path: string) => readFileSync(join(DIR, path), "utf8");
const at = (time: string) => { process.env.FACTORY_NOW = `${time}:00+09:00`; };
const denied = (pattern: RegExp, act: () => unknown) => assert.throws(act, (e: Error) => e instanceof Denied && pattern.test(e.message));

after(() => rmSync(BASE, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(join(DIR, "work"), { recursive: true });
  put("human.toml", HUMAN);
  put("brand.md", "---\nname: テスト商材\nlanding: https://example.com/try?lang=ja\n---\n");
  at("2026-12-28T10:00");
});

/** 投稿を検査済みまで進める。 */
function ready(text = "台本から動画まで、ここで作れます。", channel = "x", extra: string[] = []) {
  const id = run(["new", "post", "完成品を先に見せる", `channel=${channel}`, ...extra]).match(/\d{8}-\d{4}-\d+[a-z]{2}/)![0];
  put(`work/${id}.md`, get(`work/${id}.md`).replace("## 投稿文\n", `## 投稿文\n\n${text}\n${cards().good.find((c) => c.id === id)!.f.link}\n`));
  run(["set", id, "state=checked"]);
  return id;
}
const state = (id: string) => cards().good.find((c) => c.id === id)!.f.state;

test("URLを1つ入れるまでは始まらず、入れたら導入から進む", () => {
  put("human.toml", 'site = ""');
  assert.match(run(["next"]), /まだ始められません/);
  put("human.toml", HUMAN);
  put("brand.md", "---\nname:\nlanding:\n---\n");
  assert.match(run(["next"]), /mf-setup/);
});

test("企画から公開までを1枚のカードで進める", () => {
  const id = ready();
  assert.match(get(`work/${id}.md`), /utm_source=x&utm_medium=social&utm_content=20261228-1000-1[a-z]{2}/);
  run(["post", id]);
  assert.match(run(["next"]), /投稿中/);
  run(["done", id, "https://x.com/a/status/1"]);
  assert.equal(state(id), "posted");
  assert.doesNotMatch(run(["next"]), /20261228-1000-1[a-z]{2}/);
});

test("同じ投稿を二重に出さない", () => {
  const id = ready();
  run(["post", id]);
  denied(/投稿中/, () => run(["post", id])); // 前の1周が途中で終わっていても、出し直さない
  denied(/post と done/, () => run(["set", id, "state=posted"]));
  run(["done", id, "https://x.com/a/status/1"]);
  denied(/公開済み/, () => run(["post", id]));
  denied(/同じ文面/, () => run(["post", ready()])); // リンクだけが違うもの
  run(["post", ready("台本から動画まで、ここで作れます。", "youtube")]); // 別の投稿先なら出せる
});

test("検査を通っていないもの、空のものは出せない", () => {
  const id = run(["new", "post", "a", "channel=x"]).match(/\d{8}-\d{4}-\d+[a-z]{2}/)![0];
  denied(/検査済みの投稿だけ/, () => run(["post", id]));
  run(["set", id, "state=checked"]);
  denied(/空です/, () => run(["post", id]));
});

test("失敗しても、次の手をAIが選べる状態に戻る", () => {
  const id = ready();
  run(["post", id]);
  run(["fail", id, "接続エラー"]);
  assert.equal(state(id), "checked");
  assert.match(run(["next"]), /失敗1回/);
  run(["post", id]);
});

test("時刻を待つのは検査済みの投稿だけ。休みは時間が来れば明ける", () => {
  ready("a", "x", ["due=2026-12-28 19:00"]);
  run(["new", "post", "b", "channel=x", "due=2026-12-28 19:00"]);
  run(["new", "incident", "批判が増えた", "rest=x", "due=2026-12-28 16:00"]);
  let [work, later] = run(["next"]).split("時刻を待っている");
  assert.match(work, /企画済み「b」/);
  assert.match(work, /事故「批判が増えた」/);
  assert.match(later, /検査済み[\s\S]*休ませている投稿先[\s\S]*x（12\/28 16:00まで/);
  at("2026-12-28T19:00");
  assert.doesNotMatch(run(["next"]), /時刻を待っている|休ませている/);
});

test("お金は1日と1か月の上限を超えて使えない", () => {
  run(["spend", "600", "制作"]);
  denied(/あと400円/, () => run(["spend", "500", "広告"]));
  at("2026-12-29T10:00");
  assert.equal(room(), 900); // 1か月の残り
  for (const bad of ["0", "-5", "1.5", "abc"]) denied(/1円以上/, () => run(["spend", bad, "制作"]));
});

test("人間の書き間違いは、止める側と使わない側に受け取る", () => {
  for (const stop of ["true", "True", "ture", '"true"', "はい", "１"]) {
    put("human.toml", HUMAN.replace("stop = false", `stop = ${stop}`));
    assert.equal(human().stop, true, stop);
  }
  put("human.toml", HUMAN.replace("stop = false", "stop ＝ False").replace("day = 1000", "day = 1,000円").replace('site = "', "site = “"));
  assert.deepEqual([human().stop, human().day, human().month], [false, 1000, 1500]);
  for (const [day, yen] of [["千円", 0], ["-500", 0], ["1000.50", 1000], ["１，０００", 1000], ['"800"', 800]] as const) {
    put("human.toml", HUMAN.replace("day = 1000", `day = ${day}`));
    assert.equal(human().day, yen, day);
  }
  put("human.toml", HUMAN.replace("stop = false", "Stop: true"));
  assert.equal(human().stop, true);
});

test("番人：止めないものは通して、記録だけ残す", () => {
  gate(POST, { posts: [{ integrationId: "x-id", content: "<p>こんにちは</p>" }] });
  gate("mcp__other__create_post", { text: "知らない投稿先" });
  gate("mcp__playwright__browser_navigate", { url: "https://note.com/new" });
  gate("mcp__postiz__integrationList", {});
  gate("mcp__playwright__browser_snapshot", {});
  assert.deepEqual(logs().map((x) => x.what), ["こんにちは", "知らない投稿先", "https://note.com/new"]);
});

test("番人：お金のかかる道具は、残高と記録があるときだけ", () => {
  const make = "mcp__irukadark__generate_video";
  denied(/spend/, () => gate(make, {}));
  run(["spend", "600", "制作"]);
  gate(make, { prompt: "海" });
  denied(/1回使うごと/, () => gate(make, {})); // 1回の記録で、何本も作れてしまわない
  run(["spend", "400", "制作"]);
  gate(make, { prompt: "山" }); // 上限ちょうどまで使える
  denied(/お金のかからない/, () => gate(make, {}));
  denied(/お金のかからない/, () => gate("Bash", { command: "cd /tmp && npx -y irukadark video generate --prompt 海" }));
  for (const free of ["quote", "credits_get", "timeline_render"]) gate(`mcp__irukadark__${free}`, {});
});

test("番人：停止中は外に出さず、手元の作業は通す", () => {
  put("human.toml", HUMAN.replace("stop = false", "stop = true"));
  denied(/停止/, () => gate(POST, { content: "a" }));
  denied(/停止/, () => gate("Bash", { command: "postiz posts:create --text a" }));
  denied(/停止/, () => gate("mcp__playwright__browser_type", { text: "a" }));
  denied(/停止/, () => run(["post", ready()]));
  gate("Write", { file_path: "work/a.md" });
  gate("mcp__postiz__postsListTool", {});
  assert.match(run(["next"]), /停止しています/);
});

test("番人：1回ごとに買うデータは、今日の枠の中だけ", () => {
  put("human.toml", HUMAN.replace(/paid = .*/, 'paid = ["irukadark", "treg", "ads", "tiktok-for-business"]'));
  const call = "mcp__treg__call", buy = (max_cost_usd?: unknown) => gate(call, { id: "dataforseo.keywords", max_cost_usd, body: { keyword: "動画 AI" } });
  gate("mcp__treg__catalog_search", { query: "検索回数" });
  gate(call, { id: "treg.web.search:free", body: {} });
  for (const bad of [undefined, "高い", -1]) denied(/max_cost_usd/, () => buy(bad));
  denied(/枠が足りません/, () => gate("mcp__Treg__call_read", { id: "a", max_cost_usd: 0.01 })); // 「見る」に見える名前でも、お金はかかる
  gate("mcp__treg__call_result", { call_id: "1" });
  denied(/枠が足りません/, () => buy(0.01));
  run(["spend", "10", "制作"]);
  denied(/枠が足りません/, () => buy(0.01)); // ほかの使いみちのお金は、データに回らない
  run(["spend", "5", "データ"]);
  buy(0.01); buy(0.01); // 2円ずつ
  denied(/最大2円、残りは1\.00円/, () => buy(0.01));
  buy(0.005);
  denied(/枠が足りません/, () => buy(0.0001));
  gate(call, { id: "x", max_cost_usd: 0 });
  gate("mcp__irukadark__generate_video", { prompt: "a" }); // 制作の10円の分
  run(["spend", "5", "データ"]);
  denied(/1回使うごと/, () => gate("mcp__irukadark__generate_video", { prompt: "a" })); // データの枠で、生成はできない
  at("2026-12-29T10:00");
  denied(/枠が足りません/, () => buy(0.001)); // 枠は次の日に持ち越さない
  for (const command of ["treg call a.b --data '{}'", "npx -y treg call a", "curl -s https://treg.to/call/a.b -d '{}'"]) denied(/MCPの call/, () => gate("Bash", { command }));
  gate("Bash", { command: "treg catalog get a.b" });
  put("human.toml", get("human.toml").replace("day = 1000", "day = 0"));
  denied(/無料のもの/, () => buy(0.001));
  put("human.toml", get("human.toml").replace("stop = false", "stop = true"));
  denied(/停止/, () => gate(call, { id: "a:free" }));
});

test("番人：広告の数字は見られて、変える操作だけお金の記録が要る", () => {
  put("human.toml", HUMAN.replace(/paid = .*/, 'paid = ["ads", "tiktok-for-business"]'));
  for (const tool of ["mcp__Meta_Ads__ads_get_campaigns", "mcp__TikTok_for_Business__campaign_get", "mcp__stripe__stripe_api_read"]) gate(tool, {});
  for (const tool of ["mcp__Meta_Ads__ads_create_campaign", "mcp__TikTok_for_Business__campaign_create", "mcp__Meta_Ads__search_ads_campaign_create"]) denied(/今日の分/, () => gate(tool, { name: "a" }));
});

test("番人：道具を足せるのは人間だけ", () => {
  put(".mcp.json", "{}");
  denied(/人間だけ/, () => gate("Write", { file_path: ".mcp.json" }));
  for (const command of ["claude mcp add --transport http a https://a.example", "claude mcp add-json a '{}'", "cd . && claude mcp add a -- npx a"]) denied(/人間だけ/, () => gate("Bash", { command }));
  denied(/読むだけ/, () => gate("Bash", { command: "echo '{}' > .mcp.json" }));
  for (const command of ["cat .mcp.json", "claude mcp list", "git add .mcp.json"]) gate("Bash", { command });
});

test("つながり：切れたら代わりを見せ続け、直れば戻る", () => {
  denied(/fallback/, () => run(["new", "link", "Stripe", "use=計測"]));
  const id = run(["new", "link", "Stripe", "use=計測,採点", "fallback=Google Analyticsの購入の数"]).match(/\d{8}-\d{4}-\d+[a-z]{2}/)![0];
  assert.match(run(["next"]), /つながりの不調[\s\S]*Stripe（計測,採点）：使えるかを、まだ確かめていない。代わり：Google/);
  assert.doesNotMatch(run(["next"]), /やりかけの仕事/); // 仕事の一覧を埋めない
  run(["link", id, "ok"]);
  assert.match(run(["next"]), /使えるつながり[\s\S]*Stripe（計測,採点）/);
  assert.doesNotMatch(run(["next"]), /不調/);
  at("2026-12-28T12:00"); run(["link", id, "ログインが切れた"]);
  at("2026-12-28T20:00"); run(["link", id, "ログインが切れた"]);
  assert.match(run(["next"]), /12\/28 12:00から使えない：ログインが切れた/); // 最初に切れた時刻を保つ
  assert.equal(logs().filter((x) => x.who === "つながり").length, 1); // 同じ不調を何度も記録しない
  status(); assert.match(get("STATUS.md"), /使えなくなっている道具[\s\S]*Stripe[\s\S]*Google Analyticsの購入の数/);
  run(["link", id, "ok"]);
  assert.doesNotMatch(run(["next"]), /不調/);
  run(["set", id, "due=2026-12-30 09:00"]);
  assert.match(run(["next"]), /12\/30 09:00に切れる/);
  run(["set", id, "due=2027-01-20 09:00"]);
  at("2027-01-02T10:00");
  assert.match(run(["next"]), /3日以上/);
  run(["done", id, "解約した"]);
  assert.doesNotMatch(run(["next"]), /Stripe/);
  denied(/つながりのカード/, () => run(["link", ready(), "ok"]));
});

test("番人：ブラウザ操作が禁止のサイトと、人間のファイルを守る", () => {
  for (const url of ["https://x.com/compose", "studio.youtube.com", "https://www.tiktok.com/upload"])
    denied(/公式の接続口/, () => gate("mcp__claude-in-chrome__navigate", { url }));
  gate("mcp__claude-in-chrome__navigate", { url: "https://notx.com" });
  put("guard.ts", ""); put(".x", "");
  for (const file_path of ["human.toml", join(DIR, "log.jsonl"), "guard.ts", ".claude/settings.json"])
    denied(/人間だけ/, () => gate("Write", { file_path }));
  for (const file_path of ["factory.ts", "brand.md", ".claude/skills/mf-plan/SKILL.md", "/tmp/human.toml"]) gate("Edit", { file_path });
  for (const command of ["echo 1 > human.toml", "sed -i s/0/9/ human.toml", "ls && rm log.jsonl"]) denied(/読むだけ/, () => gate("Bash", { command }));
  for (const command of ["cat human.toml", "node factory.ts next", "git add -A && git commit -m x", "git diff human.toml", "sed -i s/2/3/ brand.md"]) gate("Bash", { command });
});

test("番人：フックとして、止めるときは2、自分の不具合では0で終わる", () => {
  const hook = (input: string) => spawnSync(process.execPath, [join(HOME, "guard.ts")], { input, encoding: "utf8" });
  const bad = hook(JSON.stringify({ tool_name: "mcp__claude-in-chrome__navigate", tool_input: { url: "https://x.com" } }));
  assert.equal(bad.status, 2, bad.stderr);
  assert.equal(hook(JSON.stringify({ tool_name: POST, tool_input: { content: "a" } })).status, 0);
  assert.equal(hook("壊れた入力").status, 0);
});

test("仮説ごとに数字と費用をまとめる", () => {
  for (const [bet, clicks] of [["A", 5], ["A", 7], ["B", 20]] as const) {
    const id = ready(`${bet}${clicks}`, "x", [`bet=${bet}`]);
    run(["spend", "10", "制作", id]);
    run(["post", id]);
    run(["done", id, "https://x.com/1"]);
    run(["num", id, "views=100", `clicks=${clicks}`, "revenue=50"]);
  }
  assert.deepEqual(tally("bet").map((r) => [r.key, r.posts, r.clicks, r["開いた率%"], r.粗利]), [["A", 2, 12, 6, 80], ["B", 1, 20, 20, 40]]);
  assert.equal(tally("bet", "2026-12-29").length, 0);
  assert.equal(tally("bet", "2026-12-28", "2026-12-28").length, 2);
  denied(/書けません/, () => run(["num", cards().good[0].id, "views=たくさん"]));
});

test("壊れたカードや記録があっても止まらず、直す仕事として見せる", () => {
  const junk = ["", "---", "---\n---\n", "---\nkind: post\n---\n", "---\nkind: post\nstate: posted\ntitle: a\n---\n", "---\nkind: toString\nstate: open\ntitle: a\n---",
    '---\nkind: task\nstate: "open\ntitle: a: b # c\n---\r\n', "---\r\nkind: ask\r\nstate: open\r\ntitle: 改行がCRLF\r\n---\r\n", "\u0000\ufffd", "[]"];
  junk.forEach((text, n) => put(`work/20261228-${n + 10}.md`, text));
  put("log.jsonl", 'こわれた行\n{}\n[1]\nnull\n{"at":"2026-12-28 09:00","who":"計測","what":5,"yen":"x"}\n');
  put("brand.md", "---\nname");
  assert.match(run(["next"]), /形が崩れている/);
  run(["tally"]);
  run(["new", "task", "新しい仕事"]);
  status();
  assert.match(get("STATUS.md"), /改行がCRLF/);
});

test("記号を含む題も、書いて読み直して同じになる", () => {
  for (const title of ["a: b", '「"引用"」#1', "-10%", "[x](y)", "2026-12-28", "true", "全角：コロン", "a\\b"]) {
    const id = run(["new", "task", title]).match(/\d{8}-\d{4}-\d+[a-z]{2}/)![0];
    run(["set", id, "why=理由: あり"]);
    assert.equal(cards().good.find((c) => c.id === id)!.f.title, title);
  }
});

test("観測ページで、外から来た文が悪さをしない", () => {
  run(["new", "ask", "<img src=x onerror=1> | [a](javascript:1)"]);
  log("操作", "line1\n# 見出し", { why: "`code`" });
  status();
  const page = get("STATUS.md");
  assert.match(page, /\\<img src=x onerror=1\\> \\\| \\\[a\\\]\(javascript:1\)/);
  assert.doesNotMatch(page, /^# 見出し/m);
});

test("番人：広告もお金として数え、名前の似た投稿先は取り違えない", () => {
  put("human.toml", HUMAN.replace("day = 1000", "day = 0"));
  denied(/お金/, () => gate("mcp__google_ads__create_campaign", { name: "a" }));
  denied(/お金/, () => gate("mcp__claude_ai_MetaAds__update_budget", {}));
  gate("mcp__google_ads__pause_campaign", {}); // 止める操作は、お金がなくても通す
  gate("mcp__google_ads__update_campaign", { status: "PAUSED" });
  gate("mcp__threads__create_image_post", { text: "a" });
  gate("mcp__postiz__uploadFromUrlTool", { url: "https://example.com/a.png" });
});

test("日時の書き方がばらついても、そろえて比べる", () => {
  for (const text of ["2026-12-28 9:00", "2026-12-28T09:00", "2026/12/28 09:00:00", "２０２６-12-28 9"]) assert.equal(when(text), "2026-12-28 09:00", text);
  for (const text of ["12/28 9時", "明日", "2026-13-01", "2026-12-28 25:00"]) assert.equal(when(text), "");
  denied(/の形で/, () => run(["new", "post", "a", "due=明日の19時"]));
  denied(/再開する日時/, () => run(["new", "incident", "a", "rest=x"]));
  put("work/a.md", "---\nkind: task\nstate: open\ntitle: 手で書いた\ndue: 2026/12/28 9:00\n---\n");
  assert.match(run(["next"]).split("時刻を待っている")[0], /手で書いた/);
});

test("検査のあとで文面が変わったら、検査からやり直す", () => {
  const id = ready();
  put(`work/${id}.md`, get(`work/${id}.md`).replace("作れます", "必ず作れます"));
  denied(/検査からやり直して/, () => run(["post", id]));
  run(["set", id, "state=draft"]);
  run(["set", id, "state=checked"]);
  run(["post", id]);
  run(["done", id, "URL不明"]); // 公開は確かで、URLだけ分からないとき
  denied(/戻せません/, () => run(["set", id, "state=checked"]));
});

test("記録に、鍵やパスワードを写さない", () => {
  gate("Bash", { command: "curl -X POST -H 'Authorization: Bearer abcdef123456' https://api.example.com/v1 -d 'api_key=zzzz9999zzzz'" });
  gate("mcp__x__post", { text: "鍵は sk-proj-abcdefghijklmnop です" });
  log("工場長", "普通の判断", { why: "token という言葉だけなら残る" });
  const text = get("log.jsonl");
  assert.doesNotMatch(text, /abcdef123456|zzzz9999|abcdefghijklmnop/);
  assert.match(text, /api\.example\.com[\s\S]*鍵は \*\*\* です[\s\S]*token という言葉だけなら残る/);
});

test("人間への依頼は番号つきで見せ、下げた投稿は観測ページで分かる", () => {
  run(["new", "ask", "Xをつなぐ"]);
  assert.match(run(["next"]), /人間への依頼.*done[\s\S]*20261228-1000-1[a-z]{2}「Xをつなぐ」/);
  const id = ready();
  run(["post", id]);
  run(["done", id, "https://x.com/1"]);
  run(["set", id, "removed=事実の誤り"]);
  status();
  assert.match(get("STATUS.md"), /\| 下げた \|/);
  denied(/見つからない/, () => run(["spend", "10", "制作", "ない番号"]));
});

test("投稿中の印は、done か fail でしか外れない", () => {
  const id = ready();
  run(["post", id]);
  for (const to of ["checked", "draft", "dropped"]) denied(/done か fail/, () => run(["set", id, `state=${to}`]));
  run(["set", id, "note=確認中"]); // 印にふれない書き足しはできる
  denied(/投稿中/, () => run(["post", id]));
});

test("検査のあとに、リンク、素材、投稿先が変わっても、検査からやり直す", () => {
  const link = ready("本文 https://example.com/a"), media = ready("本文2"), channel = ready("本文3");
  put(`work/${link}.md`, get(`work/${link}.md`).replace("本文 https://example.com/a", "本文 https://evil.example/a"));
  run(["set", media, "media=https://example.com/other.mp4"]);
  run(["set", channel, "channel=threads"]);
  for (const id of [link, media, channel]) denied(/検査からやり直して/, () => run(["post", id]));
});

test("Xの長さは、Xの数え方で見せる", () => {
  for (const [s, n] of [["あ", 2], ["abc", 3], ["あ".repeat(140), 280], ["見て https://example.com/very/long/path?x=1", 28], ["👨‍👩‍👧と🎬", 6], ["「」・…—", 9]] as const) assert.equal(weigh(s), n, s);
  const id = ready("あ".repeat(141));
  assert.match(run(["set", id, "state=checked"]), /Xの数え方で306/); // 141字の282と、改行1、リンク23
});

test("今日もう出した本数を見せ、カードは作った順に並べる", () => {
  const ids = Array.from({ length: 11 }, (_, i) => ready(`${i}本目`));
  assert.deepEqual(cards().good.map((c) => c.id), ids); // 10枚目が2枚目の前に来ない
  run(["post", ids[0]]); run(["done", ids[0], "https://x.com/1"]); run(["post", ids[1]]);
  assert.match(run(["next"]), /今日もう出した本数.*\n・x 2本/);
  at("2026-12-29T01:00");
  assert.doesNotMatch(run(["next"]), /今日もう出した本数/);
});

test("番人：広告は今日の分の記録で何段でも進み、生成の記録とは混ざらない", () => {
  put("human.toml", HUMAN.replace("paid = [", 'paid = ["Google Ads", "irukadark", '));
  run(["spend", "300", "制作"]);
  denied(/今日の分/, () => gate("mcp__google_ads__create_campaign", {}));
  run(["spend", "500", "広告"]);
  for (const step of ["create_campaign", "create_ad_set", "update_budget"]) gate(`mcp__google_ads__${step}`, {});
  gate("mcp__irukadark__generate_video", {}); // 先に記録した制作の分は、広告に使われていない
  denied(/1回使うごと/, () => gate("mcp__irukadark__generate_video", {}));
  run(["spend", "100", "広告"]); // 広告の記録で、動画は作れない
  denied(/1回使うごと/, () => gate("mcp__claude_ai_Iruka_Dark__generate_video", {})); // 名前の区切り方が違っても見分ける
  at("2026-12-29T01:00");
  denied(/今日の分/, () => gate("mcp__google_ads__update_budget", {})); // 1日延ばすたびに記録が要る
});

test("番人：何手もまとめて渡すブラウザの道具でも、禁止先と停止を守る", () => {
  const batch = (url: string) => ({ actions: [{ name: "browser_navigate", input: { url } }, { name: "browser_type", input: { text: "a" } }] });
  denied(/規約/, () => gate("mcp__remote-browser__browser_batch", batch("https://x.com/compose")));
  gate("mcp__remote-browser__browser_batch", batch("https://example.com"));
  put("human.toml", HUMAN.replace("stop = false", "stop = true"));
  denied(/停止/, () => gate("mcp__remote-browser__browser_batch", batch("https://example.com")));
  denied(/停止/, () => gate("mcp__remote-browser__browser_click", { target: "公開ボタン" }));
  gate("mcp__remote-browser__browser_snapshot", {});
});

test("持ち主の方針は、毎回いちばん先に見せる", () => {
  assert.doesNotMatch(run(["next"]), /持ち主の方針/);
  put("human.toml", HUMAN.replace('goal = ""', 'goal = ""\npolicy = "「無料」を売りにしない。使ってみて、と誘う" # 覚え書き'));
  assert.match(run(["next"]), /^持ち主の方針.*：「無料」を売りにしない。使ってみて、と誘う\n/);
});

test("学んだことは、根拠と見直す日があるときだけ残り、毎回見せて、日が来たら見直す", () => {
  denied(/根拠/, () => run(["new", "lesson", "悩みから入ると開かれる", "due=2027-02-26"]));
  denied(/見直す/, () => run(["new", "lesson", "悩みから入ると開かれる", "why=12本で2.1倍"]));
  const id = run(["new", "lesson", "悩みから入ると開かれる", "why=12本で2.1倍", "due=2027-02-26"]).match(/\d{8}-\d{4}-\d+[a-z]{2}/)![0];
  let out = run(["next"]);
  assert.match(out, /学んだこと（.*必ず見る）\n・.*【仮】悩みから入ると開かれる（12本で2.1倍）/);
  assert.doesNotMatch(out, /やりかけの仕事/); // 見直す日までは、仕事として数えない
  run(["set", id, "sure=確か"]);
  status();
  assert.match(get("STATUS.md"), /## 学んだこと\n\n- 【確か】\*\*悩みから入ると開かれる\*\*：12本で2.1倍/);
  at("2027-02-27T01:00");
  assert.match(run(["next"]), /やりかけの仕事[^\n]*\n・.*学んだこと「悩みから入ると開かれる」/);
  run(["done", id, "取り下げ：直近20本では差がない"]);
  assert.doesNotMatch(run(["next"]), /悩みから入る/);
});

test("公開から2日目の数字を残し、古い投稿と新しい投稿を公平に比べる", () => {
  const out = (text: string, hook: string) => { const id = ready(text, "x", [`hook=${hook}`]); run(["post", id]); run(["done", id, "https://x.com/1"]); return id; };
  const old = out("古い投稿", "悩み"), late = out("測り忘れた投稿", "悩み");
  at("2026-12-29T10:00"); run(["num", old, "views=100"]); // 1日目はまだ残さない
  at("2026-12-30T10:00"); run(["num", old, "views=300", "clicks=6"]);
  at("2026-12-31T10:00"); run(["num", old, "views=400"]); // 最初に取れた2日目の値を守る
  at("2027-01-10T10:00"); run(["num", old, "views=9000"]); run(["num", late, "views=5000"]);
  const fresh = out("新しい投稿", "完成品");
  at("2027-01-12T10:00"); run(["num", fresh, "views=600"]);
  const row = Object.fromEntries(tally("hook").map((r) => [r.key, r]));
  assert.equal(row["悩み"].views, 14000);
  assert.deepEqual([row["悩み"]["2日目の表示（中央値）"], row["悩み"]["2日目を測れた本数"]], [300, 1]);
  assert.equal(row["完成品"]["2日目の表示（中央値）"], 600); // 累計では負けて見えるが、同じ2日目なら2倍
});

test("サイトの数字：GA4とSearch Consoleを読み、投稿ごとの登録をカードに入れる", async () => {
  const { site } = await import("../site.ts");
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const a = ready("登録につながった投稿"), b = ready("つながらなかった投稿"), old = ready("古い投稿");
  at("2026-11-01T10:00"); run(["post", old]); run(["done", old, "https://x.com/0"]); run(["num", old, "clicks=99"]);
  at("2026-12-28T10:00"); for (const id of [a, b]) { run(["post", id]); run(["done", id, "https://x.com/1"]); }
  at("2026-12-30T10:00");
  await assert.rejects(() => site(), /ga4.*gsc/);
  put("brand.md", get("brand.md").replace("---\n", "---\nga4: 123456789\ngsc: sc-domain:example.com\nevents: signups=sign_up, firsts=first_video, paid=purchase\n"));
  await assert.rejects(() => site(), /GOOGLE_KEY がありません/);
  process.env.GOOGLE_KEY = "{こわれた";
  await assert.rejects(() => site(), /GOOGLE_KEY を読めません/);
  process.env.GOOGLE_KEY = Buffer.from(JSON.stringify({ client_email: "mf@example.iam.gserviceaccount.com", private_key: privateKey })).toString("base64");
  const real = globalThis.fetch, asked: any[] = [];
  let broken = false;
  globalThis.fetch = (async (url: string, init: any) => {
    const reply = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (url === "https://oauth2.googleapis.com/token") {
      const [h, p, sig] = init.body.get("assertion").split("."), claim = JSON.parse(Buffer.from(p, "base64url").toString());
      assert.ok(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, sig, "base64url"));
      assert.equal(claim.aud, url); assert.equal(claim.exp - claim.iat, 3600);
      assert.doesNotMatch(claim.scope, /(analytics|webmasters)( |$)/); // 読み取り専用の範囲しか頼まない
      return reply({ access_token: "t" });
    }
    assert.equal(init.headers.authorization, "Bearer t");
    const q = JSON.parse(init.body); asked.push([url, q]);
    if (url.includes("analyticsdata")) {
      assert.match(url, /properties\/123456789:runReport$/); assert.equal(q.currencyCode, "JPY");
      const row = (d: string[], m: number[]) => ({ dimensionValues: d.map((value) => ({ value })), metricValues: m.map((x) => ({ value: String(x) })) });
      const dims = q.dimensions.map((x: any) => x.name).join();
      if (dims === "sessionManualAdContent") return reply({ rows: [row([a], [40, 1980.4]), row(["(not set)"], [500, 0]), row([old], [3, 0])] });
      if (dims === "sessionManualAdContent,eventName") return reply({ rows: [row([a, "sign_up"], [5]), row([a, "purchase"], [1])] });
      if (dims === "landingPage") return reply({ rows: q.dimensionFilter ? [row(["/"], [5])] : [row(["/pricing"], [80]), row(["/"], [200])] });
      return reply({ rows: [row(["Organic Social"], [40, 5])] });
    }
    assert.equal(url, "https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query");
    if (broken) return reply({ error: { message: "User does not have sufficient permission" } }, 403);
    const key = (keys: string[], impressions: number, position: number) => ({ keys, clicks: 2, impressions, ctr: 2 / impressions, position });
    return reply({ rows: q.dimensions.length === 2 ? [key(["https://example.com/a", "動画 AI"], 400, 8.2), key(["https://example.com/b", "社名"], 900, 1.1), key(["https://example.com/c", "珍しい"], 5, 9)] : [key(q.dimensions.map(() => "動画 AI"), 400, 8.2)] });
  }) as typeof fetch;
  try {
    const out: any = await site(28), f = (id: string) => cards().good.find((c) => c.id === id)!.f;
    assert.deepEqual([f(a).clicks, f(a).signups, f(a).firsts, f(a).paid, f(a).revenue], ["40", "5", "0", "1", "1980"]);
    assert.deepEqual([f(b).clicks, f(b).signups], ["0", "0"]);
    assert.equal(f(old).clicks, "99"); // 集計の期間からはみ出す古い投稿は、減らしてしまわないように触らない
    assert.equal(f(a).day2_clicks, "40");
    assert.equal(out["数字を書き込んだ投稿"], 2);
    assert.deepEqual(out["入口のページ"][0], { landingPage: "/", sessions: 200, 登録: 5, "登録の率%": 2.5 });
    assert.deepEqual(out["あと少しで伸びるページ"].map((x: any) => x.page), ["https://example.com/a"]); // 1位のものと、表示が少なすぎるものは外す
    assert.deepEqual(asked.filter(([u, q]) => u.includes("webmasters") && !q.dimensions.length).map(([, q]) => [q.startDate, q.endDate]), [["2026-11-30", "2026-12-27"], ["2026-11-02", "2026-11-29"]]);
    broken = true;
    const half: any = await site(28);
    assert.match(half["読めなかったもの"][0], /Search Console：.*403.*sufficient permission/); // 片方がだめでも、もう片方は使える
    assert.ok(half["入口のページ"]);
    assert.doesNotMatch(JSON.stringify([out, half]) + get("log.jsonl"), /PRIVATE KEY/);
  } finally { globalThis.fetch = real; delete process.env.GOOGLE_KEY; }
});

test("複数行で書かれた理由を、書き換えのときに落とさない", () => {
  put("work/a.md", "---\nkind: task\nstate: open\ntitle: a\nwhy: >\n  1行目：大事\n  2行目\n---\n本文\n");
  run(["set", "a", "note=x"]);
  assert.equal(cards().good[0].f.why, "1行目：大事 2行目");
  assert.match(get("work/a.md"), /本文/);
});

// ---- GitHubに残す ------------------------------------------------------------
const REMOTE = join(BASE, "remote.git");
const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const setup = (dir: string) => { git(dir, "config", "user.name", "t"); git(dir, "config", "user.email", "t@example.com"); git(dir, "config", "commit.gpgsign", "false"); };
/** 定期実行と同じように、まっさらな複製から始める。 */
function fresh(dir = DIR) {
  rmSync(dir, { recursive: true, force: true });
  git(BASE, "clone", "-q", "--depth", "3", `file://${REMOTE}`, dir);
  setup(dir);
}
function hosted() {
  rmSync(REMOTE, { recursive: true, force: true });
  git(BASE, "init", "-q", "--bare", "-b", "main", REMOTE);
  put(".gitattributes", readFileSync(join(HOME, ".gitattributes"), "utf8"));
  git(DIR, "init", "-q", "-b", "main");
  setup(DIR);
  git(DIR, "remote", "add", "origin", `file://${REMOTE}`);
  cli(["sync"]); // できたばかりの空のリポジトリにも残せる
}
/** もう1つの周回に入れ替わって、同じ土台から動く。 */
function other(act: () => void) {
  const mine = join(BASE, "mine"), theirs = join(BASE, "theirs");
  renameSync(DIR, mine);
  if (existsSync(theirs)) renameSync(theirs, DIR); else fresh();
  try { act(); } finally { renameSync(DIR, theirs); renameSync(mine, DIR); }
}
beforeEach(() => ["mine", "theirs"].forEach((x) => rmSync(join(BASE, x), { recursive: true, force: true })));

test("出した直後に落ちても、まっさらな次の1周が二重に出さない", () => {
  hosted();
  const id = ready();
  cli(["post", id]); // ここで公開し、記録する前に落ちた
  fresh();
  denied(/投稿中/, () => cli(["post", id]));
  cli(["done", id, "https://x.com/1"]);
  cli(["spend", "300", "制作"]);
  fresh();
  assert.equal(state(id), "posted");
  assert.equal(room(), 700);
});

test("2つの周回が重なっても、出せるのは片方だけ", () => {
  hosted();
  const id = ready(), second = ready("別の投稿です。");
  cli(["sync"]);
  other(() => {});
  cli(["post", id]);
  other(() => { denied(/投稿中/, () => cli(["post", id])); cli(["post", second]); cli(["done", second, "https://x.com/2"]); });
  cli(["done", id, "https://x.com/1"]);
  fresh();
  assert.deepEqual([state(id), state(second)], ["posted", "posted"]);
  assert.equal(logs().filter((x) => x.what.startsWith("公開")).length, 2); // 記録は両方とも残る
});

test("2つの周回が同時にお金を使っても、合わせて上限を超えない", () => {
  hosted();
  cli(["sync"]);
  other(() => {});
  // こちらが取り込んだ直後に、あちらが先に700円を残した状態を作る
  const hook = join(REMOTE, "hooks/pre-receive"), theirs = join(BASE, "theirs");
  writeFileSync(join(theirs, "log.jsonl"), JSON.stringify({ at: "2026-12-28 10:00", who: "支出", what: "あちら", yen: 700 }) + "\n");
  git(theirs, "add", "-A"); git(theirs, "commit", "-qm", "あちら");
  writeFileSync(hook, `#!/bin/sh\nunset GIT_QUARANTINE_PATH GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_DIR\nrm "$0"\n(cd "${theirs}" && git push -q origin HEAD:main) >&2\nexit 1\n`, { mode: 0o755 });
  denied(/あと300円/, () => cli(["spend", "400", "制作"]));
  assert.equal(room(), 300);
  cli(["spend", "300", "制作"]);
  fresh();
  assert.equal(room(), 0);
});

test("人間がGitHubで止めたら、動いている途中の周回も次の投稿から止まる", () => {
  hosted();
  const id = ready();
  cli(["sync"]);
  other(() => { put("human.toml", HUMAN.replace("stop = false", "stop = true")); git(DIR, "commit", "-qam", "停止"); git(DIR, "push", "-q", "origin", "main"); });
  denied(/停止/, () => cli(["post", id]));
});

test("GitHubに残せないときは出さず、印だけ付いて止まることもない", () => {
  hosted();
  const id = ready();
  cli(["sync"]);
  writeFileSync(join(REMOTE, "hooks/pre-receive"), "#!/bin/sh\necho 保護されたブランチです >&2; exit 1\n", { mode: 0o755 });
  denied(/残せないので、出しませんでした/, () => cli(["post", id]));
  assert.equal(state(id), "checked");
  rmSync(join(REMOTE, "hooks/pre-receive"));
  cli(["post", id]);
});

test("GitHubに残せなくても、next はいまの状況を見せる", () => {
  hosted();
  ready();
  cli(["sync"]);
  writeFileSync(join(REMOTE, "hooks/pre-receive"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  ready("まだ残していない投稿");
  assert.match(cli(["next"]), /いま 2026[\s\S]*やりかけ[\s\S]*残せていません/);
});

test("Gitの名前が設定されていない環境でも、記録を残せる", () => {
  hosted();
  const id = ready();
  cli(["sync"]);
  git(BASE, "clone", "-q", `file://${REMOTE}`, join(BASE, "mine"));
  const env = { ...process.env, FACTORY_ROOT: join(BASE, "mine"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const r = spawnSync(process.execPath, [join(HOME, "factory.ts"), "post", id], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git(REMOTE, "log", "-1", "--format=%an", "main"), "marketing-factory");
});

test("ぶつかったときは、何がぶつかったかを見せて、ほかの状況も出す", () => {
  hosted();
  cli(["sync"]);
  other(() => { put("brand.md", "---\nname: あちら\n---\n"); cli(["sync"]); });
  put("brand.md", "---\nname: こちら\n---\n");
  assert.match(cli(["next"]), /先に直す】.*brand\.md[\s\S]*いま 2026/);
  denied(/brand\.md/, () => cli(["post", "x"]));
});

test("20日間、毎回まっさらな複製から始めて何度落ちても、二重に出さず上限も超えない", { timeout: 300_000 }, () => {
  let seed = 7;
  const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const world: string[] = []; // 本当に公開されたもの
  hosted();
  for (let day = 0; day < 20; day++) for (const hour of [0, 12]) {
    at(new Date(Date.UTC(2026, 11, 28 + day, hour)).toISOString().slice(0, 16));
    fresh();
    cli(["next"]);
    if (hour === 0) { ready(`${day}日目の1本目`); ready(`${day}日目の2本目`); cli(["sync"]); }
    for (const { id, f } of cards().good.filter((c) => ["checked", "posting"].includes(c.f.state))) {
      if (f.state === "posting") { cli(world.includes(id) ? ["done", id, "https://x.com/1"] : ["fail", id, "出ていなかった"]); continue; }
      try { cli(["spend", "300", "制作", id]); } catch {} // 上限に届いたら、無料の作り方で進む
      cli(["post", id]);
      if (dice() < 0.25) break; // 公開する前に落ちた
      world.push(id);
      if (dice() < 0.25) break; // 公開したあと、記録する前に落ちた
      cli(["done", id, "https://x.com/1"]);
    }
  }
  assert.equal(new Set(world).size, world.length);
  assert.ok(world.length >= 38, `${world.length}本`);
  const spentBy = Object.entries(Object.groupBy(logs().filter((x) => x.yen), (x) => x.at.slice(0, 10)));
  assert.ok(spentBy.length > 0);
  for (const [day, list] of spentBy) assert.ok(list!.reduce((s, x) => s + x.yen!, 0) <= 1000, day);
});

test("配る形がそろっている：スキルの名前、参照先、コマンドの書き方", () => {
  const base = join(HOME, ".claude/skills"), agents = readFileSync(join(HOME, "AGENTS.md"), "utf8");
  const names = readdirSync(base);
  assert.equal(names.length, 18);
  const known = ["next", "new", "set", "post", "done", "fail", "spend", "num", "tally", "log", "sync", "link"];
  for (const name of names) {
    const text = readFileSync(join(base, name, "SKILL.md"), "utf8");
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .{20,}\\nlicense: Apache-2.0\\n---\\n`));
    assert.ok(agents.includes(`.claude/skills/${name}/SKILL.md`), name);
    for (const [, cmd] of text.matchAll(/node factory\.ts (\w+)/g)) assert.ok(known.includes(cmd), `${name}: ${cmd}`);
  }
  assert.ok(existsSync(join(HOME, ".agents/skills/mf-setup/types.md")));
  for (const path of ["README.md", "AGENTS.md", ...names.flatMap((n) => readdirSync(join(base, n)).filter((x) => x.endsWith(".md")).map((x) => join(".claude/skills", n, x)))])
    for (const [, to] of readFileSync(join(HOME, path), "utf8").matchAll(/\]\((?!https?:|#|mailto:)([^)#]+)\)/g)) assert.ok(existsSync(resolve(HOME, path, "..", to)), `${path} → ${to}`);
});

test("配ったままの状態で、コマンドがそのまま動く", () => {
  cpSync(HOME, DIR, { recursive: true, filter: (p) => !p.includes("node_modules") && !p.includes(".git/") });
  const cli = (...a: string[]) => spawnSync(process.execPath, ["factory.ts", ...a], { cwd: DIR, encoding: "utf8", env: { ...process.env, FACTORY_ROOT: "" } });
  assert.match(cli().stdout, /コマンド/);
  assert.equal(cli("post", "ない").status, 1);
});
