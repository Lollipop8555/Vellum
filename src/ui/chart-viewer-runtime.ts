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
  var SVG_NS = 'http://www.w3.org/2000/svg'
  var XHTML_NS = 'http://www.w3.org/1999/xhtml'
  // 图表样式一部分来自页面 CSS（分支标签、甘特网格、深色 sankey 混合），
  // 独立 SVG 带不走页面样式表，导出时按当前计算样式写成内联样式。
  var EXPORT_PAINT_PROPS = [
    'color',
    'fill',
    'stroke',
    'stroke-width',
    'font-family',
    'font-size',
    'font-weight',
    'line-height',
    'mix-blend-mode',
  ]
  var EXPORT_LAYOUT_PROPS = [
    'display',
    'flex-direction',
    'flex-wrap',
    'align-items',
    'justify-content',
    'gap',
    'box-sizing',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-top',
    'border-right',
    'border-bottom',
    'border-left',
    'border-radius',
    'white-space',
  ]
  var EXPORT_STYLE_SELECTOR =
    '.git-branch-tag-inline, .git-branch-tag-border, .git-branch-tag-text, ' +
    '.git-branch-tag-legend-wrap, .git-branch-tag-legend, .git-branch-tag-legend-row, ' +
    '.git-branch-tag-legend-name, .git-branch-tag-legend-pill, .grid .tick line, .link'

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

  function parseViewBox(svg) {
    var values = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
    if (values.length !== 4) return null
    for (var i = 0; i < values.length; i += 1) {
      if (!isFinite(values[i])) return null
    }
    if (!(values[2] > 0 && values[3] > 0)) return null
    return { x: values[0], y: values[1], width: values[2], height: values[3] }
  }

  function numericLength(value) {
    if (!value || /%/.test(value)) return 0
    var num = parseFloat(value)
    return isFinite(num) && num > 0 ? num : 0
  }

  function exportBox(svg) {
    var box = parseViewBox(svg)
    if (box) return box
    var width = numericLength(svg.getAttribute('width'))
    var height = numericLength(svg.getAttribute('height'))
    if (!(width > 0 && height > 0)) {
      var rect = svg.getBoundingClientRect()
      width = rect.width
      height = rect.height
    }
    if (!(width > 0 && height > 0)) return null
    return { x: 0, y: 0, width: width, height: height }
  }

  function exportBackdrop(viewer) {
    var node = viewer
    while (node && node.nodeType === 1) {
      var bg = getComputedStyle(node).backgroundColor
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return bg
      node = node.parentElement
    }
    return '#ffffff'
  }

  function inlineChartStyles(source, clone) {
    if (!source.isConnected) return
    var live = source.querySelectorAll(EXPORT_STYLE_SELECTOR)
    var copies = clone.querySelectorAll(EXPORT_STYLE_SELECTOR)
    if (live.length !== copies.length) return
    for (var i = 0; i < live.length; i += 1) {
      var computed = getComputedStyle(live[i])
      var target = copies[i]
      if (!target || !target.style) continue
      var props = EXPORT_PAINT_PROPS
      if (live[i].namespaceURI === XHTML_NS) props = props.concat(EXPORT_LAYOUT_PROPS)
      for (var j = 0; j < props.length; j += 1) {
        var value = computed.getPropertyValue(props[j])
        if (value) target.style.setProperty(props[j], value)
      }
    }
  }

  function buildSvgFile(source, viewer) {
    var box = exportBox(source)
    if (!box) return null
    var clone = source.cloneNode(true)
    inlineChartStyles(source, clone)
    clone.setAttribute('xmlns', SVG_NS)
    if (!clone.hasAttribute('viewBox')) {
      clone.setAttribute('viewBox', '0 0 ' + box.width + ' ' + box.height)
    }
    clone.setAttribute('width', String(Math.ceil(box.width)))
    clone.setAttribute('height', String(Math.ceil(box.height)))
    // 底色：深色主题的文字是浅色，没有底色的 SVG 在白色查看器里会看不清
    var backdrop = document.createElementNS(SVG_NS, 'rect')
    backdrop.setAttribute('x', String(box.x))
    backdrop.setAttribute('y', String(box.y))
    backdrop.setAttribute('width', String(box.width))
    backdrop.setAttribute('height', String(box.height))
    backdrop.setAttribute('fill', exportBackdrop(viewer))
    clone.insertBefore(backdrop, clone.firstChild)
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone)
  }

  function decodeSvgSource(src) {
    var match = /^data:image\/svg\+xml([^,]*),(.*)$/i.exec(src)
    if (!match) return null
    var text
    try {
      if (/;base64/i.test(match[1])) {
        var binary = atob(match[2])
        var bytes = new Uint8Array(binary.length)
        for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
        text = new TextDecoder('utf-8').decode(bytes)
      } else {
        text = decodeURIComponent(match[2])
      }
    } catch (err) {
      return null
    }
    var doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    if (!doc || !doc.documentElement || doc.documentElement.tagName.toLowerCase() !== 'svg') {
      return null
    }
    if (doc.querySelector('parsererror')) return null
    return doc.documentElement
  }

  function triggerDownload(text, fileName) {
    var blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' })
    var url = URL.createObjectURL(blob)
    var link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(function () {
      URL.revokeObjectURL(url)
    }, 4000)
  }

  function downloadChart(viewer, stage) {
    var source = stage.querySelector('svg')
    if (!source) {
      var img = stage.querySelector('img')
      if (img) source = decodeSvgSource(img.getAttribute('src') || '')
    }
    if (!source) return
    var text = buildSvgFile(source, viewer)
    if (!text) return
    var base = (viewer.dataset.chartFile || 'chart')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
    base = base.replace(/\.svg$/i, '') || 'chart'
    triggerDownload(text, base + '.svg')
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
      } else if (action === 'download') {
        downloadChart(viewer, stage)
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
