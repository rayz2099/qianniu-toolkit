// 千牛使用同一页面连续审核多条登记，每个弹窗独立保存选择和手写意见的边界。
const REASON_SEP = '；'

function startReview() {
  const target = '.audit-remark-dialog[role="alertdialog"][aria-hidden="false"]'
  const menus = '.next-select-single-menu[aria-hidden="false"] > [role="listbox"]'
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
  const root = document.documentElement.classList
  // 标记功能启用态，避免未启用插件或热关闭后误隐藏原生弹窗。
  root.add('qn-review-enabled')

  // 千牛将菜单挂在 body，且只在展开时渲染。只有唯一菜单时才能确认它属于当前弹窗。
  function withOptions(select, visit) {
    if (select.getAttribute('aria-expanded') === 'true') throw new Error('请先收起原生下拉框')
    // 探测下拉选项期间屏蔽原生菜单显示，防止展开与收起动画产生闪现。
    root.add('qn-probing')
    select.click()
    try {
      const lists = document.querySelectorAll(menus)
      if (select.getAttribute('aria-expanded') !== 'true' || lists.length !== 1) {
        throw new Error('无法定位当前表单的拒绝理由')
      }
      // 使用 data-* 标记浮层容器，防止 React 重写 className 时抹除抑制标记，覆盖收起后的异步退场动画期。
      const host = lists[0].closest('.next-overlay-wrapper') || lists[0].closest('.next-select-single-menu')
      if (host) host.dataset.qnSuppressMenu = '1'
      const rows = lists[0].querySelectorAll(':scope > [role="option"]')
      const options = new Map()
      for (const row of rows) {
        const reason = row.title.trim()
        if (!reason || options.has(reason) || row.getAttribute('aria-disabled') === 'true') {
          throw new Error('拒绝理由为空、重复或不可用')
        }
        options.set(reason, row)
      }
      if (!options.size) throw new Error('没有可用的拒绝理由')
      return visit(options)
    } finally {
      if (select.getAttribute('aria-expanded') === 'true') select.click()
      root.remove('qn-probing')
    }
  }

  // 清空时千牛的 aria-valuetext 仍保留旧值，实际选中项以展示节点为准。
  function current(select) {
    const item = select.querySelector('.next-select-values em')
    return item?.textContent.trim()
  }

  function setPrimary(select, reason) {
    if (current(select) === reason) return
    if (reason) {
      withOptions(select, (options) => {
        const item = options.get(reason)
        if (!item) throw new Error('理由已变更，请重新打开审核弹窗')
        item.click()
      })
    } else {
      select.querySelector('.next-select-clear i')?.click()
    }
    if (current(select) !== reason) throw new Error('主理由同步失败，请取消后重开')
  }

  // 千牛前端展示驳回结果时会把主理由和审批意见直接拼接，因此用中文分号分隔并保留首位空串，
  // 这样空备注追加附加理由时会生成「；理由2」，避免与主理由粘连；全部取消时自动还原为空串。
  // 仅移除本次取消或升为主理由的完整片段，手改、删除过的备注不能在下次操作时被重写。
  function compose(value, owned, previous, extras) {
    const parts = value.split(REASON_SEP)
    const added = new Set()
    for (const reason of owned) {
      const index = parts.indexOf(reason)
      if (index < 0 || index !== parts.lastIndexOf(reason)) continue
      if (extras.includes(reason)) added.add(reason)
      else parts.splice(index, 1)
    }
    for (const reason of extras) {
      if (previous.includes(reason) || parts.includes(reason)) continue
      parts.push(reason)
      added.add(reason)
    }
    return { text: parts.join(REASON_SEP), added }
  }

  function element(tag, text) {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }

  // 触发原生 input，让千牛受控表单接收备注。插件不接管提交按钮。
  function writeNote(note, text) {
    if (note.value === text) return
    setter.call(note, text)
    note.dispatchEvent(new Event('input', { bubbles: true }))
    if (note.value !== text) throw new Error('审批意见未同步，请取消后重开')
  }

  function mount(dialog, select, note) {
    const reasons = withOptions(select, (options) => Array.from(options.keys()))
    const initial = current(select)
    if (initial && !reasons.includes(initial)) throw new Error('无法识别当前主理由')
    let selected = initial ? [initial] : []
    let owned = []
    const panel = document.createElement('section')
    panel.className = 'qn-reasons'
    const bar = document.createElement('div')
    const hint = element('span', '首选为主理由，其余追加到审批意见')
    const copy = element('button', '复制已选')
    copy.type = 'button'
    bar.append(hint, copy)
    const grid = document.createElement('div')
    grid.className = 'qn-grid'
    const status = element('div', '')
    status.setAttribute('role', 'status')
    panel.append(bar, grid, status)
    const controls = new Map()

    function render() {
      for (const [reason, control] of controls) {
        control.input.checked = selected.includes(reason)
        control.badge.hidden = selected[0] !== reason
      }
      copy.disabled = !selected.length
    }

    // 按勾选顺序而非显示顺序决定主理由，取消首项时下一项自动补位。
    function change(reason, checked) {
      status.textContent = ''
      const next = checked ? [...selected, reason] : selected.filter((item) => item !== reason)
      const extras = next.slice(1)
      const previous = selected.slice(1)
      const draft = compose(note.value, owned, previous, extras)
      try {
        if (note.maxLength >= 0 && draft.text.length > note.maxLength) {
          throw new Error(`审批意见不能超过 ${note.maxLength} 字，请先精简内容`)
        }
        setPrimary(select, next[0])
        writeNote(note, draft.text)
        selected = next
        owned = draft.added
      } catch (error) {
        status.textContent = error.message
      }
      render()
    }

    for (const reason of reasons) {
      const label = document.createElement('label')
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.addEventListener('change', () => change(reason, input.checked))
      const badge = element('small', '主理由')
      const name = element('span', reason)
      label.append(input, name, badge)
      grid.append(label)
      controls.set(reason, { input, badge })
    }
    copy.addEventListener('click', async () => {
      const text = selected.join(REASON_SEP)
      try {
        await navigator.clipboard.writeText(text)
        status.textContent = '已复制所选理由'
      } catch {
        status.textContent = '复制失败，请检查浏览器剪贴板权限'
      }
    })
    render()
    const body = dialog.querySelector('.next-dialog-body')
    body.prepend(panel)
    // 使用 data-* 记录展开状态，避免 Fusion Next 在退场时重写 className 导致弹窗瞬间缩回原尺寸。
    dialog.dataset.qnState = 'expanded'
    return () => {
      panel.remove()
      delete dialog.dataset.qnState
    }
  }

  // 只接管服务登记的拒绝弹窗，审批通过、普通表单和其他下拉框保持原样。
  let active
  function sync() {
    const dialog = document.querySelector(target)
    const select = dialog?.querySelector('.next-select-single')
    const note = dialog?.querySelector('textarea[placeholder="请填写审批意见"]')
    const title = dialog?.querySelector('.next-dialog-header')?.textContent.trim()
    const eligible = title === '拒绝理由' && select && note && !note.disabled && !note.readOnly
    if (active) {
      if (eligible && active.note === note && active.select === select) return
      active.dispose?.()
      active = undefined
    }
    if (!eligible) {
      // 非拒绝弹窗或不可编辑状态显式放行，防止被未接管隐藏规则误伤。
      if (dialog) dialog.dataset.qnState = 'ignored'
      return
    }
    // 千牛会复用同一个弹窗节点，接管前需清掉上一轮留下的忽略标记。
    if (dialog.dataset.qnState === 'ignored') delete dialog.dataset.qnState
    active = { note, select }
    try {
      active.dispose = mount(dialog, select, note)
    } catch (error) {
      // 初始化失败时恢复弹窗可见性，保证降级后的错误提示和原生表单可交互。
      dialog.dataset.qnState = 'ignored'
      const message = element('div', `多选不可用，${error.message}`)
      message.setAttribute('role', 'alert')
      dialog.querySelector('.next-dialog-body').prepend(message)
      active.dispose = () => message.remove()
    }
  }
  const observer = new MutationObserver(sync)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-hidden', 'disabled', 'readonly'],
  })
  sync()
  // 关闭时仅撤掉插件界面，不清空审核人已经填写的原生表单。
  return () => {
    observer.disconnect()
    active?.dispose?.()
    active = undefined
    root.remove('qn-review-enabled', 'qn-probing')
    // 清理残留在复用节点上的数据属性，确保热关闭后原生弹窗与下拉框行为完全恢复。
    for (const node of document.querySelectorAll('[data-qn-state]')) {
      delete node.dataset.qnState
    }
    for (const node of document.querySelectorAll('[data-qn-suppress-menu]')) {
      delete node.dataset.qnSuppressMenu
    }
  }
}
