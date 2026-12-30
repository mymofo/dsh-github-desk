    function GitHubDesk(props) {
      var embedded = Boolean(props && props.embedded === true)
      var visible = !(props && props.visible === false)
      useDeskRevision()
      var [status, setStatus] = React.useState(function () {
        var cached = readCachedAvatar()
        if (cached) return { loading: true, hasToken: true, login: cached.login || '', avatar: cached.avatar || '', avatarData: cached.avatarData || '', tokenValid: true, tokenStatus: 'valid', tokenError: null, storageState: '', storageNote: '', error: null }
        return { loading: true, hasToken: false, login: '', avatar: '', avatarData: '', tokenValid: false, tokenStatus: 'signed_out', tokenError: null, storageState: '', storageNote: '', error: null }
      })
      var [avatarBroken, setAvatarBroken] = React.useState(false)
      var [showToken, setShowToken] = React.useState(false)
      var [token, setToken] = React.useState('')
      var [repos, setRepos] = React.useState([])
      var [repo, setRepo] = React.useState('')
      var [repoOpen, setRepoOpen] = React.useState(false)
      var [repoActive, setRepoActive] = React.useState(0)
      var [repoQuery, setRepoQuery] = React.useState('')
      var [branch, setBranch] = React.useState('main')
      var [branches, setBranches] = React.useState([])
      var [repoHint, setRepoHint] = React.useState('')
      var [dir, setDir] = React.useState('')
      var [pickingDir, setPickingDir] = React.useState(false)
      var [message, setMessage] = React.useState('')
      var [busy, setBusy] = React.useState('')
      var [note, setNote] = React.useState(null)
      var [preview, setPreview] = React.useState(null)
      var [mirrorDelete, setMirrorDelete] = React.useState(false)
      var pushAbortRef = React.useRef(null)
      var pushOperationRef = React.useRef('')
      var pushCancelingRef = React.useRef('')
      var [view, setView] = React.useState('manual')
      var [scopes, setScopes] = React.useState(ASSIST_EMPTY_SCOPES)
      var [project, setProject] = React.useState({ status: 'idle', kind: 'repo', name: '', version: '', metaNotice: '', exists: true })
      var [market, setMarket] = React.useState({ status: 'idle', forName: '', message: '', plugin: null })
      var [marketRetry, setMarketRetry] = React.useState(0)

      var statusSeq = React.useRef(0)
      var reposSeq = React.useRef(0)
      var branchSeq = React.useRef(0)
      var inspectSeq = React.useRef(0)
      var marketSeq = React.useRef(0)
      var dirPickSeq = React.useRef(0)
      var pickingDirRef = React.useRef(false)
      var autoLoaded = React.useRef(false)
      var repoPickerRef = React.useRef(null)
      var repoTriggerRef = React.useRef(null)
      var repoSearchRef = React.useRef(null)
      var setRepoPopoverVersion = React.useState(0)[1]
      var repoUidRef = React.useRef(null)
      if (repoUidRef.current === null) repoUidRef.current = 'dsh-gd-repo-' + (++repoUidSeq)
      var repoListId = repoUidRef.current + '-listbox'
      var repoOptionIdPrefix = repoUidRef.current + '-option-'

      var avatarSrc = status.avatarData || DEFAULT_AVATAR

      function repoChoices(query) {
        var needle = String(query == null ? repoQuery : query).trim().toLowerCase()
        var matched = needle === '' ? repos : repos.filter(function (row) {
          return row && String(row.fullName || '').toLowerCase().indexOf(needle) >= 0
        })
        var choices = matched.map(function (row) {
          return { fullName: row.fullName, label: row.fullName + (row.private ? '（私有）' : '') }
        })
        if (needle === '') choices.unshift({ fullName: '', label: '— 选择仓库 —' })
        return choices
      }

      function repoActiveIndex(choices) {
        for (var i = 0; i < choices.length; i++) {
          if (choices[i].fullName === repo) return i
        }
        return 0
      }

      function openRepoMenu(initialIndex) {
        if (busy === 'push' || busy === 'repos') return
        var choices = repoChoices('')
        var next = typeof initialIndex === 'number' ? initialIndex : repoActiveIndex(choices)
        if (next < 0 || next >= choices.length) next = 0
        setRepoQuery('')
        setRepoActive(next)
        setRepoOpen(true)
      }

      function closeRepoMenu() {
        setRepoOpen(false)
        setRepoQuery('')
      }

      function chooseRepo(fullName) {
        setRepoOpen(false)
        setRepoQuery('')
        var trigger = repoTriggerRef.current
        if (trigger && trigger.focus) trigger.focus()
        pickRepo(fullName)
      }

      function moveRepoActive(to) {
        var choices = repoChoices()
        if (choices.length === 0) { setRepoActive(-1); return }
        if (to === 'next') setRepoActive(repoActive >= choices.length - 1 ? 0 : repoActive + 1)
        else if (to === 'prev') setRepoActive(repoActive <= 0 ? choices.length - 1 : repoActive - 1)
        else if (to === 'first') setRepoActive(0)
        else if (to === 'last') setRepoActive(choices.length - 1)
      }

      function onRepoQueryChange(event) {
        setRepoQuery(event && event.target ? event.target.value : '')
        setRepoActive(0)
      }

      function onRepoKeyDown(event, fromSearch) {
        var key = event.key
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          event.preventDefault()
          if (!repoOpen) openRepoMenu()
          else moveRepoActive(key === 'ArrowDown' ? 'next' : 'prev')
          return
        }
        if (!repoOpen) {
          if (key === 'Enter' || key === ' ') {
            event.preventDefault()
            openRepoMenu()
          }
          return
        }
        if (key === 'Home' || key === 'End') {
          event.preventDefault()
          moveRepoActive(key === 'Home' ? 'first' : 'last')
        } else if (key === 'Enter' || (key === ' ' && fromSearch !== true)) {
          event.preventDefault()
          var choice = repoChoices()[repoActive]
          if (choice) chooseRepo(choice.fullName)
        } else if (key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          closeRepoMenu()
          var trigger = repoTriggerRef.current
          if (trigger && trigger.focus) trigger.focus()
        } else if (key === 'Tab') {
          closeRepoMenu()
        }
      }

      function onRepoBlur(event) {
        if (!repoOpen) return
        var next = event && event.relatedTarget
        var root = repoPickerRef.current
        if (!next || !root || !root.contains || !root.contains(next)) setRepoOpen(false)
      }

      React.useEffect(function () {
        if (!repoOpen) return
        var search = repoSearchRef.current
        if (search && typeof search.focus === 'function') search.focus()
      }, [repoOpen])

      React.useEffect(function () {
        if (!repoOpen) return
        var root = repoPickerRef.current
        if (!root || typeof root.querySelector !== 'function') return
        var active = root.querySelector('.dsh-gd-repo-option[aria-selected="true"]')
        if (active && typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'nearest' })
      }, [repoOpen, repoActive, repoQuery])

      React.useEffect(function () {
        if (!repoOpen) return
        function reposition() { setRepoPopoverVersion(function (value) { return value + 1 }) }
        window.addEventListener('resize', reposition)
        window.addEventListener('scroll', reposition, true)
        return function () {
          window.removeEventListener('resize', reposition)
          window.removeEventListener('scroll', reposition, true)
        }
      }, [repoOpen])

      React.useEffect(function () {
        // 关闭卡片只收起瞬态下拉，不卸载工作台，已选仓库 / 分支 / 目录 / 页签 / 范围都保留。
        if (!visible) setRepoOpen(false)
      }, [visible])

      function applyIdentity(next) {
        if (next.hasToken || next.tokenStatus === 'unreadable') {
          if (next.tokenValid) writeCachedAvatar(next)
          deskStore.setIdentity({ avatarData: next.avatarData || '', login: next.login || '' })
        } else {
          clearCachedAvatar()
          deskStore.setIdentity({ avatarData: '', login: '' })
        }
      }

      function refreshStatus(force) {
        var seq = ++statusSeq.current
        return api('/github-desk/status' + (force === true ? '?refresh=1' : ''), { timeoutMs: 12000 }).then(function (data) {
          if (seq !== statusSeq.current) return { stale: true, hasToken: false, tokenValid: false }
          var hasToken = data.hasToken === true
          var tokenStatus = ['valid', 'invalid', 'unverified', 'unreadable', 'signed_out'].indexOf(data.tokenStatus) >= 0
            ? data.tokenStatus
            : (hasToken ? (data.tokenValid === true ? 'valid' : 'unverified') : 'signed_out')
          var next = {
            loading: false,
            hasToken: hasToken,
            login: data.login || '',
            avatar: data.avatar || '',
            avatarData: data.avatarData || '',
            tokenValid: hasToken && tokenStatus === 'valid' && data.tokenValid !== false,
            tokenStatus: tokenStatus,
            tokenError: data.tokenError || null,
            storageState: typeof data.storageState === 'string' ? data.storageState : '',
            storageNote: typeof data.storageNote === 'string' ? data.storageNote : '',
            error: null,
          }
          setStatus(next)
          setAvatarBroken(false)
          applyIdentity(next)
          return next
        }).catch(function (error) {
          if (seq !== statusSeq.current) return { stale: true, hasToken: false, tokenValid: false }
          var cached = readCachedAvatar()
          var next = {
            loading: false,
            hasToken: Boolean(cached),
            login: cached ? cached.login || '' : '',
            avatar: cached ? cached.avatar || '' : '',
            avatarData: cached ? cached.avatarData || '' : '',
            tokenValid: false,
            tokenStatus: 'unverified',
            tokenError: null,
            storageState: '',
            storageNote: '',
            error: messageOf(error),
          }
          setStatus(next)
          return next
        })
      }

      function loadRepos() {
        var seq = ++reposSeq.current
        setRepoOpen(false)
        setRepoQuery('')
        setBusy('repos')
        setNote(null)
        return api('/github-desk/repos', { timeoutMs: 45000 }).then(function (data) {
          if (seq !== reposSeq.current) return
          var list = Array.isArray(data.repos) ? data.repos : []
          setRepos(list)
          if (repo !== '' && !list.some(function (row) { return row && row.fullName === repo })) {
            branchSeq.current++
            setRepo('')
            setRepoOpen(false)
            setBranch('')
            setBranches([])
            setRepoHint('')
          }
          setBusy('')
          if (data.truncated === true) setNote({ kind: 'info', text: '仓库数量较多：仅加载最近更新的前 1000 个，可在搜索框输入名称快速定位。' })
        }).catch(function (error) {
          if (seq !== reposSeq.current) return
          setBusy('')
          setNote({ kind: 'error', text: '读取仓库失败：' + messageOf(error) })
          if (isAuthError(error)) refreshStatus()
        })
      }

      function refreshRepos() {
        if (busy !== '' || cooldownRemaining() > 0) return
        setBusy('repos')
        setNote(null)
        return refreshStatus(true).then(function (next) {
          if (next.stale) { setBusy(''); return }
          if (!next.hasToken || !next.tokenValid) {
            setBusy('')
            if (next.tokenStatus === 'invalid') setNote({ kind: 'error', text: 'token 已失效：' + (next.tokenError || 'GitHub 已拒绝当前 token') + ' 请更换 token 后再推送。' })
            else if (next.error) setNote({ kind: 'error', text: '校验 token 状态失败：' + next.error })
            else setNote({ kind: 'error', text: '暂时无法确认 token 状态：' + (next.tokenError || '请稍后重试') })
            return
          }
          return loadRepos()
        })
      }

      function clearPushPreview() {
        setPreview(null)
        setMirrorDelete(false)
      }

      React.useEffect(function () {
        var alive = true
        refreshStatus().then(function (next) {
          if (!alive) return
          if (next.hasToken && next.tokenValid && !autoLoaded.current) {
            autoLoaded.current = true
            loadRepos()
          }
        })
        return function () { alive = false; statusSeq.current++; reposSeq.current++; branchSeq.current++ }
      }, [])

      React.useEffect(function () { setAvatarBroken(false) }, [avatarSrc])

      // 发布助手只做本机只读预检：根据目录里的 package.json 判断可选项，不读 token，也不调用任何发布接口。
      React.useEffect(function () {
        var seq = ++inspectSeq.current
        if (view !== 'assistant') return undefined
        var target = dir.trim()
        function resetScopesFor(kind) {
          var allowed = allowedScopesFor(kind)
          setScopes(function (prev) {
            var next = {
              github: allowed.indexOf('github') >= 0 && prev.github === true,
              npm: allowed.indexOf('npm') >= 0 && prev.npm === true,
              market: allowed.indexOf('market') >= 0 && prev.market === true,
            }
            if (next.github === prev.github && next.npm === prev.npm && next.market === prev.market) return prev
            return next
          })
        }
        if (target === '') {
          setProject({ status: 'idle', kind: 'repo', name: '', version: '', metaNotice: '', exists: true })
          resetScopesFor('repo')
          return undefined
        }
        if (!/^(?:[A-Za-z]:[\\/]|\/(?![\\/]))/.test(target)) {
          setProject({ status: 'error', kind: 'repo', name: '', version: '', metaNotice: '', exists: false, message: '请填写本机磁盘目录的绝对路径（不支持网络共享 UNC 路径）' })
          resetScopesFor('repo')
          return undefined
        }
        setProject(function (prev) { return Object.assign({}, prev, { status: 'loading' }) })
        var timer = setTimeout(function () {
          api('/github-desk/inspect?dir=' + encodeURIComponent(target), { timeoutMs: 10000 }).then(function (data) {
            if (seq !== inspectSeq.current) return
            var row = data && data.project ? data.project : {}
            var kind = ['dsh-plugin', 'npm-package', 'repo'].indexOf(row.kind) >= 0 ? row.kind : 'repo'
            setProject({
              status: 'ok', kind: kind,
              name: typeof row.name === 'string' ? row.name : '',
              version: typeof row.version === 'string' ? row.version : '',
              metaNotice: typeof row.metaNotice === 'string' ? row.metaNotice : '',
              exists: row.exists !== false,
            })
            resetScopesFor(kind)
          }).catch(function (error) {
            if (seq !== inspectSeq.current) return
          setProject({ status: 'error', kind: 'repo', name: '', version: '', metaNotice: '', exists: false, message: messageOf(error) })
            resetScopesFor('repo')
          })
        }, 180)
        return function () { clearTimeout(timer) }
      }, [view, dir])

      // 只有市场目录明确返回 absent 才允许勾选“插件市场上架”。
      // checking / listed / unknown 都锁住该选项：宁可让用户多点一次核对或直接切到 npm 发布，
      // 也不能把一个已经上架的插件当成新插件再走一遍申请 PR。
      React.useEffect(function () {
        var seq = ++marketSeq.current
        var packageName = String(project.name || '').trim()
        var eligible = view === 'assistant' && project.status === 'ok' && project.kind === 'dsh-plugin'
        function clearMarketScope() {
          setScopes(function (prev) {
            if (!prev.market) return prev
            return Object.assign({}, prev, { market: false })
          })
        }
        if (!eligible) {
          setMarket({ status: 'idle', forName: '', message: '', plugin: null })
          return undefined
        }
        if (packageName === '') {
          setMarket({ status: 'unknown', forName: '', message: '未能识别 npm 包名，暂时无法核对市场收录状态；为避免重复申请，已暂停勾选。', plugin: null })
          clearMarketScope()
          return undefined
        }
        setMarket({ status: 'checking', forName: packageName, message: '', plugin: null })
        clearMarketScope()
        var timer = setTimeout(function () {
          api('/github-desk/market-status?name=' + encodeURIComponent(packageName), { timeoutMs: 12000 }).then(function (data) {
            if (seq !== marketSeq.current) return
            var state = data && (data.state === 'listed' || data.state === 'absent') ? data.state : 'unknown'
            var detail = data && typeof data.message === 'string' ? data.message : ''
            setMarket({
              status: state, forName: packageName,
              message: state === 'unknown' ? (detail || '插件市场返回了无法识别的收录状态；为避免重复申请，已暂停勾选。') : detail,
              plugin: data && data.plugin && typeof data.plugin === 'object' ? data.plugin : null,
            })
            if (state !== 'absent') clearMarketScope()
          }).catch(function (error) {
            if (seq !== marketSeq.current) return
            setMarket({ status: 'unknown', forName: packageName, message: '暂时无法确认插件市场收录状态：' + messageOf(error), plugin: null })
            clearMarketScope()
          })
        }, 120)
        return function () { clearTimeout(timer) }
      }, [view, project.status, project.kind, project.name, marketRetry])

