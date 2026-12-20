# dsh-github-desk 新手体验优化实施计划

> 规划日期：2026-12-20
> 状态：待确认，只做规划，未开始改代码。
> 对应需求：在保证新手使用简易度的前提下优化 GitHub 工作台。
> 基线：源码仓库 main `841a02e`（0.2.1）；本机已安装的是 0.2.2，动手前必须先合流，不能把已安装版直接当源码基线。

**Spec / 验收口径：** 用户 2026-12-20 的决定与本文「体验契约」一节；没有另建独立 spec 文件。

**Goal：** 让第一次发布项目的人只面对「连接 GitHub → 选目录 → 推送到 GitHub」三件事：不弹意外的 Git 登录、不需要学 Git 概念、不会一按就传错。优化不以增加设置项和必读说明为代价。

**Architecture：** 延续现有单插件 structure（`index.js` host 路由 + `client.js` 原生 DOM 面板），不新增页面、不引入运行时依赖。分两批交付：先把版本分叉和安全底座理顺（0.2.3，现有界面骨架不变）；再把默认的「直接推送」改成「检查 → 一眼确认 → 推送 → 可撤销」（0.3.0）。凭据保护、撤销和并发检查都放在已有流程后面，不作为新手必须理解的概念。

**Tech Stack：** Node.js >= 20 ESM、原生 fetch/https（host）、DSH client 注入的原生 DOM UI（无框架）；现有离线测试 `test-client.mjs`、`test-host-offline.mjs`。不新增前端库，不依赖本机 `git`、`gh`、GCM。

---

## 一、体验契约（每个任务都要遵守）

1. **默认路径最短。** 手动推送仍是第一屏首选路径。新手完成一次普通推送仍然只需：目录已经选好（可自动保存上次目录）、分支有默认值、描述有默认值；新增的安全确认不能变成一串表单或向导。
2. **每屏只有一个主按钮。** 需要确认时，让原来的「推送到 GitHub」退到次要状态，只让「确认推送」是主按钮；不要同时出现三个同样醒目的按钮。
3. **先说结果，再说原因。** 面向新手的首句不出现 `PAT`、`scope`、`remote`、`GCM`、`fast-forward`、`HEAD` 等词。必须用这些词解释时，放进点开才看的一行「为什么 / 技术详情」。保留给开发者的信息，但不要一上来就压给新手。
4. **不制造第二个登录困惑。** 面板明确只有「GitHub 工作台连接」这一条线。系统 Git 的登录状态、GCM、SSH 只作为折叠说明或直接错误提示出现，**不在登录后的首屏加一个大状态卡**。插件永远不读取/写入系统 Git 凭据，不调用 `git`，不自动触发浏览器或设备登录。
5. **错误要给下一步。** 用户能看到「发生了什么（一句话）+ 现在点什么」；原始技术信息折叠保留。同一时刻只显示一条最高优先级、可操作的错误，其他变成可展开详情。
6. **不隐瞒边界。** 推送确认页必须说明「只会新增或覆盖选中目录里的文件，不删除 GitHub 上已有但本地没有的文件」。失败、权限不足、分支刚被别人更新时绝不自动强推、删除或切分支来「帮忙」。
7. **可恢复、可退出、向后兼容。** 任何存储格式迁移先写临时内容再原子替换，失败保留旧 token 可用；已有 0.2.2 用法和 token 不要求用户重新登录；预览/撤销失败不会影响已成功推送的内容。
8. **先证明再发布。** 每个任务先写会失败的测试，再实现；纯离线测试不访问真实 GitHub、不读真实 `~/.dsh/github-desk.json`。真实仓库验收用一次性测试仓，手动执行并记录，不把真实 token 写进测试。

### 明确不做（避免「功能越多，新手越乱」）

- 不新增顶层「设置/安全/高级」页，不要求新手先做一遍检查或登录所有服务；发布助手（0.2.1 已做）的引导仍只影响「交给 AI 的提示词」，不改变手动推送路径。
- 不在主界面新增「系统 Git 未登录」「GCM 未安装」状态面板；只保证文案不误导，并保留 GCM 关联的离线回归。
- 不默认开启「推送后自动创建 Release/发布 npm」；不自动强推、不自动删分支、不自动清空仓库，不自动改写用户全局 Git 配置。
- 不把设备码浏览器登录、失败续传等塞进 0.2.3/0.3.0 首批实现（见「候选池」）；先把版本合流、透明安全和新手推送确认做扎实。

