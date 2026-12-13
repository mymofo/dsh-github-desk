# dsh-github-desk

在 DSH 会话标题栏放一枚 GitHub 头像（识图左边）：贴一次 token、选仓库、把本地文件夹推上去。推送走 `api.github.com`，不需要本地 Git。

A small GitHub panel tucked into the DSH composer toolbar — paste a token once, pick a repo, push a local folder. No Git, no credential dialogs.

![工具栏入口](assets/screenshot-1.png)
![展开后的面板](assets/screenshot-2.png)

## 更新日志

- **0.1.8**（12-14）深色模式修复：面板、输入框、下拉不再白底
- **0.1.7**（12-13）上架插件市场：`dsh.bundle`、图标、4 张截图
- **0.1.6**（12-13）空仓库首次推送后等待公开权限，避免 404

[完整日志 →](CHANGELOG.md)

## 它解决什么

不会 Git 的人要把一个文件夹放到 GitHub，得先学 init、add、commit、push，再建 token、配凭据；中间弹一次认证窗就前功尽弃。这个插件把那条路收成三件事：贴 token、选仓库、点推送。

## 用法

1. 准备 token：GitHub → Settings → Developer settings → Personal access tokens。
   - 公开仓库：`public_repo`
   - 私有仓库：`repo`
2. 点工具栏里的头像，粘贴 token，`保存并验证`。
3. `刷新仓库` 选目标仓库（最近更新的 100 个，按时间倒序）。
4. 填本地目录（绝对路径）、分支、提交说明，点 `推送到 GitHub`。

推送后回一个可点开的 commit 链接；失败会说明卡在哪一步。

## 说明

- token 只存本机 `~/.dsh/github-desk.json`，面板里可随时清除。
- 单文件 ≤ 5 MB；自动跳过 `.git`、`node_modules`。
- 每次按当前目录全量建 tree，不做增量 diff。
- 走 Git Data API：每 8 个文件一批 blob → tree → commit → 移动 ref。
- 头像以 data URI 内嵌，断网也不会变回 🐙。

## 安装 / 卸载

左侧栏「插件市场」搜 `dsh-github-desk`；装好后在「插件 → 已安装」里可禁用或移除。

## 开发

```bash
git clone https://github.com/mymofo/dsh-github-desk
# index.js 是宿主半，client.js 是界面半；改 client.js 刷页面，改 index.js 重启 DSH
```

## License

MIT · [@mymofo](https://github.com/mymofo)
