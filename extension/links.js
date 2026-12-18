// 提取表格单元格文本中的 http/https 链接，通过 Shadow DOM 精简展示且不改动原 DOM 文本以保证导出功能。
function startTableLinks() {
  const URL_PATTERN = /https?:\/\/[^\s<>"'`\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/g
  const INTERACTIVE_OR_MEDIA =
    'a, button, input, select, textarea, img, svg, video, canvas, [contenteditable]'
  const LINK_STYLE = `
    :host {
      font-size: 13px;
      line-height: 1.4;
      color: #1959cc;
    }
    .qn-links-wrap {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    a {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border: 1px solid #b6cef8;
      border-radius: 4px;
      background: #eff5ff;
      color: #1959cc;
      font-size: 12px;
      line-height: 1.5;
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
    }
    a:hover {
      background: #dfeaff;
      border-color: #77a5fa;
      color: #134da6;
    }
  `
  const processed = new WeakMap()
  let rafId = 0

  // 剥离链接末尾常见的非 URL 标点及未成对闭合括号，保留 URL 自身合法的成对括号。
  function trimTrailing(raw) {
    let candidate = raw
    const pairs = { ')': '(', ']': '[', '}': '{' }
    while (candidate.length > 0) {
      const cleaned = candidate.replace(/[.,;:!?]+$/, '')
      if (cleaned !== candidate) {
        candidate = cleaned
        continue
      }
      const last = candidate[candidate.length - 1]
      const open = pairs[last]
      if (!open) break
      const openCount = candidate.split(open).length - 1
      const closeCount = candidate.split(last).length - 1
      if (closeCount > openCount) {
        candidate = candidate.slice(0, -1)
        continue
      }
      break
    }
    return candidate
  }

  function extractUrls(text) {
    if (!text || (!text.includes('http://') && !text.includes('https://'))) return []
    const matches = text.match(URL_PATTERN)
    if (!matches) return []
    const seen = new Set()
    const urls = []
    for (const raw of matches) {
      const candidate = trimTrailing(raw)
      if (!candidate) continue
      try {
        const parsed = new URL(candidate)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
        const href = parsed.href
        if (seen.has(href)) continue
        seen.add(href)
        urls.push(href)
      } catch {
        // 忽略无法构成合法 URL 的片段
      }
    }
    return urls
  }

  function findHost(cell) {
    for (const child of cell.children) {
      if (child.classList.contains('qn-links-host')) return child
    }
    return null
  }

  function cleanupCell(cell) {
    delete cell.dataset.qnLinks
    const host = findHost(cell)
    if (host) host.remove()
    processed.delete(cell)
  }

  function renderLinks(cell, text, urls) {
    let host = findHost(cell)
    if (!host) {
      host = document.createElement('span')
      host.className = 'qn-links-host'
      host.attachShadow({ mode: 'open' })
      cell.append(host)
    }
    host.title = text
    const shadow = host.shadowRoot
    const style = document.createElement('style')
    style.textContent = LINK_STYLE
    const wrap = document.createElement('span')
    wrap.className = 'qn-links-wrap'
    urls.forEach((href, index) => {
      const anchor = document.createElement('a')
      anchor.href = href
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
      anchor.title = href
      anchor.textContent = `链接 ${index + 1}`
      // 阻止事件冒泡到表格行，避免点击链接时误触发行选中或编辑态。
      anchor.addEventListener('click', (event) => event.stopPropagation())
      wrap.append(anchor)
    })
    shadow.replaceChildren(style, wrap)
    cell.dataset.qnLinks = '1'
    processed.set(cell, text)
  }

  function resolveTarget(td) {
    const wrappers = td.querySelectorAll('.next-table-cell-wrapper')
    for (const wrapper of wrappers) {
      if (wrapper.closest('td') === td) return wrapper
    }
    return td
  }

  function isSkippedCell(cell) {
    if (cell.isContentEditable || cell.matches('[contenteditable]')) return true
    return Boolean(cell.querySelector(INTERACTIVE_OR_MEDIA))
  }

  function scan() {
    rafId = 0
    const cells = document.querySelectorAll('td')
    for (const td of cells) {
      const target = resolveTarget(td)
      if (isSkippedCell(target)) {
        if (target.dataset.qnLinks) cleanupCell(target)
        continue
      }
      const text = target.textContent
      const hasHost = Boolean(findHost(target))
      if (processed.get(target) === text && hasHost && target.dataset.qnLinks === '1') {
        continue
      }
      const urls = extractUrls(text)
      if (!urls.length) {
        if (target.dataset.qnLinks || hasHost) cleanupCell(target)
        continue
      }
      renderLinks(target, text, urls)
    }
  }

  function schedule() {
    if (rafId) return
    rafId = requestAnimationFrame(scan)
  }

  const observer = new MutationObserver(schedule)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  scan()

  // 关闭时撤除所有 Shadow DOM 宿主和隐藏标记，完整还原表格原有展示。
  return () => {
    if (rafId) cancelAnimationFrame(rafId)
    observer.disconnect()
    for (const host of document.querySelectorAll('.qn-links-host')) {
      host.remove()
    }
    for (const node of document.querySelectorAll('[data-qn-links]')) {
      delete node.dataset.qnLinks
    }
  }
}