### Review Focus

- 推送预览之后远端分支前进了：不得覆盖别人的提交；重新检查，不动远端。
- 用户双击/连点确认：只发一次推送；失败重试不会多出提交。
- 撤销只作用于「工作台刚做成、且仍是分支最新提交的那一次」：不是 `git reset --hard`，不抹历史，不动其他分支。
- token 迁移、DPAPI 不可用或解密失败时：不丢 token、不把密文/明文打到日志、不阻断手动推送（可用降级方式并如实说明）。
- 新文案不能重新引入「工作台已连接 = 系统 Git/GCM 已登录」的旧误解；不能把 GitHub scope 写成需要 `repo`/`workflow` 之类的额外步骤。

---

## 二、交付顺序与每阶段「做完是什么样」

| 版本 | 主题 | 新手可感知变化 | 不变量 | 主要风险 |
| --- | --- | --- | --- | --- |
| 0.2.3 | 安心基础版 | 与本机已装版功能对齐；token 更安全；面板只说一条连接线，不吓人 | 操作步数不增加；已有 token 不重新登录 | 0.2.1 与 0.2.2 合流遗漏；DPAPI 带来的调用延迟 |
| 0.3.0 | 放心推送版 | 推之前看一眼会传什么；推送后可撤销；报错直接告诉点哪 | 手动推送仍是第一屏主路径，不要求理解分支/API | 预览与真正推送之间状态变化；误称「完全回滚仓库」 |
| 待立项 | 省事进阶 | 可选浏览器登录、失败续传、AI 发送前预览 | 全部可选，不占默认流程 | 需要外部 OAuth 应用/更多网络状态，不能仓促上线 |

发布闸门（每个版本都走一遍）：先跑全量离线测试；再在一次性测试仓走手动清单；再核对 `package.json`、`README.md`、`CHANGELOG.md`、插件市场条目更新日志中的版本与说明一致（若截图中文案改变，同时换截图）。**测试绿不等于已发布，也不等于已替用户更新正在运行的插件；是否发布、是否替换本机已装版本由用户确认。**

---

## 三、阶段一：0.2.3「安心基础版」

目标：先消除版本分叉，再把安全和文案做对；页面结构、点击次数与今天基本一致。

### Task 1：先合流 0.2.1 源码与 0.2.2 已装版，不让旧功能回退

**Files**
- Modify: `package.json`、`index.js`、`client.js`、`README.md`、`CHANGELOG.md`、`test-client.mjs`、`test-host-offline.mjs`
- Create: `test-release-meta.mjs`

