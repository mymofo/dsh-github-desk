# dsh-github-desk

在 DSH 输入框工具栏放一枚 GitHub 头像：本机保存 token、选择仓库、把本地文件夹推送到 GitHub，也可以把 GitHub / npm / 插件市场的发布需求交给当前会话的 AI。无需安装本地 Git。

当前版本：**0.3.0**。

A lightweight GitHub desk inside the DSH composer: push a local folder through `api.github.com`, inspect repos and commits, and hand a scoped release brief to the current chat's AI assistant.

![工具栏入口](assets/screenshot-1.png)
![未登录引导](assets/screenshot-loggedout.png)
![推送前预览与手动推送](assets/screenshot-2.png)
![发布助手](assets/screenshot-3.png)

## 功能

- **GitHub 工作台**：保存并校验 Personal Access Token（PAT），分页读取最多最近 1000 个仓库；支持搜索、键盘选择和自动加载分支。未登录时显示三步引导和默认灰猫头像。
- **文件夹推送**：通过 GitHub API 直接上传本地目录，支持已有分支和新建分支。采用增量比对：远端已存在且内容相同的文件不再上传；全部一致时提示“没有改动，无需新建提交”。推送前可点「预览改动」查看新增、修改、未变和远端多余文件；默认不删除远端多余文件，只有显式勾选「镜像删除」并二次确认后才删除。
- **敏感文件排除**：自动跳过 `.env`、`.npmrc`、私钥、`credentials*.json`、`client_secret*.json` 等敏感文件，以及 `.ssh`、`.aws`、`.dsh` 等凭据目录；`.env.example`、`.env.sample` 等模板保留。被排除项会列入“未包含”明细。
- **发布助手**：只读识别 DSH 插件、npm 包或普通仓库，按勾选范围生成发布委托交给当前会话 AI；已上架插件自动锁定上架选项，状态未知时暂停并可重新核对。
- **结果提示与可靠性**：网络中断、部分完成、取消未确认、令牌失效、限流、空仓库冲突等情况在结果区用中文说明原因与下一步，不使用浏览器弹窗。状态校验结果缓存 5 分钟，配「刷新」会强制重查；限流后按钮按 `retryAfter` 冷却倒计时；幂等 GET 的 5xx/网络错误有限退避重试；插件卸载时释放连接。
- **本机凭据保护**：Windows 上使用当前登录用户的 DPAPI 加密保存 token；界面将“GitHub 工作台连接”和“系统 Git 登录”分开说明。

## 环境要求

- DSH `>=0.3.0-rc.4 <0.5.0-0`（`package.json` 的 `engines.dsh`）：声明覆盖整个 `0.4.x` 与正式版 `0.4.0`
- Node.js `>=20`

## 安装

在 DSH 左侧栏打开「插件市场」，搜索 `dsh-github-desk` 安装；在「插件 → 已安装」中可禁用或移除。

## 使用

1. **准备 token**：GitHub → Settings → Developer settings → Personal access tokens。classic token 勾选 `repo`；fine-grained token 给目标仓库 `Contents: Read and write`。
2. **登录**：点输入框工具栏的头像，按引导粘贴 token，点「保存并验证」；成功后自动加载仓库。
3. **推送**：选择仓库和分支，填写本地目录和提交说明（可留空），可先点「预览改动」核对新增、修改、跳过和远端多余文件，再点「推送到 GitHub」。需要同步删除远端多余文件时，勾选「镜像删除」并在二次确认中确认。结果未确认时先点「刷新」核对远端，再决定是否重试。
4. **辅助发布**：切换到「发布助手」，填写本地目录并勾选范围，点「AI 辅助」把委托交给当前会话。

## 安全与数据

- token 仅保存在本机 `~/.dsh/github-desk.json`，不会发送到 GitHub 以外的服务，也不会进入日志或对话；面板中可随时清除。
- `/github-desk` 前缀显式声明 `auth: 'required'`，由 DSH 验证已登录的 Owner 会话；写接口要求同源 `Origin`。
- 文件夹推送会自动排除疑似敏感文件并在明细中列出；发布助手不会把密码、OTP 或 token 写入项目、日志、提交或对话，也不会强推、改写历史或覆盖已有 Release。
- 市场状态无法确认时返回 `unknown` 并暂停上架勾选，不会误报未收录。

## 已知限制

- 自动跳过 `.git`、`node_modules`、`.next`、`dist`、`build`、`.cache` 以及 `.ssh`、`.aws`、`.dsh` 等凭据目录；单文件上限 100 MB，单次最多 300 个文件。
- 默认增量推送只新增或覆盖同名文件，不删除远端多余文件；勾选「镜像删除」并二次确认后才会删除远端多余文件。重命名按删除旧路径、新增新路径处理；远端 tree 被截断或读取失败时自动回退全量上传并停用镜像删除。
- 推送取消或连接中断时，若未取得最终回执，界面会标为“结果未确认”，并保持主推送按钮禁用直到刷新仓库核对。
- 插件上架后的新版本随 npm 发布自动同步；首次收录由插件市场维护者审核。

## 开发

源码按职责拆分在 `src/host`（GitHub API、配置与凭据、文件扫描、推送、路由）和 `src/client`（共享状态、API 请求、推送逻辑、面板与表单）；`index.js` / `client.js` 是由 `npm run build` 生成的单文件入口。离线回归不需要 token 或联网：

```bash
npm run build
node --check index.js
node --check client.js
npm test
npm run release:check
```

`npm test` 覆盖构建产物一致性、宿主离线行为、凭据事务、模拟 GitHub 推送与取消回执、增量推送、敏感文件排除、推送预览与镜像删除、重试/限流、界面交互与打包元数据；真实 Windows DPAPI 回归可设置 `DSH_GITHUB_DESK_TEST_DPAPI=1` 后运行 `node --test test-secret-store.mjs`。

完整版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## License

MIT © [mymofo](https://github.com/mymofo)