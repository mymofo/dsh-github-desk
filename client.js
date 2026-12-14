/**
 * dsh-github-desk — client half.
 *
 * 输入框上方一条 GitHub 药丸：未登录时点开填 token；登录后点开选仓库、填本地目录，一键推送。
 * 所有数据走宿主 /github-desk/*，宿主再走 api.github.com。
 */
window.__ModuleLoader__.load({
  id: 'dsh-github-desk',
  factory: function (require) {
    'use strict'

    var React = require('react')
    var h = React.createElement

    function api(path, options) {
      var opts = options || {}
      var init = { method: opts.method || 'GET', headers: {} }
      if (opts.body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(opts.body)
      }
      return fetch(path, init).then(function (res) {
        return res.json().then(function (data) {
          if (res.ok && data && data.ok === true) return data
          var message = data && data.error ? data.error : 'HTTP ' + res.status
          throw new Error(message)
        })
      })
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
      color: 'inherit',
    }

    var optionStyle = {
      background: 'light-dark(#ffffff, #1f2023)',
      color: 'light-dark(#1b1b1b, #ececec)',
    }

    var inputStyle = {
      width: '100%',
      boxSizing: 'border-box',
      padding: '5px 8px',
      borderRadius: 6,
      border: '1px solid rgba(128,128,128,0.35)',
      background: 'transparent',
      color: 'inherit',
      fontSize: 12,
      outline: 'none',
    }

    function btnStyle(primary) {
      return {
        padding: '5px 12px',
        borderRadius: 6,
        border: primary ? '1px solid transparent' : '1px solid rgba(128,128,128,0.35)',
        background: primary ? 'rgba(60,140,230,0.85)' : 'transparent',
        color: primary ? '#fff' : 'inherit',
        fontSize: 12,
        cursor: 'pointer',
        marginRight: 6,
      }
    }

    function Label(props) {
      return h('div', { style: { fontSize: 11, opacity: 0.72, margin: '8px 0 3px' } }, props.text)
    }

    var GH_AVATAR = 'data:image/png;base64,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'

    var deskStore = {
      open: false,
      subs: new Set(),
      set: function (v) { deskStore.open = Boolean(v); deskStore.subs.forEach(function (f) { try { f() } catch (e) {} }) },
      toggle: function () { deskStore.set(!deskStore.open) },
      subscribe: function (f) { deskStore.subs.add(f); return function () { deskStore.subs.delete(f) } },
    }

    function useDeskOpen() {
      var pair = React.useState(deskStore.open)
      var open = pair[0], setOpen = pair[1]
      React.useEffect(function () { return deskStore.subscribe(function () { setOpen(deskStore.open) }) }, [])
      return open
    }

    

    function GitHubDesk(props) {
      var statusPair = React.useState({ loading: true, hasToken: false, login: '', avatar: '', error: null })
      var status = statusPair[0]
      var setStatus = statusPair[1]

      var avatarBrokenPair = React.useState(false)
      var avatarBroken = avatarBrokenPair[0]
      var setAvatarBroken = avatarBrokenPair[1]

      var expandPair = React.useState(props && props.startExpanded === true)
      var expanded = expandPair[0]
      var setExpanded = expandPair[1]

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

      var AVATAR_CACHE_KEY = 'dsh-github-desk.avatar'
  var DEFAULT_AVATAR = 'data:image/png;base64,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'


function readCachedAvatar() {
        try {
          var raw = window.localStorage.getItem(AVATAR_CACHE_KEY)
          if (!raw) return null
          var cached = JSON.parse(raw)
          if (cached && cached.avatar) return cached
        } catch (e) {}
        return null
      }

      function writeCachedAvatar(data) {
        try {
          if (data && data.avatar) {
            window.localStorage.setItem(
              AVATAR_CACHE_KEY,
              JSON.stringify({ login: data.login || '', avatar: data.avatar, avatarData: data.avatarData || '' }),
            )
          }
        } catch (e) {}
      }

      function refreshStatus() {
        return api('/github-desk/status')
          .then(function (data) {
            setStatus({
              loading: false,
              hasToken: data.hasToken,
              login: data.login || '',
              avatar: data.avatar || '',
              avatarData: data.avatarData || '',
              error: null,
            })
            setAvatarBroken(false)
            writeCachedAvatar(data)
            return data
          })
          .catch(function (error) {
            var cached = readCachedAvatar()
            setStatus({
              loading: false,
              hasToken: Boolean(cached),
              login: cached ? cached.login : '',
              avatar: cached ? cached.avatar : '',
              avatarData: cached ? cached.avatarData || '' : '',
              error: String(error.message || error),
            })
          })
      }

      React.useEffect(function () {
        refreshStatus()
      }, [])

      function loadRepos() {
        setBusy('repos')
        api('/github-desk/repos')
          .then(function (data) {
            setRepos(data.repos || [])
            setBusy('')
          })
          .catch(function (error) {
            setNote({ kind: 'error', text: String(error.message || error) })
            setBusy('')
          })
      }

      function saveToken() {
        if (token.trim() === '') return
        setBusy('token')
        setNote(null)
        api('/github-desk/token', { method: 'POST', body: { token: token.trim() } })
          .then(function (data) {
            setToken('')
            setBusy('')
            setNote({ kind: 'ok', text: '已验证：@' + data.login })
            return refreshStatus().then(loadRepos)
          })
          .catch(function (error) {
            setBusy('')
            setNote({ kind: 'error', text: String(error.message || error) })
          })
      }

      function clearToken() {
        setBusy('token')
        api('/github-desk/token/clear', { method: 'POST', body: {} })
          .then(function () {
            setBusy('')
            setRepos([])
            setRepo('')
            setNote({ kind: 'ok', text: '已清除本机保存的 token' })
            return refreshStatus()
          })
          .catch(function (error) {
            setBusy('')
            setNote({ kind: 'error', text: String(error.message || error) })
          })
      }

      function pickRepo(fullName) {
        setRepo(fullName)
        setNote(null)
        if (fullName === '') return
        var parts = fullName.split('/')
        api('/github-desk/branches?owner=' + encodeURIComponent(parts[0]) + '&repo=' + encodeURIComponent(parts[1]))
          .then(function (data) {
            if (data.defaultBranch) setBranch(data.defaultBranch)
          })
          .catch(function () {})
      }

      function push() {
        if (repo === '' || dir.trim() === '') {
          setNote({ kind: 'error', text: '先选仓库，再填本地目录' })
          return
        }
        var parts = repo.split('/')
        setBusy('push')
        setNote({ kind: 'info', text: '正在逐个上传文件（大目录要等一会）…' })
        api('/github-desk/push', {
          method: 'POST',
          body: {
            owner: parts[0],
            repo: parts[1],
            branch: branch.trim() === '' ? 'main' : branch.trim(),
            dir: dir.trim(),
            message: message.trim() === '' ? 'update from dsh-github-desk' : message.trim(),
          },
        })
          .then(function (data) {
            setBusy('')
            var skipped = data.skipped && data.skipped.length ? '，跳过 ' + data.skipped.length + ' 个' : ''
            setNote({ kind: 'ok', text: '推送成功：' + data.files + ' 个文件' + skipped + ' · ' + data.sha.slice(0, 7), url: data.url })
          })
          .catch(function (error) {
            setBusy('')
            setNote({ kind: 'error', text: String(error.message || error) })
          })
      }

      var headLabel = status.loading ? 'GitHub · 检查中' : (status.hasToken ? 'GitHub · @' + status.login : 'GitHub · 未登录')

      var avatarSrc = status.avatarData || DEFAULT_AVATAR || status.avatar
      var headIcon = avatarSrc !== '' && !avatarBroken
        ? h('img', {
            src: avatarSrc,
            alt: '',
            width: 16,
            height: 16,
            onError: function () { setAvatarBroken(true) },
            style: { width: 16, height: 16, borderRadius: '50%', display: 'block', objectFit: 'cover' },
          })
        : h('span', { style: { fontSize: 13 } }, '\uD83D\uDC19')

      var head = h(
        'div',
        {
          onClick: function () { setExpanded(!expanded) },
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 12px',
            borderRadius: expanded ? 12 : 999,
            border: '1px solid rgba(128,128,128,0.28)',
            background: 'light-dark(#ffffff, #1f2023)',
            cursor: 'pointer',
            fontSize: 12,
            height: 26,
            boxSizing: 'border-box',
            userSelect: 'none',
          },
          title: '点开 GitHub 工作台',
        },
        headIcon,
        h('span', { style: { whiteSpace: 'nowrap' } }, headLabel),
        h('span', { style: { opacity: 0.6, marginLeft: 2 } }, expanded ? '\u25B4' : '\u25BE'),
      )

      var body = null
      if (expanded) {
        var rows = []
        if (!status.hasToken) {
          rows.push(h(Label, { key: 'l1', text: 'GitHub Personal Access Token（classic 勾 repo 或 granular 给 Contents: Read and write）' }))
          rows.push(h('input', {
            key: 'i1',
            type: 'password',
            value: token,
            placeholder: 'ghp_... 或 github_pat_...',
            onChange: function (event) { setToken(event.target.value) },
            style: inputStyle,
          }))
          rows.push(h('div', { key: 'b1', style: { marginTop: 8 } },
            h('button', { onClick: saveToken, disabled: busy === 'token', style: btnStyle(true) }, busy === 'token' ? '验证中…' : '保存并验证'),
            h('a', {
              href: 'https://github.com/settings/tokens',
              target: '_blank',
              rel: 'noreferrer',
              style: { fontSize: 11, opacity: 0.7, color: 'inherit' },
            }, '生成页面（需要能打开 github.com，可用手机）'),
          ))
        } else {
          rows.push(h('div', { key: 'who', style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } },
            avatarSrc !== '' && !avatarBroken
              ? h('img', {
                  src: avatarSrc,
                  alt: '',
                  width: 20,
                  height: 20,
                  onError: function () { setAvatarBroken(true) },
                  style: { width: 20, height: 20, borderRadius: '50%', display: 'block', objectFit: 'cover' },
                })
              : null,
            h('span', { style: { fontWeight: 600 } }, '@' + status.login),
            h('button', { onClick: clearToken, style: btnStyle(false) }, '清除 token'),
            h('button', { onClick: loadRepos, style: btnStyle(false) }, busy === 'repos' ? '读取中…' : '刷新仓库'),
          ))

          if (repos.length > 0) {
            rows.push(h(Label, { key: 'l2', text: '仓库' }))
            rows.push(h('select', {
              key: 's1',
              value: repo,
              onChange: function (event) { pickRepo(event.target.value) },
              style: Object.assign({}, inputStyle, { colorScheme: 'light dark', background: 'light-dark(#ffffff, #1f2023)', color: 'light-dark(#1b1b1b, #ececec)' }),
            }, [h('option', { key: 'none', value: '', style: optionStyle }, '— 选择仓库 —')].concat(repos.map(function (row) {
              return h('option', { key: row.fullName, value: row.fullName, style: optionStyle }, row.fullName + (row.private ? '（私有）' : ''))
            }))))
          } else if (busy !== 'repos') {
            rows.push(h('div', { key: 'norepo', style: { fontSize: 11, opacity: 0.7, marginTop: 6 } }, '还没有仓库列表，点「刷新仓库」拉一次。'))
          }

          rows.push(h(Label, { key: 'l3', text: '本地目录（绝对路径，文件 ≤100MB，自动跳过 .git / node_modules）' }))
          rows.push(h('input', {
            key: 'i2',
            value: dir,
            placeholder: 'D:/AI/Deepseek/work/dsh-ghd-freedownload',
            onChange: function (event) { setDir(event.target.value) },
            style: inputStyle,
          }))

          rows.push(h(Label, { key: 'l4', text: '分支 / 提交说明' }))
          rows.push(h('div', { key: 'row2', style: { display: 'flex', gap: 6 } },
            h('input', {
              value: branch,
              placeholder: 'main',
              onChange: function (event) { setBranch(event.target.value) },
              style: Object.assign({}, inputStyle, { width: 96, flex: '0 0 auto' }),
            }),
            h('input', {
              value: message,
              placeholder: 'dsh-ghd-freedownload v1.5.3',
              onChange: function (event) { setMessage(event.target.value) },
              style: inputStyle,
            }),
          ))

          rows.push(h('div', { key: 'b2', style: { marginTop: 10 } },
            h('button', { onClick: push, disabled: busy === 'push', style: btnStyle(true) }, busy === 'push' ? '推送中…' : '推送到 GitHub'),
          ))
        }

        if (note !== null) {
          rows.push(h('div', {
            key: 'note',
            style: {
              marginTop: 10,
              padding: '6px 8px',
              borderRadius: 6,
              fontSize: 11,
              background: note.kind === 'error' ? 'rgba(220,80,70,0.16)' : (note.kind === 'ok' ? 'rgba(60,160,90,0.16)' : 'rgba(128,128,128,0.16)'),
            },
          }, note.text,
            note.url ? h('a', { href: note.url, target: '_blank', rel: 'noreferrer', style: { marginLeft: 8, color: 'inherit' } }, '打开提交') : null))
        }

        body = h('div', { style: panelStyle }, rows)
      }

      return h('div', { style: { width: '100%', display: 'flex', justifyContent: 'center' } },
        h('div', { style: { width: '100%', maxWidth: 'var(--dsh-composer-card-max-width, 860px)' } }, head, body))
    }


    function GitHubDeskIcon(props) {
      var open = useDeskOpen()
      var st = React.useState('')
      var login = st[0], setLogin = st[1]
      React.useEffect(function () {
        api('/github-desk/status').then(function (d) { if (d && d.login) setLogin(d.login) }).catch(function () {})
      }, [])
      return h('button', {
        type: 'button',
        title: login ? 'GitHub · @' + login : 'GitHub 推送',
        'aria-label': 'GitHub 推送',
        'aria-expanded': open ? 'true' : 'false',
        onClick: function () { deskStore.toggle() },
        style: {
          width: 28, height: 28, padding: 0, border: 0, borderRadius: 8,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: open ? 'var(--dsh-fill-strong, rgba(128,128,128,0.16))' : 'transparent',
          cursor: 'pointer',
        },
      }, h('img', {
        src: GH_AVATAR, alt: '', draggable: false,
        style: { width: 21, height: 21, borderRadius: '50%', display: 'block' },
      }))
    }

    function GitHubDeskPanel(props) {
      var open = useDeskOpen()
      React.useEffect(function () {
        if (!open) return
        function onKey(e) { if (e.key === 'Escape') deskStore.set(false) }
        window.addEventListener('keydown', onKey)
        return function () { window.removeEventListener('keydown', onKey) }
      }, [open])
      if (!open) return null
      return h(React.Fragment, null,
        h('div', {
          onClick: function () { deskStore.set(false) },
          style: { position: 'fixed', inset: 0, zIndex: 70, background: 'transparent' },
        }),
        h('div', {
          style: {
            position: 'fixed', right: 24, bottom: 104, zIndex: 71,
            width: 420, maxHeight: '72vh', overflowY: 'auto',
            background: 'var(--dsh-surface, light-dark(#ffffff, #1f2023))',
    colorScheme: 'light dark',
    color: 'light-dark(#1b1b1b, #ececec)',
            border: '1px solid var(--dsh-border, light-dark(rgba(0,0,0,0.12), rgba(255,255,255,0.16)))',
            borderRadius: 14,
            boxShadow: '0 18px 50px light-dark(rgba(0,0,0,0.22), rgba(0,0,0,0.55))',
            padding: '10px 12px',
          },
        }, h(GitHubDesk, { startExpanded: true })))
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
