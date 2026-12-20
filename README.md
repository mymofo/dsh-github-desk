# dsh-github-desk

在 DSH 输入框工具栏放一枚 GitHub 头像：在本机保存 token、选择仓库、把本地文件夹推送到 GitHub，也可以把 GitHub / npm / 插件市场的发布需求交给当前会话的 AI 助手。无需安装本地 Git。

当前本地候选版本：**0.2.3**（尚未发布）。

A lightweight GitHub desk inside the DSH composer: push a local folder through `api.github.com`, inspect repos and commits, and hand a scoped release brief to the current chat's AI assistant.

![工具栏入口](assets/screenshot-1.png)
![展开后的工作台](assets/screenshot-2.png)
![发布助手](assets/screenshot-3.png)

## 功能

- **GitHub 工作台**：保存并在线校验 Personal Access Token（PAT），查看最近更新的 100 个仓库；仓库多时可搜索和键盘选择，选中仓库后自动加载分支与默认分支。
- **文件夹推送**：用 GitHub Git Data API 直接上传本地目录，支持已有分支和新建分支。GitHub 已连接、仓库和本地目录已选好时，点一次「推送到 GitHub」即开始，不弹确认框、不再要求输入 token；按钮就地显示进度，可随时取消，结果链接与明细仍在面板内。推送不会删除远端已有而本地没有的文件。
- **发布助手**：只读识别 DSH 插件、npm 包或普通仓库，按勾选范围生成发布委托并交给当前会话的 AI。委托会结合项目实际状态、发布范围和当前阻碍调整内容，而不是一段固定说明。对首次发布的用户，AI 会先说明当前进度、关键术语和操作影响，再给出可执行的步骤与完成标志。已上架市场的插件自动锁定上架选项，状态未知时暂停并提供重新核对。
- **无干扰授权**：把你勾选的范围交给 AI 即表示授权在该范围内直接完成。GitHub / npm 凭据已经在本机配置正确且只读检查通过时，AI 直接执行普通推送或 npm 发布，不重复索要 token、不重复登录、不弹确认框；只有凭据失效、权限不足、疑似敏感文件、版本或分支冲突、市场条件不满足等真实阻碍才停下来给具体步骤。
- **就地可操作提示**：网络中断、部分完成、已取消、令牌失效、限流、空仓库冲突等结果直接显示在结果区域内，用中文说明发生了什么、已完成什么，以及下一步点哪里或填什么；不会用浏览器弹窗打断。
- **本机凭据保护**：Windows 上使用当前登录用户的 DPAPI 加密保存 token，旧配置在首次读取时自动迁移，无需重新登录。界面把“GitHub 工作台连接”和“系统 Git 登录”分开说明，想了解原因可展开折叠帮助。

## 环境要求

- DSH `^0.3.0-rc.4`（`package.json` 的 `engines.dsh`）
- Node.js `>=20`

## 安装

在 DSH 左侧栏打开「插件市场」，搜索 `dsh-github-desk` 安装；在「插件 → 已安装」中可禁用或移除。也可以在开发目录执行本地安装。

## 使用

1. **准备 token**：GitHub → Settings → Developer settings → Personal access tokens。classic token 勾选 `repo`；fine-grained token 需给目标仓库 `Contents: Read and write`。
2. **登录**：点输入框工具栏的头像，粘贴 token，点「保存并验证」；成功后自动加载仓库，头像与资料缓存在本机。
3. **推送**：选择仓库和分支，填写本地目录（绝对路径），提交说明可留空使用默认值，点「推送到 GitHub」。已有分支可复用，也可直接输入新分支名从默认分支创建；需要重新填写时点「重置」，不会退出登录。失败后可直接「重试当前推送」：非空仓库会在远端已有提交的基础上补齐，新空仓库也会识别已经创建的首个提交，不重复初始化。
4. **辅助发布**：切换到「发布助手」，填写本地项目目录，只读确认项目类型与版本，勾选 GitHub、npm 或插件市场上架范围，点「AI 辅助」把委托交给当前会话。AI 会先说明当前状态、操作范围和预期结果，再直接完成已授权且满足条件的步骤；凭据正确时不需要再次回复“确认发布”。对首次发布的用户，它会先解释进度、关键术语和影响；需要本人完成的 2FA/OTP、首次发布验证、权限修复或市场审核，按实际情况给出具体入口、步骤和成功标志。

## 安全与数据

- token 仅保存在本机 `~/.dsh/github-desk.json`，不会发给 GitHub 以外的服务；面板里可随时清除。更换 token 时先在内存校验，失败不会覆盖原凭证。Windows 上 token 由当前登录用户的系统加密（DPAPI）保护后写入，密文不能直接在其他用户或电脑上解开；旧版明文配置会自动迁移。系统加密暂时不可用时会保留原有的仅本机文件方式，并在界面说明“这台电脑暂不支持额外加密，登录仍可用”，不会把 token 写进日志、对话或错误提示。
- `/github-desk` 前缀在 DSH WebServer 注册时显式声明 `auth: 'required'`：宿主先验证已登录的 Owner 会话，再进入插件；所有读写接口都不匿名开放。写接口要求带与 Host 匹配的 HTTP(S) `Origin`，缺失、`null` 或跨域来源均拒绝。
- `/github-desk/inspect` 只读本地 `package.json` 判断项目类型，不运行脚本、不读取凭据、不写盘、不联网。市场状态查询只读本机 `dshmarket` 目录；无法确认时返回 `unknown`，不会误报未收录。
- 无干扰不等于无边界：AI 的授权仅限你勾选的范围。遇到疑似 `.env`、私钥等敏感文件，凭据缺失或失效、权限不足、版本已存在、分支冲突或市场条件不满足时仍会暂停解释。绝不会把密码、OTP 或 token 写进项目、日志、提交、URL 或对话，也不会强推、改写历史、覆盖已有 Release、擅自修改包名或版本号。

## 已知限制

- 自动跳过 `.git`、`node_modules`、`.next`、`dist`、`build`、`.cache`；单文件上限 100 MB（超出请用 Git LFS），单次最多 300 个文件，超限条目在结果中列出。
- 每次上传当前目录中未被跳过的文件，以远端最新提交的 tree 为起点，只新增或覆盖同名文件，不做本地增量 diff。部分文件失败会明确显示为“部分完成”并列出失败原因；成功后重试会从远端已有改动继续整理并补齐，可能创建新的补齐提交。新空仓库的首个文件已写入后才取消，会保留该提交并明确提示。
- 推送可主动取消，界面会立即恢复可操作状态；取消时若分支没有改动会提示“远端未改动”，若已创建空仓库首个提交或链接中断则会说明已完成数量或仍待确认。由于网络中断时远端可能已经完成，重试前先刷新仓库核对。
- `dsh-github-desk` 已上架后的新版本随 npm 发布自动同步；首次收录由插件市场维护者审核。最终审核结果与发布权限不由本插件决定。

## 开发

`index.js` 是宿主端，`client.js` 是界面端；离线回归不需要 token 或联网：

```bash
git clone https://github.com/mymofo/dsh-github-desk
cd dsh-github-desk
node --check index.js
node --check client.js
npm test
npm run release:check
```

`npm test` 全部离线运行，覆盖宿主离线行为、本地凭据加密、界面文案/交互与打包元数据；需要额外验证真实 Windows DPAPI 时，可设置 `DSH_GITHUB_DESK_TEST_DPAPI=1` 后运行 `node --test test-secret-store.mjs`（只使用临时随机字串）。

完整版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## License

MIT © [mymofo](https://github.com/mymofo)
