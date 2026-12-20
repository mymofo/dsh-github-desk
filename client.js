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
    var STYLE_TEXT = ".dsh-gd-btn{font:inherit;font-size:12px;font-weight:500;line-height:1.2;padding:7px 11px;border-radius:8px;border:1px solid transparent;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,opacity .15s;color:inherit;background:rgba(128,128,128,.13)}\n.dsh-gd-btn:hover:not(:disabled){background:rgba(128,128,128,.22)}\n.dsh-gd-btn:active:not(:disabled){transform:translateY(1px)}\n.dsh-gd-btn:focus-visible,.dsh-gd-input:focus-visible,.dsh-gd-select:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}\n.dsh-gd-btn:disabled{opacity:.5;cursor:default}\n.dsh-gd-btn.primary{background:#2f81f7;color:#fff}\n.dsh-gd-btn.primary:hover:not(:disabled){background:#1f6feb}\n.dsh-gd-btn.ghost{background:transparent;border-color:rgba(128,128,128,.3)}\n.dsh-gd-btn.ghost:hover:not(:disabled){background:rgba(128,128,128,.14)}\n.dsh-gd-btn.danger{background:transparent;color:light-dark(#cf222e,#ff7b72)}\n.dsh-gd-btn.danger:hover:not(:disabled){background:rgba(207,34,46,.12)}\n.dsh-gd-icon{--dsh-gd-icon-bg:transparent}\n.dsh-gd-icon:hover{--dsh-gd-icon-bg:rgba(128,128,128,.16)}\n.dsh-gd-icon[aria-expanded=true]{--dsh-gd-icon-bg:var(--dsh-fill-strong, rgba(128,128,128,.16))}\n.dsh-gd-icon:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}\n.dsh-gd-input,.dsh-gd-select{width:100%;box-sizing:border-box;font:inherit;font-size:12px;line-height:1.4;padding:7px 9px;border-radius:8px;border:1px solid rgba(128,128,128,.34);background:light-dark(rgba(255,255,255,.92),rgba(255,255,255,.045));color:inherit;transition:border-color .15s,box-shadow .15s}\n.dsh-gd-input:hover,.dsh-gd-select:hover{border-color:rgba(128,128,128,.55)}\n.dsh-gd-input:focus,.dsh-gd-select:focus{border-color:#2f81f7;box-shadow:0 0 0 3px rgba(47,129,247,.18);outline:none}\n.dsh-gd-input::placeholder{color:inherit;opacity:.42}\n.dsh-gd-input:disabled,.dsh-gd-select:disabled{opacity:.6}\n.dsh-gd-select{color-scheme:light dark;background-color:light-dark(#fff,#1f2023);appearance:none;text-align:left;cursor:pointer}\n.dsh-gd-repo-picker{position:relative}\n.dsh-gd-repo-trigger{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%}\n.dsh-gd-repo-trigger-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.dsh-gd-repo-chevron{flex:0 0 auto;opacity:.65;transition:transform .15s}\n.dsh-gd-repo-trigger[aria-expanded=\"true\"] .dsh-gd-repo-chevron{transform:rotate(180deg)}\n.dsh-gd-repo-popover{position:fixed;z-index:72;box-sizing:border-box;display:flex;flex-direction:column;border-radius:9px;border:1px solid rgba(128,128,128,.34);background:light-dark(#fff,#1f2023);color:light-dark(#1b1b1b,#ececec);box-shadow:0 8px 22px rgba(0,0,0,.22);overflow:hidden}\n.dsh-gd-repo-search{flex:0 0 auto;padding:3px 6px 2px}\n.dsh-gd-repo-search-input{min-height:32px;height:32px;padding:5px 9px}\n.dsh-gd-repo-menu{flex:1 1 auto;min-height:0;box-sizing:border-box;padding:2px 0;overflow-y:auto;overscroll-behavior:contain}\n.dsh-gd-repo-empty{padding:10px 9px;text-align:center;font-size:12px;opacity:.65}\n.dsh-gd-repo-option{display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;min-height:32px;padding:6px 9px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:12px;line-height:1.35;text-align:left;cursor:pointer}\n.dsh-gd-repo-option:hover,.dsh-gd-repo-option:focus-visible{background:rgba(128,128,128,.16);outline:none}\n.dsh-gd-repo-option[aria-selected=\"true\"]{background:rgba(47,129,247,.14);font-weight:600}\n.dsh-gd-repo-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.dsh-gd-repo-check{flex:0 0 auto;color:light-dark(#0969da,#58a6ff)}\n.dsh-gd-card{border:1px solid rgba(128,128,128,.22);border-radius:10px;padding:10px;background:light-dark(rgba(128,128,128,.045),rgba(255,255,255,.035))}\n.dsh-gd-label{font-size:11px;font-weight:600;opacity:.72;margin:10px 0 4px;letter-spacing:.01em}\n.dsh-gd-muted{font-size:11px;opacity:.62;line-height:1.5}\n.dsh-gd-link{color:light-dark(#0969da,#58a6ff);text-decoration:none}\n.dsh-gd-link:hover{text-decoration:underline}\n.dsh-gd-spin{width:14px;height:14px;border:2px solid rgba(128,128,128,.28);border-top-color:#2f81f7;border-radius:50%;animation:dsh-gd-spin .8s linear infinite;flex:0 0 auto;box-sizing:border-box}\n.dsh-gd-panel{animation:dsh-gd-in .14s ease-out}\n.dsh-gd-note{border-radius:9px;padding:8px 10px;font-size:11px;line-height:1.55;border:1px solid transparent}\n.dsh-gd-note.ok{background:rgba(46,160,67,.12);border-color:rgba(46,160,67,.25)}\n.dsh-gd-note.error{background:rgba(207,34,46,.10);border-color:rgba(207,34,46,.25)}\n.dsh-gd-note.info{background:rgba(47,129,247,.09);border-color:rgba(47,129,247,.22)}\n.dsh-gd-details{margin-top:6px}\n.dsh-gd-details summary{cursor:pointer;opacity:.8;user-select:none}\n.dsh-gd-details ul{margin:5px 0 0;padding-left:16px}\n.dsh-gd-details li{margin:2px 0;word-break:break-all}\n.dsh-gd-badge{font-size:10px;font-weight:600;padding:2px 6px;border-radius:999px;white-space:nowrap}\n.dsh-gd-badge.ok{background:rgba(46,160,67,.14);color:light-dark(#1a7f37,#3fb950)}\n@keyframes dsh-gd-spin{to{transform:rotate(360deg)}}\n@keyframes dsh-gd-in{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}\n@media (prefers-reduced-motion:reduce){.dsh-gd-panel{animation:none}}"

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
      opener: null,
      sessionId: '',
      inputActions: null,
      draft: '',
      receipt: null,
      revision: 0,
      subs: new Set(),
      emit: function () { deskStore.revision += 1; deskStore.subs.forEach(function (fn) { try { fn() } catch (e) {} }) },
      setOpen: function (value) {
        var next = Boolean(value)
        if (deskStore.open === next) return
        deskStore.open = next
        deskStore.emit()
        if (!next) {
          var opener = deskStore.opener
          deskStore.opener = null
          try { if (opener && typeof opener.focus === 'function') opener.focus() } catch (e) {}
        }
      },
      toggle: function (opener) {
        if (!deskStore.open && opener) deskStore.opener = opener
        deskStore.setOpen(!deskStore.open)
      },
      setIdentity: function (data) {
        var avatar = data && data.avatarData ? data.avatarData : ''
        var login = data && data.login ? data.login : ''
        if (deskStore.avatar === avatar && deskStore.login === login) return
        deskStore.avatar = avatar
        deskStore.login = login
        deskStore.emit()
      },
      bindSession: function (next) {
        var sessionId = next && typeof next.sessionId === 'string' ? next.sessionId : ''
        var inputActions = next && next.inputActions ? next.inputActions : null
        var draft = next && typeof next.draft === 'string' ? next.draft : ''
        var changed = false
        if (deskStore.sessionId !== sessionId) {
          deskStore.sessionId = sessionId
          deskStore.receipt = null
          changed = true
        }
        if (deskStore.inputActions !== inputActions) { deskStore.inputActions = inputActions; changed = true }
        if (deskStore.draft !== draft) { deskStore.draft = draft; changed = true }
        if (changed) deskStore.emit()
      },
      unbindSession: function (inputActions) {
        if (deskStore.inputActions !== inputActions) return
        deskStore.inputActions = null
        deskStore.draft = ''
        deskStore.receipt = null
        deskStore.emit()
      },
      setReceipt: function (receipt) {
        deskStore.receipt = receipt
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
    function useDeskRevision() {
      var pair = React.useState(deskStore.revision)
      var setRevision = pair[1]
      React.useEffect(function () { return deskStore.subscribe(function () { setRevision(deskStore.revision) }) }, [])
      return pair[0]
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

    var repoUidSeq = 0
    var directoryPickerRemote = null
    var ASSIST_SCOPES = [
      { id: 'github', title: 'GitHub 发布', desc: '审查改动与敏感文件，提交并创建 Release' },
      { id: 'npm', title: 'npm 发布', desc: '检查版本、登录状态与包内容，发布后验证结果' },
      { id: 'market', title: '插件市场上架', desc: '整理资料并提交市场 PR，跟踪审核', tag: '仅 DSH 插件' },
    ]
    var ASSIST_EMPTY_SCOPES = { github: false, npm: false, market: false }
    var ASSIST_KIND_LABEL = { 'dsh-plugin': 'DSH 插件', 'npm-package': 'npm 包', repo: 'Git 仓库' }
    var ASSIST_CSS = [
      '.dsh-gd-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;margin:2px 0 12px;border-radius:10px;background:light-dark(#f1f2f6,#17191d);border:1px solid light-dark(rgba(0,0,0,.06),rgba(255,255,255,.07))}',
      '.dsh-gd-tab{height:34px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:12.5px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;opacity:.68;transition:opacity .15s,background .15s}',
      '.dsh-gd-tab:hover{opacity:1}.dsh-gd-tab.active{opacity:1;background:var(--dsh-surface,light-dark(#fff,#24272c));box-shadow:0 1px 3px rgba(0,0,0,.18)}',
      '.dsh-gd-tab:disabled{opacity:.4;cursor:default}.dsh-gd-tab:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}',
      '.dsh-gd-tab-glyph{font-size:13px;line-height:1}',
      '.dsh-gd-assist-project{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px;border:1px solid light-dark(rgba(0,0,0,.08),rgba(255,255,255,.09));background:light-dark(rgba(128,128,128,.035),rgba(255,255,255,.025));margin-bottom:11px;min-width:0}',
      '.dsh-gd-assist-project-icon{width:30px;height:30px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;background:rgba(128,128,128,.12)}',
      '.dsh-gd-assist-project-main{flex:1;min-width:0}',
      '.dsh-gd-assist-project-name{font-weight:650;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;align-items:center;gap:5px}',
      '.dsh-gd-assist-project-version{font-size:10.5px;font-weight:500;opacity:.62;flex:0 0 auto}',
      '.dsh-gd-assist-project-sub{font-size:11px;opacity:.66;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsh-gd-assist-project-more{border:0;background:transparent;color:light-dark(#0969da,#58a6ff);font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;border-radius:6px;padding:4px 5px;flex:0 0 auto}',
      '.dsh-gd-assist-project-more:hover:not(:disabled){background:rgba(128,128,128,.12)}.dsh-gd-assist-project-more:disabled{opacity:.4;cursor:default}',
      '.dsh-gd-assist-project-more:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}',
      '.dsh-gd-assist-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:3px 0 7px;font-size:12px;font-weight:650}',
      '.dsh-gd-assist-head small{font-size:11px;font-weight:400;opacity:.58}',
      '.dsh-gd-assist-options{display:flex;flex-direction:column;gap:7px}',
      '.dsh-gd-assist-option{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;border:1px solid light-dark(rgba(0,0,0,.09),rgba(255,255,255,.1));background:light-dark(rgba(255,255,255,.5),rgba(255,255,255,.02));cursor:pointer;min-height:24px;box-sizing:border-box;transition:border-color .15s,background .15s}',
      '.dsh-gd-assist-option:hover{border-color:light-dark(rgba(0,0,0,.2),rgba(255,255,255,.22))}',
      '.dsh-gd-assist-option.on{border-color:light-dark(rgba(47,129,247,.62),rgba(88,166,255,.68));background:light-dark(rgba(47,129,247,.065),rgba(47,129,247,.13))}',
      '.dsh-gd-assist-option:focus-within{outline:2px solid #2f81f7;outline-offset:1px}',
      '.dsh-gd-assist-option.disabled{opacity:.72;cursor:default}',
      '.dsh-gd-scope-icon{width:28px;height:28px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;box-sizing:border-box;font-weight:800}',
      '.dsh-gd-scope-icon.github{background:rgba(47,129,247,.13);color:light-dark(#0969da,#58a6ff)}',
      '.dsh-gd-scope-icon.npm{background:rgba(203,56,55,.14);color:light-dark(#cb3837,#ff8e8a);font-size:10px;letter-spacing:-.2px;line-height:1}',
      '.dsh-gd-scope-icon.market{background:rgba(46,160,67,.13);color:light-dark(#1a7f37,#3fb950)}',
      '.dsh-gd-assist-copy{flex:1;min-width:0}',
      '.dsh-gd-assist-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12.5px;font-weight:650;line-height:1.35}',
      '.dsh-gd-assist-tag{font-size:9.5px;line-height:1.5;font-weight:600;padding:1px 6px;border-radius:5px;background:rgba(46,160,67,.14);color:light-dark(#1a7f37,#3fb950);white-space:nowrap}',
      '.dsh-gd-assist-tag.market-state{background:rgba(128,128,128,.14);color:inherit;opacity:.82}',
      '.dsh-gd-assist-tag.market-state.listed{background:rgba(46,160,67,.16);color:light-dark(#1a7f37,#3fb950);opacity:1}',
      '.dsh-gd-assist-tag.market-state.unknown{background:rgba(191,135,0,.16);color:light-dark(#9a6700,#d29922);opacity:1}',
      '.dsh-gd-assist-desc{font-size:11px;opacity:.68;line-height:1.5;margin-top:2px}',
      '.dsh-gd-assist-check{appearance:none;-webkit-appearance:none;position:relative;display:inline-block;width:24px;height:24px;min-width:24px;padding:0;margin:0;flex:0 0 24px;align-self:center;box-sizing:border-box;border-radius:7px;border:1.5px solid light-dark(rgba(0,0,0,.3),rgba(255,255,255,.38));background-color:light-dark(rgba(255,255,255,.9),rgba(255,255,255,.05));cursor:pointer;vertical-align:middle;transition:background-color .15s,border-color .15s,box-shadow .15s}',
      '.dsh-gd-assist-check:hover:not(:disabled){border-color:light-dark(#0969da,#79c0ff)}',
      '.dsh-gd-assist-check:checked{border-color:#2f81f7;background-color:#2f81f7;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27%3E%3Cpath d=%27M5.5 12.5l4.2 4.2L18.5 7.4%27 fill=%27none%27 stroke=%27white%27 stroke-width=%273%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:center;background-size:18px 18px;box-shadow:0 0 0 3px rgba(47,129,247,.14)}',
      '.dsh-gd-assist-check:disabled{cursor:default;opacity:.5;box-shadow:none}',
      '.dsh-gd-assist-check:focus-visible{outline:2px solid #2f81f7;outline-offset:2px}',
      '.dsh-gd-assist-retry{border:0;background:transparent;color:light-dark(#0969da,#58a6ff);font:inherit;font-size:11px;font-weight:600;cursor:pointer;padding:1px 5px;margin-left:4px;border-radius:4px;text-decoration:underline;text-underline-offset:2px}',
      '.dsh-gd-assist-retry:hover{background:rgba(47,129,247,.1)}.dsh-gd-assist-retry:focus-visible{outline:2px solid #2f81f7;outline-offset:1px}',
      '.dsh-gd-assist-rule{display:flex;align-items:flex-start;gap:6px;margin-top:10px;font-size:10.5px;line-height:1.55;opacity:.7}',
      '.dsh-gd-assist-rule b{font-weight:650;opacity:1;white-space:nowrap}',
      '.dsh-gd-assist-hint{margin-top:8px;font-size:11px;line-height:1.5;color:light-dark(#9a6700,#d29922)}',
      '.dsh-gd-assist-cta{width:100%;height:38px;display:flex;align-items:center;justify-content:center;gap:7px;margin-top:10px;border-radius:9px;font-weight:650;font-size:12.5px}',
      '.dsh-gd-assist-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:rgba(255,255,255,.22);font-size:11px;font-weight:700;line-height:1;box-sizing:border-box}',
      '.dsh-gd-receipt{margin-top:10px;padding:8px 10px;border-radius:9px;border:1px solid rgba(47,129,247,.3);background:rgba(47,129,247,.075);font-size:11px;line-height:1.55}',
      '.dsh-gd-receipt strong{display:block;font-size:11.5px;font-weight:650;margin-bottom:1px}',
      '.dsh-gd-btn.primary.dsh-gd-reset{background:#57606a;color:#fff}',
      '.dsh-gd-btn.primary.dsh-gd-reset:hover:not(:disabled){background:#424a53}',
      '.dsh-gd-dir-row{display:flex;align-items:stretch;gap:6px;min-width:0}',
      '.dsh-gd-dir-row>.dsh-gd-input{flex:1;min-width:0}',
      '.dsh-gd-dir-pick{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:0 0 auto;padding:0 10px;border-color:rgba(128,128,128,.3)}',
      '.dsh-gd-dir-pick svg{flex:0 0 auto}',
    ].join('\n')

    function assistIcon(id) {
      if (id === 'github') {
        return h('span', { className: 'dsh-gd-scope-icon github', 'aria-hidden': 'true' },
          h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'currentColor' },
            h('path', { d: 'M12 .7a11.3 11.3 0 0 0-3.57 22.03c.57.1.78-.25.78-.55v-2.15c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.65-1.25-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 .1.72 1.58 2.5 1.12.08-.78.39-1.32.71-1.62-2.5-.28-5.13-1.25-5.13-5.57 0-1.23.44-2.24 1.16-3.03-.12-.28-.5-1.43.11-2.98 0 0 .95-.3 3.1 1.16a10.8 10.8 0 0 1 5.65 0c2.15-1.46 3.1-1.16 3.1-1.16.61 1.55.23 2.7.11 2.98.72.79 1.16 1.8 1.16 3.03 0 4.33-2.63 5.29-5.14 5.57.4.35.76 1.03.76 2.08v3.09c0 .3.2.66.79.55A11.3 11.3 0 0 0 12 .7z' })))
      }
      if (id === 'npm') return h('span', { className: 'dsh-gd-scope-icon npm', 'aria-hidden': 'true' }, 'npm')
      return h('span', { className: 'dsh-gd-scope-icon market', 'aria-hidden': 'true' },
        h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' },
          h('path', { d: 'M4 9h16l-1 11H5L4 9Z' }),
          h('path', { d: 'M7 9V7a5 5 0 0 1 10 0v2' }),
          h('path', { d: 'M9 14h6' })))
    }

    function allowedScopesFor(kind) {
      if (kind === 'dsh-plugin') return ['github', 'npm', 'market']
      if (kind === 'npm-package') return ['github', 'npm']
      return ['github']
    }

    function folderNameOf(raw) {
      var value = String(raw || '').replace(/[\\/]+$/, '')
      var parts = value.split(/[\\/]/)
      return parts.length ? parts[parts.length - 1] : ''
    }

    // 目录名、包名和版本来自本地项目元数据，拼进对话委托前压成单行，避免伪造新的指令或授权项。
    function cleanDelegationText(value, maxLength) {
      var text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
      return maxLength > 0 ? text.slice(0, maxLength) : text
    }

    function targetRepoParts(value) {
      var text = String(value == null ? '' : value).trim()
      var parts = text.split('/')
      if (parts.length !== 2) return null
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] === '' || parts[i] === '.' || parts[i] === '..' || parts[i].length > 100 ||
          !/^[A-Za-z0-9_.-]+$/.test(parts[i])) return null
      }
      return parts
    }

    function buildDelegation(payload) {
      var scopes = Array.isArray(payload.scopes) ? payload.scopes : []
      var labels = ASSIST_SCOPES.filter(function (item) { return scopes.indexOf(item.id) >= 0 }).map(function (item) { return item.title })
      var dirText = cleanDelegationText(payload.dir, 4096)
      var repoText = cleanDelegationText(payload.repo, 256)
      var branchText = cleanDelegationText(payload.branch, 255)
      var nameText = cleanDelegationText(payload.name, 256)
      var versionText = cleanDelegationText(payload.version, 128)
      var lines = [
        '【GitHub 工作台 · 发布助手委托】',
        '请担任本次发布的引导助手：先在当前会话里做只读检查，用通俗中文向我说明现状、风险、拟执行的步骤和需要我确认或手工操作的事项；在我明确确认之前，不要执行任何会改变远端仓库、npm registry 或插件市场的动作。',
        '',
        '- 项目目录：' + dirText,
        '- GitHub 仓库：' + repoText,
        '- 目标分支：' + branchText,
        '- 项目类型：' + (ASSIST_KIND_LABEL[payload.kind] || '未识别'),
      ]
      if (nameText !== '') lines.push('- 包名与版本：' + nameText + (versionText !== '' ? '@' + versionText : '（未识别版本）'))
      lines.push('- 本次只授权的范围：' + labels.join('、'))
      lines.push('', '边界约束：只处理上面列出的范围，不要顺手扩展到未勾选的事项。')
      lines.push(
        '',
        '通用引导要求：',
        '1. 先说清楚“现在有什么、还缺什么、下一步由谁做”，一次只推进一个需要我确认的节点；不要因为我点了 AI 辅助就当作已经授权发布。',
        '2. 对首次使用的用户不要假设我懂命令、2FA、PAT 或 PR：先解释每一步的目的，再给可照做的操作；失败时说明可能原因和最小修复办法，不要盲目重试或绕过权限，也不要在我确认前声称成功。',
        '3. 凡是需要登录、密码、OTP、访问令牌或组织授权的操作，都由我本人在浏览器或本机终端完成；不要让我把密码、OTP、token 发到对话里，也不要写入项目文件、提交、日志或命令参数。'
      )
      if (scopes.indexOf('github') >= 0) {
        lines.push(
          '',
          'GitHub 发布（新用户逐项引导）：',
          '1. 先用通俗中文说明本地仓库到 GitHub 仓库的现状：远端仓库、默认分支和目标分支、工作区是否有未提交改动、待推送提交，以及是否涉及敏感文件。不要假设工作台登录就是系统 Git 登录。',
          '2. 解释两种连接不是一回事：GitHub 工作台的「已连接」只说明插件保存的 GitHub token 可用，不代表系统 Git 已登录。工作台 token 只用于插件调用 GitHub API，不会自动保存到 Git Credential Manager（GCM）。',
          '3. 需要把本机代码推到已连接的 GitHub 仓库时，首选工作台的手动推送：引导我打开「GitHub 工作台 → 手动推送」，填写项目目录后点击「推送到 GitHub」；工作台通过 API 提交文件，不使用系统 Git。也可以使用工作台已提供的 API。成功后说明 commit、分支和工作台回执。',
          '4. 不要执行 `git push`、`git pull`、`git fetch`、`git clone` 等可能调用系统 Git 凭据助手的命令，也不要为了本任务让我重新登录 GitHub。Windows 上 Git Credential Manager（GCM）弹出“Connect to GitHub / Sign in”是系统 Git 在要求登录，不是工作台失效。不要把工作台 token 写入或配置到 Git 凭据、remote URL、命令行参数、环境变量或 credential helper，也不要自动启动浏览器/设备登录弹窗。',
          '5. 只有当我明确要求改用系统 Git 命令行时：先说明系统 Git 需要单独认证，由我本人决定是否在终端或 GCM 官方入口登录，AI 不代填令牌、不替我点击登录；登录完成后由我明确确认，才可由我执行普通 git 命令。一次授权不自动扩展为全部 Git 操作。',
          '6. 遇到登录弹窗、权限不足、推送被拒或非快进分支：先停下来，不要反复重试或绕过权限。用通俗中文区分是工作台 token 失效、系统 Git 未登录、仓库权限不足还是分支保护，再给最小修复步骤；未经我确认不要声称推送成功。'
        )
      }
      if (scopes.indexOf('npm') >= 0) lines.push(
        '',
        'npm 发布（新用户逐项引导）：',
        '1. 先只读检查 npm 登录/令牌状态、当前 registry、目标包名是否可用、是否已有发布权限以及目标版本是否已存在。检查失败或未登录时先停下告诉我，不要凭猜测尝试发布。',
        '2. 如果我没有 npm 账号或登录/令牌不可用：请先停下，按我的情况给出官方入口和分步指引——到 npm 官网注册并验证邮箱、开启 2FA；在本机终端用交互式 npm login 完成浏览器/OTP 验证；或到 npm 官网创建最小权限的 granular access token 后由我在本机配置。OTP 只在本机终端或官网输入；完成后再让我告诉你，并做只读复核。',
        '3. 如果要用 scoped 包名（@scope/name）而没有该组织的发布权限，说明需要什么权限，让我联系组织管理员或改用我有权限的包名；不要擅自改包名、scope、private 字段或版本号。',
        '4. npm 同一版本不可覆盖：若目标版本已存在，立即停下并说明，不要自行升版本、重复发布或更换 registry。首次发布的新包以 registry 中实际的 dist-tags 和可访问的 tarball 为准；同步延迟时报告“待确认”，不要宣称成功或反复重发。',
        '5. 正式发布前必须再次展示包名、版本、将包含的文件/dry-run 摘要和要执行的命令，取得我的明确确认后再发布；npm 正式发布前必须再次取得我的明确确认。发布后核对 registry 版本、tarball 和 npm 页面；包括 2FA/OTP、首次发布和组织权限在内的登录授权始终由我本人完成。'
      )
      if (scopes.indexOf('market') >= 0) {
        lines.push(
          '',
          '插件市场上架（新用户逐项引导：从了解规则到提交后跟踪都要讲清楚；它是可选申请，由维护者人工审核，不代表提交就能收录）：',
          '1. 执行任何市场相关操作前，必须先查最新的插件市场目录（同时核对 npm 包名、插件显示名和仓库地址，注意目录和 npm 同步可能有延迟）：如果该插件已经上架，即使目录中的版本暂时落后，也不得按“新插件申请上架”流程重走一遍、重复提交 PR 或让维护者重复审核更新包；应告诉我已上架并继续按已授权范围发布验证。已上架后的新版本、README 和截图更新走自动同步，无需再次申请。只有确认尚未收录、且我再次明确确认后，才可按插件市场新投稿流程准备申请。若目录查询失败、超时或字段不全，则无法确认是否已收录。若无法确认是否已收录，不要假设未上架、不要提交市场申请，向我说明待确认并让我决定是否重新核对。',
          '2. 对确认未收录的新插件，先用通俗的话解释什么是插件市场 PR、fork、分支、CI 和人工审核，并带我对照当时最新的贡献指南逐项自查；不要直接投递一个不满足条件的仓库。至少要核对：这是真实可用的 DSH 插件而非占位或纯 README；package.json 正确声明 dsh.bundle 与对应插件的 cordis.patch.yml（只有 dsh.client 不能作为可安装插件上架）；仓库公开且创建已满 1 天、仍在维护；仓库已添加 dsh-plugin topic；有本项目 GitHub 仓库的 fork/PR 权限；如需用 npm 包展示版本/下载量，包要实际可安装且 repository 字段指回本仓库（npm 并不影响市场是否收录，未发 npm 时说明源码安装或 Release 预构建 tarball 等可选方案）。任何条件不满足，都要具体说清缺什么、怎么补；尤其仓库未满 1 天时告诉我现在不能投，满足后再继续，不要开无效 PR。',
          '3. 资料要按当时最新贡献指南准备：通常只需在插件市场仓库新增 data/plugins/<owner>__<repo>.yml（monorepo 子包用对应的 <owner>__<repo>--<子目录>.yml 或指南要求的 slug），写准确的 url、name（通常是 owner/repo，monorepo 为 owner/repo#子包名）、最贴近的 category、单行且以句点结尾的 description.en；中文描述可选；可选 icon 为 GitHub 托管位图；一般不要手填 npm 字段，不要修改生成的 README，也不要碰别人的条目。一个 PR 最多 3 条，通常只提交自己这一个插件。截图由自己仓库的 screenshots.json 声明（1–8 张、相对路径不越界、GitHub 托管图片），无需为此改市场仓库。若指南已更新，以最新要求为准。',
          '4. 提交前先向我展示准备写入的完整条目内容、目标市场仓库与分支、将要提交的文件、PR 标题/正文，以及自动检查与人工审核分别看什么。必须等我明确确认后才可以用我的 GitHub 身份 fork、建分支、提交或开 PR；若我还没有可用的 GitHub 登录或 PR 权限，先停下指导我在 GitHub 官网完成（密码、OTP、token 由我本人输入，不发到对话里）。不要擅自修改我的仓库设置、发 Release、改 package.json 或执行其他未授权动作。',
          '5. PR 打开不等于上架成功。提交后把 PR 链接和编号告诉我，并跟踪 CI、维护者反馈和合并状态：自动检查失败时先翻译成人话，再给最小修复，只改当前 PR 分支并在同一 PR 留一条说明，不要重开重复 PR 或刷评论；若被要求修改、被标记 held: author 或长时间等待，说明这是待处理而非已通过，并按当时指南协助补正。最终是否收录由维护者决定，不能保证过审或给出确定上线时间；合并后提醒我关注市场同步，仍有延迟时先标注待确认而不要重复申请。'
        )
      }
      return lines.join('\n')
    }

    // 仓库下拉层用 fixed 定位，脱离卡片的滚动容器。若仍用 absolute，展开的列表会计入
    // .dsh-gd-panel 的滚动溢出；桌面端出现经典滚动条后，卡片内容区会被瞬间挤窄。
    function repoPopoverGeometry(trigger) {
      var fallback = {
        position: 'fixed', left: 8, top: 8, width: 'min(360px, calc(100vw - 16px))', zIndex: 72,
      }
      var vw = typeof window !== 'undefined' ? Number(window.innerWidth) : NaN
      var vh = typeof window !== 'undefined' ? Number(window.innerHeight) : NaN
      var rect = null
      try {
        if (trigger && typeof trigger.getBoundingClientRect === 'function') rect = trigger.getBoundingClientRect()
      } catch (error) { rect = null }
      if (!(vw > 0 && vh > 0 && rect && rect.width > 0 && isFinite(rect.left) && isFinite(rect.top) && isFinite(rect.bottom))) return fallback
      var edge = 8
      var gap = 2
      var width = Math.min(rect.width, Math.max(0, vw - edge * 2))
      var left = Math.min(Math.max(edge, rect.left), Math.max(edge, vw - width - edge))
      var top = rect.bottom + gap
      var spaceBelow = vh - top - edge
      var spaceAbove = rect.top - gap - edge
      if (spaceBelow < 241 && spaceAbove > spaceBelow) {
        return { position: 'fixed', left: left, width: width, bottom: vh - rect.top + gap, maxHeight: Math.max(96, Math.min(245, spaceAbove)), zIndex: 72 }
      }
      return { position: 'fixed', left: left, width: width, top: top, maxHeight: Math.max(96, Math.min(245, spaceBelow)), zIndex: 72 }
    }

    function GitHubDesk(props) {
      var embedded = Boolean(props && props.embedded === true)
      var visible = !(props && props.visible === false)
      useDeskRevision()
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
      var repoOpenPair = React.useState(false)
      var repoOpen = repoOpenPair[0]
      var setRepoOpen = repoOpenPair[1]
      var repoActivePair = React.useState(0)
      var repoActive = repoActivePair[0]
      var setRepoActive = repoActivePair[1]
      var repoQueryPair = React.useState('')
      var repoQuery = repoQueryPair[0]
      var setRepoQuery = repoQueryPair[1]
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
      var pickingDirPair = React.useState(false)
      var pickingDir = pickingDirPair[0]
      var setPickingDir = pickingDirPair[1]
      var msgPair = React.useState('')
      var message = msgPair[0]
      var setMessage = msgPair[1]
      var busyPair = React.useState('')
      var busy = busyPair[0]
      var setBusy = busyPair[1]
      var notePair = React.useState(null)
      var note = notePair[0]
      var setNote = notePair[1]
      var viewPair = React.useState('manual')
      var view = viewPair[0]
      var setView = viewPair[1]
      var scopesPair = React.useState(ASSIST_EMPTY_SCOPES)
      var scopes = scopesPair[0]
      var setScopes = scopesPair[1]
      var projectPair = React.useState({ status: 'idle', kind: 'repo', name: '', version: '', exists: true })
      var project = projectPair[0]
      var setProject = projectPair[1]
      var marketPair = React.useState({ status: 'idle', forName: '', message: '', plugin: null })
      var market = marketPair[0]
      var setMarket = marketPair[1]
      var marketRetryPair = React.useState(0)
      var marketRetry = marketRetryPair[0]
      var setMarketRetry = marketRetryPair[1]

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
        if (next.hasToken) {
          if (next.tokenValid) writeCachedAvatar(next)
          deskStore.setIdentity({ avatarData: next.avatarData || '', login: next.login || '' })
        } else {
          clearCachedAvatar()
          deskStore.setIdentity({ avatarData: '', login: '' })
        }
      }

      function refreshStatus() {
        var seq = ++statusSeq.current
        return api('/github-desk/status', { timeoutMs: 12000 }).then(function (data) {
          if (seq !== statusSeq.current) return { stale: true, hasToken: false, tokenValid: false }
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
          if (seq !== statusSeq.current) return { stale: true, hasToken: false, tokenValid: false }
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
        setRepoOpen(false)
        setRepoQuery('')
        setBusy('repos')
        setNote(null)
        return api('/github-desk/repos', { timeoutMs: 25000 }).then(function (data) {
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
          setProject({ status: 'idle', kind: 'repo', name: '', version: '', exists: true })
          resetScopesFor('repo')
          return undefined
        }
        if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(target)) {
          setProject({ status: 'error', kind: 'repo', name: '', version: '', exists: false, message: '请填写本地目录的绝对路径' })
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
              exists: row.exists !== false,
            })
            resetScopesFor(kind)
          }).catch(function (error) {
            if (seq !== inspectSeq.current) return
            setProject({ status: 'error', kind: 'repo', name: '', version: '', exists: false, message: messageOf(error) })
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
          setRepoOpen(false)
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
        setRepoOpen(false)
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
        setScopes(ASSIST_EMPTY_SCOPES)
        setProject({ status: 'idle', kind: 'repo', name: '', version: '', exists: true })
        setMarket({ status: 'idle', forName: '', message: '', plugin: null })
        setNote(null)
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

      function switchView(next) {
        if (busy === 'push' || next === view) return
        setView(next)
        setRepoOpen(false)
        setNote(null)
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
        else if (settled && project.exists !== false && project.kind !== 'repo' && project.version === '') hint = 'package.json 没有 version；npm 发布前先补齐版本号。'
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
              scopeDesc = '市场已收录；新版本随 npm 发布自动同步，无需再次申请上架。'
              disabled = true
            } else if (marketRowState === 'unknown') {
              marketTag = '待核对'
              marketTone = ' market-state unknown'
              scopeDesc = '暂时无法确认是否已收录；为避免重复申请，已暂停选择。'
              disabled = true
            } else if (marketRowState === 'absent') {
              marketTag = '未收录'
              marketTone = ' market-state'
              scopeDesc = '目录暂未收录；AI 会先核对上架条件，再指导准备新申请，执行前仍会复核。'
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
          h('span', null, h('b', null, '先审查，再执行。 '), '新手上路先跟着 AI 的步骤做；GitHub 推送走工作台的手动推送，不会调用系统 Git，也不会弹出 Git 登录。npm 正式发布前仍需你确认。' + (allowed.indexOf('market') >= 0 ? '已上架插件不会重复申请上架。' : '市场上架由维护者审核。'))))

        if (hint !== '') out.push(h('div', { key: 'assist-hint', className: 'dsh-gd-assist-hint', role: 'status' }, hint))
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
            '等待 AI 先做只读检查；正式发布前仍由你确认，不会自动发布。'))
        }
        return out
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
            onChange: function (event) { setDir(event.target.value) },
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

        var actionBtnStyle = { padding: '8px 16px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }
        rows.push(h('div', { key: 'b2', style: { marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'nowrap' } },
          h('button', {
            type: 'button', className: 'dsh-gd-btn primary', onClick: push, disabled: busy !== '' || repo === '' || dir.trim() === '',
            style: actionBtnStyle,
          },
            busy === 'push' ? h('span', { className: 'dsh-gd-spin', style: { width: 12, height: 12, borderWidth: 1.5, borderTopColor: '#fff' } }) : null,
            busy === 'push' ? '推送中…' : '推送到 GitHub'),
          h('span', { className: 'dsh-gd-muted', style: { flex: '1 1 auto', minWidth: 0 } }, '不删除远端已有但本地没有的文件'),
          h('button', {
            type: 'button', className: 'dsh-gd-btn primary dsh-gd-reset', onClick: resetManualForm, disabled: busy !== '' || pickingDir,
            title: '清空手动推送表单（不影响 token 与登录状态）',
            style: Object.assign({}, actionBtnStyle, { flex: '0 0 auto', marginLeft: 'auto' }),
          }, '重置'),
        ))
        } else {
          rows = rows.concat(assistantRows())
        }
      }

      rows.push(h(NoteView, { key: 'note', note: note }))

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

    function GitHubDeskIcon(props) {
      var open = useDeskOpen()
      var avatar = useDeskAvatar()
      var sessionId = props && typeof props.sessionId === 'string' ? props.sessionId : ''
      var inputActions = props && props.inputActions ? props.inputActions : null
      var draft = ''
      var draftReader = props && typeof props.useInput === 'function' ? props.useInput : null
      if (draftReader !== null) {
        try {
          var value = draftReader(function (state) { return state && typeof state.draft === 'string' ? state.draft : '' })
          if (typeof value === 'string') draft = value
        } catch (error) { draft = '' }
      }
      React.useEffect(function () { deskStore.bindSession({ sessionId: sessionId, inputActions: inputActions, draft: draft }) }, [sessionId, inputActions, draft])
      React.useEffect(function () { return function () { deskStore.unbindSession(inputActions) } }, [inputActions])
      var brokenPair = React.useState(false)
      var broken = brokenPair[0]
      var setBroken = brokenPair[1]
      React.useEffect(function () { setBroken(false) }, [avatar])
      var src = (!broken && avatar) ? avatar : GH_AVATAR
      return h('button', {
        type: 'button', className: 'dsh-gd-icon', title: 'GitHub 工作台',
        'aria-label': '打开 GitHub 工作台', 'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'dsh-github-desk-panel',
        onClick: function (event) { deskStore.toggle(event && event.currentTarget ? event.currentTarget : null) },
        style: {
          width: 28, height: 28, padding: 0, border: 0, borderRadius: 8,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: 'var(--dsh-gd-icon-bg, transparent)',
          cursor: 'pointer', transition: 'background .15s',
        },
      }, h('img', {
        src: src, alt: '', draggable: false, onError: function () { if (avatar) setBroken(true) },
        style: { width: 21, height: 21, borderRadius: '50%', display: 'block', objectFit: 'cover' },
      }))
    }

    // 大屏桌面端把浮层锚定到输入框工具栏里的头像按钮：卡片左下角与头像左边缘对齐，
    // 底边停在头像上方，而不是固定在视口右侧。窗口变化时重新计算，窄屏则自动收回视口内。
    function panelGeometry(opener) {
      var fallback = {
        right: 'clamp(8px, 2.5vw, 24px)', bottom: 'clamp(76px, 12vh, 104px)',
        width: 'min(440px, calc(100vw - 16px))', maxHeight: 'min(78vh, calc(100vh - 110px))',
      }
      var vw = typeof window !== 'undefined' ? Number(window.innerWidth) : NaN
      var vh = typeof window !== 'undefined' ? Number(window.innerHeight) : NaN
      var rect = null
      try {
        if (opener && typeof opener.getBoundingClientRect === 'function') rect = opener.getBoundingClientRect()
      } catch (error) { rect = null }
      if (!(vw > 0 && vh > 0 && rect && rect.width > 0 && rect.height > 0 &&
        isFinite(rect.left) && isFinite(rect.top))) return fallback
      var gap = 8
      var edge = 8
      var width = Math.min(440, Math.max(0, vw - edge * 2))
      var left = Math.min(Math.max(edge, rect.left), Math.max(edge, vw - width - edge))
      var bottom = Math.max(edge, vh - rect.top + gap)
      var available = rect.top - gap - edge
      if (!(available >= 160)) return fallback
      return { left: left, bottom: bottom, width: width, maxHeight: Math.max(120, Math.min(vh * 0.78, available)) }
    }

    function GitHubDeskPanel() {
      var open = useDeskOpen()
      var headerAvatar = useDeskAvatar()
      var closeRef = React.useRef(null)
      // 第一次打开后才挂载工作台；之后关闭只隐藏，保留已选仓库、分支、目录、
      // 发布助手页签和勾选范围，不在重开时重复查状态 / 仓库 / 预检。
      var mountedRef = React.useRef(false)
      if (open) mountedRef.current = true
      var setGeometry = React.useState(0)[1]
      React.useEffect(function () {
        if (!open) return
        function onKey(event) { if (event.key === 'Escape') deskStore.setOpen(false) }
        window.addEventListener('keydown', onKey)
        var timer = setTimeout(function () { if (closeRef.current && closeRef.current.focus) closeRef.current.focus() }, 0)
        return function () { window.removeEventListener('keydown', onKey); clearTimeout(timer) }
      }, [open])
      React.useEffect(function () {
        if (!open) return
        var queuedFrame = 0
        var settleFrames = 0
        function update() { setGeometry(function (value) { return value + 1 }) }
        // 宿主切换窗口大小/进入全屏时可能先触发一次 resize，排版要到下一帧才稳定；
        // 立刻重算一次，随后再连续校正几帧，避免浮层停在宿主的过渡位置。
        function followLayout() {
          queuedFrame = 0
          update()
          if (settleFrames > 0) {
            settleFrames -= 1
            queuedFrame = window.requestAnimationFrame(followLayout)
          }
        }
        function scheduleUpdate() {
          update()
          settleFrames = 4
          if (queuedFrame || !window.requestAnimationFrame) return
          queuedFrame = window.requestAnimationFrame(followLayout)
        }
        window.addEventListener('resize', scheduleUpdate)
        window.addEventListener('orientationchange', scheduleUpdate)
        window.addEventListener('scroll', update)
        var observer = null
        var opener = deskStore.opener
        try {
          if (typeof ResizeObserver === 'function' && opener) {
            observer = new ResizeObserver(update)
            observer.observe(opener)
            if (document && document.documentElement) observer.observe(document.documentElement)
            if (opener.closest) {
              var card = opener.closest('[class*="card"]')
              if (card) observer.observe(card)
            }
          }
        } catch (error) { observer = null }
        return function () {
          window.removeEventListener('resize', update)
          window.removeEventListener('orientationchange', scheduleUpdate)
          window.removeEventListener('scroll', update)
          if (observer) observer.disconnect()
          if (queuedFrame && window.cancelAnimationFrame) window.cancelAnimationFrame(queuedFrame)
        }
      }, [open])
      if (!mountedRef.current) return null
      return h(React.Fragment, null,
        h('style', { key: 'dsh-gd-style' }, STYLE_TEXT + '\n' + ASSIST_CSS),
        open ? h('div', { key: 'backdrop', onClick: function () { deskStore.setOpen(false) }, style: { position: 'fixed', inset: 0, zIndex: 70, background: 'transparent' } }) : null,
        h('div', {
          id: 'dsh-github-desk-panel', key: 'panel', className: 'dsh-gd-panel', role: open ? 'dialog' : undefined,
          'aria-modal': open ? 'false' : undefined, 'aria-label': 'GitHub 工作台', tabIndex: open ? -1 : undefined,
          hidden: !open, 'aria-hidden': open ? undefined : 'true',
          style: Object.assign(panelGeometry(deskStore.opener), {
            position: 'fixed', zIndex: 71, overflowY: 'auto', overscrollBehavior: 'contain',
            boxSizing: 'border-box', padding: '13px 14px 14px', borderRadius: 16,
            background: 'var(--dsh-surface, light-dark(#ffffff, #1f2023))',
            color: 'var(--dsh-text, light-dark(#1b1b1b, #ececec))', colorScheme: 'light dark',
            border: '1px solid var(--dsh-border, light-dark(rgba(0,0,0,0.12), rgba(255,255,255,0.16)))',
            boxShadow: '0 20px 60px light-dark(rgba(0,0,0,0.20), rgba(0,0,0,0.60)), 0 0 0 1px rgba(128,128,128,0.08)',
            fontSize: 12, lineHeight: 1.5,
          }, open ? null : { display: 'none' }),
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
          h(GitHubDesk, { embedded: true, visible: open }),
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
      inject: ['slots', 'remote', 'remote.directoryPicker'],
      apply: function (ctx) {
        directoryPickerRemote = ctx.remote && ctx.remote.directoryPicker ? ctx.remote.directoryPicker : null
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
