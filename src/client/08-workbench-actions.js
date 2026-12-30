      function resetManualForm() {
        if (busy !== '' || pickingDirRef.current) return
        // 只重置推送表单与发布助手的项目/勾选状态；保留 token、登录身份、仓库列表及其缓存。
        branchSeq.current++
        inspectSeq.current++
        marketSeq.current++
        setRepoOpen(false)
        setRepoQuery('')
        setRepoActive(0)
        setRepo('')
        setBranches([])
        setBranch('main')
        setRepoHint('')
        setDir('')
        setMessage('')
        clearPushPreview()
        setScopes(ASSIST_EMPTY_SCOPES)
        setProject({ status: 'idle', kind: 'repo', name: '', version: '', exists: true })
        setMarket({ status: 'idle', forName: '', message: '', plugin: null })
        setNote(null)
      }

      function previewPush() {
        if (busy !== '' || cooldownRemaining() > 0) return
        var targetRepo = repo.trim()
        var targetDir = dir.trim()
        var targetBranch = branch.trim() === '' ? 'main' : branch.trim()
        if (targetRepo === '' || targetRepo.indexOf('/') < 0) { setNote({ kind: 'error', text: '请先选择仓库' }); return }
        if (targetDir === '') { setNote({ kind: 'error', text: '请填写本地目录的绝对路径' }); return }
        var parts = targetRepo.split('/')
        setBusy('preview')
        setNote(null)
        api('/github-desk/push-preview', {
          method: 'POST', timeoutMs: 90000,
          body: { owner: parts[0], repo: parts[1], branch: targetBranch, dir: targetDir },
        }).then(function (data) {
          setBusy('')
          setPreview(data)
          setMirrorDelete(false)
        }).catch(function (error) {
          setBusy('')
          setNote({ kind: 'error', text: '读取推送预览失败：' + messageOf(error) })
          if (isAuthError(error)) refreshStatus()
        })
      }

      function push() {
        if (busy !== '') return
        if (cooldownRemaining() > 0) {
          setNote({ kind: 'error', text: 'GitHub 正在限流冷却中，请等待 ' + cooldownRemaining() + ' 秒后再试。' })
          return
        }
        var targetRepo = repo.trim()
        var targetDir = dir.trim()
        var targetBranch = branch.trim() === '' ? 'main' : branch.trim()
        if (targetRepo === '' || targetRepo.indexOf('/') < 0) { setNote({ kind: 'error', text: '请先选择仓库' }); return }
        if (targetDir === '') { setNote({ kind: 'error', text: '请填写本地目录的绝对路径' }); return }
        var mirrorTargets = mirrorDelete === true && preview && Array.isArray(preview.remoteOnly) ? preview.remoteOnly : []
        var useMirror = mirrorTargets.length > 0 && preview.localIncomplete !== true
        if (useMirror) {
          var confirmed = typeof window.confirm === 'function'
            ? window.confirm('将镜像删除远端多余的 ' + mirrorTargets.length + ' 个文件（例如：' + mirrorTargets.slice(0, 3).join('、') + (mirrorTargets.length > 3 ? ' 等' : '') + '）。此操作会从目标分支删除这些文件，确定继续推送吗？')
            : false
          if (!confirmed) {
            setNote({ kind: 'info', text: '已取消本次镜像删除；远端文件不会删除。可以取消勾选「镜像删除」后再推送。' })
            return
          }
        }
        var parts = targetRepo.split('/')
        var controller = typeof AbortController === 'function' ? new AbortController() : null
        var operationId = 'push-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) + '-' + Math.random().toString(36).slice(2, 10)
        pushAbortRef.current = controller
        pushOperationRef.current = operationId
        pushCancelingRef.current = ''
        setBusy('push')
        setNote({ kind: 'info', text: '正在上传文件，请保持面板打开…' })

        function finish(nextNote) {
          if (pushOperationRef.current !== operationId) return
          pushOperationRef.current = ''
          pushAbortRef.current = null
          pushCancelingRef.current = ''
          setBusy('')
          setPreview(null)
          setMirrorDelete(false)
          setNote(nextNote)
        }

        function noteFromServerResult(result) {
          if (result && result.ok === true) return pushOutcomeNote(null, result, retryPush)
          var serverError = requestError(result && result.error ? result.error : '推送已结束，但没有取得可用回执。请先刷新仓库核对结果。', result || {})
          return pushOutcomeNote(serverError, null, retryPush)
        }

        // 本地 fetch 断开、超时，或取消接口先拿到最终结果时，都向服务端按同一 operationId
        // 查询真正结果；只要服务端还在执行就保持“推送中”和取消能力，绝不提前放开重复推送。
        function settleByStatus() {
          var checks = 0
          var transientFailures = 0
          function finishUnconfirmed(detail) {
            finish({
              kind: 'error',
              text: '没有取得这次推送的最终回执：' + detail + ' 远端可能已经更新，也可能没有。请先点「刷新」核对仓库最新提交，不要立即重试。',
              hint: '下一步：刷新仓库并核对最新提交；确认未成功后再决定是否重新推送。',
              requiresReview: true,
            })
          }
          function waitThenCheck() {
            checks += 1
            return new Promise(function (resolve) { setTimeout(resolve, Math.min(1000 + checks * 200, 2500)) }).then(checkStatus)
          }
          function checkStatus() {
            if (pushOperationRef.current !== operationId) return Promise.resolve()
            return api('/github-desk/push-status?operationId=' + encodeURIComponent(operationId), { timeoutMs: 12000 }).then(function (data) {
              if (pushOperationRef.current !== operationId) return
              transientFailures = 0
              if (data.running === true) {
                if (checks >= 450) {
                  finish({
                    kind: 'error',
                    text: '仍未取得这次推送的最终回执。本地服务表示任务还在执行，远端可能稍后更新，也可能没有。请先刷新仓库核对最新提交，不要立即重复推送。',
                    hint: '下一步：刷新仓库并核对最新提交；确认没有成功后，再决定是否重新推送。',
                    requiresReview: true,
                  })
                  return
                }
                setNote({
                  kind: 'info',
                  text: '与推送请求的连接中断了，但本地服务表示任务仍在进行。正在等待最终回执…仍可点「取消推送」。',
                })
                return waitThenCheck()
              }
              // 只有服务端明确说“已结束且带最终回执”才能进入普通成功/失败分支。
              // 404 unknown_operation 通常会让 api() 直接 reject；这里也挡住异常的 200 空回执，
              // 绝不能把 {} 当成确定失败并开放普通重试，否则可能和仍在执行的旧推送并发。
              if (!data || data.ok !== true || data.running !== false || !data.result || typeof data.result !== 'object') {
                finishUnconfirmed((data && data.error) || '本地服务没有返回可核对的结果。')
                return
              }
              finish(noteFromServerResult(data.result))
            }, function (statusError) {
              if (pushOperationRef.current !== operationId) return
              // 状态接口的短暂超时/断线不代表推送结束；有限重试仍拿不到才交付“结果未确认”。
              if (!statusError.data && transientFailures < 3) {
                transientFailures += 1
                return new Promise(function (resolve) { setTimeout(resolve, Math.min(1000 * transientFailures, 2500)) }).then(checkStatus)
              }
              finishUnconfirmed(messageOf(statusError))
            })
          }
          return checkStatus()
        }

        var pushBody = {
          owner: parts[0],
          repo: parts[1],
          branch: targetBranch,
          dir: targetDir,
          message: message.trim() === '' ? 'update from dsh-github-desk' : message.trim(),
          operationId: operationId,
        }
        if (useMirror === true) pushBody.mirrorDelete = true
        api('/github-desk/push', {
          method: 'POST',
          timeoutMs: PUSH_TIMEOUT_MS,
          signal: controller ? controller.signal : undefined,
          body: pushBody,
        }).then(function (data) {
          finish(pushOutcomeNote(null, data, retryPush))
        }, function (error) {
          if (pushOperationRef.current !== operationId) return
          if (error && error.data) {
            if (isAuthError(error)) refreshStatus()
            finish(pushOutcomeNote(error, null, retryPush)); return
          }
          settleByStatus()
        })
      }

      function retryPush() {
        if (busy === '') push()
      }

      function cancelPush() {
        var operationId = pushOperationRef.current
        if (!operationId || pushCancelingRef.current === operationId) return
        pushCancelingRef.current = operationId
        setNote({ kind: 'info', text: '正在请求本地服务取消推送，等待最终回执…' })
        api('/github-desk/push-cancel', { method: 'POST', body: { operationId: operationId }, timeoutMs: 12000 }).then(function (data) {
          if (pushOperationRef.current !== operationId) return
          if (data.alreadyFinished === true && data.result) {
            if (pushAbortRef.current) pushAbortRef.current.abort()
            var result = data.result
            pushOperationRef.current = ''
            pushAbortRef.current = null
            pushCancelingRef.current = ''
            setBusy('')
            setNote(result.ok === true ? pushOutcomeNote(null, result, retryPush) : pushOutcomeNote(requestError(result.error || '推送已结束，但没有取得可用回执。', result), null, retryPush))
            return
          }
          setNote({ kind: 'info', text: '已向本地服务请求取消，正在等待它确认最终状态…' })
        }).catch(function (error) {
          if (pushOperationRef.current !== operationId) return
          setNote({
            kind: 'error',
            text: '取消请求没有得到确认：' + messageOf(error) + ' 推送可能仍在后台继续，结果尚未确认。请先点「刷新」核对远端最新提交。',
            hint: '下一步：刷新仓库核对；若仍有上传在继续，可稍后再次请求取消。',
          })
        }).then(function () {
          if (pushCancelingRef.current === operationId) pushCancelingRef.current = ''
        })
      }

      function switchView(next) {
        if (busy === 'push' || next === view) return
        setView(next)
        setRepoOpen(false)
        setNote(null)
        clearPushPreview()
      }

      function marketCanSelect() {
        return project.status === 'ok' && project.kind === 'dsh-plugin' && market.status === 'absent' &&
          market.forName === String(project.name || '').trim()
      }

      function toggleScope(id) {
        if (project.status !== 'ok' || project.exists === false) return
        if (allowedScopesFor(project.kind).indexOf(id) < 0) return
        if (id === 'market' && !marketCanSelect()) return
        setScopes(function (prev) {
          var next = Object.assign({}, prev)
          next[id] = !prev[id]
          return next
        })
      }

      function submitAssistant() {
        if (busy !== '') return
        var targetDir = dir.trim()
        var repoParts = targetRepoParts(repo)
        if (project.status !== 'ok' || project.exists === false || targetDir === '') {
          setNote({ kind: 'error', text: '请先填写存在且可读取的本地项目目录。' })
          return
        }
        if (!repoParts) {
          setNote({ kind: 'error', text: '请先切到「手动推送」选择一个 GitHub 仓库，再交给 AI 辅助。' })
          return
        }
        var allowed = allowedScopesFor(project.kind)
        var picked = allowed.filter(function (id) {
          return scopes[id] === true && (id !== 'market' || marketCanSelect())
        })
        if (picked.length === 0) return
        var actions = deskStore.inputActions
        if (!deskStore.sessionId || !actions || typeof actions.setDraft !== 'function' || typeof actions.submit !== 'function') {
          setNote({ kind: 'error', text: '当前没有可用的会话输入。请打开一个对话后再使用发布助手，或切回手动推送。' })
          return
        }
        var payload = {
          dir: targetDir,
          repo: repoParts[0] + '/' + repoParts[1],
          branch: branch.trim() || 'main',
          kind: project.kind, name: project.name, version: project.version,
          scopes: picked,
        }
        var text = buildDelegation(payload)
        var receipt = {
          at: Date.now(), sessionId: deskStore.sessionId, scopes: picked,
          repo: payload.repo, dir: payload.dir, kind: payload.kind,
        }
        try {
          actions.setDraft(text)
          var submitted = actions.submit()
          if (submitted && typeof submitted.catch === 'function') {
            submitted.catch(function (error) {
              // 只撤销本次仍是最新回执的失败，旧提交的失败不能抹掉后来已经成功的回执，
              // 也不能在用户切走会话后把错误提示丢到另一个会话里。
              if (deskStore.sessionId !== receipt.sessionId || deskStore.receipt !== receipt) return
              deskStore.setReceipt(null)
              setNote({ kind: 'error', text: '没有发出去：' + messageOf(error) })
            })
          }
          setNote(null)
          deskStore.setReceipt(receipt)
        } catch (error) {
          setNote({ kind: 'error', text: '没有发出去：' + messageOf(error) })
        }
      }

