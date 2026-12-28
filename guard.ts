// Copyright 2026 CORe Inc.
// SPDX-License-Identifier: Apache-2.0
// 番人。人間が human.toml に書いた「停止」「お金の上限」「ブラウザ操作の禁止先」だけを守る。
// ほかは止めず、外に向けた操作を log.jsonl に残す。Claude Code では、道具を使う直前に自動で呼ばれる。
import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = process.env.FACTORY_ROOT || import.meta.dirname;
export class Denied extends Error {}
export type Line = { at: string; who: string; what: string; why?: string; yen?: number; card?: string; paid?: boolean };

export const read = (path: string) => (existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8") : "");

/** 人間が決めたこと。1行ずつ読むので、書き間違えた行があっても、ほかの行は生きる。 */
export function human() {
  const f: Record<string, string> = {};
  for (const line of read("human.toml").normalize("NFKC").replace(/[“”]/g, '"').split("\n")) {
    const m = line.match(/^\s*(\w+)\s*[=:]\s*("[^"]*"|\[[^\]]*\]|[^#]*)/);
    if (m) f[m[1].toLowerCase()] = m[2].trim();
  }
  const text = (key: string) => (f[key] ?? "").replaceAll('"', "").trim();
  const yen = (key: string) => Number(text(key).match(/^[\d,]+/)?.[0].replaceAll(",", "") ?? 0); // 読めなければ0円
  const list = (key: string) => [...(f[key] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase());
  return {
    // false とはっきり書いてあるとき以外は、止めたいのだと受け取る
    stop: "stop" in f && !/^(false|no|off|0)$/i.test(text("stop")),
    site: text("site"), goal: text("goal"), policy: text("policy"), timezone: text("timezone") || "Asia/Tokyo",
    day: yen("day"), month: yen("month"), paid: list("paid"), noBrowser: list("no_browser"),
  };
}

/** 工場のある土地の時刻。「2026-12-27 14:45」の形なので、文字のまま前後を比べられる。 */
export function now(hours = 0) {
  const at = new Date(new Date(process.env.FACTORY_NOW ?? Date.now()).getTime() + hours * 3_600_000);
  try {
    return at.toLocaleString("sv-SE", { timeZone: human().timezone }).slice(0, 16);
  } catch {
    return at.toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }).slice(0, 16);
  }
}

/** 記録はGitHubに残るので、鍵やパスワードらしい文字列は伏せる。 */
const hide = (s: string) => s.replace(/(bearer\s+|--?(?:api[_-]?key|token|secret|password)\s+|(?:key|token|secret|password)["']?\s*[=:]\s*["']?)[!#-%(-~]{6,}/gi, "$1***").replace(/\b(sk|pk|ghp|gho|github_pat|xox[a-z]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, "***");

export function log(who: string, what: string, more: Partial<Line> = {}) {
  appendFileSync(join(ROOT, "log.jsonl"), JSON.stringify({ at: now(), who, what: hide(what), ...more, ...(more.why && { why: hide(more.why) }) }) + "\n");
}

export function logs(): Line[] {
  return read("log.jsonl").split("\n").flatMap((line) => {
    try {
      const x = JSON.parse(line);
      return x && typeof x.at === "string" && typeof x.who === "string" ? [{ ...x, what: String(x.what ?? "") }] : [];
    } catch {
      return [];
    }
  });
}

export const spent = (from = "", card?: string) =>
  logs().reduce((sum, x) => sum + (x.at.startsWith(from) && (!card || x.card === card) ? Number(x.yen) || 0 : 0), 0);

/** 今日あと何円使えるか。 */
export function room() {
  const h = human(), today = now().slice(0, 10);
  const left = h.day - spent(today);
  return Math.max(0, h.month ? Math.min(left, h.month - spent(today.slice(0, 7))) : left);
}

const LOCKED = /(?<![\w.-])(human\.toml|guard\.ts|log\.jsonl|\.claude\/settings)/;
const LOOK = /^([Gg]et|[Ll]ist|[Ss]earch|[Rr]ead|[Ff]etch|[Ff]ind|[Vv]iew|[Ss]how|[Qq]uote)|_(list|get|status|schema|analytics|stats|insights?)$|(List|Get|Status|Schema|Analytics|Stats|Insights?|Options)(Tool)?$/;
const COST = /generate|upscale|(create|make).*(image|video|music|audio|voice|speech)|purchase|checkout/i;
const AD = /campaign|budget|\bbid|boost|promot|line_?item|ad_?(set|group)/i;
const HALT = /pause|stop|delete|remove|disable|cancel|archive/i; // 広告を止める操作は、お金がなくても通す
const TYPE = /type|fill|form|upload|select_option|press_key|batch/i;
const SEND = /\bpostiz\s+(posts:|upload)|\bcurl\b[^|;&]*(-X\s*(POST|PUT|DELETE|PATCH)|--data|\s-d\s|\s-F\s)/;

/** 使う金額が先に記録してあるか。生成は、1回の記録で1回だけ。広告は手順が何段もあるので、今日の分の記録があればよい。 */
function pay(ad: boolean) {
  const all = logs(), isAd = (x: Line) => x.what.includes("広告");
  if (ad ? all.some((x) => x.yen && isAd(x) && x.at.startsWith(now().slice(0, 10))) : all.findLastIndex((x) => x.yen && !isAd(x)) > all.findLastIndex((x) => x.paid)) return;
  if (ad && room()) throw new Denied("先に node factory.ts spend <今日の分の円> 広告 <番号> で、今日の分を記録してください。");
  throw new Denied(room() ? "先に node factory.ts spend <円> <使いみち> <番号> で、使う金額を記録してください。1回使うごとに要ります。"
    : "今日使えるお金がありません。お金のかからない作り方に変えて進めてください。");
}

/** 道具を使う直前の確認。止めるときだけ Denied を投げる。 */
export function gate(tool: string, input: Record<string, any>) {
  const h = human(), action = tool.split("__").at(-1)!;
  let paid = false, ad = false;
  const named = (name: string, words: string[]) => { // 名前は単語で比べる。threads や uploads を ads と取り違えないため
    const key = name.replace(/[^a-z0-9]/g, "");
    return words.includes(key) || (key.length > 5 && words.join("").includes(key));
  };
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    const path = String(input.file_path ?? input.notebook_path ?? "");
    const real = (p: string) => (existsSync(p) ? realpathSync(p) : p);
    const rel = relative(real(ROOT), real(isAbsolute(path) ? path : resolve(ROOT, path)));
    if (LOCKED.test(rel) && !rel.startsWith("..")) throw new Denied(`${rel} は人間だけが変えます。ほかのやり方で進めてください。`);
    return;
  }
  if (tool === "Bash") {
    const command = String(input.command ?? "");
    for (const part of command.split(/&&|\|\||[;|\n]/)) {
      const safe = /^\s*(cat|ls|head|tail|grep|wc|diff|git\s+(add|commit|diff|status|log|show|push|pull|fetch)|node\s+(\.\/)?(factory|guard)\.ts)\b[^>]*$/;
      if (LOCKED.test(part) && !safe.test(part)) throw new Denied("human.toml、番人、記録は、AIは読むだけです。ほかのやり方で進めてください。");
      const program = part.trim().replace(/^npx\s+(-y\s+)?/, "").split(/\s/)[0].split("/").at(-1)!.toLowerCase().split(/[^a-z0-9]+/);
      if (h.paid.some((name) => named(name, program))) { ad ||= AD.test(part); paid ||= ad || COST.test(part); }
    }
    if (!paid && !SEND.test(command)) return;
  } else if (/browser|chrome|playwright|puppeteer|computer/i.test(tool)) {
    // 何手もまとめて渡す道具があるので、開く先は中まで探す
    const hosts: string[] = [];
    JSON.stringify(input, (key, value) => {
      if (key === "url" && typeof value === "string") hosts.push(URL.parse(value.includes("://") ? value : `https://${value}`)?.hostname ?? "");
      return value;
    });
    const banned = hosts.find((host) => h.noBrowser.some((site) => host === site || host.endsWith("." + site)));
    if (banned) throw new Denied(`${banned} は規約でブラウザの自動操作を禁じています。MCPなど、公式の接続口を使ってください。`);
    const typing = TYPE.test(action) || /^(type|key)$/.test(input.action);
    if (h.stop && /click|drag|hold/i.test(`${action} ${input.action ?? ""}`)) throw new Denied("人間が工場を停止しています。");
    if (!hosts.length && !typing) return;
    if (!typing) return note(tool, input);
  } else {
    if (LOOK.test(action)) return;
    const server = `${tool} ${tool.replace(/([a-z])([A-Z])/g, "$1_$2")}`.toLowerCase().split(/[^a-z0-9]+/);
    const halting = HALT.test(action) || /^(paused?|disabled?|removed|archived|stopped)$/i.test(String(input.status ?? input.state ?? ""));
    ad = AD.test(action);
    paid = !halting && (ad || COST.test(action)) && h.paid.some((name) => named(name, server));
  }
  if (h.stop) throw new Denied("人間が工場を停止しています。");
  if (paid) pay(ad);
  note(tool, input, paid && !ad);
}

/** 渡した内容のうち、人間が読んで分かるところを1つ選んで残す。 */
function note(tool: string, input: unknown, paid = false) {
  const words: [string, string][] = [];
  JSON.stringify(input, (key, value) => (typeof value === "string" && value && words.push([key, value]), value));
  const best = ["content", "text", "prompt", "command", "title", "url"].map((k) => words.find(([key]) => key === k)?.[1]).find(Boolean);
  const what = (best ?? words[0]?.[1] ?? "（内容の指定なし）").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").slice(0, 160);
  log("操作", what, { why: tool.split("__").slice(-2).join(" / "), ...(paid && { paid }) });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const call = JSON.parse(readFileSync(0, "utf8"));
    gate(String(call.tool_name), call.tool_input ?? {});
  } catch (e) {
    console.error(`番人：${(e as Error).message}`);
    process.exitCode = e instanceof Denied ? 2 : 0; // 番人の不具合では、工場を止めない
  }
}
