import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { __testing, apply } from "./index.js";
const { collectFiles } = __testing;

async function testCollectFiles() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ghd-files-"));
  try {
    await fs.mkdir(path.join(root, "src"));
    await fs.mkdir(path.join(root, "node_modules"));
    await fs.mkdir(path.join(root, ".git"));
    await fs.mkdir(path.join(root, "dist"));
    for (let i = 0; i < 300; i++) await fs.writeFile(path.join(root, "src", "f" + String(i).padStart(3, "0") + ".txt"), "x");
    await fs.writeFile(path.join(root, "node_modules", "ignored.txt"), "x");
    await fs.writeFile(path.join(root, ".git", "HEAD"), "x");
    await fs.writeFile(path.join(root, "dist", "bundle.js"), "x");
    for (let i = 1; i <= 5; i++) await fs.writeFile(path.join(root, "z-extra-" + i + ".txt"), "x");
    const big = path.join(root, "zz-big.bin");
    await fs.writeFile(big, "");
    await fs.truncate(big, 100 * 1024 * 1024 + 1);
    const r = await collectFiles(root, 300);
    assert.equal(r.root, root);
    assert.equal(r.files.length, 300);
    assert.equal(r.files[0].path, "src/f000.txt");
    assert.equal(r.files[299].path, "src/f299.txt");
    assert.ok(!r.files.some((f) => f.path.includes("node_modules") || f.path.startsWith(".git") || f.path.startsWith("dist")));
    assert.equal(r.skipped.length, 2);
    const bigSkip = r.skipped.find((s) => s.path === "zz-big.bin");
    assert.ok(bigSkip && bigSkip.reason.includes("超过 100MB"));
    const overflow = r.skipped.find((s) => s.reason.includes("单次推送"));
    assert.equal(overflow.reason, "超过单次推送 300 个文件上限，本次未上传");
    assert.equal(overflow.path, "z-extra-1.txt、z-extra-2.txt、z-extra-3.txt、z-extra-4.txt、z-extra-5.txt");
    const r2 = await collectFiles(root, 2);
    assert.equal(r2.files.length, 2);
    const overflow2 = r2.skipped.find((s) => s.reason.includes("单次推送"));
    assert.equal(overflow2.path, "src/f002.txt、src/f003.txt、src/f004.txt、src/f005.txt、src/f006.txt 等 303 个文件");
    console.log("PASS  collectFiles skips ignored dirs/large files and reports overflow");
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
}

async function testHostLiveReadOnly() {
  let handler = null;
  apply({
    effect(fn) { return fn(); },
    webServer: { register(entry) { assert.equal(entry.kind, "prefix"); assert.equal(entry.path, "/github-desk"); handler = entry.handler; return () => {}; } },
  });
  assert.equal(typeof handler, "function");
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  async function call(urlPath, init) {
    const res = await fetch(base + urlPath, init);
    const text = await res.text();
    return { status: res.status, data: JSON.parse(text) };
  }
  try {
    const status = await call("/github-desk/status");
    assert.equal(status.status, 200);
    assert.equal(status.data.ok, true);
    assert.equal(status.data.hasToken, true);
    assert.equal(status.data.tokenValid, true, "token should still validate: " + JSON.stringify(status.data.tokenError));
    assert.equal(status.data.login, "mymofo");
    assert.equal("token" in status.data, false);
    assert.ok(status.data.avatarData.startsWith("data:image/"), "avatar should be embedded as data URI");
    assert.ok(status.data.avatarData.length < 800000);
    console.log("PASS  /status validates token, hides token, embeds avatar (" + status.data.avatarData.length + " chars)");
    const repos = await call("/github-desk/repos");
    assert.equal(repos.status, 200);
    assert.equal(repos.data.ok, true);
    assert.ok(repos.data.repos.some((r) => r.fullName === "mymofo/dsh-github-desk"));
    console.log("PASS  /repos lists mymofo/dsh-github-desk (" + repos.data.repos.length + " repos)");
    const branches = await call("/github-desk/branches?owner=mymofo&repo=dsh-github-desk");
    assert.equal(branches.status, 200);
    assert.equal(branches.data.ok, true);
    assert.equal(branches.data.empty, false);
    assert.ok(branches.data.defaultBranch.length > 0);
    assert.ok(Array.isArray(branches.data.branches) && branches.data.branches.includes(branches.data.defaultBranch));
    console.log("PASS  /branches default=" + branches.data.defaultBranch + " count=" + branches.data.branches.length);
    const commits = await call("/github-desk/commits?owner=mymofo&repo=dsh-github-desk");
    assert.equal(commits.status, 200);
    assert.equal(commits.data.ok, true);
    assert.ok(Array.isArray(commits.data.commits) && commits.data.commits.length > 0);
    console.log("PASS  /commits latest=" + commits.data.commits[0].sha);
    const cross = await call("/github-desk/token/clear", { method: "POST", headers: { origin: "http://evil.example", "content-type": "application/json" }, body: "{}" });
    assert.equal(cross.status, 403);
    assert.equal(cross.data.error, "cross-origin request rejected");
    const after = await call("/github-desk/status");
    assert.equal(after.data.hasToken, true, "cross-origin clear must not wipe real token");
    console.log("PASS  cross-origin token clear rejected without side effects");
    const badToken = await call("/github-desk/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "ghp_invalid_acceptance_test_000000000000" }) });
    assert.equal(badToken.status, 400);
    assert.equal(badToken.data.ok, false);
    const retained = await call("/github-desk/status");
    assert.equal(retained.data.tokenValid, true, "invalid replacement must not clobber existing token");
    assert.equal(retained.data.login, "mymofo");
    assert.equal("token" in retained.data, false);
    console.log("PASS  invalid replacement token rejected without clobbering existing token");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

await testCollectFiles();
await testHostLiveReadOnly();
console.log("host tests passed");
