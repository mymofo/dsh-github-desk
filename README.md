# dsh-github-desk

在 DSH 输入框工具栏放一枚 GitHub 头像（识图左边）：贴一次 token、选仓库、把本地文件夹推上去。

A GitHub panel in the DSH composer toolbar: paste a token once, pick a repo, push a local folder — no local Git required.

![工具栏入口 · toolbar entry](assets/screenshot-1.png)
![展开后的面板 · the panel](assets/screenshot-2.png)

## 更新日志 / Changelog

- **0.1.15**（12-15）新增 DSH 插件图标（蓝底白色 GitHub 猫图标），同步更新 `assets/icon-180.png`；`package.json` 声明 `icon` 指向 `assets/icon.webp`，插件列表不再显示默认蓝点图标，功能无变化
- **0.1.14**（12-15）修复未登录时仍显示个人头像：默认头像改为中性灰色用户剪影，清除 token 后回退默认头像
- **0.1.13**（12-15）体验与可靠性优化：登录后自动加载仓库、选仓库自动加载分支；推送结果/跳过明细、失败明细、token 过期与网络错误提示；宿主改为先校验新 token 再保存，并加强推送保护
- **0.1.12**（12-14）深色模式仓库下拉文字看不清的问题修复
- **0.1.11**（12-14）修复 GitHub 连不上（宿主改用系统证书库校验证书）；单文件上限 5 MB → 100 MB
- **0.1.10**（12-14）README 更新日志补齐到 0.1.9
- **0.1.9**（12-14）npm 包补齐 `screenshots.json`、`assets/` 与 `CHANGELOG.md`
- **0.1.8**（12-14）深色模式修复：面板、输入框、下拉不再白底
- **0.1.7**（12-13）上架插件市场：`dsh.bundle`、图标、4 张截图
- **0.1.6**（12-13）空仓库首次推送后等待公开权限，避免 404

*0.1.15 — new DSH plugin icon (a white GitHub cat on blue), with a matching `assets/icon-180.png`; `package.json` now declares `icon` pointing to `assets/icon.webp`, replacing the default blue-dot icon in the plugin list. No functional change. 0.1.14 — neutral gray default avatar shown when signed out and restored after clearing the token. 0.1.13 — UX and reliability polish: repos auto-load after sign-in, branches auto-load after picking a repo, detailed push/skip/failure feedback, clearer expired-token and network errors; the host validates a replacement token before saving it and hardens push safeguards. 0.1.12 — dark mode dropdown legibility fix. 0.1.11 — fixes GitHub connectivity (host now trusts the system CA store); per-file limit 5 MB → 100 MB. 0.1.10 — README changelog synced through 0.1.9. 0.1.9 — npm package now includes screenshots.json, assets/ and CHANGELOG.md. 0.1.8 — dark mode fix: panel, inputs and selects no longer render on white. 0.1.7 — marketplace listing: bundle, icon, four screenshots. 0.1.6 — wait for visibility after the first push to an empty repo.*

[完整日志 / Full changelog →](CHANGELOG.md)

## 它解决什么 / Why it exists

不会 Git 的人要把一个文件夹放到 GitHub，得先学 init、add、commit、push，再建 token、配凭据；中间弹一次认证窗就前功尽弃。这个插件把那条路收成三件事：贴 token、选仓库、点推送。

If you don't use Git, publishing a folder means learning init / add / commit / push, creating a token, wiring a credential manager — one auth dialog and the whole run is gone. This plugin reduces it to three steps: paste a token, pick a repo, click push.

## 用法 / Usage

1. 准备 token：GitHub → Settings → Developer settings → Personal access tokens。classic token 勾选 `repo`；fine-grained token 需要目标仓库的 `Contents: Read and write`。
2. 点工具栏里的头像，粘贴 token，`保存并验证`。验证成功后仓库列表会自动加载，不需要再点刷新；需要时仍可点 `刷新`。
3. 选择目标仓库（最近更新的 100 个）；分支列表会自动读取并默认选中默认分支。也可以从下拉里选已有分支，或直接输入一个尚不存在的新分支名（推送时会从默认分支新建）。
4. 填本地目录（绝对路径）、分支、提交说明，点 `推送到 GitHub`。成功后显示提交号和文件数，以及哪些文件因超限/过大被跳过；失败时会给出到具体步骤的提示和失败明细。

*Prepare a token (classic: `repo`; fine-grained: target repo `Contents: Read and write`), paste it and save — repos load automatically, and picking a repo loads its branches. You can pick an existing branch or type a new name (it is created from the default branch on push). Fill the folder, branch and message, then push; the result shows a commit link, file count and skipped-file details.*

## 说明 / Notes

- token 只存本机 `~/.dsh/github-desk.json`，不会上传到别处；面板里可随时清除。更换 token 时先在内存中校验，校验失败不会覆盖原来可用的 token。
- 面板会在线校验 token；校验未通过会显示原因，但本机保存的 token 和头像仍会保留，可离线查看或重新登录。
- 头像以 data URI 缓存在本机配置中，断网或校验失败时标题栏、账户卡与工具栏图标都能继续显示。
- 自动跳过 `.git`、`node_modules`、`.next`、`dist`、`build`、`.cache` 目录；单文件 ≤ 100 MB（GitHub 单文件硬上限，更大的文件请用 Git LFS）；单次最多上传 300 个文件。超过限制的文件不会上传，并在结果中逐项列出。
- 推送走 Git Data API：分批发 blob（每批最多 8 个且原始大小 ≤ 32 MB，大文件单独顺序上传）→ tree → commit → 移动分支 ref。每次上传当前目录中未被跳过的文件，不做本地增量 diff；已有分支以远端最新 commit 的 tree 为 `base_tree`，只新增/覆盖本次上传的同名文件，**不会删除远端已有但本地没有的文件**。
- 推送失败若发生在 blob/tree 阶段会列出失败文件；如果 commit 已建好但更新分支失败，会返回 commit SHA 供手动处理。
- 界面支持 Esc 与点击遮罩关闭；面板内的请求会处理超时、非 JSON 响应和网络错误并给出中文提示。

*Token stays local and a failed replacement validation never clobbers a working token. Files are capped at 100 MB, up to 300 per push, with ignored directories such as `.git`, `node_modules`, `.next`, `dist`, `build` and `.cache`; skipped files are listed. Each push uploads the current folder in batches through the Git Data API (no local incremental diff). Existing branches use the remote commit tree as `base_tree`, so local files update/add remote entries without deleting remote-only files. The avatar is cached as a data URI, and network/HTTP errors are shown inline.*

## 安装 / 卸载 · Install / Remove

左侧栏「插件市场」搜 `dsh-github-desk`；在「插件 → 已安装」里可禁用或移除。

*Search `dsh-github-desk` in the plugin marketplace; disable or remove it under Plugins → Installed.*

## 开发 / Development

```bash
git clone https://github.com/mymofo/dsh-github-desk
# index.js 是宿主半，client.js 是界面半；改 client.js 刷页面，改 index.js 重启 DSH
# 验收（需本机有已保存的 GitHub token）：
#   test-client.mjs  —— 界面状态/交互回归（不联网）
#   test-host.mjs    —— collectFiles 与本地宿主只读接口/换 token 回滚回归
#   test-live.mjs    —— 在临时分支上真实推送并自动清理
```

## License

MIT · [@mymofo](https://github.com/mymofo)
