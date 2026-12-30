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

