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
              ref: closeRef, type: 'button', className: 'dsh-gd-btn ghost dsh-gd-close', 'aria-label': '关闭 GitHub 工作台', title: '关闭（Esc）',
              onClick: function () { deskStore.setOpen(false) },
              style: { width: 28, height: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 },
            },
              h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', 'aria-hidden': 'true' },
                h('path', { d: 'M6 6l12 12M18 6L6 18' }))),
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
