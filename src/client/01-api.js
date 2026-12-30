    function requestError(message, payload) {
      var error = new Error(message)
      if (payload !== undefined) error.data = payload
      return error
    }

    function messageOf(error) {
      if (!error) return '未知错误'
      return String(error.message || error)
    }

    function isAuthError(error) {
      var data = error && error.data && typeof error.data === 'object' ? error.data : null
      return Boolean(error && (error.status === 401 || error.code === 401 || (data && (data.kind === 'auth' || data.code === 401))))
    }

    // 只保留“实际发生了什么 + 可执行的下一步”，不在结果区堆叠长篇教程。
    var PUSH_GUIDANCE = {
      auth: '下一步：点「更换 token」重新登录；新建 Fine-grained token，给目标仓库 Contents: Read and write，再重试。',
      permission: '下一步：编辑当前 Fine-grained token，给目标仓库 Contents: Read and write，保存后重试。',
      not_found: '下一步：核对仓库名与写入权限；私有仓库需给当前 token 对应仓库的访问权限，再重试。',
      rate_limit: '下一步：等待错误提示里的窗口重置时间，再重试，不要连续点击。',
      branch_conflict: '下一步：点「刷新」核对分支；需要保留当前分支时，改填一个新分支名再重试。',
      server: '下一步：等待 1–2 分钟后重试；持续失败可在 githubstatus.com 查看服务状态。',
      network: '下一步：检查网络或代理设置，确认本机可以访问 api.github.com 后重试。',
      timeout: '下一步：检查网络或代理设置，确认本机可以访问 api.github.com 后重试。',
      response_too_large: 'GitHub 返回异常的大量内容，已中止读取。请刷新仓库确认现状，必要时换较小的仓库或分支重试。',
    }
    function pushGuidance(data, fallback) {
      var info = data && typeof data === 'object' ? data : {}
      if (info.uncertain === true) return '下一步：先点「刷新」并打开最新提交核对；若推送其实已经成功，不要重复提交；确认没有成功后再重试。'
      if (info.partial === true) return '下一步：刷新仓库并核对已完成的内容；再次重试只补齐缺失部分，不重置登录、仓库或目录。'
      return PUSH_GUIDANCE[info.kind || fallback || ''] || '下一步：根据上方错误与失败明细处理后重试。需要协助时，可将提示和明细发给 AI 助手。'
    }

    // ---- 推送结果归一化：成功 / 取消 / 超时 / 部分完成 / 失败都在这里收口 ----
    function pushOutcomeNote(error, result, retry) {
      var data = (error && error.data && typeof error.data === 'object' ? error.data : result) || {}
      var failed = Array.isArray(data.failed) ? data.failed : null
      var skipped = Array.isArray(data.skipped) ? data.skipped : null
      var done = Number.isFinite(Number(data.completedFiles)) ? Number(data.completedFiles) : (error ? 0 : Number(data.files || 0))
      var total = Number.isFinite(Number(data.totalFiles)) ? Number(data.totalFiles) : done + (failed ? failed.length : 0)
      var shortSha = String(data.sha || data.commit || '').slice(0, 7)
      var progress = done + ' / ' + total + ' 个文件' + (shortSha ? ' · ' + shortSha : '')
      var partial = function (text, retryNote, withUrl) {
        return {
          kind: 'error', text: text, url: withUrl ? data.url : undefined, failed: failed, details: skipped,
          hint: pushGuidance(data, 'partial'), onRetry: retry, retryLabel: '重试未完成部分', retryNote: retryNote,
        }
      }
      if (!error) {
        if (data.partial === true) return partial('部分完成：已上传 ' + progress + '。' + (data.error || '远端只收到了一部分内容，尚未全部完成。'), '重试会核对远端已有内容并生成补齐提交，不重置登录、仓库或目录。', true)
        if (data.unchanged === true) {
          var same = Number.isFinite(Number(data.unchangedFiles)) ? Number(data.unchangedFiles) : Number(data.files || 0)
          return { kind: 'ok', text: '没有改动：' + same + ' 个文件与远端一致，无需新建提交' + (skipped && skipped.length ? '，未包含 ' + skipped.length + ' 项（已主动排除）' : '') + (shortSha ? ' · ' + shortSha : ''), url: data.url, details: skipped }
        }
        return { kind: 'ok', text: '推送成功：' + data.files + ' 个文件' + (skipped && skipped.length ? '，未包含 ' + skipped.length + ' 项（已主动排除，不算失败）' : '') + (data.deletedFiles > 0 ? '，镜像删除 ' + data.deletedFiles + ' 个远端多余文件' : '') + ' · ' + shortSha, url: data.url, details: skipped }
      }
      if (error.canceled || error.name === 'AbortError' || data.canceled === true) {
        if (data.uncertain === true) return { kind: 'error', text: messageOf(error), failed: failed, details: skipped, hint: pushGuidance(data), onRetry: retry, retryLabel: '已刷新，重试推送', retryNote: '重试前先刷新仓库核对远端状态。' }
        if (data.partial === true && done > 0) return partial('部分完成：远端已更新 ' + progress + '，后续上传已取消。' + (data.error || ''), '重试会从远端已有提交继续补齐，保留已成功的内容。', false)
        if (data.canceled === true) return { kind: 'info', text: data.error || '已取消推送，远端分支没有改动。', failed: failed, details: skipped, hint: data.remoteChanged === false ? '可以重新点「推送到 GitHub」。' : '', onRetry: retry, retryLabel: '重新推送', retryNote: '仅重试本次推送，登录状态与仓库选择保持不变。' }
        return { kind: 'info', text: '已取消等待推送。可能仍在 GitHub 后台继续，先刷新仓库核对结果，不要立刻连续重试。', failed: failed, details: skipped }
      }
      if (error.code === 'ETIMEDOUT') return { kind: 'error', text: '推送超时（15 分钟）：已停止等待，远端结果尚未确认。', failed: failed, details: skipped, hint: '下一步：点「刷新」核对远端是否已有新提交；确认没有变化后再重试，避免重复推送。', onRetry: retry, retryLabel: '已确认，重试推送', retryNote: '仅重试当前推送，登录状态与仓库选择保持不变。' }
      // 原始 fetch 断线且没拿到服务端回执：服务端可能仍在推送或已经完成，不能归成“失败且远端没变”。
      if (!error.data && !data.operationId) return { kind: 'error', text: '与本地服务的连接中断，这次推送的结果尚未确认。请先刷新仓库核对最新提交，不要立即重试。', failed: failed, details: skipped, hint: '下一步：点「刷新」查看是否已有新提交或更新后的分支。' }
      if (data.uncertain === true) return { kind: 'error', text: data.error || ('推送结果未确认：' + messageOf(error)), failed: failed, details: skipped, hint: pushGuidance(data), onRetry: retry, retryLabel: '已刷新，重试推送', retryNote: '重试前先刷新仓库核对远端状态。' }
      if (data.partial === true && done > 0 && data.remoteChanged === true) return partial('部分完成：已上传 ' + progress + '。' + messageOf(error), '重试会从远端已有提交继续整理并生成补齐提交，保留已成功的内容。', true)
      return { kind: 'error', text: '推送失败：' + messageOf(error), failed: failed, details: skipped, hint: pushGuidance(data), onRetry: retry, retryLabel: '重试推送', retryNote: '仅重试本次推送，不重置登录、仓库或目录。' }
    }

    // ---- 限流冷却：收到 429/403 且带 retryAfter 时，所有仓库/推送操作共享倒计时 ----
    var rateLimitCooldown = { until: 0, timer: null }
    function cooldownRemaining() {
      return Math.max(0, Math.ceil((rateLimitCooldown.until - Date.now()) / 1000))
    }
    function beginCooldown(seconds) {
      var sec = Math.max(0, Math.ceil(Number(seconds) || 0))
      if (sec === 0) return
      rateLimitCooldown.until = Math.max(rateLimitCooldown.until, Date.now() + sec * 1000)
      if (!rateLimitCooldown.timer) {
        var tick = function () {
          if (Date.now() >= rateLimitCooldown.until) { rateLimitCooldown.until = 0; rateLimitCooldown.timer = null }
          else rateLimitCooldown.timer = setTimeout(tick, 1000)
          if (typeof deskStore !== 'undefined') deskStore.emit()
        }
        rateLimitCooldown.timer = setTimeout(tick, 1000)
        if (rateLimitCooldown.timer && typeof rateLimitCooldown.timer.unref === 'function') rateLimitCooldown.timer.unref()
      }
      if (typeof deskStore !== 'undefined') deskStore.emit()
    }

    // ---- 统一 API 封装：超时、非 JSON 响应、断网友好提示 ----
    function api(path, options) {
      var opts = options || {}
      if (opts.signal && opts.signal.aborted) {
        var already = new Error('已取消操作')
        already.name = 'AbortError'
        already.canceled = true
        return Promise.reject(already)
      }
      var init = { method: opts.method || 'GET', headers: { 'x-dsh-github-desk-request': '1' } }
      if (opts.body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(opts.body)
      }
      var timer = null
      var canceled = false
      function onExternalAbort() { canceled = true; if (controller) controller.abort() }
      var controller = null
      if (typeof AbortController === 'function') {
        controller = new AbortController()
        init.signal = controller.signal
        if (opts.signal) {
          opts.signal.addEventListener('abort', onExternalAbort, { once: true })
        }
        var timeout = opts.timeoutMs === undefined ? 20000 : opts.timeoutMs
        if (timeout > 0) timer = setTimeout(function () { controller.abort() }, timeout)
      }
      function done() {
        if (timer !== null) { clearTimeout(timer); timer = null }
        if (opts.signal && controller) opts.signal.removeEventListener('abort', onExternalAbort)
      }
      return fetch(path, init).then(function (res) {
        return res.text().then(function (text) {
          var data = null
          if (text !== '') { try { data = JSON.parse(text) } catch (e) { data = null } }
          if (res.ok && data && data.ok === true) return data
          if (data === null) throw requestError('本地服务返回异常（HTTP ' + res.status + '），请确认插件已加载', null)
          if ((res.status === 429 || res.status === 403) && data && Number(data.retryAfter) > 0) beginCooldown(data.retryAfter)
          var failure = requestError(data.error || ('请求失败（HTTP ' + res.status + '）'), data)
          failure.status = res.status
          throw failure
        })
      }).then(function (data) {
        done()
        return data
      }, function (error) {
        done()
        if (canceled || (opts.signal && opts.signal.aborted)) {
          var stopped = new Error('已取消操作')
          stopped.name = 'AbortError'
          stopped.canceled = true
          throw stopped
        }
        if (error && error.name === 'AbortError') {
          var timedOut = new Error('请求超时，请检查网络后重试')
          timedOut.code = 'ETIMEDOUT'
          throw timedOut
        }
        var raw = messageOf(error)
        if (error && error.data !== undefined) throw error
        if (raw === 'Failed to fetch' || raw === 'Load failed' || raw.indexOf('NetworkError') === 0 || raw.indexOf('network error') >= 0) {
          throw new Error('无法连接本地插件服务，请确认 DSH 正在运行')
        }
        throw error
      })
    }

