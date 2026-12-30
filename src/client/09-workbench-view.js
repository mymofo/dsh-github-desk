      function assistantRows() {
        var allowed = allowedScopesFor(project.kind)
        var settled = project.status === 'ok'
        var canChoose = settled && project.exists !== false
        var selected = allowed.filter(function (id) {
          return scopes[id] === true && (id !== 'market' || marketCanSelect())
        })
        var packageName = String(project.name || '').trim()
        var marketRowState = market.forName === packageName ? market.status : (packageName ? 'checking' : 'unknown')
        var dirName = folderNameOf(dir.trim())
        var title = project.name || dirName || '未选择项目'
        var kindLabel = ASSIST_KIND_LABEL[project.kind] || 'Git 仓库'
        var subtitle = ''
        if (project.status === 'idle') subtitle = '填写本地目录后识别项目类型'
        else if (project.status === 'loading') subtitle = '正在读取 package.json…'
        else if (project.status === 'error') subtitle = project.message || '无法读取项目类型'
        else if (project.exists === false) subtitle = '目录不存在，请返回手动推送或修正路径'
        else subtitle = kindLabel + ' · ' + (repo || '尚未选择仓库') + ' · ' + (branch.trim() || 'main')
        var hasSession = Boolean(deskStore.sessionId && deskStore.inputActions && typeof deskStore.inputActions.setDraft === 'function' && typeof deskStore.inputActions.submit === 'function')
        var hasTargetRepo = Boolean(targetRepoParts(repo))
        var hint = ''
        if (settled && project.exists !== false && !hasTargetRepo) hint = '还没有选择 GitHub 仓库；请先切到「手动推送」选择仓库，再交给 AI 辅助。'
        else if (settled && project.exists !== false && project.kind !== 'repo' && project.version === '') hint = 'package.json 没有合法的版本号；npm 发布前先补齐语义化版本（例如 1.0.0）。'
        var receipt = deskStore.receipt
        var showReceipt = Boolean(receipt && receipt.sessionId === deskStore.sessionId)
        var out = []
        out.push(h('div', { key: 'assist-project', className: 'dsh-gd-assist-project', title: dir.trim() || '尚未填写本地目录' },
          h('span', { className: 'dsh-gd-assist-project-icon', 'aria-hidden': 'true' },
            h('svg', { width: 17, height: 17, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
              h('path', { d: 'M3.5 7.5h6l2 2h9v8.2a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8V7.5Z' }))),
          h('div', { className: 'dsh-gd-assist-project-main' },
            h('div', { className: 'dsh-gd-assist-project-name' },
              h('span', null, title),
              project.version ? h('span', { className: 'dsh-gd-assist-project-version' }, 'v' + project.version) : null),
            h('div', { className: 'dsh-gd-assist-project-sub' }, subtitle)),
          h('button', {
            type: 'button', className: 'dsh-gd-assist-project-more',
            onClick: function () { switchView('manual') }, disabled: busy === 'push',
            title: '切到手动推送修改项目、仓库与分支',
          }, '更换')))

        out.push(h('div', { key: 'assist-head', className: 'dsh-gd-assist-head' },
          h('span', null, '选择 AI 辅助范围'), h('small', null, allowed.length > 1 ? '可多选' : '仅此一项')))

        out.push(h('div', { key: 'assist-options', className: 'dsh-gd-assist-options' }, ASSIST_SCOPES.filter(function (scope) {
          return allowed.indexOf(scope.id) >= 0
        }).map(function (scope) {
          var isMarket = scope.id === 'market'
          var marketTag = ''
          var marketTone = ''
          var scopeDesc = scope.desc
          var checked = scopes[scope.id] === true && (!isMarket || marketCanSelect())
          var disabled = !canChoose
          if (isMarket) {
            if (marketRowState === 'listed') {
              marketTag = '已上架'
              marketTone = ' market-state listed'
              scopeDesc = '新版本随 npm 发布自动同步，无需重复申请。'
              disabled = true
            } else if (marketRowState === 'unknown') {
              marketTag = '待核对'
              marketTone = ' market-state unknown'
              scopeDesc = '暂时无法确认是否已收录；为避免重复申请，已暂停选择。'
              disabled = true
            } else if (marketRowState === 'absent') {
              marketTag = '未收录'
              marketTone = ' market-state'
              scopeDesc = '尚未收录；AI 将核对上架条件，准备并提交申请，并说明关键步骤。'
            } else {
              marketTag = '核对中…'
              marketTone = ' market-state'
              scopeDesc = '正在查询插件市场目录，确认是否已收录…'
              disabled = true
            }
          }
          return h('label', {
            key: scope.id, htmlFor: 'dsh-gd-scope-' + scope.id,
            className: 'dsh-gd-assist-option' + (checked ? ' on' : '') + (disabled ? ' disabled' : ''),
          },
            h('input', {
              id: 'dsh-gd-scope-' + scope.id, type: 'checkbox', className: 'dsh-gd-assist-check',
              checked: checked, disabled: disabled, onChange: function () { toggleScope(scope.id) },
            }),
            assistIcon(scope.id),
            h('span', { className: 'dsh-gd-assist-copy' },
              h('span', { className: 'dsh-gd-assist-title' },
                h('span', null, scope.title),
                scope.tag ? h('span', { className: 'dsh-gd-assist-tag' }, scope.tag) : null,
                marketTag ? h('span', { className: 'dsh-gd-assist-tag' + marketTone }, marketTag) : null),
              h('span', { className: 'dsh-gd-assist-desc' }, scopeDesc)))
        })))

        if (allowed.indexOf('market') >= 0 && marketRowState === 'unknown' && packageName !== '') {
          out.push(h('div', { key: 'market-retry', className: 'dsh-gd-assist-hint', role: 'status' },
            (market.forName === packageName && market.message ? market.message + ' ' : ''),
            h('button', {
              type: 'button', className: 'dsh-gd-assist-retry',
              onClick: function () { setMarketRetry(function (value) { return value + 1 }) },
            }, '重新核对')))
        }

        out.push(h('div', { key: 'assist-rule', className: 'dsh-gd-assist-rule' },
          h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', style: { flex: '0 0 auto', marginTop: 2 } },
            h('path', { d: 'M12 3 5 6v5c0 4.4 2.9 8 7 10 4.1-2 7-5.6 7-10V6l-7-3Z' }),
            h('path', { d: 'm9 12 2.2 2.2L15.5 10' })),
          h('span', null, h('b', null, '检查通过后直接执行。'), 'AI 会先说明当前状态与操作范围，再仅处理已勾选项。GitHub 已连接时不重复登录；GitHub 推送走工作台的手动推送，不会调用系统 Git，也不会弹出系统 Git 登录。npm 凭据有效时直接发布，无需额外确认；仅在需要你补充信息、授权或处理异常时暂停。' + (allowed.indexOf('market') >= 0 ? '已上架插件不再重复提交。' : '市场上架由维护者审核。'))))

        if (hint !== '') out.push(h('div', { key: 'assist-hint', className: 'dsh-gd-assist-hint', role: 'status' }, hint))
        if (project.metaNotice) out.push(h('div', { key: 'assist-meta-notice', className: 'dsh-gd-note error', role: 'alert', style: { marginTop: 6 } }, project.metaNotice))
        if (!hasSession) out.push(h('div', { key: 'assist-session-hint', className: 'dsh-gd-assist-hint', role: 'status' }, '未绑定当前会话输入，暂时不能交给 AI。'))

        out.push(h('button', {
          key: 'assist-cta', type: 'button', className: 'dsh-gd-btn primary dsh-gd-assist-cta',
          onClick: submitAssistant, disabled: busy !== '' || !canChoose || !hasTargetRepo || selected.length === 0 || !hasSession,
        },
          h('span', { 'aria-hidden': 'true' }, '✦'),
          h('span', null, 'AI 辅助'),
          h('span', { className: 'dsh-gd-assist-count', 'aria-label': selected.length + ' 项' }, String(selected.length))))

        if (showReceipt) {
          out.push(h('div', { key: 'receipt', className: 'dsh-gd-receipt', role: 'status' },
            h('strong', null, '已交给当前会话'),
            '已授权所选范围。AI 将先做只读检查，再执行授权操作并汇报结果；凭据有效且检查通过时直接完成，仅在遇到阻碍时请你处理。',
            h('div', { className: 'dsh-gd-muted', style: { marginTop: 4 } }, '安全提示：密码、OTP 或访问令牌仅在本机或官网输入，切勿发送到对话中。')))
        }
        return out
      }

      function tokenForm(withCancel) {
        var out = []
        if (withCancel) {
          out.push(h(Label, { key: 'tl', text: '更换 GitHub 访问令牌' }))
        } else {
          out.push(h('div', { key: 'tl', className: 'dsh-gd-token-label' },
            h(Label, { text: 'GitHub 访问令牌' }),
            h('span', { className: 'dsh-gd-token-hint' },
              h('svg', { width: 10, height: 10, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                h('rect', { x: 5, y: 10, width: 14, height: 10, rx: 2 }),
                h('path', { d: 'M8 10V7a4 4 0 0 1 8 0v3' })),
              '仅保存在本机')))
        }
        out.push(h('input', {
          key: 'ti', id: withCancel ? 'dsh-gd-token-replace' : 'dsh-gd-token-input',
          'aria-label': withCancel ? '更换 GitHub 访问令牌' : 'GitHub 访问令牌',
          className: 'dsh-gd-input' + (withCancel ? '' : ' dsh-gd-token-input'),
          type: 'password', autoComplete: 'off', value: token,
          placeholder: '粘贴 ghp_... 或 github_pat_...', disabled: busy === 'token' || busy === 'push',
          onChange: function (event) { setToken(event.target.value) },
          onKeyDown: function (event) { if (event.key === 'Enter') saveToken() },
        }))
        out.push(h('div', { key: 'tb', className: 'dsh-gd-token-actions' },
          h('button', {
            type: 'button', className: 'dsh-gd-btn primary' + (withCancel ? '' : ' dsh-gd-token-save'),
            onClick: saveToken, disabled: busy === 'token' || busy === 'push' || token.trim() === '',
          }, busy === 'token' ? '验证中…' : '保存并验证'),
          withCancel
            ? h('button', { type: 'button', className: 'dsh-gd-btn ghost', onClick: function () { setShowToken(false); setToken('') }, disabled: busy === 'token' }, '取消')
            : h('a', { href: 'https://github.com/settings/tokens', target: '_blank', rel: 'noreferrer', className: 'dsh-gd-btn ghost dsh-gd-token-create' },
              h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                h('path', { d: 'M14 4h6v6M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5' })),
              '生成 token'),
        ))
        if (!withCancel) {
          if (status.error) {
            out.push(h('div', { key: 'serr', className: 'dsh-gd-muted', style: { marginTop: 8 } }, '本地服务提示：' + status.error))
          }
          out.push(h('details', { key: 'token-more', className: 'dsh-gd-token-more' },
            h('summary', null, '安全与权限说明'),
            h('div', { className: 'dsh-gd-token-more-body' },
              h('div', null, '令牌只保存在本机 ~/.dsh/github-desk.json，只在调用 GitHub API 时于内存中使用。classic token 勾选 repo；fine-grained token 需要 Contents: Read and write。'),
              status.storageNote ? h('div', { key: 'storage-note', role: 'status', style: { marginTop: 5 } }, status.storageNote) : null,
              h('div', { style: { marginTop: 5 } }, '推荐创建 Fine-grained token，只授予目标仓库 Contents: Read and write 权限；令牌不会发送到对话或第三方。'))))
        }
        return out
      }

      function connectionHelp() {
        // 原生 details 默认收起：只想点「推送到 GitHub」的人不需要读系统 Git/GCM/SSH 的解释。
        return h('details', { key: 'conn-help', className: 'dsh-gd-help' },
          h('summary', null, '为什么这里不用再登录一次？'),
          h('div', { className: 'dsh-gd-muted', style: { marginTop: 5, lineHeight: 1.65 } },
            h('div', null, '• 工作台用你在这里连接的凭据直接调用 GitHub API，推送走工作台，不需要系统 Git。'),
            h('div', null, '• 系统 Git 只有你自己在命令行用 git 时才需要自己的登录（GCM 或 SSH）；工作台不会调用它。'),
            h('div', null, '• 工作台 token 只用于 GitHub API，不会写入或改动系统 Git 凭据。')))
      }

      function connectStep(n, text) {
        return h('span', { className: 'dsh-gd-step', role: 'listitem' },
          h('span', { className: 'dsh-gd-step-no', 'aria-hidden': 'true' }, String(n)), text)
      }

      function previewPathList(title, items) {
        if (!Array.isArray(items) || items.length === 0) return null
        return h('details', { className: 'dsh-gd-details', open: title.indexOf('远端多余') >= 0 },
          h('summary', null, title + '（' + items.length + '）'),
          h('ul', null, items.slice(0, 50).map(function (item, index) {
            var pathText = typeof item === 'string' ? item : (item && item.path) || ''
            var reason = item && item.reason ? ' — ' + item.reason : ''
            return h('li', { key: index }, pathText + reason)
          })),
          items.length > 50 ? h('div', { className: 'dsh-gd-muted', style: { marginTop: 4 } }, '仅列出前 50 项，共 ' + items.length + ' 项') : null)
      }

      function pushPreviewView() {
        var added = Array.isArray(preview.added) ? preview.added : []
        var modified = Array.isArray(preview.modified) ? preview.modified : []
        var remoteOnly = Array.isArray(preview.remoteOnly) ? preview.remoteOnly : []
        var skipped = Array.isArray(preview.skipped) ? preview.skipped : []
        var unreadable = Array.isArray(preview.unreadable) ? preview.unreadable : []
        var unchangedCount = Number.isFinite(Number(preview.unchangedFiles)) ? Number(preview.unchangedFiles) : Number(preview.unchanged || 0)
        var out = []
        out.push(h('div', { key: 'preview-summary', className: 'dsh-gd-card', style: { marginTop: 10 } },
          h('div', { style: { fontWeight: 650, marginBottom: 4 } }, '推送前预览'),
          h('div', { className: 'dsh-gd-muted' },
            '新增 ' + added.length + ' · 修改 ' + modified.length + ' · 未变 ' + unchangedCount + ' · 远端多余 ' + remoteOnly.length +
            (skipped.length ? ' · 主动排除 ' + skipped.length : '')),
          preview.localIncomplete === true
            ? h('div', { className: 'dsh-gd-note error', style: { marginTop: 6 }, role: 'alert' }, '本地文件超过单次上限，预览可能不完整，镜像删除已停用。')
            : null,
          previewPathList('新增文件', added),
          previewPathList('修改文件', modified),
          previewPathList('未包含（主动排除）', skipped),
          previewPathList('读取失败', unreadable),
          previewPathList('远端多余文件', remoteOnly),
          remoteOnly.length > 0 && preview.localIncomplete !== true
            ? h('label', { style: { display: 'flex', alignItems: 'flex-start', gap: 6, marginTop: 8, fontSize: 11, lineHeight: 1.5, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox', checked: mirrorDelete, disabled: locked || busy === 'preview',
                onChange: function (event) { setMirrorDelete(event.target.checked === true) },
                style: { marginTop: 2 },
              }),
              h('span', null, '镜像删除远端多余文件（' + remoteOnly.length + ' 项）；默认关闭，勾选后推送前会再次确认。'))
            : null,
          h('div', { className: 'dsh-gd-muted', style: { marginTop: 6 } }, '预览是只读检查，不会上传文件或修改远端。')))
        return out
      }

      var rows = []
      if (status.loading && !status.hasToken) {
        rows.push(h('div', { key: 'loading', style: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 2px' } },
          h('span', { className: 'dsh-gd-spin' }), h('span', { className: 'dsh-gd-muted' }, '正在检查 GitHub 工作台连接…')))
        rows.push(connectionHelp())
      } else if (!status.hasToken && status.tokenStatus !== 'unreadable') {
        rows.push(h('div', { key: 'connect-lead', className: 'dsh-gd-welcome' },
          h('div', { className: 'dsh-gd-welcome-title' }, '连接 GitHub，开始推送'),
          h('div', { className: 'dsh-gd-welcome-sub' },
            '连接一次 GitHub 工作台，之后选仓库和推送都用它。'),
          h('div', { className: 'dsh-gd-steps', role: 'list', 'aria-label': '连接步骤' },
            connectStep(1, '创建 Token'),
            h('span', { className: 'dsh-gd-step-sep', 'aria-hidden': 'true' }, '›'),
            connectStep(2, '粘贴验证'),
            h('span', { className: 'dsh-gd-step-sep', 'aria-hidden': 'true' }, '›'),
            connectStep(3, '选仓库推送'))))
        rows.push(h('div', { key: 'connect-form', className: 'dsh-gd-token-card' }, tokenForm(false)))
        rows.push(connectionHelp())
      } else {
        var locked = busy === 'push'
        var tokenBadge = 'GitHub 工作台 · 连接待确认'
        var tokenDetail = '暂时无法确认 token 状态'
        var tokenTone = ''
        if (status.tokenValid) {
          tokenBadge = '已连接 · GitHub 工作台'
          tokenDetail = 'token 有效'
          tokenTone = ' ok'
        } else if (status.tokenStatus === 'invalid') {
          tokenBadge = 'GitHub 工作台 · token 已失效'
          tokenDetail = 'GitHub 已拒绝当前 token，请更换'
        } else if (status.tokenStatus === 'unreadable') {
          if (status.storageState === 'invalid-record') {
            tokenBadge = 'GitHub 工作台 · 本机凭据记录无效'
            tokenDetail = '凭据记录无法解锁；重试不会恢复，可清除后重新登录'
          } else if (status.storageState === 'invalid-config') {
            tokenBadge = 'GitHub 工作台 · 本机配置无法解析'
            tokenDetail = '配置文件格式异常，无法确认登录状态，不代表 token 已失效'
          } else if (status.storageState === 'error') {
            tokenBadge = 'GitHub 工作台 · 无法读取本机配置'
            tokenDetail = '读取权限或文件读取错误，无法确认登录状态'
          } else {
            tokenBadge = 'GitHub 工作台 · 凭据暂时无法读取'
            tokenDetail = '暂时无法解锁本机凭据，这不等于已退出或 token 失效'
          }
        } else if (status.tokenStatus === 'unverified') {
          tokenBadge = 'GitHub 工作台 · 校验未完成'
          tokenDetail = '尚未完成在线校验，结果待确认'
        }
        var who = h('div', { key: 'who', className: 'dsh-gd-card', style: { display: 'flex', alignItems: 'center', gap: 9 } },
          h('img', {
            src: avatarSrc !== '' && !avatarBroken ? avatarSrc : GH_AVATAR, alt: '', width: 32, height: 32,
            onError: function () { if (!avatarBroken) setAvatarBroken(true) },
            style: { width: 32, height: 32, borderRadius: '50%', display: 'block', objectFit: 'cover', flex: '0 0 auto' },
          }),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13, minWidth: 0 } },
              h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '@' + (status.login || 'github')),
              status.loading
                ? h('span', { className: 'dsh-gd-spin', style: { width: 11, height: 11, borderWidth: 1.5 } })
                : h('span', { className: 'dsh-gd-badge' + tokenTone }, tokenBadge),
            ),
            h('div', { className: 'dsh-gd-muted', style: { fontSize: 11, marginTop: 2 } }, status.loading ? '正在检查本机凭据并校验 token…' : tokenDetail)),
          h('button', {
            type: 'button', className: 'dsh-gd-btn ghost', style: { padding: '6px 9px' }, title: '更换 token',
            onClick: function () { setShowToken(!showToken); setNote(null) }, disabled: busy !== '' || status.loading,
          }, showToken ? '收起' : '更换 token'),
        )
        rows.push(who)
        if (status.storageNote) rows.push(h('div', { key: 'storage-note-on', className: 'dsh-gd-muted', style: { fontSize: 11, marginTop: 4 } }, status.storageNote))
        rows.push(connectionHelp())
        if (!status.loading && !status.tokenValid) {
          var statusWarn = '暂时无法确认 token 是否有效：' + (status.tokenError || status.error || '请稍后重试') + ' 这不等于 token 已失效。'
          if (status.tokenStatus === 'invalid') statusWarn = 'token 已失效：' + (status.tokenError || 'GitHub 已拒绝当前 token') + ' 请更换 token 后再推送。'
          else if (status.tokenStatus === 'unreadable') {
            if (status.storageState === 'invalid-record') {
              statusWarn = '本机保存的凭据记录无效，无法解锁（可能已损坏或不属于当前 Windows 用户）；重试不会恢复。这不代表 GitHub token 已失效，请清除后重新登录。'
            } else if (status.storageState === 'invalid-config') {
              statusWarn = '本机登录配置文件不是有效的 JSON 对象，无法确认是否保存过凭据；这不代表 GitHub token 已失效。请检查 ~/.dsh/github-desk.json 的格式，或清除后重新登录。'
            } else if (status.storageState === 'error') {
              statusWarn = '无法读取本机登录配置文件（权限或读取错误），无法确认登录状态；这不代表 GitHub token 已失效。请检查文件读取权限后重试。'
            } else {
              statusWarn = '本机保存的 token 暂时无法读取：' + (status.tokenError || 'Windows 系统加密暂时无法解锁已保存的凭据') + ' 这不代表已经退出登录，也不代表 token 已失效。请稍后重试；若持续失败，可清除后重新登录。'
            }
          }
          rows.push(h('div', { key: 'warn', className: 'dsh-gd-note error', style: { marginTop: 8 }, role: 'status' },
            statusWarn))
        }
        if (showToken) {
          rows.push(h('div', { key: 'tf', className: 'dsh-gd-card', style: { marginTop: 8 } }, tokenForm(true)))
        }

        rows.push(h('div', { key: 'mode-tabs', className: 'dsh-gd-tabs', role: 'tablist', 'aria-label': '工作台模式' },
          h('button', {
            type: 'button', role: 'tab', id: 'dsh-gd-tab-manual', 'aria-selected': view === 'manual' ? 'true' : 'false',
            tabIndex: view === 'manual' ? 0 : -1, disabled: busy === 'push',
            className: 'dsh-gd-tab' + (view === 'manual' ? ' active' : ''),
            onClick: function () { switchView('manual') },
            onKeyDown: function (event) { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); switchView('assistant'); var other = document.getElementById('dsh-gd-tab-assistant'); if (other && other.focus) other.focus() } },
          },
            h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
              h('path', { d: 'M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 20h14' })),
            '手动推送'),
          h('button', {
            type: 'button', role: 'tab', id: 'dsh-gd-tab-assistant', 'aria-selected': view === 'assistant' ? 'true' : 'false',
            tabIndex: view === 'assistant' ? 0 : -1, disabled: busy === 'push',
            className: 'dsh-gd-tab' + (view === 'assistant' ? ' active' : ''),
            onClick: function () { switchView('assistant') },
            onKeyDown: function (event) { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); switchView('manual'); var other = document.getElementById('dsh-gd-tab-manual'); if (other && other.focus) other.focus() } },
          },
            h('span', { className: 'dsh-gd-tab-glyph', 'aria-hidden': 'true' }, '✦'),
            '发布助手')))

        if (view === 'manual') {
        rows.push(h('div', { key: 'repohead', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '10px 0 4px', gap: 8 } },
          h('span', { className: 'dsh-gd-label', style: { margin: 0 } }, '仓库'),
          h('div', { style: { display: 'flex', gap: 6 } },
            h('button', { type: 'button', className: 'dsh-gd-btn ghost', style: { padding: '4px 9px', fontSize: 11 }, onClick: refreshRepos, disabled: busy !== '' || cooldownRemaining() > 0, title: '刷新仓库列表并重新校验 token 状态' }, busy === 'repos' ? '读取中…' : (cooldownRemaining() > 0 ? '冷却 ' + cooldownRemaining() + 's' : '刷新')),
            h('button', { type: 'button', className: 'dsh-gd-btn danger', style: { padding: '4px 9px', fontSize: 11 }, onClick: clearToken, disabled: busy !== '', title: '清除本机保存的 token' }, busy === 'token' ? '清除中…' : '清除 token'),
          )))

        if (repos.length === 0) {
          if (busy === 'repos') {
            rows.push(h('div', { key: 'repoloading', style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 2px' } }, h('span', { className: 'dsh-gd-spin' }), h('span', { className: 'dsh-gd-muted' }, '正在读取仓库列表…')))
          } else {
            rows.push(h('div', { key: 'norepo', className: 'dsh-gd-muted', style: { padding: '7px 2px' } }, '还没有仓库列表，点「刷新」获取。'))
          }
        } else {
          var repoOptions = repoChoices('')
          var repoLabel = repoOptions[repoActiveIndex(repoOptions)].label
          var visibleRepoOptions = repoChoices(repoQuery)
          var hasActiveOption = repoActive >= 0 && repoActive < visibleRepoOptions.length
          var repoDisabled = locked || busy === 'repos'
          var triggerProps = {
            key: 'repo-trigger', ref: repoTriggerRef, type: 'button', className: 'dsh-gd-select dsh-gd-repo-trigger',
            role: 'combobox', 'aria-label': '选择仓库', 'aria-haspopup': 'listbox', 'aria-expanded': repoOpen ? 'true' : 'false',
            'aria-controls': repoListId, disabled: repoDisabled, onClick: function () { if (repoOpen) closeRepoMenu(); else openRepoMenu() },
            onKeyDown: onRepoKeyDown,
          }
          if (repoOpen && hasActiveOption) triggerProps['aria-activedescendant'] = repoOptionIdPrefix + repoActive
          rows.push(h('div', { key: 'relations', className: 'dsh-gd-repo-picker', ref: repoPickerRef, onBlur: onRepoBlur },
            h('button', triggerProps,
              h('span', { className: 'dsh-gd-repo-trigger-text' }, repoLabel),
              h('span', { className: 'dsh-gd-repo-chevron', 'aria-hidden': 'true' }, '▾')),
            repoOpen ? h('div', { className: 'dsh-gd-repo-popover', style: repoPopoverGeometry(repoTriggerRef.current) },
              h('div', { className: 'dsh-gd-repo-search' },
                h('input', {
                  ref: repoSearchRef, type: 'search', role: 'searchbox', className: 'dsh-gd-input dsh-gd-repo-search-input',
                  placeholder: '搜索仓库…', 'aria-label': '搜索仓库', autoComplete: 'off', spellCheck: false,
                  'aria-controls': repoListId, 'aria-autocomplete': 'list',
                  'aria-activedescendant': hasActiveOption ? repoOptionIdPrefix + repoActive : undefined,
                  value: repoQuery, onChange: onRepoQueryChange,
                  onKeyDown: function (event) { onRepoKeyDown(event, true) },
                })),
              h('div', {
                id: repoListId, role: 'listbox', 'aria-label': '仓库列表', className: 'dsh-gd-repo-menu',
                style: { maxHeight: '198px', overflowY: 'auto' },
              }, visibleRepoOptions.length === 0
                ? h('div', { className: 'dsh-gd-repo-empty', role: 'status' }, '没有匹配的仓库')
                : visibleRepoOptions.map(function (choice, index) {
                  var selected = choice.fullName === repo
                  return h('button', {
                    key: choice.fullName === '' ? '__none' : choice.fullName, id: repoOptionIdPrefix + index,
                    type: 'button', role: 'option', tabIndex: -1, 'aria-selected': index === repoActive ? 'true' : 'false',
                    className: 'dsh-gd-repo-option',
                    onMouseEnter: function () { if (repoActive !== index) setRepoActive(index) },
                    onMouseDown: function (event) { if (event && event.preventDefault) event.preventDefault() },
                    onClick: function () { chooseRepo(choice.fullName) },
                  }, h('span', { className: 'dsh-gd-repo-name' }, choice.label), selected ? h('span', { className: 'dsh-gd-repo-check', 'aria-hidden': 'true' }, '✓') : null)
                }))) : null))
        }

        rows.push(h(Label, { key: 'l3', text: '本地目录' }))
        rows.push(h('div', { key: 'dirrow', className: 'dsh-gd-dir-row' },
          h('input', {
            key: 'i2', className: 'dsh-gd-input', value: dir, disabled: locked,
            placeholder: 'D:/path/to/your-project', 'aria-label': '本地目录',
            onChange: function (event) { setDir(event.target.value); clearPushPreview() },
          }),
          h('button', {
            key: 'pickdir', type: 'button', className: 'dsh-gd-btn ghost dsh-gd-dir-pick',
            disabled: locked || pickingDir, title: '打开系统文件夹选择器', 'aria-label': '选择本地文件夹',
            onClick: chooseDirectory,
          },
            pickingDir
              ? h('span', { className: 'dsh-gd-spin', style: { width: 12, height: 12, borderWidth: 1.5 }, 'aria-hidden': 'true' })
              : h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                  h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' })),
            pickingDir ? '选择中…' : '选择文件夹')
        ))
        rows.push(h('div', { key: 'dirhint', className: 'dsh-gd-muted', style: { marginTop: 4 } }, '绝对路径；自动跳过 .git / node_modules / dist / build / .next / .cache；单文件 ≤100MB，最多 300 个文件。'))

        rows.push(h('div', { key: 'row2', style: { display: 'flex', gap: 8, alignItems: 'flex-start' } },
          h('div', { style: { width: 124, flex: '0 0 auto' } },
            h(Label, { text: '分支' }),
            h('input', {
              className: 'dsh-gd-input', value: branch, list: 'dsh-gd-branch-list', placeholder: 'main', disabled: locked,
              onChange: function (event) { setBranch(event.target.value); clearPushPreview() },
            }),
            h('datalist', { id: 'dsh-gd-branch-list' }, branches.map(function (name) { return h('option', { key: name, value: name }) })),
          ),
          h('div', { style: { flex: 1, minWidth: 0 } },
            h(Label, { text: '提交说明' }),
            h('input', {
              className: 'dsh-gd-input', value: message, placeholder: 'update: 说明本次改动', disabled: locked,
              onChange: function (event) { setMessage(event.target.value) },
            }),
          ),
        ))
        var branchTrim = branch.trim()
        var newBranch = branches.length > 0 && branchTrim !== '' && branches.indexOf(branchTrim) < 0
        var branchHint = repoHint || (newBranch ? '分支不存在：推送时会从默认分支新建。' : (branches.length > 0 ? '可选已有分支，或输入新分支名。' : '选择仓库后会自动读取分支。'))
        rows.push(h('div', { key: 'bhint', className: 'dsh-gd-muted', style: { marginTop: 4, minHeight: 16 } }, branchHint))
        if (preview) rows = rows.concat(pushPreviewView())

        var cooldownLeft = cooldownRemaining()
        var actionBtnStyle = { padding: '8px 16px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }
        rows.push(h('div', { key: 'preview-action', style: { marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 } },
          h('button', {
            type: 'button', className: 'dsh-gd-btn ghost', onClick: previewPush,
            disabled: busy !== '' || cooldownLeft > 0 || repo === '' || dir.trim() === '' || Boolean(note && note.requiresReview === true),
            style: { padding: '6px 11px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 },
            title: '只读对比本地与远端，列出新增、修改、跳过和远端多余文件',
          },
            busy === 'preview' ? h('span', { className: 'dsh-gd-spin', style: { width: 12, height: 12, borderWidth: 1.5 } }) : null,
            busy === 'preview' ? '预览中…' : '预览改动'),
          h('span', { className: 'dsh-gd-muted', style: { flex: '1 1 auto', minWidth: 0 } }, '只读对比本地与远端，列出新增、修改、跳过和远端多余文件。')))
        rows.push(h('div', { key: 'b2', style: { marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'nowrap' } },
          h('button', {
            type: 'button', className: 'dsh-gd-btn primary', onClick: push, disabled: busy !== '' || cooldownLeft > 0 || repo === '' || dir.trim() === '' || Boolean(note && note.requiresReview === true),
            style: actionBtnStyle,
          },
            busy === 'push' ? h('span', { className: 'dsh-gd-spin', style: { width: 12, height: 12, borderWidth: 1.5, borderTopColor: '#fff' } }) : null,
            cooldownLeft > 0 ? '冷却中 ' + cooldownLeft + 's' : (busy === 'push' ? '推送中…' : '推送到 GitHub')),
          h('span', { className: 'dsh-gd-muted', style: { flex: '1 1 auto', minWidth: 0 } }, '通过 GitHub 工作台推送。不用配置 Git，也不会弹出系统 Git 登录。'),
          busy === 'push'
            ? h('button', {
              type: 'button', className: 'dsh-gd-btn ghost', onClick: cancelPush,
              title: '停止本次上传；已写入远端的内容会保留，请刷新仓库确认',
              style: Object.assign({}, actionBtnStyle, { flex: '0 0 auto', marginLeft: 'auto' }),
            }, '取消推送')
            : h('button', {
              type: 'button', className: 'dsh-gd-btn primary dsh-gd-reset', onClick: resetManualForm, disabled: busy !== '' || pickingDir,
              title: '清空手动推送表单（不影响 token 与登录状态）',
              style: Object.assign({}, actionBtnStyle, { flex: '0 0 auto', marginLeft: 'auto' }),
            }, '重置'),
        ))
        } else {
          rows = rows.concat(assistantRows())
        }
      }

      rows.push(h(NoteView, { key: 'note', note: note, locked: busy !== '' }))

      if (embedded) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } }, rows)
      }

      // 非浮层用法（兼容旧嵌入）：保留一个标题药丸头。
      var headLabel = status.loading ? 'GitHub · 检查中' : (status.hasToken ? 'GitHub · @' + status.login : 'GitHub · 未登录')
      var head = h('div', {
        style: {
          display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px', borderRadius: 999,
          border: '1px solid rgba(128,128,128,0.28)', background: 'light-dark(#ffffff, #1f2023)',
          fontSize: 12, height: 26, boxSizing: 'border-box', userSelect: 'none',
        },
      },
        h('img', {
          src: avatarSrc !== '' && !avatarBroken ? avatarSrc : GH_AVATAR, alt: '', width: 16, height: 16,
          onError: function () { if (!avatarBroken) setAvatarBroken(true) },
          style: { width: 16, height: 16, borderRadius: '50%', display: 'block', objectFit: 'cover' },
        }),
        h('span', { style: { whiteSpace: 'nowrap' } }, headLabel),
      )
      return h('div', { style: { width: '100%', display: 'flex', justifyContent: 'center' } },
        h('div', { style: { width: '100%', maxWidth: 'var(--dsh-composer-card-max-width, 860px)' } },
          head, h('div', { className: 'dsh-gd-panel', style: panelStyle }, rows)))
    }

