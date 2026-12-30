    function GitHubDeskIcon(props) {
      var open = useDeskOpen()
      var avatar = useDeskAvatar()
      var sessionId = props && typeof props.sessionId === 'string' ? props.sessionId : ''
      var inputActions = props && props.inputActions ? props.inputActions : null
      React.useEffect(function () { deskStore.bindSession({ sessionId: sessionId, inputActions: inputActions }) }, [sessionId, inputActions])
      React.useEffect(function () { return function () { deskStore.unbindSession(inputActions) } }, [inputActions])
      var [broken, setBroken] = React.useState(false)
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
        style: { width: 18, height: 18, borderRadius: '50%', display: 'block', objectFit: 'cover' },
      }))
    }

