# dsh-github-desk

在 DSH 输入框工具栏放一枚 GitHub 头像（识图左边）：贴一次 token、选仓库、把本地文件夹推上去。

A GitHub panel in the DSH composer toolbar: paste a token once, pick a repo, push a local folder — no local Git required.

![工具栏入口 · toolbar entry](assets/screenshot-1.png)
![展开后的面板 · the panel](assets/screenshot-2.png)

## 更新日志 / Changelog

- **0.1.12**（12-14）深色模式仓库下拉文字看不清的问题修复
- **0.1.11**（12-14）修复 GitHub 连不上（宿主改用系统证书库校验证书）；单文件上限 5 MB → 100 MB
- **0.1.10**（12-14）README 更新日志补齐到 0.1.9
- **0.1.9**（12-14）npm 包补齐 `screenshots.json`、`assets/` 与 `CHANGELOG.md`
- **0.1.8**（12-14）深色模式修复：面板、输入框、下拉不再白底
- **0.1.7**（12-13）上架插件市场：`dsh.bundle`、图标、4 张截图
- **0.1.6**（12-13）空仓库首次推送后等待公开权限，避免 404

*0.1.12 — dark mode dropdown legibility fix. 0.1.11 — fixes GitHub connectivity (host now trusts the system CA store); per-file limit 5 MB → 100 MB. 0.1.10 — README changelog synced through 0.1.9. 0.1.9 — npm package now includes screenshots.json, assets/ and CHANGELOG.md. 0.1.8 — dark mode fix: panel, inputs and selects no longer render on white. 0.1.7 — marketplace listing: bundle, icon, four screenshots. 0.1.6 — wait for visibility after the first push to an empty repo.*

[完整日志 / Full changelog →](CHANGELOG.md)

## 它解决什么 / Why it exists

不会 Git 的人要把一个文件夹放到 GitHub，得先学 init、add、commit、push，再建 token、配凭据；中间弹一次认证窗就前功尽弃。这个插件把那条路收成三件事：贴 token、选仓库、点推送。

If you don't use Git, publishing a folder means learning init / add / commit / push, creating a token, wiring a credential manager — one auth dialog and the whole run is gone. This plugin reduces it to three steps: paste a token, pick a repo, click push.

## 用法 / Usage

1. 准备 token：GitHub → Settings → Developer settings → Personal access tokens。公开仓库 `public_repo`；私有仓库 `repo`。
2. 点工具栏里的头像，粘贴 token，`保存并验证`。
3. `刷新仓库` 选目标仓库（最近更新的 100 个）。
4. 填本地目录（绝对路径）、分支、提交说明，点 `推送到 GitHub`。

*Prepare a token (public repos: `public_repo`, private: `repo`), paste it in the panel, refresh and pick a repo, fill the folder path, branch and message, then push. A commit link comes back; failures tell you which step broke.*

## 说明 / Notes

- token 只存本机 `~/.dsh/github-desk.json`，面板里可随时清除。
- 单文件 ≤ 100 MB（GitHub 单文件硬上限；更大的文件请用 Git LFS）；自动跳过 `.git`、`node_modules`。
- 每次按当前目录全量建 tree，不做增量 diff。
- 走 Git Data API：每 8 个文件一批 blob → tree → commit → 移动 ref。
- 头像以 data URI 内嵌，断网也不会变回 🐙。

*Token stays local, files are capped at 100 MB (GitHub's per-file limit; use Git LFS beyond that), `.git` and `node_modules` are skipped, each push builds a full tree through the Git Data API, and the avatar is inlined so it survives offline.*

## 安装 / 卸载 · Install / Remove

左侧栏「插件市场」搜 `dsh-github-desk`；在「插件 → 已安装」里可禁用或移除。

*Search `dsh-github-desk` in the plugin marketplace; disable or remove it under Plugins → Installed.*

## 开发 / Development

```bash
git clone https://github.com/mymofo/dsh-github-desk
# index.js 是宿主半，client.js 是界面半；改 client.js 刷页面，改 index.js 重启 DSH
```

## License

MIT · [@mymofo](https://github.com/mymofo)
