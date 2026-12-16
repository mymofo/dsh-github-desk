# dsh-github-desk

在 DSH 输入框工具栏放一枚 GitHub 头像（识图左边）：贴一次 token、选仓库、把本地文件夹推上去。新的「发布助手」页签可以只读检查项目，把 GitHub / npm / 插件市场的发布需求交给当前会话的 AI 助手处理。

A GitHub panel in the DSH composer toolbar: paste a token once, pick a repo, push a local folder — no local Git required. The new Publish Assistant tab inspects a project read-only and hands a scoped release brief to the current chat's AI assistant.

![工具栏入口 · toolbar entry](assets/screenshot-1.png)
![展开后的面板 · the panel](assets/screenshot-2.png)
![发布助手 · Publish Assistant](assets/screenshot-3.png)

## 更新日志 / Changelog

- **0.2.0**（12-16）M0 发布助手：页签「手动推送 / 发布助手」，默认保留手动推送；只读识别 DSH 插件 / npm 包 / 普通仓库，按勾选范围生成委托并交给当前会话的 AI 助手处理（不会直接执行发布，npm 正式发布前仍需你确认）。新增只读项目预检 `/github-desk/inspect` 与插件市场收录核对 `/github-desk/market-status`：只有 DSH 插件显示「插件市场上架」；已上架时锁定上架选项并提示新版本随 npm 发布自动同步，市场状态未知时暂停勾选并可重试，确认未收录后委托中仍要求 AI 先复核再确认，避免把更新包误当新插件重复申请。勾选框已放大并居中。验收加固：提交前必须选中项目且有合法仓库，元数据去控制字符防止伪造授权范围；旧提交的迟到失败不污染新回执或新会话；仓库/分支名、预检大小与异常响应、市场目录重查语义均加回归测试（client 21/21、host 10/10）。
- **0.2.0**（12-16）手动推送的「本地目录」新增「选择文件夹」按钮：打开 DSH 系统文件夹选择器并回填所选路径，取消保留原值，选择中禁用防重复打开，失败显示原因；缺少该服务时提示手动填写。发布助手页保持紧凑项目卡，点「更换」回手动页选择。
- **0.2.0**（12-16）关闭工作台后保留当前仓库、分支、本地目录、提交说明、当前页签、发布助手识别结果与勾选范围；按 Esc、点遮罩或关闭按钮只是隐藏卡片，再打开无需重新刷新或重复预检，瞬态仓库下拉会在关闭时收起。界面截图更新为 3 张 0.2.0 实机图并同步 `screenshots.json`。
- **0.2.0**（12-16）手动推送底部新增「重置」按钮：清空仓库、分支、本地目录、提交说明、上次推送结果，以及发布助手的项目识别与勾选范围；不清除 token、登录状态和已加载的仓库列表，无需刷新页面或重新登记。
<details>
<summary>0.1.16 及更早版本（点击展开）</summary>

- **0.1.16**（12-16）仓库选择框超过 6 项时限高可滚动并支持键盘操作，新增仓库搜索（不区分大小写实时过滤、键盘选择筛选结果、无结果提示与焦点恢复）；修复头像加载失败回退与焦点恢复；大屏浮层锚定头像左下角、窄屏自动夹紧，头像悬停样式移除 `!important`；加固 token 配置原子写入/竞态保护、路径收集与异常兜底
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

*0.2.0 — M0 Publish Assistant: tabs are Manual push / Publish assistant (manual remains the default). It read-only detects a DSH plugin, npm package, or plain repository, builds a scoped release brief, and hands it to the current chat's AI assistant; it never releases directly and npm publication still requires user confirmation. Adds read-only project inspection and marketplace listing lookup: only DSH plugins can request marketplace submission; an already-listed plugin locks that option and explains that updates arrive via npm, an unknown marketplace state blocks selection with retry, and the brief for an unlisted plugin requires the assistant to recheck and obtain another confirmation before applying. Checkboxes are larger and centered; the manual directory field includes a system folder picker; closing the card keeps repository, branch, directory, message, tab, inspection and scope state for the next open without re-registering. The manual form also has a Reset button that clears the working form and assistant selections while preserving the token, login state and loaded repository list. README screenshots and `screenshots.json` now show the three 0.2.0 views. 0.1.16 — the repo picker is capped in height and scrollable beyond six entries, with keyboard navigation; avatar fallback and focus restoration are fixed; on wide desktops the panel anchors its lower-left corner to the avatar and clamps into narrow viewports, and icon hover styling no longer uses `!important`; token config writes are atomic with stale-response protection, and path collection/error handling are hardened. 0.1.15 — new DSH plugin icon (a white GitHub cat on blue), with a matching `assets/icon-180.png`; `package.json` now declares `icon` pointing to `assets/icon.webp`, replacing the default blue-dot icon in the plugin list. No functional change. 0.1.14 — neutral gray default avatar shown when signed out and restored after clearing the token. 0.1.13 — UX and reliability polish: repos auto-load after sign-in, branches auto-load after picking a repo, detailed push/skip/failure feedback, clearer expired-token and network errors; the host validates a replacement token before saving it and hardens push safeguards. 0.1.12 — dark mode dropdown legibility fix. 0.1.11 — fixes GitHub connectivity (host now trusts the system CA store); per-file limit 5 MB → 100 MB. 0.1.10 — README changelog synced through 0.1.9. 0.1.9 — npm package now includes screenshots.json, assets/ and CHANGELOG.md. 0.1.8 — dark mode fix: panel, inputs and selects no longer render on white. 0.1.7 — marketplace listing: bundle, icon, four screenshots. 0.1.6 — wait for visibility after the first push to an empty repo.*
</details>


