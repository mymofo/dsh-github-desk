# dsh-github-desk

在 [DeepSeek Harness](https://github.com/deepseek-ai) 输入框的工具栏里放一枚 GitHub 头像按钮（在「识图」左边）：贴一次 Personal Access Token、选仓库、把本地文件夹推上去。推送与仓库列表都走 `api.github.com`，不需要本地 Git。

A GitHub avatar button in the DeepSeek Harness composer toolbar (left of the vision toggle): paste a personal access token once, pick a repo, push a local folder. Pushes and repo listing go through `api.github.com`; no local Git and no `github.com` web UI needed.

## 更新日志

### 最新变更

- **0.1.8**（2026-12-14）深色模式修复：面板、输入框、下拉不再白底，改用 `light-dark()`。
- **0.1.7**（2026-12-13）上架插件市场：`dsh.bundle`、图标、4 张截图（含深色）。
- **0.1.6**（2026-12-13）推送后等待仓库公开权限，避免刚建的空仓库 404。

完整历史见 [CHANGELOG.md](CHANGELOG.md) 与 [Releases](https://github.com/mymofo/dsh-github-desk/releases)。

## 截图

未登录时点开即可贴 token：

![未登录](docs/images/pill-anon.png)

登录后选仓库、填目录、写提交说明：

![已登录](docs/images/panel-push.png)


![screenshot](assets/screenshot-1.png)
![screenshot](assets/screenshot-2.png)
![screenshot](assets/screenshot-3.png)
![screenshot](assets/screenshot-4.png)

## 功能

- **Token 登录**：胶囊里直接粘贴 GitHub Personal Access Token，`保存并验证` 后显示 `@用户名`，可随时 `清除 token`。
- **仓库选择**：`刷新仓库` 拉取最近更新的 100 个仓库（按更新时间倒序），选中后自动带出默认分支。
- **推送本地目录**：填绝对路径 + 分支 + 提交说明，一键推到 GitHub。走 Git Data API：每 8 个文件一批 blob → 建 tree（`base_tree` 保留远端已有文件）→ 建 commit → 更新 ref。
- **提交历史**：选仓库后可看最近提交。
- **不碰 github.com**：所有请求都打 `api.github.com`，只在能访问 API 的网络下也能用。

## 安装

```
plugin_manager install_bundle dsh-github-desk
```

或者手动：`npm i dsh-github-desk`，然后在 `~/.dsh/profiles/<profile>/cordis.patch.yml` 里加

```yaml
- insert:
    - id: github-desk
      name: dsh-github-desk
      config: {}
```

## 配置 Token

1. 打开 <https://github.com/settings/tokens>（或 `github.com/settings/tokens/new`）。
2. 生成 **classic** token，勾选 `repo`（只推公开仓库可只勾 `public_repo`）。
3. 回到 DSH，点输入框上方的 `GitHub · 未登录`，粘贴 token，`保存并验证`。

Token 明文保存在 `~/.dsh/github-desk.json`（权限由 DSH 进程控制），不会上传到任何第三方。

## 限制

- 单文件 > 5 MB 跳过；单次最多 300 个文件。
- 自动跳过 `.git`、`node_modules`、`.next`、`dist`、`build`、`.cache`。
- 不读 `.gitignore`，不做增量 diff：只新增/覆盖文件，**不会删除远端已有文件**。
- 每次推送一个 commit；不支持 force push、不支持多分支合并。

## 开发

```bash
# 真源（本机）
node --version   # >= 20
# 宿主半 index.js：注册 /github-desk/* 路由
# 客户端半 client.js：胶囊 UI（conversation.input.dock 槽位，order 60）
```

## License

MIT
