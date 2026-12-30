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

