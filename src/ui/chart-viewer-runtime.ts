// @ts-nocheck
/*
 * 纯浏览器 JS：既作为应用模块执行，也会被原样内联进导出的单文件 HTML。
 * 因此这里不写 TypeScript 语法，也不依赖打包器注入的辅助函数。
 */
;(function () {
  if (globalThis.VellumChartViewer) return

  var MIN_SCALE = 0.25
  var MAX_SCALE = 5
  var globalBound = false

  function clamp(value) {
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
  }

  function bindGlobalEvents() {
    if (globalBound) return
    globalBound = true

    window.addEventListener('resize', function () {
      var viewers = document.querySelectorAll('.chart-viewer')
      for (var i = 0; i < viewers.length; i += 1) {
        if (typeof viewers[i]._chartResize === 'function') viewers[i]._chartResize()
      }
    })

    document.addEventListener(
      'keydown',
      function (event) {
        if (event.key !== 'Escape') return
        var open = document.querySelector('.chart-viewer.is-fullscreen')
        if (!open || typeof open._chartExit !== 'function') return
        event.preventDefault()
        event.stopPropagation()
        open._chartExit()
      },
      true,
    )
  }

  function initViewer(viewer) {
    if (viewer.dataset.chartReady === '1') return
    var viewport = viewer.querySelector('.chart-viewport')
    var canvas = viewer.querySelector('.chart-canvas')
    var stage = viewer.querySelector('.chart-stage')
    var scaleLabel = viewer.querySelector('[data-chart-scale]')
    var fullscreenBtn = viewer.querySelector('[data-chart-action="fullscreen"]')
    if (!viewport || !canvas || !stage) return
    viewer.dataset.chartReady = '1'

    var scale = 1
    var baseW = 1
    var baseH = 1
    var dragging = false
    var moved = false
    var startX = 0
    var startY = 0
    var startLeft = 0
    var startTop = 0
    var pointerId = null

    function isFullscreen() {
      return viewer.classList.contains('is-fullscreen')
    }

    function computeInlineBase() {
      canvas.style.width = '100%'
      canvas.style.height = ''
      stage.style.width = ''
      stage.style.maxWidth = '100%'
      baseW = Math.max(1, stage.offsetWidth)
      baseH = Math.max(1, stage.offsetHeight)
      // 锁定布局宽度，后续缩放只改 transform 与画布占位，不会再反推并放大基准尺寸
      stage.style.width = baseW + 'px'
      stage.style.maxWidth = 'none'
    }

    function computeFullBase() {
      canvas.style.width = '100%'
      canvas.style.height = ''
      stage.style.width = ''
      stage.style.maxWidth = 'none'
      baseW = Math.max(1, stage.offsetWidth)
      baseH = Math.max(1, stage.offsetHeight)
      stage.style.width = baseW + 'px'
    }

    function apply() {
      stage.style.transform = 'scale(' + scale + ')'
      canvas.style.width = Math.max(1, Math.round(baseW * scale)) + 'px'
      canvas.style.height = Math.max(1, Math.round(baseH * scale)) + 'px'
      if (scaleLabel) scaleLabel.textContent = Math.round(scale * 100) + '%'
    }

    function zoomTo(next) {
      var centerX = (viewport.scrollLeft + viewport.clientWidth / 2) / scale
      var centerY = (viewport.scrollTop + viewport.clientHeight / 2) / scale
      scale = clamp(next)
      apply()
      viewport.scrollLeft = Math.max(0, centerX * scale - viewport.clientWidth / 2)
      viewport.scrollTop = Math.max(0, centerY * scale - viewport.clientHeight / 2)
    }

    function reset() {
      scale = 1
      apply()
      viewport.scrollLeft = 0
      viewport.scrollTop = 0
    }

    function fitToViewport() {
      var availW = Math.max(1, viewport.clientWidth)
      var availH = Math.max(1, viewport.clientHeight)
      scale = clamp(Math.min(1, availW / baseW, availH / baseH))
      apply()
      viewport.scrollLeft = 0
      viewport.scrollTop = 0
    }

    function setFullscreen(on) {
      viewer.classList.toggle('is-fullscreen', on)
      document.documentElement.classList.toggle('chart-fullscreen-open', on)
      if (fullscreenBtn) fullscreenBtn.setAttribute('aria-pressed', String(on))
      if (on) {
        requestAnimationFrame(function () {
          computeFullBase()
          fitToViewport()
        })
      } else {
        requestAnimationFrame(function () {
          computeInlineBase()
          reset()
        })
      }
    }

    computeInlineBase()
    apply()

    viewer.addEventListener('click', function (event) {
      var button = event.target && event.target.closest && event.target.closest('[data-chart-action]')
      if (!button || !viewer.contains(button)) return
      event.preventDefault()
      event.stopPropagation()
      var action = button.getAttribute('data-chart-action')
      if (action === 'in') zoomTo(scale * 1.25)
      else if (action === 'out') zoomTo(scale / 1.25)
      else if (action === 'fit') {
        if (isFullscreen()) {
          computeFullBase()
          fitToViewport()
        } else {
          computeInlineBase()
          reset()
        }
      } else if (action === 'fullscreen') {
        setFullscreen(!isFullscreen())
      }
    })

    viewport.addEventListener(
      'wheel',
      function (event) {
        if (!(event.ctrlKey || event.metaKey || isFullscreen())) return
        event.preventDefault()
        var factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
        zoomTo(scale * factor)
      },
      { passive: false },
    )

    viewport.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) return
      if (event.target && event.target.closest && event.target.closest('[data-chart-action]')) return
      dragging = true
      moved = false
      startX = event.clientX
      startY = event.clientY
      startLeft = viewport.scrollLeft
      startTop = viewport.scrollTop
      pointerId = event.pointerId
    })

    viewport.addEventListener('pointermove', function (event) {
      if (!dragging) return
      var dx = event.clientX - startX
      var dy = event.clientY - startY
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
      if (!moved) {
        moved = true
        try {
          viewport.setPointerCapture(pointerId)
        } catch (err) {
          /* 某些嵌入环境不支持 pointer capture，滚动平移仍可继续 */
        }
        viewport.classList.add('is-dragging')
      }
      viewport.scrollLeft = startLeft - dx
      viewport.scrollTop = startTop - dy
      event.preventDefault()
    })

    function endDrag() {
      if (!dragging) return
      dragging = false
      viewport.classList.remove('is-dragging')
      if (pointerId !== null) {
        try {
          viewport.releasePointerCapture(pointerId)
        } catch (err) {
          /* 同上 */
        }
      }
      pointerId = null
    }

    viewport.addEventListener('pointerup', endDrag)
    viewport.addEventListener('pointercancel', endDrag)
    viewport.addEventListener(
      'click',
      function (event) {
        if (!moved) return
        moved = false
        event.preventDefault()
        event.stopPropagation()
      },
      true,
    )

    viewer._chartResize = function () {
      if (isFullscreen()) {
        computeFullBase()
        fitToViewport()
      } else {
        var current = scale
        computeInlineBase()
        scale = current
        apply()
      }
    }
    viewer._chartExit = function () {
      setFullscreen(false)
    }
    bindGlobalEvents()
  }

  function init(root) {
    if (!root || !root.querySelectorAll) return
    var viewers = root.querySelectorAll('.chart-viewer')
    for (var i = 0; i < viewers.length; i += 1) initViewer(viewers[i])
  }

  globalThis.VellumChartViewer = { init: init }
})()
