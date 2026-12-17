// 千牛使用同一页面连续审核多条登记，每个弹窗独立保存选择和手写意见的边界。
function startReview() {
  const target = '.audit-remark-dialog[role="alertdialog"][aria-hidden="false"]'
  const menus = '.next-select-single-menu[aria-hidden="false"] > [role="listbox"]'
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set

  // 千牛将菜单挂在 body，且只在展开时渲染。只有唯一菜单时才能确认它属于当前弹窗。
  function withOptions(select, visit) {
    if (select.getAttribute('aria-expanded') === 'true') throw new Error('请先收起原生下拉框')
    select.click()
    try {
      const lists = document.querySelectorAll(menus)
      if (select.getAttribute('aria-expanded') !== 'true' || lists.length !== 1) {
        throw new Error('无法定位当前表单的拒绝理由')
      }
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

  // 仅移除本次取消或升为主理由的完整行。手改、删除过的备注不能在下次操作时被重写。
  function compose(value, owned, previous, extras) {
    const lines = value.split('\n')
    const added = new Set()
    for (const reason of owned) {
      const index = lines.indexOf(reason)
      if (index < 0 || index !== lines.lastIndexOf(reason)) continue
      if (extras.includes(reason)) added.add(reason)
      else lines.splice(index, 1)
    }
    for (const reason of extras) {
      if (previous.includes(reason) || lines.includes(reason)) continue
      if (lines.length === 1 && lines[0] === '') lines.pop()
      lines.push(reason)
      added.add(reason)
    }
    return { text: lines.join('\n'), added }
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
      const text = selected.join('\n')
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
    dialog.classList.add('qn-expanded')
    return () => {
      panel.remove()
      dialog.classList.remove('qn-expanded')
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
    if (!eligible) return
    active = { note, select }
    try {
      active.dispose = mount(dialog, select, note)
    } catch (error) {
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
    attributeFilter: ['aria-hidden'],
  })
  sync()
  // 关闭时仅撤掉插件界面，不清空审核人已经填写的原生表单。
  return () => {
    observer.disconnect()
    active?.dispose?.()
    active = undefined
  }
}