[完整日志 / Full changelog →](CHANGELOG.md)

## 它解决什么 / Why it exists

不会 Git 的人要把一个文件夹放到 GitHub，得先学 init、add、commit、push，再建 token、配凭据；中间弹一次认证窗就前功尽弃。这个插件把那条路收成三件事：贴 token、选仓库、点推送。

If you don't use Git, publishing a folder means learning init / add / commit / push, creating a token, wiring a credential manager — one auth dialog and the whole run is gone. This plugin reduces it to three steps: paste a token, pick a repo, click push.

## 用法 / Usage

1. 准备 token：GitHub → Settings → Developer settings → Personal access tokens。classic token 勾选 `repo`；fine-grained token 需要目标仓库的 `Contents: Read and write`。
2. 点工具栏里的头像，粘贴 token，`保存并验证`。验证成功后仓库列表会自动加载，不需要再点刷新；需要时仍可点 `刷新`。
3. 选择目标仓库（最近更新的 100 个）；打开选择框后可直接输入仓库名搜索（不区分大小写，匹配 `owner/repo` 全名，忽略首尾空格），键盘 ↑/↓、Home/End 在筛选结果中移动，Enter/Space 选中，无结果会提示「没有匹配的仓库」，Esc 只收起列表。仓库超过 6 个时列表限高可滚动，可用鼠标滚轮浏览。分支列表会自动读取并默认选中默认分支。也可以从下拉里选已有分支，或直接输入一个尚不存在的新分支名（推送时会从默认分支新建）。
4. 填本地目录（绝对路径）、分支、提交说明，点 `推送到 GitHub`。成功后显示提交号和文件数，以及哪些文件因超限/过大被跳过；失败时会给出到具体步骤的提示和失败明细。需要重填时点底部的 `重置`：会清空当前仓库、分支、本地目录、提交说明、上次推送结果及发布助手的项目识别与勾选，但保留 token、登录状态和已加载的仓库列表，无需刷新或重新登录。
5. 也可以用「发布助手」：选择仓库并填本地项目目录后，界面只读检查项目类型和版本；勾选要交给 AI 的范围（GitHub 发布、npm 发布；DSH 插件还可选插件市场上架），点 `AI 辅助`。插件会生成带范围、项目信息和硬约束的发布委托，写入输入框并自动提交给当前会话的 AI 助手；它不会直接执行发布，npm 正式发布前仍必须由你确认。

*Prepare a token (classic: `repo`; fine-grained: target repo `Contents: Read and write`), paste it and save — repos load automatically, and picking a repo loads its branches. You can pick an existing branch or type a new name (it is created from the default branch on push). Fill the folder, branch and message, then push; the result shows a commit link, file count and skipped-file details.*

## 说明 / Notes

- token 只存本机 `~/.dsh/github-desk.json`，不会上传到别处；面板里可随时清除。更换 token 时先在内存中校验，校验失败不会覆盖原来可用的 token。
- 面板会在线校验 token；校验未通过会显示原因，但本机保存的 token 和头像仍会保留，可离线查看或重新登录。
- 头像以 data URI 缓存在本机配置中，断网或校验失败时标题栏、账户卡与工具栏图标都能继续显示。
- 自动跳过 `.git`、`node_modules`、`.next`、`dist`、`build`、`.cache` 目录；单文件 ≤ 100 MB（GitHub 单文件硬上限，更大的文件请用 Git LFS）；单次最多上传 300 个文件。超过限制的文件不会上传，并在结果中逐项列出。
- 推送走 Git Data API：分批发 blob（每批最多 8 个且原始大小 ≤ 32 MB，大文件单独顺序上传）→ tree → commit → 移动分支 ref。每次上传当前目录中未被跳过的文件，不做本地增量 diff；已有分支以远端最新 commit 的 tree 为 `base_tree`，只新增/覆盖本次上传的同名文件，**不会删除远端已有但本地没有的文件**。
- 推送失败若发生在 blob/tree 阶段会列出失败文件；如果 commit 已建好但更新分支失败，会返回 commit SHA 供手动处理。
- 界面支持 Esc 与点击遮罩关闭并恢复入口焦点；面板内的请求会处理超时、非 JSON 响应和网络错误并给出中文提示。配置写入串行且原子，旧的 token 校验结果不会覆盖更新或已清除的登录信息。
- 「重置」只清空工作表单，不是退出登录；推送或选择文件夹期间按钮禁用，进行中的旧分支读取即使迟到也不会回填。
- 「发布助手」是 M0 的任务交接入口，不是免确认发布器：`/github-desk/inspect` 只读本地元数据，不运行项目脚本、不读取凭据、不落盘、不联网。点击 `AI 辅助` 会把委托自动提交到当前会话交给 AI 处理，但不会直接执行发布；npm 正式发布前仍由 AI 再次向你确认。
- 只有 `dsh` 类型项目显示「插件市场上架」。打开该页或核对时，宿主只读查询本机 `dshmarket` 的插件目录：已收录则锁定上架选项，新版本随 npm 发布自动同步；目录暂未收录才可勾选，且委托要求 AI 先查最新目录、再次向你确认后才可走新插件申请流程；查询失败或无法确认时暂停选择，可点「重新核对」，不会猜测未上架。最终是否上架由市场维护者审核。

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
#   test-host-offline.mjs —— 宿主离线回归：原子写入、旧校验回写保护、路径收集、只读项目预检、市场目录核对、异常兜底
#   test-live.mjs    —— 在临时分支上真实推送并自动清理
```

## License

MIT · [@mymofo](https://github.com/mymofo)
