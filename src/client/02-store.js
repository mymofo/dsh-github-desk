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
        var changed = false
        if (deskStore.sessionId !== sessionId) {
          deskStore.sessionId = sessionId
          deskStore.receipt = null
          changed = true
        }
        if (deskStore.inputActions !== inputActions) { deskStore.inputActions = inputActions; changed = true }
        if (changed) deskStore.emit()
      },
      unbindSession: function (inputActions) {
        if (deskStore.inputActions !== inputActions) return
        deskStore.inputActions = null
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
      var [open, setOpen] = React.useState(deskStore.open)
      React.useEffect(function () { return deskStore.subscribe(function () { setOpen(deskStore.open) }) }, [])
      return open
    }
    function useDeskAvatar() {
      var [avatar, setAvatar] = React.useState(deskStore.avatar)
      React.useEffect(function () { return deskStore.subscribe(function () { setAvatar(deskStore.avatar) }) }, [])
      return avatar
    }
    function useDeskRevision() {
      var [, setRevision] = React.useState(deskStore.revision)
      React.useEffect(function () { return deskStore.subscribe(function () { setRevision(deskStore.revision) }) }, [])
    }

