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
      var skipped = Array.isArray(note.details) ? note.details.filter(function (x) { return x && x.path }) : []
      var failed = Array.isArray(note.failed) ? note.failed.filter(function (x) { return x && x.path }) : []
      function detailList(list) {
        return [
          h('ul', { key: 'list' }, list.slice(0, 30).map(function (item, i) {
            return h('li', { key: i }, h('span', { style: { opacity: 0.85 } }, item.path), item.reason ? ' — ' + item.reason : '')
          })),
          list.length > 30 ? h('div', { key: 'more', className: 'dsh-gd-muted', style: { marginTop: 4 } }, '仅列出前 30 项，共 ' + list.length + ' 项') : null,
        ]
      }
      return h('div', {
        className: 'dsh-gd-note ' + (note.kind || 'info'),
        style: { marginTop: 10 },
        role: note.kind === 'error' ? 'alert' : 'status',
      },
        h('div', null,
          note.text,
          note.url ? h('a', { href: note.url, target: '_blank', rel: 'noreferrer', className: 'dsh-gd-link', style: { marginLeft: 8 } }, '打开提交 ↗') : null,
        ),
        typeof note.hint === 'string' && note.hint !== '' ? h('div', { key: 'hint', className: 'dsh-gd-note-hint', style: { marginTop: 5 } }, note.hint) : null,
        skipped.length > 0 ? h('details', { key: 'not-included', className: 'dsh-gd-details' },
          h('summary', null, '查看未包含说明（' + skipped.length + '）'),
          h('div', { className: 'dsh-gd-muted', style: { margin: '3px 0' } }, '这些是发布前主动排除或未读取的内容，不是上传失败。'),
          detailList(skipped),
        ) : null,
        failed.length > 0 ? h('details', { key: 'failed', className: 'dsh-gd-details', open: note.kind === 'error' },
          h('summary', null, '查看失败明细（' + failed.length + '）'),
          detailList(failed),
        ) : null,
        typeof note.onRetry === 'function' ? h('div', { key: 'actions', style: { marginTop: 7, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('button', {
            type: 'button', className: 'dsh-gd-btn ghost dsh-gd-retry', disabled: Boolean(props.locked), onClick: note.onRetry,
            style: { fontWeight: 600 },
          }, note.retryLabel || '重试推送'),
          h('span', { className: 'dsh-gd-muted' }, note.retryNote || '只重试当前这次推送，不会重置登录状态或仓库选择。')
        ) : null,
      )
    }

