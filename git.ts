// Copyright 2026 CORe Inc.
// SPDX-License-Identifier: Apache-2.0
// 記録をGitHubに残す。クラウドの定期実行は、毎回まっさらな複製から始まる。
// 出した直後に残しておかないと、次の1周が「まだ出していない」と思って、同じものをもう一度出してしまう。
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { Denied, ROOT } from "./guard.ts";

let problem = "";
/** 名前が設定されていない環境でも記録を残せるように、工場の名前を補う。設定があれば、そちらを使う。 */
const identity = (): Record<string, string> => {
  try {
    execFileSync("git", ["config", "user.email"], { cwd: ROOT, stdio: "ignore" });
    return {};
  } catch {
    const name = "marketing-factory", email = "marketing-factory@localhost";
    return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };
  }
};
let who: Record<string, string> | undefined;
const git = (...args: string[]) => {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, env: { ...(who ??= identity()), ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
  } catch (e) {
    problem = String((e as { stderr?: string }).stderr || (e as Error).message).trim().split("\n").at(-1)!;
    throw new Denied(`Gitが動きません（${problem}）。`);
  }
};
const ok = (...args: string[]) => { try { git(...args); return true; } catch { return false; } };

/** このフォルダ自身がリポジトリで、GitHubなどの置き場所につながっているか。 */
export const shared = () => ok("rev-parse", "--git-dir") && realpathSync(git("rev-parse", "--show-toplevel")) === realpathSync(ROOT) && ok("remote", "get-url", "origin");

let name = "";
const branch = () => (name ||= git("ls-remote", "--symref", "origin", "HEAD").match(/refs\/heads\/(\S+)/)?.[1] ?? "main");

export function commit(message: string) {
  git("add", "-A");
  if (!ok("diff", "--cached", "--quiet")) git("commit", "-qm", message);
}

/** ほかの1周や、人間の変更を取り込む。 */
export function pull() {
  commit("工場の記録");
  if (!git("ls-remote", "origin", branch())) return; // できたばかりで、まだ何もない
  git("fetch", "-q", "origin", branch());
  if (ok("rebase", "-q", "FETCH_HEAD")) return;
  const files = git("diff", "--name-only", "--diff-filter=U").split("\n").join("、");
  ok("rebase", "--abort");
  throw new Denied(`ほかの変更とぶつかりました（${files}）。git pull --rebase origin ${branch()} で取り込み、両方の内容を生かして直してください。`);
}

export const push = () => ok("push", "-q", "origin", `HEAD:${branch()}`);
/** 直前の n 件の記録を取り消す。pull のあとなので、消えるのは投稿の印だけ。 */
export const undo = (n: number) => git("reset", "-q", "--hard", `HEAD~${n}`);
export const reason = () => problem;
