// 打开「选择下载的数据」导出弹窗时，默认勾选淘宝订单编号和淘宝账号列。
function startExportDefaults() {
  const TARGET_LABELS = new Set(['淘宝订单编号', '淘宝账号'])
  const TARGET_PREFIXES = ['orderSelect_', 'taobaoAccount_']
  let activeDialog = null

  function findExportDialog() {
    const dialogs = document.querySelectorAll('[role="alertdialog"][aria-hidden="false"]')
    for (const dialog of dialogs) {
      const title = dialog.querySelector('.next-dialog-header')?.textContent.trim()
      if (title === '选择下载的数据' && dialog.querySelector('.download-content')) {
        return dialog
      }
    }
    return null
  }

  function findColumnsItem(dialog) {
    const items = dialog.querySelectorAll('.download-content .next-form-item')
    for (const item of items) {
      const label = item.querySelector('.next-form-item-label')?.textContent.trim()
      if (label === '下载列') return item
    }
    return null
  }

  function isTargetColumn(row) {
    const text = row.querySelector('.next-checkbox-label')?.textContent.trim()
    if (text && TARGET_LABELS.has(text)) return true
    const input = row.querySelector('input[type="checkbox"]')
    const val = input?.value || ''
    return TARGET_PREFIXES.some((prefix) => val.startsWith(prefix))
  }

  function applyDefaults(dialog) {
    const columnsItem = findColumnsItem(dialog)
    if (!columnsItem) return false
    const rows = columnsItem.querySelectorAll('.next-checkbox-group label')
    if (!rows.length) return false
    for (const row of rows) {
      if (!isTargetColumn(row)) continue
      const input = row.querySelector('input[type="checkbox"]')
      // 通过原生 click 触发 React 受控表单更新，且仅补勾未选项目避免干扰已勾选状态。
      if (input && !input.checked && !input.disabled) {
        input.click()
      }
    }
    return true
  }

  function sync() {
    const dialog = findExportDialog()
    if (!dialog) {
      // 弹窗关闭或隐藏后重置记录，确保下次复用同一弹窗节点打开时仍能自动勾选。
      activeDialog = null
      return
    }
    if (dialog === activeDialog) return
    if (applyDefaults(dialog)) {
      activeDialog = dialog
    }
  }

  const observer = new MutationObserver(sync)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-hidden'],
  })
  sync()

  return () => {
    observer.disconnect()
    activeDialog = null
  }
}
