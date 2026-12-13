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
      background: 'Canvas',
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

    function GitHubDesk() {
      var statusPair = React.useState({ loading: true, hasToken: false, login: '', avatar: '', error: null })
      var status = statusPair[0]
      var setStatus = statusPair[1]

      var avatarBrokenPair = React.useState(false)
      var avatarBroken = avatarBrokenPair[0]
      var setAvatarBroken = avatarBrokenPair[1]

      var expandPair = React.useState(false)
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

      var avatarSrc = status.avatarData || status.avatar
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
            background: 'Canvas',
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
              style: inputStyle,
            }, [h('option', { key: 'none', value: '' }, '— 选择仓库 —')].concat(repos.map(function (row) {
              return h('option', { key: row.fullName, value: row.fullName }, row.fullName + (row.private ? '（私有）' : ''))
            }))))
          } else if (busy !== 'repos') {
            rows.push(h('div', { key: 'norepo', style: { fontSize: 11, opacity: 0.7, marginTop: 6 } }, '还没有仓库列表，点「刷新仓库」拉一次。'))
          }

          rows.push(h(Label, { key: 'l3', text: '本地目录（绝对路径，文件 ≤5MB，自动跳过 .git / node_modules）' }))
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
        mount(ctx, 'conversation.input.dock', {
          name: 'conversation.input.dock',
          id: 'github-desk-bar',
          order: 60,
        }, GitHubDesk)
      },
    }

    return plugin
  },
})
