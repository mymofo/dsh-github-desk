# dsh-github-desk

在 DeepSeek Harness 输入框工具栏里放一枚 GitHub 头像按钮（「识图」左边）：贴一次 token、选仓库、把本地文件夹推上去。推送走 `api.github.com`，不需要本地 Git。

A GitHub avatar button in the DSH composer toolbar (left of the vision toggle): paste a token once, pick a repo, push a local folder. Pushes go through `api.github.com`; no local Git required.

## 更新日志

- **0.1.8**（2026-12-14）深色模式修复：面板、输入框、下拉不再白底（`light-dark()` + `colorScheme`）。
- **0.1.7**（2026-12-13）上架插件市场：`dsh.bundle`、图标、4 张截图（含深色）。
- **0.1.6**（2026-12-13）推送后等待仓库公开权限，避免刚建的空仓库 404。

完整历史见 [CHANGELOG.md](CHANGELOG.md) 与 [Releases](https://github.com/mymofo/dsh-github-desk/releases)。

## 截图

![工具栏里的入口](assets/screenshot-1.png)
![展开后的面板](assets/screenshot-2.png)
![药丸与工具栏](assets/screenshot-3.png)
![深色模式](assets/screenshot-4.png)

## 功能

- **Token 认证**：面板里粘贴 GitHub Personal Access Token，`保存并验证` 后显示 `@用户名`；token 只存本机 `~/.dsh/github-desk.json`，可随时 `清除 token`。
- **仓库选择**：`刷新仓库` 拉取最近更新的 100 个仓库（按更新时间倒序），选中后自动带出默认分支。
- **推送本地目录**：填绝对路径 + 分支 + 提交说明，一键推送。走 Git Data API：每 8 个文件一批 blob → 建 tree → 建 commit → 移动 ref。
- **不需要本地 Git**：不装 git、不配凭据、不弹认证窗口。
- **深色模式**：面板与输入框跟随 DSH 主题。
- **头像离线可见**：头像以 data URI 内嵌，断网或接口失败也不会变回 🐙。

## 安装

1. 左侧栏「插件市场」搜 `dsh-github-desk`，或命令行 `dsh plugin add dsh-github-desk`。
2. 装好后在左侧栏「插件 → 已安装」里可见，可随时禁用。

## 配置 Token

1. 打开 GitHub → Settings → Developer settings → Personal access tokens，创建 token。
   - 只推公开仓库：`public_repo` 即可。
   - 需要推私有仓库：勾 `repo`。
2. 回到 DSH，点输入框工具栏里的 GitHub 头像按钮，粘贴 token，`保存并验证`。
3. 验证通过后按钮旁显示 `GitHub · @用户名`。

## 限制

- 单个文件 ≤ 5 MB（GitHub Contents 与 Git Data API 的 blob 限制）。
- 自动跳过 `.git`、`node_modules`。
- 不做增量对比：每次推送按当前目录全量建 tree。
- 仓库需要先存在；空仓库会自动先写首个文件再建分支。
- 网络需能访问 `api.github.com`（推送与仓库列表都走它；头像走 `avatars.githubusercontent.com`，失败会回退）。

## 开发

```bash
git clone https://github.com/mymofo/dsh-github-desk
cd dsh-github-desk
# host 半 index.js，client 半 client.js；改 client.js 刷新页面即可，改 index.js 需重启 DSH
```

## 致谢

`api.github.com` 的 Git Data API 省掉了本地 Git 依赖。

## License

MIT
