/**
 * dsh-github-desk — client half.
 *
 * 输入框工具栏里的 GitHub 头像按钮 + 工作台浮层：填 token、选仓库/分支、把本地目录推送到 GitHub。
 * 所有数据走宿主 /github-desk/*，宿主再走 api.github.com。
 */
window.__ModuleLoader__.load({
  id: 'dsh-github-desk',
  factory: function (require) {
    'use strict'

    var React = require('react')
    var h = React.createElement
    var AVATAR_CACHE_KEY = 'dsh-github-desk.avatar'
    var GH_AVATAR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAEs0lEQVR42u1dTYrbMBTOEXKEHMFH8BFyBB8hR/Dei0DxonRhUygtlCldhG7ShTub6WZooKXQUoqhpYuBgqAUY7xxeSAXj8dJZEfSe/oJvM1kHMnfJz29P0mLhYGfJM2CJM3CgQQL/5EKMoC6SdJsm6RZkaRZmaRZKyglf2bLfyP0iIqN6pgD1yqSgrfhZ0sP9DxJM6YQ9GPCeNuBa6AvkzSLJqoU1VLyPi1tBz5GGu1TZkVsFRGGAG8nEUmarYmpmjmqaW0i8CvF1oxugXdZmQJ+ZJi6maKWIuq6PrcQ+KHk5NYGrnIODoDfyYGMSuLOFHMI/L5KCjz4rpLAg2Uug98nIfQj35WZ4MFHJIFbOx780ySsVNr5Bw+ykIm6VEFA7sEVd9ZUhBc8sNMkslLvP3ryrH3+6k17fXN7T+Bv8J116wGFqCYAu3930/74dddWdXNS4H/gf4mQUciI56O+BIxu9ufvWeCHAs/AswRIWF9i9aAlU/IXr4VGvMiMgN9CTuos5xAQY4I/Z9Sfmg3IJMRzRj+zAXwiJLBJswBr9MPCqQL8PgmIi3NMfvR//vpdGfidQBukZwGW0wV2vGrwO4G2yDpnWJbPt/KnNgKgLSyLSCTUrL1jj5++1AZ+J9AmEgkBuYAbeK66CYA2yQXqbF58KS3GpNQPyN1vpp0AaBPRMQtIeb66we+ElGeMGfV0kIBijIDWE6BPxmp8Wr8GaJWwT8AGszOOWUGdbPoEbDE745gf0MmWTNrRMU/44UJMYRuRI7Gg8bgQhSoCR6Kh45YQlVIOy/MB4wRghiAcy4iNhySwfQBHcsLHfQFqBFhaFWEWAZbVBZlJgEWVcWcJCIh30uTaULG8gEll3wZVR5vnB7gmpEIRDkpJag+Ag1KQCUdPMU1B18MiO1wD4G/wHWGT82Q4ekOxk1e7t+3724+z/AF4Bp6F3yBKwIZMSnIYFf3w6Yv0UAT8JpUo6IOUJAVLaLe/1pIbhjagLTIWEPZCDCoCKymPqJ4K9MIscJowkvFj+QEEBy5GLU0EXawy7j8nbqR5fQjQinMxKiCIVUowtPJ0FdaNCmsJszw9cBl8TSQE2rcogUNkCvidQJ+1b1FSsUkPbG7TwO9Egb8Qad2mqirBrtM6khhbEt+sLcsnkJHTxRZ4B+3HFciYBZTNTQTzlE0+sOOSWaC6wApDFV3oLcdaj6uB+Lwt4HdyQYVFOfsQvzkHNtk2+iXMgrXWI8tMNjsVmKWXHVk259A+GywfSRaRvENcRZ0zjJ0uhHfWyL1tQyRQZ7P6maiG5B7cKnp0sUkBN4WBuoOyK07OrQc693lhyZn9ZUz51Sanjq+3HfwzO+zx7xBwmAD9V5kMrzDRucsRWwb5Y4Z2X3F/JjhKAJ2blBwkgJG5ixhW/qvd/uAKAfCu5O6WBNu3qpvcAQJy0tfcVnUTVXXDLAQe3onuZZ4DElZV3RQWgQ/vYsZ1tgMi1lXdlAYDD30370LnAQmwNsSGqSXG+2zP3fKGEGEf8EeIiIipppL3yV7gj5ARcNOVIY12aDtY+M9/MmLF1lPB2/CgCxASVnWzqepmy4ErJ6qUgj8LvxF6ROXPlnAgRo7qf49RVGoDX2sHAAAAAElFTkSuQmCC'
    var DEFAULT_AVATAR = GH_AVATAR
    var STYLE_TEXT = ".dsh-gd-btn{font:inherit;font-size:12px;font-weight:500;line-height:1.2;padding:7px 11px;border-radius:8px;border:1px solid transparent;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,opacity .15s;color:inherit;background:rgba(128,128,128,.13)}\n.dsh-gd-btn:hover:not(:disabled){background:rgba(128,128,128,.22)}\n.dsh-gd-btn:active:not(:disabled){transform:translateY(1px)}\n.dsh-gd-btn:focus-visible,.dsh-gd-input:focus-visible,.dsh-gd-select:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}\n.dsh-gd-btn:disabled{opacity:.5;cursor:default}\n.dsh-gd-btn.primary{background:#2f81f7;color:#fff}\n.dsh-gd-btn.primary:hover:not(:disabled){background:#1f6feb}\n.dsh-gd-btn.ghost{background:transparent;border-color:rgba(128,128,128,.3)}\n.dsh-gd-btn.ghost:hover:not(:disabled){background:rgba(128,128,128,.14)}\n.dsh-gd-btn.danger{background:transparent;color:light-dark(#cf222e,#ff7b72)}\n.dsh-gd-btn.danger:hover:not(:disabled){background:rgba(207,34,46,.12)}\n.dsh-gd-icon:hover{background:rgba(128,128,128,.16)!important}\n.dsh-gd-icon:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}\n.dsh-gd-input,.dsh-gd-select{width:100%;box-sizing:border-box;font:inherit;font-size:12px;line-height:1.4;padding:7px 9px;border-radius:8px;border:1px solid rgba(128,128,128,.34);background:light-dark(rgba(255,255,255,.92),rgba(255,255,255,.045));color:inherit;transition:border-color .15s,box-shadow .15s}\n.dsh-gd-input:hover,.dsh-gd-select:hover{border-color:rgba(128,128,128,.55)}\n.dsh-gd-input:focus,.dsh-gd-select:focus{border-color:#2f81f7;box-shadow:0 0 0 3px rgba(47,129,247,.18);outline:none}\n.dsh-gd-input::placeholder{color:inherit;opacity:.42}\n.dsh-gd-input:disabled,.dsh-gd-select:disabled{opacity:.6}\n.dsh-gd-select{color-scheme:light dark;background-color:light-dark(#fff,#1f2023)}\n.dsh-gd-select option{background:light-dark(#fff,#1f2023);color:light-dark(#1b1b1b,#ececec)}\n.dsh-gd-card{border:1px solid rgba(128,128,128,.22);border-radius:10px;padding:10px;background:light-dark(rgba(128,128,128,.045),rgba(255,255,255,.035))}\n.dsh-gd-label{font-size:11px;font-weight:600;opacity:.72;margin:10px 0 4px;letter-spacing:.01em}\n.dsh-gd-muted{font-size:11px;opacity:.62;line-height:1.5}\n.dsh-gd-link{color:light-dark(#0969da,#58a6ff);text-decoration:none}\n.dsh-gd-link:hover{text-decoration:underline}\n.dsh-gd-spin{width:14px;height:14px;border:2px solid rgba(128,128,128,.28);border-top-color:#2f81f7;border-radius:50%;animation:dsh-gd-spin .8s linear infinite;flex:0 0 auto;box-sizing:border-box}\n.dsh-gd-panel{animation:dsh-gd-in .14s ease-out}\n.dsh-gd-note{border-radius:9px;padding:8px 10px;font-size:11px;line-height:1.55;border:1px solid transparent}\n.dsh-gd-note.ok{background:rgba(46,160,67,.12);border-color:rgba(46,160,67,.25)}\n.dsh-gd-note.error{background:rgba(207,34,46,.10);border-color:rgba(207,34,46,.25)}\n.dsh-gd-note.info{background:rgba(47,129,247,.09);border-color:rgba(47,129,247,.22)}\n.dsh-gd-details{margin-top:6px}\n.dsh-gd-details summary{cursor:pointer;opacity:.8;user-select:none}\n.dsh-gd-details ul{margin:5px 0 0;padding-left:16px}\n.dsh-gd-details li{margin:2px 0;word-break:break-all}\n.dsh-gd-badge{font-size:10px;font-weight:600;padding:2px 6px;border-radius:999px;white-space:nowrap}\n.dsh-gd-badge.ok{background:rgba(46,160,67,.14);color:light-dark(#1a7f37,#3fb950)}\n@keyframes dsh-gd-spin{to{transform:rotate(360deg)}}\n@keyframes dsh-gd-in{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}\n@media (prefers-reduced-motion:reduce){.dsh-gd-panel{animation:none}}"

    function requestError(message, payload) {
      var error = new Error(message)
      if (payload !== undefined) error.data = payload
      return error
    }

    function messageOf(error) {
      if (!error) return '未知错误'
      return String(error.message || error)
    }

    // ---- 统一 API 封装：超时、非 JSON 响应、断网友好提示 ----
    function api(path, options) {
      var opts = options || {}
      var init = { method: opts.method || 'GET', headers: {} }
      if (opts.body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(opts.body)
      }
      var timer = null
      if (typeof AbortController === 'function') {
        var controller = new AbortController()
        init.signal = controller.signal
        var timeout = opts.timeoutMs === undefined ? 20000 : opts.timeoutMs
        if (timeout > 0) timer = setTimeout(function () { controller.abort() }, timeout)
      }
      function done() { if (timer !== null) { clearTimeout(timer); timer = null } }
      return fetch(path, init).then(function (res) {
        return res.text().then(function (text) {
          var data = null
          if (text !== '') { try { data = JSON.parse(text) } catch (e) { data = null } }
          if (res.ok && data && data.ok === true) return data
          if (data === null) throw requestError('本地服务返回异常（HTTP ' + res.status + '），请确认插件已加载', null)
          throw requestError(data.error || ('请求失败（HTTP ' + res.status + '）'), data)
        })
      }).then(function (data) {
        done()
        return data
      }, function (error) {
        done()
        if (error && error.name === 'AbortError') throw new Error('请求超时，请检查网络后重试')
        var raw = messageOf(error)
        if (error && error.data !== undefined) throw error
        if (raw === 'Failed to fetch' || raw === 'Load failed' || raw.indexOf('NetworkError') === 0 || raw.indexOf('network error') >= 0) {
          throw new Error('无法连接本地插件服务，请确认 DSH 正在运行')
        }
        throw error
      })
    }

    // ---- 头像缓存 & 跨组件共享状态（图标 / 浮层） ----
    function readCachedAvatar() {
      try {
        var raw = window.localStorage.getItem(AVATAR_CACHE_KEY)
        if (!raw) return null
        var cached = JSON.parse(raw)
        if (cached && (cached.avatar || cached.login || cached.avatarData)) return cached
      } catch (e) {}
      return null
    }
    function writeCachedAvatar(data) {
      try {
        if (data && (data.avatar || data.login || data.avatarData)) {
          window.localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify({
            login: data.login || '', avatar: data.avatar || '', avatarData: data.avatarData || '',
          }))
        }
      } catch (e) {}
    }
    function clearCachedAvatar() {
      try { window.localStorage.removeItem(AVATAR_CACHE_KEY) } catch (e) {}
    }

    var deskStore = {
      open: false,
      avatar: '',
      login: '',
      subs: new Set(),
      emit: function () { deskStore.subs.forEach(function (fn) { try { fn() } catch (e) {} }) },
      setOpen: function (value) {
        var next = Boolean(value)
        if (deskStore.open === next) return
        deskStore.open = next
        deskStore.emit()
      },
      toggle: function () { deskStore.setOpen(!deskStore.open) },
      setIdentity: function (data) {
        var avatar = data && data.avatarData ? data.avatarData : ''
        var login = data && data.login ? data.login : ''
        if (deskStore.avatar === avatar && deskStore.login === login) return
        deskStore.avatar = avatar
        deskStore.login = login
        deskStore.emit()
      },
      subscribe: function (fn) { deskStore.subs.add(fn); return function () { deskStore.subs.delete(fn) } },
    }
    ;(function () {
      var cached = readCachedAvatar()
      if (cached) { deskStore.avatar = cached.avatarData || ''; deskStore.login = cached.login || '' }
    })()

    function useDeskOpen() {
      var pair = React.useState(deskStore.open)
      var open = pair[0]
      var setOpen = pair[1]
      React.useEffect(function () { return deskStore.subscribe(function () { setOpen(deskStore.open) }) }, [])
      return open
    }
    function useDeskAvatar() {
      var pair = React.useState(deskStore.avatar)
      var avatar = pair[0]
      var setAvatar = pair[1]
      React.useEffect(function () { return deskStore.subscribe(function () { setAvatar(deskStore.avatar) }) }, [])
      return avatar
    }

    var panelStyle = {
      background: 'light-dark(#ffffff, #1f2023)',
      colorScheme: 'light dark',
      color: 'light-dark(#1b1b1b, #ececec)',
      border: '1px solid rgba(128,128,128,0.28)',
      borderRadius: 12,
      boxShadow: '0 10px 30px rgba(0,0,0,0.28)',
      padding: 12,
      marginTop: 6,
      maxHeight: 460,
      overflow: 'auto',
      fontSize: 12,
      lineHeight: 1.5,
    }

    function Label(props) {
      return h('div', { className: 'dsh-gd-label', style: props.style || null }, props.text)
    }

    function NoteView(props) {
      var note = props.note
      if (!note) return null
      var details = Array.isArray(note.details) ? note.details.filter(function (x) { return x && x.path }) : []
      var failed = Array.isArray(note.failed) ? note.failed.filter(function (x) { return x && x.path }) : []
      var all = details.length ? details : failed
      return h('div', {
        className: 'dsh-gd-note ' + (note.kind || 'info'),
        style: { marginTop: 10 },
        role: note.kind === 'error' ? 'alert' : 'status',
      },
        h('div', null,
          note.text,
          note.url ? h('a', { href: note.url, target: '_blank', rel: 'noreferrer', className: 'dsh-gd-link', style: { marginLeft: 8 } }, '打开提交 ↗') : null,
        ),
        all.length > 0 ? h('details', { className: 'dsh-gd-details' },
          h('summary', null, (note.kind === 'ok' ? '查看跳过明细（' : '查看失败明细（') + all.length + '）'),
          h('ul', null, all.slice(0, 30).map(function (item, i) {
            return h('li', { key: i }, h('span', { style: { opacity: 0.85 } }, item.path), item.reason ? ' — ' + item.reason : '')
          })),
          all.length > 30 ? h('div', { className: 'dsh-gd-muted', style: { marginTop: 4 } }, '仅列出前 30 项，共 ' + all.length + ' 项') : null,
        ) : null,
      )
    }

    function GitHubDesk(props) {
      var embedded = Boolean(props && props.embedded === true)
      var statusPair = React.useState(function () {
        var cached = readCachedAvatar()
        if (cached) return { loading: true, hasToken: true, login: cached.login || '', avatar: cached.avatar || '', avatarData: cached.avatarData || '', tokenValid: true, tokenError: null, error: null }
        return { loading: true, hasToken: false, login: '', avatar: '', avatarData: '', tokenValid: false, tokenError: null, error: null }
      })
      var status = statusPair[0]
      var setStatus = statusPair[1]
      var avatarBrokenPair = React.useState(false)
      var avatarBroken = avatarBrokenPair[0]
      var setAvatarBroken = avatarBrokenPair[1]
      var showTokenPair = React.useState(false)
      var showToken = showTokenPair[0]
      var setShowToken = showTokenPair[1]
      var tokenPair = React.useState('')
      var token = tokenPair[0]
      var setToken = tokenPair[1]
      var reposPair = React.useState([])
      var repos = reposPair[0]
      var setRepos = reposPair[1]
      var repoPair = React.useState('')
      var repo = repoPair[0]
      var setRepo = repoPair[1]
      var branchPair = React.useState('main')
      var branch = branchPair[0]
      var setBranch = branchPair[1]
      var branchesPair = React.useState([])
      var branches = branchesPair[0]
      var setBranches = branchesPair[1]
      var repoHintPair = React.useState('')
      var repoHint = repoHintPair[0]
      var setRepoHint = repoHintPair[1]
      var dirPair = React.useState('')
      var dir = dirPair[0]
      var setDir = dirPair[1]
      var msgPair = React.useState('')
      var message = msgPair[0]
      var setMessage = msgPair[1]
      var busyPair = React.useState('')
      var busy = busyPair[0]
      var setBusy = busyPair[1]
      var notePair = React.useState(null)
      var note = notePair[0]
      var setNote = notePair[1]

      var reposSeq = React.useRef(0)
      var branchSeq = React.useRef(0)
      var autoLoaded = React.useRef(false)

      var avatarSrc = status.avatarData || DEFAULT_AVATAR

      function applyIdentity(next) {
        if (next.hasToken) {
          if (next.tokenValid) writeCachedAvatar(next)
          deskStore.setIdentity({ avatarData: next.avatarData || '', login: next.login || '' })
        } else {
          clearCachedAvatar()
          deskStore.setIdentity({ avatarData: '', login: '' })
        }
      }

      function refreshStatus() {
        return api('/github-desk/status', { timeoutMs: 12000 }).then(function (data) {
          var hasToken = data.hasToken === true
          var next = {
            loading: false,
            hasToken: hasToken,
            login: data.login || '',
            avatar: data.avatar || '',
            avatarData: data.avatarData || '',
            tokenValid: hasToken && data.tokenValid !== false,
            tokenError: data.tokenError || null,
            error: null,
          }
          setStatus(next)
          setAvatarBroken(false)
          applyIdentity(next)
          return next
        }).catch(function (error) {
          var cached = readCachedAvatar()
          var next = {
            loading: false,
            hasToken: Boolean(cached),
            login: cached ? cached.login || '' : '',
            avatar: cached ? cached.avatar || '' : '',
            avatarData: cached ? cached.avatarData || '' : '',
            tokenValid: false,
            tokenError: null,
            error: messageOf(error),
          }
          setStatus(next)
          return next
        })
      }

      function loadRepos() {
        var seq = ++reposSeq.current
        setBusy('repos')
        setNote(null)
        return api('/github-desk/repos', { timeoutMs: 25000 }).then(function (data) {
          if (seq !== reposSeq.current) return
          setRepos(Array.isArray(data.repos) ? data.repos : [])
          setBusy('')
        }).catch(function (error) {
          if (seq !== reposSeq.current) return
          setBusy('')
          setNote({ kind: 'error', text: '读取仓库失败：' + messageOf(error) })
        })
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
        return function () { alive = false; reposSeq.current++; branchSeq.current++ }
      }, [])

      React.useEffect(function () { setAvatarBroken(false) }, [avatarSrc])

      function saveToken() {
        var value = token.trim()
        if (value === '' || busy !== '') return
        setBusy('token')
        setNote(null)
        api('/github-desk/token', { method: 'POST', body: { token: value }, timeoutMs: 20000 }).then(function (data) {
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
          setBranch('main')
          setBranches([])
          setRepoHint('')
          setShowToken(false)
          setBusy('')
          clearCachedAvatar()
          deskStore.setIdentity({ avatarData: '', login: '' })
          setStatus({ loading: false, hasToken: false, login: '', avatar: '', avatarData: '', tokenValid: false, tokenError: null, error: null })
          setNote({ kind: 'ok', text: '已清除本机保存的 token' })
          return refreshStatus()
        }).catch(function (error) {
          setBusy('')
          setNote({ kind: 'error', text: '清除 token 失败：' + messageOf(error) })
        })
      }

      function pickRepo(fullName) {
        setRepo(fullName)
        setNote(null)
        setRepoHint('')
        setBranches([])
        var seq = ++branchSeq.current
        if (fullName === '') { setBranch(''); return }
        var parts = fullName.split('/')
        if (parts.length < 2) return
        api('/github-desk/branches?owner=' + encodeURIComponent(parts[0]) + '&repo=' + encodeURIComponent(parts[1]), { timeoutMs: 20000 }).then(function (data) {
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
        })
      }

      function push() {
        if (busy !== '') return
        var targetRepo = repo.trim()
        var targetDir = dir.trim()
        var targetBranch = branch.trim() === '' ? 'main' : branch.trim()
        if (targetRepo === '' || targetRepo.indexOf('/') < 0) { setNote({ kind: 'error', text: '请先选择仓库' }); return }
        if (targetDir === '') { setNote({ kind: 'error', text: '请填写本地目录的绝对路径' }); return }
        var parts = targetRepo.split('/')
        setBusy('push')
        setNote({ kind: 'info', text: '正在上传文件，请保持面板打开…' })
        api('/github-desk/push', {
          method: 'POST',
          timeoutMs: 0,
          body: {
            owner: parts[0],
            repo: parts[1],
            branch: targetBranch,
            dir: targetDir,
            message: message.trim() === '' ? 'update from dsh-github-desk' : message.trim(),
          },
        }).then(function (data) {
          setBusy('')
          var skipped = Array.isArray(data.skipped) ? data.skipped : []
          var text = '推送成功：' + data.files + ' 个文件' + (skipped.length ? '，跳过 ' + skipped.length + ' 项' : '') + ' · ' + String(data.sha || '').slice(0, 7)
          setNote({ kind: 'ok', text: text, url: data.url, details: skipped })
        }).catch(function (error) {
          setBusy('')
          var failed = error && error.data && Array.isArray(error.data.failed) ? error.data.failed : null
          setNote({ kind: 'error', text: '推送失败：' + messageOf(error), failed: failed })
        })
      }

      function tokenForm(withCancel) {
        var out = []
        out.push(h(Label, { key: 'tl', text: withCancel ? '更换 GitHub 访问令牌' : 'GitHub 访问令牌' }))
        if (!withCancel) {
          out.push(h('div', { key: 'tip', className: 'dsh-gd-muted', style: { marginBottom: 6 } }, '令牌只保存在本机 ~/.dsh/github-desk.json，不会上传到别处。classic token 勾选 repo；fine-grained token 需要 Contents: Read and write。'))
        }
        out.push(h('input', {
          key: 'ti', className: 'dsh-gd-input', type: 'password', autoComplete: 'off', value: token,
          placeholder: 'ghp_... 或 github_pat_...', disabled: busy === 'token' || busy === 'push',
          onChange: function (event) { setToken(event.target.value) },
          onKeyDown: function (event) { if (event.key === 'Enter') saveToken() },
        }))
        out.push(h('div', { key: 'tb', style: { marginTop: 9, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('button', { type: 'button', className: 'dsh-gd-btn primary', onClick: saveToken, disabled: busy === 'token' || busy === 'push' || token.trim() === '' }, busy === 'token' ? '验证中…' : '保存并验证'),
          withCancel
            ? h('button', { type: 'button', className: 'dsh-gd-btn ghost', onClick: function () { setShowToken(false); setToken('') }, disabled: busy === 'token' }, '取消')
            : h('a', { href: 'https://github.com/settings/tokens', target: '_blank', rel: 'noreferrer', className: 'dsh-gd-link', style: { fontSize: 11 } }, '生成 token ↗'),
        ))
        if (!withCancel && status.error) {
          out.push(h('div', { key: 'serr', className: 'dsh-gd-muted', style: { marginTop: 8 } }, '本地服务提示：' + status.error))
        }
        return out
      }

      var rows = []
      if (status.loading && !status.hasToken) {
        rows.push(h('div', { key: 'loading', style: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 2px' } },
          h('span', { className: 'dsh-gd-spin' }), h('span', { className: 'dsh-gd-muted' }, '正在检查 GitHub 登录状态…')))
      } else if (!status.hasToken) {
        rows = rows.concat(tokenForm(false))
      } else {
        var locked = busy === 'push'
        var who = h('div', { key: 'who', className: 'dsh-gd-card', style: { display: 'flex', alignItems: 'center', gap: 9 } },
          avatarSrc !== '' && !avatarBroken
            ? h('img', { src: avatarSrc, alt: '', width: 32, height: 32, onError: function () { setAvatarBroken(true) }, style: { width: 32, height: 32, borderRadius: '50%', display: 'block', objectFit: 'cover', flex: '0 0 auto' } })
            : h('span', { style: { fontSize: 22, width: 32, textAlign: 'center' } }, '\uD83D\uDC19'),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13, minWidth: 0 } },
              h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '@' + (status.login || 'github')),
              status.loading
                ? h('span', { className: 'dsh-gd-spin', style: { width: 11, height: 11, borderWidth: 1.5 } })
                : (status.tokenValid ? h('span', { className: 'dsh-gd-badge ok' }, '已连接') : null),
            ),
            h('div', { className: 'dsh-gd-muted', style: { fontSize: 11, marginTop: 2 } }, status.loading ? '正在校验 token…' : (status.tokenValid ? 'token 有效' : '在线校验未通过，仍可使用已保存的 token'))),
          h('button', {
            type: 'button', className: 'dsh-gd-btn ghost', style: { padding: '6px 9px' }, title: '更换 token',
            onClick: function () { setShowToken(!showToken); setNote(null) }, disabled: busy !== '' || status.loading,
          }, showToken ? '收起' : '更换 token'),
        )
        rows.push(who)
        if (!status.loading && !status.tokenValid) {
          rows.push(h('div', { key: 'warn', className: 'dsh-gd-note error', style: { marginTop: 8 }, role: 'status' },
            'token 校验未通过：' + (status.tokenError || status.error || '请检查网络或 token 是否已过期')))
        }
        if (showToken) {
          rows.push(h('div', { key: 'tf', className: 'dsh-gd-card', style: { marginTop: 8 } }, tokenForm(true)))
        }

        rows.push(h('div', { key: 'repohead', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '10px 0 4px', gap: 8 } },
          h('span', { className: 'dsh-gd-label', style: { margin: 0 } }, '仓库'),
          h('div', { style: { display: 'flex', gap: 6 } },
            h('button', { type: 'button', className: 'dsh-gd-btn ghost', style: { padding: '4px 9px', fontSize: 11 }, onClick: loadRepos, disabled: busy !== '', title: '刷新仓库列表' }, busy === 'repos' ? '读取中…' : '刷新'),
            h('button', { type: 'button', className: 'dsh-gd-btn danger', style: { padding: '4px 9px', fontSize: 11 }, onClick: clearToken, disabled: busy !== '', title: '清除本机保存的 token' }, busy === 'token' ? '清除中…' : '清除 token'),
          )))

        if (repos.length === 0) {
          if (busy === 'repos') {
            rows.push(h('div', { key: 'repoloading', style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 2px' } }, h('span', { className: 'dsh-gd-spin' }), h('span', { className: 'dsh-gd-muted' }, '正在读取仓库列表…')))
          } else {
            rows.push(h('div', { key: 'norepo', className: 'dsh-gd-muted', style: { padding: '7px 2px' } }, '还没有仓库列表，点「刷新」获取。'))
          }
        } else {
          rows.push(h('select', {
            key: 's1', className: 'dsh-gd-select', value: repo, disabled: locked || busy === 'repos',
            onChange: function (event) { pickRepo(event.target.value) },
          }, [h('option', { key: 'none', value: '' }, '— 选择仓库 —')].concat(repos.map(function (row) {
            return h('option', { key: row.fullName, value: row.fullName }, row.fullName + (row.private ? '（私有）' : ''))
          }))))
        }

        rows.push(h(Label, { key: 'l3', text: '本地目录' }))
        rows.push(h('input', {
          key: 'i2', className: 'dsh-gd-input', value: dir, disabled: locked,
          placeholder: 'D:/path/to/your-project',
          onChange: function (event) { setDir(event.target.value) },
        }))
        rows.push(h('div', { key: 'dirhint', className: 'dsh-gd-muted', style: { marginTop: 4 } }, '绝对路径；自动跳过 .git / node_modules / dist / build / .next / .cache；单文件 ≤100MB，最多 300 个文件。'))

        rows.push(h('div', { key: 'row2', style: { display: 'flex', gap: 8, alignItems: 'flex-start' } },
          h('div', { style: { width: 124, flex: '0 0 auto' } },
            h(Label, { text: '分支' }),
            h('input', {
              className: 'dsh-gd-input', value: branch, list: 'dsh-gd-branch-list', placeholder: 'main', disabled: locked,
              onChange: function (event) { setBranch(event.target.value) },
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
        var branchHint = repoHint || (newBranch ? '分支不存在：推送时会从默认分支新建。' : (branches.length > 0 ? '可选已有分支，或直接输入新分支名。' : '选择仓库后会自动读取分支。'))
        rows.push(h('div', { key: 'bhint', className: 'dsh-gd-muted', style: { marginTop: 4, minHeight: 16 } }, branchHint))

        rows.push(h('div', { key: 'b2', style: { marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
          h('button', {
            type: 'button', className: 'dsh-gd-btn primary', onClick: push, disabled: busy !== '' || repo === '' || dir.trim() === '',
            style: { padding: '8px 16px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 },
          },
            busy === 'push' ? h('span', { className: 'dsh-gd-spin', style: { width: 12, height: 12, borderWidth: 1.5, borderTopColor: '#fff' } }) : null,
            busy === 'push' ? '推送中…' : '推送到 GitHub'),
          h('span', { className: 'dsh-gd-muted' }, '不删除远端已有但本地没有的文件'),
        ))
      }

      rows.push(h(NoteView, { key: 'note', note: note }))

      if (embedded) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } }, rows)
      }

      // 非浮层用法（兼容旧嵌入）：保留一个标题药丸头。
      var avatarSrcSafe = avatarSrc !== '' && !avatarBroken
      var headLabel = status.loading ? 'GitHub · 检查中' : (status.hasToken ? 'GitHub · @' + status.login : 'GitHub · 未登录')
      var head = h('div', {
        style: {
          display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px', borderRadius: 999,
          border: '1px solid rgba(128,128,128,0.28)', background: 'light-dark(#ffffff, #1f2023)',
          fontSize: 12, height: 26, boxSizing: 'border-box', userSelect: 'none',
        },
      },
        avatarSrcSafe ? h('img', { src: avatarSrc, alt: '', width: 16, height: 16, onError: function () { setAvatarBroken(true) }, style: { width: 16, height: 16, borderRadius: '50%', display: 'block', objectFit: 'cover' } }) : h('span', { style: { fontSize: 13 } }, '\uD83D\uDC19'),
        h('span', { style: { whiteSpace: 'nowrap' } }, headLabel),
      )
      return h('div', { style: { width: '100%', display: 'flex', justifyContent: 'center' } },
        h('div', { style: { width: '100%', maxWidth: 'var(--dsh-composer-card-max-width, 860px)' } },
          head, h('div', { className: 'dsh-gd-panel', style: panelStyle }, rows)))
    }

    function GitHubDeskIcon() {
      var open = useDeskOpen()
      var avatar = useDeskAvatar()
      var brokenPair = React.useState(false)
      var broken = brokenPair[0]
      var setBroken = brokenPair[1]
      React.useEffect(function () { setBroken(false) }, [avatar])
      var src = (!broken && avatar) ? avatar : GH_AVATAR
      return h('button', {
        type: 'button', className: 'dsh-gd-icon', title: 'GitHub 工作台',
        'aria-label': '打开 GitHub 工作台', 'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'dsh-github-desk-panel',
        onClick: function () { deskStore.toggle() },
        style: {
          width: 28, height: 28, padding: 0, border: 0, borderRadius: 8,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: open ? 'var(--dsh-fill-strong, rgba(128,128,128,0.16))' : 'transparent',
          cursor: 'pointer', transition: 'background .15s',
        },
      }, h('img', {
        src: src, alt: '', draggable: false, onError: function () { if (avatar) setBroken(true) },
        style: { width: 21, height: 21, borderRadius: '50%', display: 'block', objectFit: 'cover' },
      }))
    }

    function GitHubDeskPanel() {
      var open = useDeskOpen()
      var headerAvatar = useDeskAvatar()
      var closeRef = React.useRef(null)
      React.useEffect(function () {
        if (!open) return
        function onKey(event) { if (event.key === 'Escape') deskStore.setOpen(false) }
        window.addEventListener('keydown', onKey)
        var timer = setTimeout(function () { if (closeRef.current && closeRef.current.focus) closeRef.current.focus() }, 0)
        return function () { window.removeEventListener('keydown', onKey); clearTimeout(timer) }
      }, [open])
      if (!open) return null
      return h(React.Fragment, null,
        h('style', { key: 'dsh-gd-style' }, STYLE_TEXT),
        h('div', { key: 'backdrop', onClick: function () { deskStore.setOpen(false) }, style: { position: 'fixed', inset: 0, zIndex: 70, background: 'transparent' } }),
        h('div', {
          id: 'dsh-github-desk-panel', key: 'panel', className: 'dsh-gd-panel', role: 'dialog',
          'aria-modal': 'false', 'aria-label': 'GitHub 工作台', tabIndex: -1,
          style: {
            position: 'fixed', right: 'clamp(8px, 2.5vw, 24px)', bottom: 'clamp(76px, 12vh, 104px)', zIndex: 71,
            width: 'min(440px, calc(100vw - 16px))', maxHeight: 'min(78vh, calc(100vh - 110px))', overflowY: 'auto', overscrollBehavior: 'contain',
            boxSizing: 'border-box', padding: '13px 14px 14px', borderRadius: 16,
            background: 'var(--dsh-surface, light-dark(#ffffff, #1f2023))',
            color: 'var(--dsh-text, light-dark(#1b1b1b, #ececec))', colorScheme: 'light dark',
            border: '1px solid var(--dsh-border, light-dark(rgba(0,0,0,0.12), rgba(255,255,255,0.16)))',
            boxShadow: '0 20px 60px light-dark(rgba(0,0,0,0.20), rgba(0,0,0,0.60)), 0 0 0 1px rgba(128,128,128,0.08)',
            fontSize: 12, lineHeight: 1.5,
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 10 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 } },
              h('img', {
                src: headerAvatar || GH_AVATAR, alt: '', width: 24, height: 24, draggable: false,
                onError: function (event) { if (event.currentTarget.src !== GH_AVATAR) event.currentTarget.src = GH_AVATAR },
                style: { width: 24, height: 24, borderRadius: '50%', display: 'block', objectFit: 'cover' },
              }),
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: 13, fontWeight: 700, lineHeight: 1.2 } }, 'GitHub 工作台'),
                h('div', { className: 'dsh-gd-muted', style: { marginTop: 2 } }, '把本地项目推送到 GitHub 仓库'),
              )),
            h('button', {
              ref: closeRef, type: 'button', className: 'dsh-gd-btn ghost', 'aria-label': '关闭 GitHub 工作台', title: '关闭（Esc）',
              onClick: function () { deskStore.setOpen(false) },
              style: { width: 28, height: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, lineHeight: 1 },
            }, '×'),
          ),
          h(GitHubDesk, { embedded: true }),
        ),
      )
    }

    function mount(ctx, slotName, registration, component) {
      ctx.effect(function () {
        var dispose = ctx.slots.inject(slotName, function () {
          return ctx.slots.register(registration, component)
        })
        return function () {
          if (typeof dispose === 'function') dispose()
        }
      })
    }

    var plugin = {
      name: 'dsh-github-desk',
      inject: ['slots'],
      apply: function (ctx) {
        mount(ctx, 'conversation.input.right', {
          name: 'conversation.input.right',
          id: 'github-desk-icon',
          order: 8,
        }, GitHubDeskIcon)
        mount(ctx, 'shell.overlay', {
          name: 'shell.overlay',
          id: 'github-desk-panel',
          order: 45,
        }, GitHubDeskPanel)
      },
    }

    return plugin
  },
})
