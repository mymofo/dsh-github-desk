import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const CODE = fs.readFileSync(new URL("./client.js", import.meta.url), "utf8");
const AVATAR_CACHE = "dsh-github-desk.avatar";
const DATA_AVATAR = "data:image/png;base64,AAA";
const STATUS_ON = { ok: true, hasToken: true, tokenValid: true, login: "mymofo", avatar: "https://avatars.example/u/1", avatarData: DATA_AVATAR };
const STATUS_OFF = { ok: true, hasToken: false, tokenValid: false, login: "", avatar: "", avatarData: "" };
const REPOS = [{ fullName: "mymofo/dsh-github-desk", private: false }, { fullName: "mymofo/secret", private: true }];

function withTimerScale(fn) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (cb, ms, ...args) => real(cb, ms >= 1000 ? 8 : ms, ...args);
  return Promise.resolve().then(fn).finally(() => { globalThis.setTimeout = real; });
}

function createClient(handler, opts = {}) {
  const calls = [];
  const storage = new Map(Object.entries(opts.storage || {}));
  const listeners = new Map();
  const localStorage = {
    getItem: (k) => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => { storage.set(k, String(v)); },
    removeItem: (k) => { storage.delete(k); },
  };
  let focused = null;
  const fakeWindow = {
    localStorage,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { if (listeners.has(type)) listeners.get(type).delete(fn); },
    dispatch(type, event) { for (const fn of Array.from(listeners.get(type) || [])) fn(event); },
  };
  let current = null;
  let instances = new Map();
  let dirty = false;
  let roots = [null, null];
  let rootTrees = [];
  let commitQueue = [];
  const Fragment = Symbol("Fragment");
  const React = {
    Fragment,
    createElement(type, props, ...children) {
      const p = props ? Object.assign({}, props) : {};
      if (children.length === 1) p.children = children[0]; else if (children.length > 1) p.children = children;
      let key = null;
      if (props && props.key !== undefined) { key = props.key; delete p.key; }
      return { type, props: p, key };
    },
    useState(init) {
      const inst = current;
      const i = inst.idx++;
      if (!(i in inst.hooks)) inst.hooks[i] = typeof init === "function" ? init() : init;
      const set = (next) => {
        const value = typeof next === "function" ? next(inst.hooks[i]) : next;
        if (!Object.is(value, inst.hooks[i])) { inst.hooks[i] = value; dirty = true; }
      };
      return [inst.hooks[i], set];
    },
    useRef(init) {
      const inst = current;
      const i = inst.idx++;
      if (!(i in inst.hooks)) inst.hooks[i] = { current: init };
      return inst.hooks[i];
    },
    useEffect(fn, deps) {
      const inst = current;
      const i = inst.idx++;
      const prev = inst.hooks[i];
      const changed = !prev || !Array.isArray(deps) || deps.length !== prev.deps.length || deps.some((d, j) => !Object.is(d, prev.deps[j]));
      if (changed) {
        inst.pending.push({ idx: i, fn, prevCleanup: prev ? prev.cleanup : undefined });
        inst.hooks[i] = { deps: Array.isArray(deps) ? deps : null, cleanup: prev ? prev.cleanup : undefined };
      }
    },
  };
  function renderChildren(children, parentPath) {
    const list = [];
    (function add(c) { if (Array.isArray(c)) { for (const x of c) add(x); } else list.push(c); })(children);
    const out = [];
    list.forEach((child, i) => {
      if (child === null || child === undefined || typeof child === "boolean") return;
      const seg = (child && typeof child === "object" && child.key !== null && child.key !== undefined) ? ("k:" + String(child.key)) : ("i:" + i);
      out.push(renderElement(child, parentPath + "/" + seg));
    });
    return out;
  }
  function renderElement(el, path) {
    if (el === null || el === undefined || typeof el === "boolean") return null;
    if (Array.isArray(el)) return { tag: "array", props: {}, children: renderChildren(el, path) };
    if (typeof el === "string" || typeof el === "number") return String(el);
    if (el.type === Fragment) return { tag: "fragment", props: {}, children: renderChildren(el.props.children, path + "/f") };
    if (typeof el.type === "function") {
      let inst = instances.get(path);
      if (!inst) { inst = { hooks: [], idx: 0, pending: [] }; instances.set(path, inst); }
      usedPaths.add(path);
      inst.idx = 0; inst.pending = [];
      const prev = current; current = inst;
      let out;
      try { out = el.type(el.props); } finally { current = prev; }
      commitQueue.push(inst);
      return renderElement(out, path + "/r");
    }
    const props = el.props || {};
    const node = { tag: el.type, props, children: [], key: el.key };
    node.focus = () => { focused = node; };
    if (props.ref && typeof props.ref === "object") props.ref.current = node;
    node.children = renderChildren(props.children, path);
    return node;
  }
  let usedPaths = new Set();
  function flush() {
    let guard = 0;
    while (dirty && guard++ < 40) {
      dirty = false; usedPaths = new Set(); commitQueue = [];
      rootTrees = roots.map((r, i) => renderElement(r, "root:" + i));
      for (const [p, inst] of Array.from(instances.entries())) {
        if (!usedPaths.has(p)) {
          for (const hk of inst.hooks) if (hk && typeof hk.cleanup === "function") { try { hk.cleanup(); } catch (e) {} }
          instances.delete(p);
        }
      }
      for (const inst of commitQueue) {
        for (const eff of inst.pending) {
          if (typeof eff.prevCleanup === "function") eff.prevCleanup();
          const c = eff.fn();
          const hk = inst.hooks[eff.idx];
          if (hk) hk.cleanup = typeof c === "function" ? c : undefined;
        }
        inst.pending = [];
      }
    }
    return rootTrees;
  }
  function walk(n, out) {
    if (!n) return;
    if (Array.isArray(n)) { for (const x of n) walk(x, out); return; }
    if (typeof n === "string") return;
    out.push(n);
    for (const c of n.children || []) walk(c, out);
  }
  function nodes() { const out = []; rootTrees.forEach((t) => walk(t, out)); return out; }
  function textOf(n) {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (typeof n === "string" || typeof n === "number") return String(n);
    if (Array.isArray(n)) return n.map(textOf).join("");
    if (n.tag === "style") return "";
    return (n.children || []).map(textOf).join("");
  }
  function text() { return rootTrees.map(textOf).join("\n"); }
  function find(pred, desc) { const n = nodes().find(pred); if (!n) throw new Error("node not found: " + (desc || pred.toString()) + "\nTEXT:\n" + text()); return n; }
  function findAll(pred) { return nodes().filter(pred); }
  function button(label) { return find((n) => n.tag === "button" && textOf(n).includes(label), "button " + label); }
  function hasText(part) { return text().includes(part); }
  function click(node) { assert.equal(typeof node.props.onClick, "function", "onClick exists"); node.props.onClick({}); flush(); }
  function change(node, value) { assert.equal(typeof node.props.onChange, "function", "onChange exists"); node.props.onChange({ target: { value } }); flush(); }
  function pressEscape() { fakeWindow.dispatch("keydown", { key: "Escape" }); flush(); }
  async function waitFor(predicate, desc, timeout = 2000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      flush();
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    flush();
    if (!predicate()) throw new Error("waitFor timeout: " + desc + "\nTEXT:\n" + text() + "\nCALLS: " + JSON.stringify(calls.map((c) => c.method + " " + c.path)));
  }
  function unmount() { roots = [null, null]; dirty = true; flush(); }
  let plugin = null;
  fakeWindow.__ModuleLoader__ = { load(desc) { plugin = desc.factory(() => React); } };
  globalThis.window = fakeWindow;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url), "http://127.0.0.1");
    const path = u.pathname + u.search;
    const method = init.method || "GET";
    let body = null;
    if (init.body !== undefined) { try { body = JSON.parse(init.body); } catch (e) { body = init.body; } }
    const entry = { url: String(url), path, method, body, headers: init.headers || {}, signal: init.signal };
    calls.push(entry);
    const res = await handler(path, entry, calls);
    if (res && res.throw) throw res.throw;
    if (!res) throw new Error("unmocked fetch: " + path);
    if (res.hang) {
      return await new Promise((resolve, reject) => {
        const abort = () => { const e = new Error("This operation was aborted"); e.name = "AbortError"; reject(e); };
        if (init.signal) { if (init.signal.aborted) abort(); else init.signal.addEventListener("abort", abort, { once: true }); }
      });
    }
    const status = res.status === undefined ? 200 : res.status;
    const payload = typeof res.text === "string" ? res.text : JSON.stringify(res.json === undefined ? {} : res.json);
    return { ok: res.ok === undefined ? (status >= 200 && status < 300) : res.ok, status, text: async () => payload };
  };
  vm.runInThisContext(CODE, { filename: "dsh-github-desk/client.js" });
  assert.equal(plugin && plugin.name, "dsh-github-desk");
  const registered = {};
  plugin.apply({
    effect(fn) { fn(); },
    slots: {
      inject(name, cb) { cb(); return () => {}; },
      register(reg, component) { registered[reg.id] = component; return () => {}; },
    },
  });
  assert.ok(registered["github-desk-icon"]);
  assert.ok(registered["github-desk-panel"]);
  roots = [React.createElement(registered["github-desk-icon"]), React.createElement(registered["github-desk-panel"])];
  dirty = true;
  flush();
  return { React, flush, text, textOf, find, findAll, button, hasText, click, change, pressEscape, waitFor, nodes, calls, storage, unmount, get focused() { return focused; } };
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
test("登录后自动加载仓库、头像联动、关闭与清除 token", async () => {
  let tokenSaved = false;
  const rt = createClient(async (path, call) => {
    if (path === "/github-desk/status") return { json: tokenSaved ? STATUS_ON : STATUS_OFF };
    if (path === "/github-desk/token") {
      assert.equal(call.method, "POST");
      assert.equal(call.body.token, "ghp_test_token");
      tokenSaved = true;
      return { json: { ok: true, login: "mymofo", avatar: STATUS_ON.avatar, avatarData: DATA_AVATAR } };
    }
    if (path === "/github-desk/repos") {
      assert.equal(tokenSaved, true);
      return { json: { ok: true, repos: REPOS } };
    }
    if (path === "/github-desk/token/clear") { tokenSaved = false; return { json: { ok: true } }; }
    throw new Error("unexpected fetch " + path);
  });
  try {
    const icon = rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台", "icon button");
    assert.equal(icon.props["aria-expanded"], "false");
    assert.equal(icon.props["aria-haspopup"], "dialog");
    assert.equal(icon.props["aria-controls"], "dsh-github-desk-panel");
    const embeddedDefault = /var GH_AVATAR = '([^']+)'/.exec(CODE)[1];
    assert.ok(embeddedDefault.startsWith("data:image/png;base64,") && embeddedDefault.length < 4000, "compact embedded size-neutral default avatar");
    assert.ok(rt.findAll((n) => n.tag === "img").some((n) => n.props.src === embeddedDefault), "neutral default avatar when signed out");
    rt.click(icon);
    await rt.waitFor(() => rt.find((n) => n.props.role === "dialog", "dialog") && rt.hasText("GitHub 工作台"), "panel opens");
    await rt.waitFor(() => rt.hasText("保存并验证"), "token form appears");
    assert.equal(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台").props["aria-expanded"], "true");
    assert.ok(rt.hasText("把本地项目推送到 GitHub 仓库"));
    assert.ok(rt.hasText("令牌只保存在本机 ~/.dsh/github-desk.json"));
    assert.ok(rt.hasText("fine-grained token 需要 Contents: Read and write"));
    const style = rt.find((n) => n.tag === "style");
    const css = String(style.props.children);
    assert.ok(css.includes(".dsh-gd-panel"));
    assert.ok(css.includes("focus-visible"));
    assert.ok(css.includes("prefers-reduced-motion"));
    const dialog = rt.find((n) => n.props.role === "dialog");
    assert.equal(dialog.props["aria-modal"], "false");
    assert.equal(dialog.props.style.width, "min(440px, calc(100vw - 16px))");
    assert.ok(dialog.props.style.maxHeight.includes("78vh"));
    await rt.waitFor(() => rt.focused && rt.focused.props["aria-label"] === "关闭 GitHub 工作台", "close button focused on open");
    const save = rt.button("保存并验证");
    assert.equal(save.props.disabled, true);
    const pwd = rt.find((n) => n.tag === "input" && n.props.type === "password", "token input");
    rt.change(pwd, "  ghp_test_token  ");
    assert.equal(rt.button("保存并验证").props.disabled, false);
    rt.click(rt.button("保存并验证"));
    await rt.waitFor(() => rt.hasText("已连接") && rt.hasText("@mymofo") && rt.findAll((n) => n.tag === "select").length === 1, "logged in and repos auto loaded");
    assert.deepEqual(rt.calls.map((c) => c.method + " " + c.path), ["GET /github-desk/status", "POST /github-desk/token", "GET /github-desk/status", "GET /github-desk/repos"]);
    assert.equal(rt.calls[1].body.token, "ghp_test_token");
    assert.equal(rt.calls[1].headers["content-type"], "application/json");
    const select = rt.find((n) => n.tag === "select");
    const options = rt.findAll((n) => n.tag === "option").map((n) => n.props.value);
    assert.deepEqual(options, ["", "mymofo/dsh-github-desk", "mymofo/secret"]);
    assert.ok(rt.hasText("mymofo/secret（私有）"));
    assert.ok(rt.hasText("不删除远端已有但本地没有的文件"));
    const cached = JSON.parse(rt.storage.get(AVATAR_CACHE));
    assert.equal(cached.login, "mymofo");
    assert.equal(cached.avatarData, DATA_AVATAR);
    assert.ok(rt.findAll((n) => n.tag === "img" && n.props.src === DATA_AVATAR).length >= 3, "icon/header/card avatar");
    rt.click(rt.button("更换 token"));
    assert.ok(rt.hasText("更换 GitHub 访问令牌"));
    assert.ok(rt.hasText("取消"));
    const pwd2 = rt.find((n) => n.tag === "input" && n.props.type === "password", "replacement token input");
    rt.change(pwd2, "typing");
    rt.click(rt.button("取消"));
    assert.ok(!rt.hasText("更换 GitHub 访问令牌"));
    rt.pressEscape();
    assert.equal(rt.findAll((n) => n.props.role === "dialog").length, 0);
    assert.equal(rt.findAll((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台")[0].props["aria-expanded"], "false");
    rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台"));
    assert.equal(rt.findAll((n) => n.props.role === "dialog").length, 1);
    const backdrop = rt.find((n) => n.tag === "div" && n.props.style && n.props.style.zIndex === 70 && n.props.style.inset === 0);
    rt.click(backdrop);
    assert.equal(rt.findAll((n) => n.props.role === "dialog").length, 0);
    rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台"));
    await rt.waitFor(() => rt.hasText("已连接"), "panel reopened with state");
    rt.click(rt.button("清除 token"));
    await rt.waitFor(() => rt.hasText("保存并验证") && !rt.storage.has(AVATAR_CACHE), "cleared token and cache");
    assert.ok(rt.findAll((n) => n.tag === "img").every((n) => n.props.src === embeddedDefault), "avatar returns to neutral default after clearing token");
    assert.ok(rt.hasText("已清除本机保存的 token"));
    assert.equal(rt.calls.filter((c) => c.path === "/github-desk/token/clear").length, 1);
    assert.equal(rt.calls.find((c) => c.path === "/github-desk/token/clear").body && JSON.stringify(rt.calls.find((c) => c.path === "/github-desk/token/clear").body), "{}");
  } finally { rt.unmount(); }
});

test("仓库分支联动、推送成功/跳过明细、失败明细", async () => {
  let pushMode = "defer";
  let resolvePush;
  let rejectPush;
  const deferred = new Promise((resolve, reject) => { resolvePush = resolve; rejectPush = reject; });
  const rt = createClient(async (path, call) => {
    if (path === "/github-desk/status") return { json: STATUS_ON };
    if (path === "/github-desk/repos") return { json: { ok: true, repos: REPOS } };
    if (path.startsWith("/github-desk/branches?")) {
      assert.ok(path.includes("owner=mymofo&repo=dsh-github-desk"));
      return { json: { ok: true, defaultBranch: "main", branches: ["main", "dev"], empty: false } };
    }
    if (path === "/github-desk/push") {
      if (pushMode === "defer") return await deferred;
      return { status: 500, json: { ok: false, error: "建 tree 失败：bad", failed: [{ path: "a.txt", reason: "读不到文件" }, { path: "b.txt", reason: "太大" }] } };
    }
    throw new Error("unexpected fetch " + path);
  }, { storage: { [AVATAR_CACHE]: JSON.stringify({ login: "mymofo", avatar: "x", avatarData: DATA_AVATAR }) } });
  try {
    rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台"));
    await rt.waitFor(() => rt.findAll((n) => n.tag === "select").length === 1 && rt.findAll((n) => n.tag === "option").length === 3, "repos loaded from cache+status");
    const select = rt.find((n) => n.tag === "select");
    rt.change(select, "mymofo/dsh-github-desk");
    await rt.waitFor(() => { const b = rt.findAll((n) => n.tag === "input" && n.props.list === "dsh-gd-branch-list")[0]; return b && b.props.value === "main" && rt.findAll((n) => n.tag === "option" && n.props.value === "dev").length === 1; }, "branches loaded");
    assert.ok(rt.hasText("可选已有分支，或直接输入新分支名。"));
    const branchInput = () => rt.find((n) => n.tag === "input" && n.props.list === "dsh-gd-branch-list", "branch input");
    rt.change(branchInput(), "release/v1");
    assert.ok(rt.hasText("分支不存在：推送时会从默认分支新建。"));
    const dirInput = rt.find((n) => n.tag === "input" && String(n.props.placeholder || "").startsWith("D:/path/to/"), "dir input");
    rt.change(dirInput, "  C:/tmp/project  ");
    const msgInput = rt.find((n) => n.tag === "input" && String(n.props.placeholder || "").startsWith("update:"), "message input");
    rt.change(msgInput, "  test push  ");
    assert.equal(rt.button("推送到 GitHub").props.disabled, false);
    rt.click(rt.button("推送到 GitHub"));
    assert.ok(rt.hasText("推送中…"));
    assert.equal(rt.button("推送中…").props.disabled, true);
    assert.equal(rt.find((n) => n.tag === "input" && String(n.props.placeholder || "").startsWith("D:/path/to/")).props.disabled, true);
    assert.equal(rt.hasText("正在上传文件，请保持面板打开…"), true);
    const pushCall = rt.calls.filter((c) => c.path === "/github-desk/push").at(-1);
    assert.equal(pushCall.method, "POST");
    assert.deepEqual(pushCall.body, { owner: "mymofo", repo: "dsh-github-desk", branch: "release/v1", dir: "C:/tmp/project", message: "test push" });
    resolvePush({ json: { ok: true, files: 2, sha: "abcdef1234567890", url: "https://github.com/mymofo/dsh-github-desk/commit/abcdef1234567890", skipped: [{ path: "big.bin", reason: "超过 100MB 单文件上限，已跳过" }, { path: "docs/manual.pdf", reason: "读取失败" }] } });
    await rt.waitFor(() => rt.hasText("推送成功：2 个文件，跳过 2 项 · abcdef1"), "push success note");
    assert.equal(rt.button("推送到 GitHub").props.disabled, false);
    const details = rt.find((n) => n.tag === "details");
    assert.ok(rt.textOf(rt.find((n) => n.tag === "summary")).includes("查看跳过明细（2）"));
    const lis = rt.findAll((n) => n.tag === "li").map((n) => rt.textOf(n));
    assert.ok(lis.some((s) => s.includes("big.bin") && s.includes("超过 100MB 单文件上限，已跳过")));
    assert.ok(lis.some((s) => s.includes("docs/manual.pdf") && s.includes("读取失败")));
    const link = rt.find((n) => n.tag === "a" && n.props.href && n.props.href.includes("/commit/abcdef1234567890"), "commit link");
    assert.equal(link.props.target, "_blank");
    assert.equal(link.props.rel, "noreferrer");
    assert.ok(details);
    pushMode = "fail";
    rt.click(rt.button("推送到 GitHub"));
    await rt.waitFor(() => rt.hasText("推送失败：建 tree 失败：bad"), "push failure note");
    assert.ok(rt.textOf(rt.find((n) => n.tag === "summary")).includes("查看失败明细（2）"));
    const lis2 = rt.findAll((n) => n.tag === "li").map((n) => rt.textOf(n));
    assert.ok(lis2.some((s) => s.includes("a.txt") && s.includes("读不到文件")));
    assert.ok(lis2.some((s) => s.includes("b.txt") && s.includes("太大")));
    assert.equal(rt.button("推送到 GitHub").props.disabled, false);
    assert.equal(rt.calls.filter((c) => c.path === "/github-desk/push").length, 2);
    assert.equal(rt.calls.filter((c) => c.path.startsWith("/github-desk/branches?")).length, 1);
  } finally { rt.unmount(); }
});

test("过期 token 显示警告且不自动拉取仓库", async () => {
  const rt = createClient(async (path) => {
    if (path === "/github-desk/status") return { json: { ok: true, hasToken: true, tokenValid: false, login: "mymofo", avatar: "https://avatars.example/u/1", avatarData: DATA_AVATAR, tokenError: "token 无效或已过期，请重新生成" } };
    if (path === "/github-desk/repos") throw new Error("repos must not be called for invalid token");
    throw new Error("unexpected fetch " + path);
  });
  try {
    rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台"));
    await rt.waitFor(() => rt.hasText("@mymofo") && rt.hasText("token 校验未通过：token 无效或已过期，请重新生成"), "invalid token warning");
    assert.ok(!rt.hasText("已连接"));
    assert.ok(rt.hasText("在线校验未通过，仍可使用已保存的 token"));
    assert.ok(rt.hasText("还没有仓库列表，点「刷新」获取。"));
    assert.equal(rt.calls.filter((c) => c.path === "/github-desk/repos").length, 0);
  } finally { rt.unmount(); }
});

test("网络错误、非 JSON 响应与超时提示", async () => {
  {
    const rt = createClient(async () => { throw new TypeError("Failed to fetch"); });
    try { rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台")); await rt.waitFor(() => rt.hasText("本地服务提示：无法连接本地插件服务，请确认 DSH 正在运行"), "network error mapped"); } finally { rt.unmount(); }
  }
  {
    const rt = createClient(async () => ({ status: 502, text: "<html>bad gateway</html>" }));
    try { rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台")); await rt.waitFor(() => rt.hasText("本地服务提示：本地服务返回异常（HTTP 502），请确认插件已加载"), "non-json response mapped"); } finally { rt.unmount(); }
  }
  await withTimerScale(async () => {
    const rt = createClient(async () => ({ hang: true }));
    try { rt.click(rt.find((n) => n.tag === "button" && n.props["aria-label"] === "打开 GitHub 工作台")); await rt.waitFor(() => rt.hasText("本地服务提示：请求超时，请检查网络后重试"), "timeout mapped"); } finally { rt.unmount(); }
  });
});

let passed = 0;
for (const t of tests) {
  try {
    await t.fn();
    passed++;
    console.log("PASS  " + t.name);
  } catch (error) {
    console.error("FAIL  " + t.name);
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
    break;
  }
}
if (!process.exitCode) console.log("client tests: " + passed + "/" + tests.length + " passed");
