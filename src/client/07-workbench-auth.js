      function saveToken() {
        var value = token.trim()
        if (value === '' || busy !== '') return
        setBusy('token')
        setNote(null)
        api('/github-desk/token', { method: 'POST', body: { token: value }, timeoutMs: 30000 }).then(function (data) {
          setToken('')
          setShowToken(false)
          setBusy('')
          writeCachedAvatar(data)
          deskStore.setIdentity({ avatarData: data.avatarData || '', login: data.login || '' })
          setNote({ kind: 'ok', text: '已验证：@' + data.login })
          return refreshStatus().then(function (next) {
            if (next.tokenValid) { autoLoaded.current = true; return loadRepos() }
          })
        }).catch(function (error) {
          setBusy('')
          setNote({ kind: 'error', text: '保存 token 失败：' + messageOf(error) })
        })
      }

      function clearToken() {
        if (busy === 'push') return
        setBusy('token')
        setNote(null)
        api('/github-desk/token/clear', { method: 'POST', body: {}, timeoutMs: 12000 }).then(function () {
          reposSeq.current++
          branchSeq.current++
          setRepos([])
          setRepo('')
          setRepoOpen(false)
          setBranch('main')
          setBranches([])
          setRepoHint('')
          setToken('')
          setShowToken(false)
          setBusy('')
          clearCachedAvatar()
          deskStore.setIdentity({ avatarData: '', login: '' })
          setStatus({ loading: false, hasToken: false, login: '', avatar: '', avatarData: '', tokenValid: false, tokenStatus: 'signed_out', tokenError: null, storageState: '', storageNote: '', error: null })
          setNote({ kind: 'ok', text: '已清除本机保存的 token' })
          return refreshStatus()
        }).catch(function (error) {
          setBusy('')
          setNote({ kind: 'error', text: '清除 token 失败：' + messageOf(error) })
        })
      }

      function pickRepo(fullName) {
        setRepo(fullName)
        setRepoOpen(false)
        setNote(null)
        clearPushPreview()
        setRepoHint('')
        setBranches([])
        var seq = ++branchSeq.current
        if (fullName === '') { setBranch(''); return }
        var parts = fullName.split('/')
        if (parts.length < 2) return
        api('/github-desk/branches?owner=' + encodeURIComponent(parts[0]) + '&repo=' + encodeURIComponent(parts[1]), { timeoutMs: 30000 }).then(function (data) {
          if (seq !== branchSeq.current) return
          var list = Array.isArray(data.branches) ? data.branches : []
          setBranches(list)
          var def = data.defaultBranch || ''
          if (def !== '') setBranch(def)
          else if (list.length > 0) setBranch(list[0])
          if (data.empty === true) setRepoHint('空仓库：首次推送会自动创建初始提交。')
          else if (list.length === 0) setRepoHint('没有读到分支，可直接输入新分支名。')
        }).catch(function (error) {
          if (seq !== branchSeq.current) return
          setNote({ kind: 'error', text: '读取分支失败：' + messageOf(error) })
          if (isAuthError(error)) refreshStatus()
        })
      }

      function chooseDirectory() {
        if (locked || pickingDirRef.current) return
        var picker = directoryPickerRemote
        if (!picker || typeof picker.pick !== 'function') {
          setNote({ kind: 'error', text: '当前 DSH 不支持文件夹选择，请手动填写本地目录。' })
          return
        }
        pickingDirRef.current = true
        setPickingDir(true)
        var seq = ++dirPickSeq.current
        Promise.resolve().then(function () { return picker.pick() }).then(function (result) {
          if (seq !== dirPickSeq.current) return
          if (!result || result.ok !== true) {
            throw new Error(result && result.error && result.error.message ? result.error.message : '文件夹选择器返回异常')
          }
          if (result.value === null || result.value === undefined) return
          if (typeof result.value !== 'string' || result.value.trim() === '') throw new Error('没有返回有效的目录路径')
          setDir(result.value)
          clearPushPreview()
          setNote(null)
        }).catch(function (error) {
          if (seq !== dirPickSeq.current) return
          setNote({ kind: 'error', text: '选择文件夹失败：' + messageOf(error) })
        }).then(function () {
          if (seq !== dirPickSeq.current) return
          pickingDirRef.current = false
          setPickingDir(false)
        })
      }