**Steps**
1. 把本机已安装的 0.2.2（`~/.dsh/profiles/desktop/node_modules/dsh-github-desk`）只读复制到 `D:\AI\Deepseek\work\test\github-desk-0.2.2-reference\` 作对照；用 `git diff --no-index --stat` 和逐块 diff 列出 0.2.2 相对源码 0.2.1 的变化，结果写在实施提交说明里（当前已知：client.js 约 192 行新增/132 行删除，index.js 约 292/130）。
2. 从干净 main 开工作分支。以已装 0.2.2 为行为基线合流，逐块保留 0.2.2 的修复；再重新应用 0.2.1 的 `841a02e`（GitHub 发布不诱导 GCM 的提示词与 UI 文案）和它的两条回归测试。不能只看行数覆盖；以「0.2.2 已有能力全在 + 0.2.1 GCM 防护在」为完成定义。
3. 统一版本为 0.2.3，补一条 CHANGELOG。新增 `test-release-meta.mjs`（零依赖、不联网）：校验 package semver；读取 package version，确认 README/CHANGELOG 有同版本说明；用 `npm pack --dry-run --json` 核对打包清单包含运行时文件而排除 `test-*`、`docs`、`.git`、测试夹具。若版本不一致，测试给出明确的「哪一处该改」。
4. 在 `package.json` 增加可重复入口：`test` 依次跑现有离线测试与新增测试；`release:check` 跑元数据检查。命令用 `node --use-system-ca` 与本仓库现有做法保持一致。
5. Run：`npm test`、`npm run release:check`、`git diff --check`。预期：旧 22 + 10 条仍过，新元数据检查通过，打包列表正确。提交建议：`chore: 对齐已安装 0.2.2 并统一发布基线`。

**验收：** 不安装、不推送也可验证；0.2.2 的每个用户可见功能都有测试或对应代码对比记录；工作区只存在一套可作为下一版本起点的源码。

### Task 2：token 在磁盘上不再是明文（用户无感）

**Files**
- Create: `secret-store.js`、`test-secret-store.mjs`
- Modify: `index.js`、`package.json`（`files` 必须加入新模块）、`README.md`（隐私与降级说明）

**接口（便于注入假实现、避免测试碰真实用户数据）**

- `createSecretStore({ platform = process.platform, run = defaultRunner } = {})`
  - `seal(plainText)` → `{ scheme, data }`；`unseal({ scheme, data })` → plainText；
  - `available()` 与 `describe()`（只给设置/帮助用的简短说明，不透露 token）。
- `run` 仅默认实现调用 Windows 自带 PowerShell；把受保护数据经 stdin 传入、经 stdout 返回，固定脚本不含秘密，**token 绝不能出现在命令行、环境变量、异常文本或日志中**。DPAPI 使用当前 Windows 用户作用域，密文复制到别的机器/用户不能解密。
- `index.js` 的 `readConfig/saveConfig` 继续对外保持「读出 `{token,login,...}`」形状，调用方不感知加密；进程内只按密文字符串缓存已解密 token，避免每次 GitHub API 前都启动 PowerShell。`saveConfig`/清除/替换 token 时更新缓存。

**Steps（TDD）**
1. 扩展 `test-secret-store.mjs`：用假 runner 验证 seal/unseal 往返、密文不含原 token；runner 抛错/超时 → `available=false`，保存走明示的降级方案而不是丢 token；错误信息不含 token。
2. 在 `test-host-offline.mjs` 加迁移测试（不读真实目录，把配置路径/存储注入临时目录）：旧配置 `{token:"ghp_xxx"}` 在首次读取（或安全保存）时原子迁移为密文方案，写盘内容不含 `ghp_xxx`；seal 或写盘失败时旧文件仍可读、仍能发 API；清除 token 后磁盘与缓存都不再有秘密；status 返回仍只给 `hasToken/login/avatar`。测试里同时覆盖 runner 失败的降级分支。
3. 实现 Windows 默认 protector（`powershell.exe -NoProfile -NonInteractive` + `System.Security.Cryptography.ProtectedData`）；非 Windows 或无 PowerShell 时保留现有 `mode: 0o600` 文件，并在内部状态标记 `file-only`，UI 只用一句人话说明「这台电脑暂不支持额外加密，登录仍可用」，不把它当红色错误。POSIX `chmod 600` 的行为不回归。
4. 加一个默认跳过的手动集成开关 `DSH_GITHUB_DESK_TEST_DPAPI=1`，仅在那时调用真实 Windows DPAPI，用临时随机字串做往返测试；不触碰真实配置。默认 `npm test` 完全离线。
5. 实测读取热路径的延迟（连续 20 次 status）并确认第一次解密后走缓存；补 README「token 如何保存、如何清除、DPAPI 不可用时如何降级」。Run `npm test`。提交建议：`feat: 加密保存 GitHub token，迁移旧配置不要求重登`。

**验收：** 在同用户下旧 token 无感迁移并仍能查询仓库；换用户/损坏密文时只提示重新连接而不会用错身份或丢文件；磁盘、日志、错误中找不到明文 token；关闭 PowerShell/在非 Windows 上仍可手动推送。

### Task 3：把「连接」与「推送」讲成人话，解释按需展开

**Files**
- Modify: `client.js`（状态与说明文案、预留折叠帮助节点）、`test-client.mjs`、`README.md`

**文案与交互（具体字句允许打磨，含义与断言不可丢）**
1. 已连接时状态只显示一条工作台连接，例如「已连接 · GitHub 工作台（@login）」。紧邻主按钮的说明用结果句：「通过 GitHub 工作台推送。不用配置 Git，也不会弹出系统 Git 登录。」
2. 登录/未连接时说明「连接一次 GitHub 工作台，之后选仓库和推送都用它。系统 Git 的登录是另一回事，本插件不会替你登录。」不新增向导步骤，初始焦点/按钮顺序不变。
3. 在状态旁加一个低干扰的 `<details>`（默认收起）「为什么这里不用再登录一次？」。展开后三行：工作台用你在这里连接的凭据直接调用 GitHub API；系统 Git 只有你自己在命令行用 git 时才需要自己的登录（GCM/SSH）；工作台 token 只用于 GitHub API，不会写入或改动系统 Git 凭据。使用中文引号书名号可接受，避免「scope/PAT/remote」堆在一起。
4. 保留 `buildDelegation` 中 0.2.1 的 GitHub 专属引导与「工作台 token 不代表系统 Git 已登录」断言；把截图中会过时的文案一起同步。
5. 测试新增场景：四种连接状态（加载/未连接/已连接/失败）都只出现一条连接状态；主按钮只有一个；折叠帮助默认 `open=false`，点开才出现 GCM/SSH 术语；未连接时首屏不出现「系统 Git 未登录」警报。删除或改写把工作台写成普通 Git 登录的旧断言时要在提交里说明。

**验收：** 从没学过 Git 的人读首屏能回答「我现在连的是什么、下一步按哪个按钮」；想追根问底的人点一下能看到工作台与系统 Git 的边界；不增加必填项、不改变允许的 scope、不恢复已删的 GCM 诱导。

### Task 4：0.2.3 候选版验收（先不碰正在用的安装）

**Files**
- Modify: `README.md`、`CHANGELOG.md`（如需要 `screenshots.json` / 截图）

**Steps**
1. 跑全量：`npm test`、`npm run release:check`、`git diff --check`。记录实际通过条数；若任何环境性跳过，单独说明，不把跳过算通过。
2. `npm pack` 生成候选 tgz，装到一个**隔离测试 profile/目录**（`D:\AI\Deepseek\work\test\` 下），不覆盖正在用的 `~/.dsh/profiles/desktop`。用 `DSH_HOME` 指向一次性目录启动测试宿主/加载插件，验证新用户登录文案与旧 token 迁移。
3. 手动验收清单记到计划旁的验收记录/交付消息：临时 GitHub 测试仓一次成功推送；重启进程后无需重登；断网时错误仍是一句人话；检查系统 Git 配置、GCM 窗口与插件凭据文件未被意外改动。不要用用户真实业务仓库测失败场景。
4. 只有用户明确要发布/更新时才打 tag、推送仓库/更新市场日志/替换本机安装。提交建议：`release: 0.2.3 候选验收记录与文档`。

> 2026-12-20 验收进展：自动化、真实 DPAPI、隔离 DSH 宿主加载与旧明文迁移/重启/清除已通过，详见 [0.2.3 发布前验收记录](../../acceptance/2026-12-20-v0.2.3-pre-release.md)。真实有效 token 的临时测试仓推送、真实断网提示与系统 Git/GCM 基线复核仍待人工完成；当前未发布、未替换正在使用的 0.2.2。

---

## 四、阶段二：0.3.0「放心推送版」

目标：把「点按钮就直接写 GitHub」改成「先检查，再一眼确认，成功后能撤回」，同时让错误能自救。仍是一个页面，仍是新手三件事。

### Task 5：host 抽出「推送计划」，预览不产生任何写入

**Files**
- Modify: `index.js`、`test-host-offline.mjs`

**接口**
- 把 `handlePush` 里的校验/分支解析/收集文件抽成内部 `preparePush(input)`（从 `collectFiles` 等已有 helper 组合），预览与真正推送共用，避免两套统计不一致。
- `POST /github-desk/push/preview`（沿用现有 `{ok:true,value}` 请求/响应信封）→ `{ok:true,owner,repo,branch,baseSha,isNewBranch,files,skipped,counts:{add,update,unknown},bytes,truncated}`。`baseSha` 是预览时分支（或空仓的默认分支）的 tip；`add/update` 由远端 tree 路径判断（只比路径，不下载内容）；远端返回 `truncated:true` 时诚实标 `unknown`，不编造新增/覆盖数。
- 真正 `POST /github-desk/push` 接受可选的 `expectedHeadSha`；有则先确认分支 tip 仍等于它，再开始上传 blob，否则返回 HTTP 409、`{ok:false,code:'REMOTE_CHANGED',error:'远程仓库刚刚有了新变化，请重新检查后再推送。'}`。**检查之后仍保持 `force:false` 的 ref 更新**，把它作为最后一道并发防线；绝不 force。没有 `expectedHeadSha` 的旧调用为兼容保留，但 UI 必须带。
- 推送成功响应保留现有字段并新增 `previousSha`（空仓首推为 null）和 `mode`（`new-branch`/`first-push`/`update`），供撤销和成功文案使用；仍在只新增/覆盖、不删除远端额外文件的语义内。

**TDD**
1. 用现有假 GitHub HTTP 层记录所有请求。测试：preview 只读 GET，不出现 POST blob/tree/commit/ref；统计新增/更新/跳过正确；`truncated` 场景 `unknown` 非 0。
2. expectedHeadSha 不一致：在第一个写请求（blob 上传）之前结束，409/REMOTE_CHANGED，远端写请求数为 0，输入与本地文件未动。
3. expectedHeadSha 一致：推送完成，响应带 previousSha、branch、sha、files/skipped 保持旧值；空仓 previousSha=null；`ref` 请求 force===false。
4. 迁移现有 handlePush 测试到「预览+确认」新流程后全部转绿。提交建议：`feat(host): 增加只读推送预览与防覆盖的并发检查`。

### Task 6：推送前的一眼确认（一个主按钮）

**Files**
- Modify: `client.js`、`test-client.mjs`

**状态机与视图**
- 推送区域 `idle → checking → confirm → pushing → success | error`。`idle` 时仍只有现在的「推送到 GitHub」主按钮；点击只调 preview，不调 push。
- `confirm` 用一张浅色摘要卡留在原按钮位置：「准备就绪」 → `12 个文件 → mymofo/project · main` → `新增 8 · 更新 4 · 跳过 1 · 约 2.3 MB`。只显示一个主按钮「确认推送到 GitHub」，一个文字次按钮「再检查一下」。原「推送到 GitHub」在确认期间隐藏或降级，不能同时出现两个主按钮。
- 明细默认折叠：「看看会传哪些文件」点开才列出路径与新增/更新标记（超过 50 行只展示前 50 行，其余给数量）；新分支/首次推送用大白话说明会新建远端分支或做第一个提交。底部固定一句：「只会上传/覆盖此目录里的文件；GitHub 上已有而本地没有的文件不会被删除。」
- `pushing` 所有相关按钮 disabled，显示阶段进度文案（读取远端/上传文件/完成），以单飞标志阻止双击重入；成功后才把表单 reset。成功区域显示新提交链接与「这次推送已完成，不需要再运行 git push」。
- preview 返回 409/REMOTE_CHANGED 时不确认旧计划：提示「仓库刚刚更新，已经帮你重新检查」，回到 checking 重取一次或让用户点「重新检查」；保留用户目录/分支/描述输入。
- 测试（假 DOM + 假定时器/点击）：首击只 preview；预览期间 loading 且按钮不可重入；确认后才 POST push 且带 expectedHeadSha；取消不发 push；成功文案含无需 git push；连续两次确认只发一次；409 后旧计划不能再提交。提交建议：`feat(ui): 推送前确认文件去向并阻止重复提交`。

### Task 7：刚推送完，可以一键撤回

**Files**
- Modify: `index.js`、`client.js`、`test-host-offline.mjs`、`test-client.mjs`、`README.md`

**协议与安全边界**
- `POST /github-desk/push/undo`，body `{owner,repo,branch,commitSha,previousSha}`。先读取该分支当前 tip：必须是本次 `commitSha`；`previousSha` 必须是它可验证的父提交/tree 来源；`previousSha` 为 null（空仓首推）→ 返回 400 `UNDO_UNAVAILABLE`，UI 不显示按钮。
- 用 Git Data API 创建一个**新提交**：tree 指向 `previousSha` 的树、parent 为 `commitSha`、message 为「撤销 GitHub 工作台推送 <短SHA>」，再以 `force:false` 前进 ref。它不会改写历史/强制回退/删除仓库；撤销内容以推送前整棵树的快照为准，**只在该推送仍是分支最新提交时开放**。若已有新提交，返回 409 `UNDO_NOT_SAFE`，提示去 GitHub 检查，绝不 force。
- 成功后返回 `{ok:true,sha:undoCommitSha}`；失败不留下「半撤销」。前端只在本次成功状态且 previousSha 非空时显示低干扰的「撤销这次推送」。点击先弹出小确认（不是新页面）：「将把文件恢复成推送前的样子。不会删除仓库，会多一条撤销提交。」；确认中禁用防连点；成功后显示「已恢复为推送前的内容」，出错显示人话。
- 测试：假 GitHub 记录 verify→create commit(tree=previousSha)→update ref(force:false)；tip 早被推进则 409 且无写请求；空仓 previousSha=null 没有按钮/接口拒绝；成功文案不承诺删仓库/删历史；双击只撤销一次；续推场景仍按新 tip 正常。提交建议：`feat: 支持对刚完成的推送做安全的一键恢复`。

### Task 8：报错不再「红条一句话」，给唯一可做的下一步

**Files**
- Modify: `index.js`、`client.js`、`test-client.mjs`、`test-host-offline.mjs`

**Steps**
- host 对预期失败统一补机器可读 `code`（保留原中文 `error` 供日志/详情），至少：`AUTH_INVALID`（401，token 失效）、`RATE_LIMITED`（403/429 且剩余额度为 0 或 Retry-After）、`REMOTE_CHANGED`、`UNDO_NOT_SAFE`、`PERMISSION_DENIED`（403 非限流）、`NETWORK_TIMEOUT/UNREACHABLE`、`UNKNOWN`。不能修改 GitHub 返回的错误语义，不把 403 全部冒认成限流。
- client 建纯映射 `describeFailure(error)` → `{headline, hint?, action:{label,kind}}`，一次只在主面板顶部渲染一条（同优先级最新的替换旧的，其余只进折叠技术详情）。示例：登录失效 →「GitHub 登录已失效」+「重新连接」跳到现有连接/粘贴 token 区域；网络 →「没有连上 GitHub」+「再试一次」只重试刚才的只读动作，不重发未知结果的推送；限流 →「GitHub 暂时让你缓一缓」+「稍后再检查」；无权限 → 说清楚账号没有该仓库写权限；未知 →「这次没成功」+「复制错误信息」+ 折叠原文。推送超时等无法确认是否已写入的错误，先让用户查看/重新检查，不自动重推。
- 原有 toast 不适合做题干的改成保留原容器也可，但只保留一套错误呈现，避免屏幕同时红条+警报+toast 三份；所有按钮 disabled/恢复一致。
- 测试：每个 code 的标题/按钮文案不含禁用的 Git 术语堆；点击「重新连接」只切到已有 token 区域不触发任何 GitHub 写；点「再试一次」只重发幂等 GET，不重发 push；未知错误原文保存在 `<details>`；关闭/处理后 banner 消失。提交建议：`feat: 为常见失败提供一句人话和一个恢复动作`。

### Task 9：0.3.0 候选版验收与文档

**Steps**
1. 全量离线回归 → 打包检查 → 隔离安装（步骤同 Task 4）。
2. 一次性测试仓手动走：首次建分支/普通更新→预览数量与实际一致→确认→链接可打开；推送前用另一个途径制造远端新提交→确认时被拦且无覆盖；推送后立即撤销→文件恢复且历史保留撤销提交；再制造新提交→撤销按钮消失/被拒绝；无权限/无效 token/断网各看一次是否只有一条清晰指引。
3. 更新 README 的「新手三件事」流程图/说明与截图（若有）、CHANGELOG 0.3.0、隐私说明（token 存储、预览只读、撤销边界）。检查发文口径：是「恢复为推送前的内容」，不是「删除提交/回滚仓库」。提交建议：`release: 0.3.0 候选验收与新手文档`。

---

## 五、候选池（本计划暂不拆任务、不实施）

- **浏览器设备码登录。** 最能让完全不懂 token 的人上手，但需要申请/维护 GitHub OAuth App 的 client id、设备码轮询、取消/过期/重登与凭据托管；先确认可以公开 client id，且只把它作为「用浏览器登录（可选）」入口，不替换现有手动 token 兼容路径。做之前单独立项安全评审，禁止私写 GCM。
- **失败续传与退避重试。** 先拿到真实的失败分布再设计 checkpoint/幂等，避免「重试自动多建一个提交」；未确认结果时永远先查询，不盲重发写请求。
- **AI 发布助手的发送前预览/一键复制优化。** 已有 scope 分流与 GCM 防护，可评估「发送前小卡片显示将附加的提醒」和提示词快照；但不要让所有用户每次都多点一次，只在改提示词模板时加强回归。
- **更强的端到端自动化。** 用专用一次性 GitHub 测试账号/仓做 CI 集成，绝不使用真实用户 token；在此之前公开说明只做了离线集成验证与哪些手动验收。

---

## 六、批次选择建议

先做 **Task 1 → 2 → 3 → 4（0.2.3）**：工作量集中且不改操作路径，马上解决版本分叉、明文 token 和 Git 文案困惑，为后续预览/撤销提供干净基线。确认使用后，再做 **Task 5 → 6 → 7 → 8 → 9（0.3.0）**。候选池按反馈再挑，不在这一轮「顺手都做」。
