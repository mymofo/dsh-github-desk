import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { apply } from "./index.js";
const OWNER = "mymofo";
const REPO = "dsh-github-desk";
const cfg = JSON.parse(await fs.readFile(path.join(os.homedir(), ".dsh", "github-desk.json"), "utf8"));
const token = cfg.token;
assert.ok(token && token.length > 20, "GitHub token missing");
const ca = Array.from(new Set([...tls.rootCertificates, ...tls.getCACertificates("system")]));
function github(method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const headers = { "User-Agent": "dsh-github-desk-acceptance", Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (payload !== null) { headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(payload); }
    const req = https.request({ hostname: "api.github.com", path: apiPath, method, headers, ca, timeout: 30000 }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let data = null;
        if (text !== "") { try { data = JSON.parse(text); } catch (e) { data = text; } }
        resolve({ status: res.statusCode, data });
      });
    });
    req.on("timeout", () => req.destroy(new Error("api timeout")));
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}
let handler = null;
apply({ effect(fn) { return fn(); }, webServer: { register(entry) { handler = entry.handler; return () => {}; } } });
const server = http.createServer(handler);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
const branch = "acceptance-" + stamp;
const dir1 = await fs.mkdtemp(path.join(os.tmpdir(), "ghd-live1-"));
const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), "ghd-live2-"));
let branchCreated = false;
async function push(dir, message) {
  const res = await fetch(base + "/github-desk/push", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ owner: OWNER, repo: REPO, branch, dir, message }),
    signal: AbortSignal.timeout(180000),
  });
  const data = await res.json();
  return { status: res.status, data };
}
try {
  const mainRef = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/ref/heads/main");
  assert.equal(mainRef.status, 200);
  const mainSha = mainRef.data.object.sha;
  await fs.mkdir(path.join(dir1, "nested"));
  await fs.mkdir(path.join(dir1, "node_modules", "pkg"), { recursive: true });
  await fs.mkdir(path.join(dir1, ".git"));
  await fs.writeFile(path.join(dir1, "README-test.txt"), "hello from acceptance\n");
  await fs.writeFile(path.join(dir1, "nested", "hello.md"), "# nested\n");
  await fs.writeFile(path.join(dir1, "empty.txt"), "");
  await fs.writeFile(path.join(dir1, "node_modules", "pkg", "index.js"), "ignored");
  await fs.writeFile(path.join(dir1, ".git", "HEAD"), "ignored");
  const p1 = await push(dir1, "test: acceptance push (new branch)");
  assert.equal(p1.status, 200, JSON.stringify(p1.data));
  assert.equal(p1.data.ok, true, JSON.stringify(p1.data));
  assert.equal(p1.data.files, 3);
  assert.deepEqual(p1.data.skipped, []);
  assert.equal(p1.data.url, "https://github.com/" + OWNER + "/" + REPO + "/commit/" + p1.data.sha);
  branchCreated = true;
  console.log("PASS  first push to new branch " + branch + ": " + p1.data.files + " files, sha " + p1.data.sha.slice(0, 7));
  const c1 = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/commits/" + p1.data.sha);
  assert.equal(c1.status, 200);
  assert.equal(c1.data.parents.length, 1);
  assert.equal(c1.data.parents[0].sha, mainSha);
  const t1 = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/trees/" + p1.data.sha + "?recursive=1");
  assert.equal(t1.status, 200);
  const paths1 = t1.data.tree.map((x) => x.path);
  assert.ok(paths1.includes("README-test.txt"), "has README-test.txt");
  assert.ok(paths1.includes("nested/hello.md"), "has nested/hello.md");
  assert.ok(paths1.includes("empty.txt"), "has empty.txt");
  assert.ok(!paths1.some((p) => p === "node_modules" || p.startsWith("node_modules/") || p === ".git" || p.startsWith(".git/")));
  console.log("PASS  new-branch commit parent is main and tree excludes ignored dirs");
  await fs.writeFile(path.join(dir2, "second.txt"), "second commit\n");
  const p2 = await push(dir2, "test: acceptance second push");
  assert.equal(p2.status, 200, JSON.stringify(p2.data));
  assert.equal(p2.data.ok, true);
  assert.equal(p2.data.files, 1);
  const c2 = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/commits/" + p2.data.sha);
  assert.equal(c2.status, 200);
  assert.equal(c2.data.parents[0].sha, p1.data.sha);
  const t2 = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/trees/" + p2.data.sha + "?recursive=1");
  assert.equal(t2.status, 200);
  const paths2 = t2.data.tree.map((x) => x.path);
  for (const p of ["README-test.txt", "nested/hello.md", "empty.txt", "second.txt"]) assert.ok(paths2.includes(p), "second commit preserves/adds " + p);
  console.log("PASS  second push updates branch, parents previous commit, preserves earlier files");
  const mainRef2 = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/ref/heads/main");
  assert.equal(mainRef2.data.object.sha, mainSha, "main branch must stay untouched");
  console.log("PASS  main branch untouched");
} finally {
  if (branchCreated) {
    const del = await github("DELETE", "/repos/" + OWNER + "/" + REPO + "/git/refs/heads/" + branch);
    console.log("cleanup delete branch status=" + del.status);
    const check = await github("GET", "/repos/" + OWNER + "/" + REPO + "/git/ref/heads/" + branch);
    console.log("cleanup verify ref status=" + check.status + " (expect 404)");
  }
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(dir1, { recursive: true, force: true }).catch(() => {});
  await fs.rm(dir2, { recursive: true, force: true }).catch(() => {});
}
console.log("live push test passed");
