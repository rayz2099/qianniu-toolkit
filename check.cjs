// 用临时 Chrome 配置加载真实扩展。所有请求都在本地拦截，测试不能访问真实工单。
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const origin = 'https://ability.taobao.com'
const url = `${origin}/smart/app/index.html/smart-app-worktable/instanceId/test`

// 保留千牛单选菜单挂在 body、清除按钮、原生事件和审批弹窗的生命周期。
function openReview({ title = '拒绝理由', initial = '', reasons, note = '' }) {
  if (!document.getElementById('next-mock')) {
    const style = document.createElement('style')
    style.id = 'next-mock'
    style.textContent = '.next-select-single, .next-input-textarea, .next-dialog-footer { transition: all 0.1s; }'
    document.head.append(style)
  }
  document.body.replaceChildren()
  const dialog = document.createElement('div')
  dialog.className = 'next-dialog audit-remark-dialog'
  dialog.setAttribute('aria-hidden', 'false')
  dialog.setAttribute('role', 'alertdialog')
  dialog.innerHTML = `<div class="next-dialog-header"></div>
    <div class="next-dialog-body"><div style="width:300px;height:165px">
      <span class="next-select-single" aria-expanded="false">
        <span class="next-select-values"></span><span class="next-select-clear"><i></i></span>
      </span><span class="next-input-textarea"><textarea placeholder="请填写审批意见"></textarea></span>
    </div></div><button class="next-dialog-footer">确定</button>`
  dialog.querySelector('.next-dialog-header').textContent = title
  const select = dialog.querySelector('.next-select-single')
  const values = select.querySelector('.next-select-values')
  const field = dialog.querySelector('textarea')
  field.value = note
  field.oninput = () => (dialog.dataset.opinion = field.value)
  dialog.querySelector('button').onclick = () => (window.submitted = true)
  const popup = document.createElement('div')
  window.__qnMenu = popup
  popup.className = 'next-select-single-menu'
  popup.setAttribute('aria-hidden', 'false')
  popup.innerHTML = '<ul role="listbox"></ul>'
  function choose(reason) {
    values.replaceChildren()
    if (reason) {
      const selected = document.createElement('em')
      selected.textContent = reason
      values.append(selected)
    }
    popup.remove()
    select.setAttribute('aria-expanded', 'false')
  }
  for (const reason of reasons) {
    const item = document.createElement('li')
    item.setAttribute('role', 'option')
    item.title = item.textContent = reason
    item.onclick = () => choose(reason)
    popup.firstChild.append(item)
  }
  select.onclick = (event) => {
    if (event.target.closest('.next-select-clear')) return choose('')
    if (popup.isConnected) popup.remove()
    else document.body.append(popup)
    select.setAttribute('aria-expanded', String(popup.isConnected))
  }
  choose(initial)
  document.body.append(dialog)
}

async function verify(context) {
  const client = await context.browser().newBrowserCDPSession()
  const folder = path.resolve(__dirname, 'extension')
  const { id } = await client.send('Extensions.loadUnpacked', { path: folder })
  await context.route(/^https?:/, (route) => route.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  const popup = await context.newPage()
  popup.setDefaultTimeout(4000)
  await popup.goto(`chrome-extension://${id}/popup.html`)
  const flag = popup.getByRole('switch', { name: '驳回理由多选' })
  const linkFlag = popup.getByRole('switch', { name: '表格链接精简' })
  const exportFlag = popup.getByRole('switch', { name: '导出默认勾选订单与账号' })
  await popup.locator('input:enabled').first().waitFor()
  assert.equal(await flag.isChecked(), true)
  assert.equal(await linkFlag.isChecked(), true)
  assert.equal(await exportFlag.isChecked(), true)
  assert.equal(await popup.locator('#version').textContent(), 'v0.0.3')
  assert.equal(await popup.locator('#version').textContent(), `v${require('./package.json').version}`)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(4000)
  await page.goto(url)
  const reasons = ['发布未满48小时', '点赞数不足', '宣传图少于 3 张', '其他']
  const boxes = page.locator('.qn-grid input')
  const primary = page.locator('.next-select-values')
  const field = page.locator('textarea')
  const dialog = page.locator('[role=alertdialog]')
  const toggle = (index) => boxes.nth(index).click()
  await page.evaluate(openReview, { reasons, note: '手写' })
  await boxes.first().waitFor()
  assert.equal(await boxes.count(), reasons.length)
  await toggle(1)
  await toggle(0)
  await toggle(2)
  assert.equal(await primary.textContent(), reasons[1])
  assert.equal(await dialog.getAttribute('data-opinion'), `手写；${reasons[0]}；${reasons[2]}`)
  await toggle(1)
  assert.equal(await primary.textContent(), reasons[0])
  assert.equal(await field.inputValue(), `手写；${reasons[2]}`)
  await field.fill('手写；改过的理由')
  await toggle(3)
  assert.equal(await field.inputValue(), '手写；改过的理由；其他')
  await toggle(2)
  await toggle(0)
  await toggle(3)
  assert.equal(await primary.textContent(), '')
  assert.equal(await field.inputValue(), '手写；改过的理由')
  // 空备注场景：首项为主理由，其余以中文分号连接；全部取消附加项后自动清空。
  await page.evaluate(openReview, { reasons })
  await boxes.first().waitFor()
  await toggle(0)
  await toggle(1)
  await toggle(2)
  assert.equal(await primary.textContent(), reasons[0])
  assert.equal(await field.inputValue(), `；${reasons[1]}；${reasons[2]}`)
  await toggle(0)
  assert.equal(await primary.textContent(), reasons[1])
  assert.equal(await field.inputValue(), `；${reasons[2]}`)
  await toggle(2)
  assert.equal(await primary.textContent(), reasons[1])
  assert.equal(await field.inputValue(), '')
  await page.evaluate(openReview, { reasons, initial: reasons[2], note: reasons[1] })
  assert.equal(await boxes.nth(2).isChecked(), true)
  assert.equal(await page.locator('.qn-grid :checked').count(), 1)
  await toggle(1)
  await toggle(1)
  assert.equal(await field.inputValue(), reasons[1])
  await field.evaluate((input) => (input.maxLength = 5))
  await toggle(0)
  assert.equal(await boxes.nth(0).isChecked(), false)
  assert.equal(await field.inputValue(), reasons[1])
  // 切换时保留千牛原生字段，刷新后仍须遵守已保存的开关。
  await page.evaluate(openReview, { reasons, note: '手写' })
  await toggle(1)
  await toggle(2)
  await flag.uncheck()
  await boxes.first().waitFor({ state: 'detached' })
  await primary.waitFor()
  assert.equal(await primary.textContent(), reasons[1])
  assert.equal(await field.inputValue(), `手写；${reasons[2]}`)
  await page.evaluate(openReview, { reasons })
  assert.equal(await boxes.count(), 0)
  await popup.reload()
  await popup.locator('input:enabled').first().waitFor()
  assert.equal(await flag.isChecked(), false)
  await page.reload()
  await page.evaluate(openReview, { reasons, initial: reasons[0] })
  assert.equal(await boxes.count(), 0)
  await flag.check()
  await boxes.first().waitFor()
  assert.equal(await boxes.first().isChecked(), true)
  await flag.uncheck()
  await boxes.first().waitFor({ state: 'detached' })
  await flag.check()
  await boxes.first().waitFor()
  assert.equal(await boxes.count(), reasons.length)
  console.log('PASS 开关默认值、热切换、保留主理由和备注、刷新持久化、重复启用')
  await page.setViewportSize({ width: 360, height: 550 })
  await page.evaluate(openReview, { reasons: Array.from({ length: 12 }, (_, index) => `测试理由 ${index}`) })
  await boxes.nth(11).waitFor()
  const rect = await dialog.boundingBox()
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 360 && rect.y + rect.height <= 550)
  await toggle(11)
  assert.equal(await primary.textContent(), '测试理由 11')
  await page.evaluate(openReview, { reasons, title: '审批通过' })
  assert.equal(await boxes.count(), 0)
  assert.equal(await dialog.evaluate((node) => node.dataset.qnState), 'ignored')
  assert.equal(await dialog.isVisible(), true)
  // 验证防闪烁样式：展开态压缩动画并禁用位移，React 重写 className 后状态与布局仍保留，菜单抑制态保持不可见。
  await page.evaluate(openReview, { reasons })
  await boxes.first().waitFor()
  const expandedStyle = await dialog.evaluate((node) => {
    const style = getComputedStyle(node)
    const selectStyle = getComputedStyle(node.querySelector('.next-select-single'))
    const textareaStyle = getComputedStyle(node.querySelector('.next-input-textarea'))
    const fieldStyle = getComputedStyle(node.querySelector('textarea'))
    const footerStyle = getComputedStyle(node.querySelector('.next-dialog-footer'))
    return {
      animationDuration: style.animationDuration,
      transitionDuration: style.transitionDuration,
      transform: style.transform,
      textareaTransition: textareaStyle.transitionDuration,
      selectTransition: selectStyle.transitionDuration,
      selectOpacity: selectStyle.opacity,
      selectVisibility: selectStyle.visibility,
      fieldVisibility: fieldStyle.visibility,
      footerVisibility: footerStyle.visibility,
    }
  })
  assert.deepEqual(expandedStyle, {
    animationDuration: '0.001s',
    transitionDuration: '0s',
    transform: 'none',
    textareaTransition: '0s',
    selectTransition: '0s',
    selectOpacity: '0',
    selectVisibility: 'hidden',
    fieldVisibility: 'visible',
    footerVisibility: 'visible',
  })
  const rewriteDialogState = await dialog.evaluate((node) => {
    node.className = 'next-dialog next-closeable next-overlay-inner fadeOutUp audit-remark-dialog'
    const select = node.querySelector('.next-select-single')
    return {
      state: node.dataset.qnState,
      position: getComputedStyle(node).position,
      selectVisibility: getComputedStyle(select).visibility,
    }
  })
  assert.deepEqual(rewriteDialogState, {
    state: 'expanded',
    position: 'fixed',
    selectVisibility: 'hidden',
  })
  const menuState = await page.evaluate(() => {
    const menu = window.__qnMenu
    document.body.append(menu)
    menu.className = 'next-select-single-menu expandOutUp'
    const style = getComputedStyle(menu)
    const result = {
      suppressed: menu.dataset.qnSuppressMenu,
      opacity: style.opacity,
      visibility: style.visibility,
    }
    menu.remove()
    return result
  })
  assert.deepEqual(menuState, { suppressed: '1', opacity: '0', visibility: 'hidden' })
  await page.evaluate(() => document.querySelector('[role=alertdialog]').setAttribute('aria-hidden', 'true'))
  assert.equal(
    await dialog.evaluate((node) => getComputedStyle(node).visibility),
    'hidden'
  )
  await page.evaluate(openReview, { reasons: [] })
  assert.equal(await dialog.isVisible(), true)
  const alert = page.locator('[role="alert"]')
  assert.equal(await alert.isVisible(), true)
  assert.match(await alert.textContent(), /没有可用的拒绝理由/)
  await page.evaluate(openReview, { reasons, initial: reasons[0] })
  await boxes.first().waitFor()
  await page.evaluate(() => document.body.append(window.__qnMenu))
  await flag.uncheck()
  await boxes.first().waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('qn-review-enabled')), false)
  assert.equal(await page.evaluate(() => window.__qnMenu.dataset.qnSuppressMenu), undefined)
  assert.equal(await dialog.evaluate((node) => node.dataset.qnState), undefined)
  await page.evaluate(() => window.__qnMenu.remove())
  await page.locator('.next-select-single').click()
  assert.equal(await page.locator('.next-select-single-menu').isVisible(), true)
  assert.equal(await page.evaluate(() => Boolean(window.submitted)), false)
  console.log('PASS 扩展加载、中文分号拼接、主理由补位、备注编辑与撤销、重开、字数限制、窄屏、通过弹窗隔离、防闪烁、无提交')

  // 验证表格链接精简：Shadow DOM 展示、导出文本与节点零污染、动态更新与编辑态退避、开关热切换。
  const text1 = '皮套拆分展示 更新一下 然后消失 https://xhslink.com/o/57baA6M6wqQ复制一下这行字，然后打开【小红书】看笔记。'
  const text2 = '主帖（https://example.com/a(1)），补充 http://example.com/b?x=1&y=2! 重复 https://example.com/a(1)；'
  await page.evaluate(
    ({ t1, t2 }) => {
      document.body.replaceChildren()
      window.__rowClicked = 0
      const table = document.createElement('table')
      table.innerHTML = `
        <thead><tr>
          <th><div class="next-table-cell-wrapper">https://header.example.com</div></th>
        </tr></thead>
        <tbody>
          <tr>
            <td><input type="checkbox" /> https://check.example.com</td>
            <td id="cell1"><div class="next-table-cell-wrapper"></div></td>
            <td id="cell2"></td>
            <td id="cellImg"><div class="next-table-cell-wrapper"><img alt="https://img.example.com" /></div></td>
            <td id="cellAnchor"><div class="next-table-cell-wrapper"><a href="https://keep.example.com">原链接</a></div></td>
          </tr>
        </tbody>`
      const w1 = table.querySelector('#cell1 .next-table-cell-wrapper')
      const n1 = document.createTextNode(t1)
      w1.append(n1)
      const c2 = table.querySelector('#cell2')
      const n2 = document.createTextNode(t2)
      c2.append(n2)
      table.querySelector('tbody tr').addEventListener('click', () => (window.__rowClicked += 1))
      window.__n1 = n1
      window.__n2 = n2
      document.body.append(table)
    },
    { t1: text1, t2: text2 }
  )

  const hosts = page.locator('.qn-links-host')
  await page.waitForFunction(() => document.querySelectorAll('.qn-links-host').length === 2)

  const tableResult = await page.evaluate(() => {
    const readLinks = (el) =>
      Array.from(el.querySelector('.qn-links-host').shadowRoot.querySelectorAll('a')).map((a) => ({
        text: a.textContent,
        href: a.getAttribute('href'),
        target: a.getAttribute('target'),
        title: a.getAttribute('title'),
      }))
    const w1 = document.querySelector('#cell1 .next-table-cell-wrapper')
    const c2 = document.querySelector('#cell2')
    const firstAnchor = w1.querySelector('.qn-links-host').shadowRoot.querySelector('a')
    firstAnchor.addEventListener('click', (e) => e.preventDefault(), { once: true })
    firstAnchor.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }))
    return {
      cell1Links: readLinks(w1),
      cell2Links: readLinks(c2),
      cell1Text: w1.textContent,
      cell2Text: c2.textContent,
      sameNode1: w1.firstChild === window.__n1,
      sameNode2: c2.firstChild === window.__n2,
      cell1FontSize: getComputedStyle(w1).fontSize,
      cell1Color: getComputedStyle(w1).color,
      rowClicked: window.__rowClicked,
      skippedCount: document.querySelectorAll('th [data-qn-links], #cellImg [data-qn-links], #cellAnchor [data-qn-links]').length,
      checkboxHost: Boolean(document.querySelector('tbody td:first-child .qn-links-host')),
    }
  })
  assert.deepEqual(tableResult.cell1Links, [
    {
      text: '链接 1',
      href: 'https://xhslink.com/o/57baA6M6wqQ',
      target: '_blank',
      title: 'https://xhslink.com/o/57baA6M6wqQ',
    },
  ])
  assert.deepEqual(tableResult.cell2Links, [
    {
      text: '链接 1',
      href: 'https://example.com/a(1)',
      target: '_blank',
      title: 'https://example.com/a(1)',
    },
    {
      text: '链接 2',
      href: 'http://example.com/b?x=1&y=2',
      target: '_blank',
      title: 'http://example.com/b?x=1&y=2',
    },
  ])
  assert.equal(tableResult.cell1Text, text1)
  assert.equal(tableResult.cell2Text, text2)
  assert.equal(tableResult.sameNode1, true)
  assert.equal(tableResult.sameNode2, true)
  assert.equal(tableResult.cell1FontSize, '0px')
  assert.equal(tableResult.cell1Color, 'rgba(0, 0, 0, 0)')
  assert.equal(tableResult.rowClicked, 0)
  assert.equal(tableResult.skippedCount, 0)
  assert.equal(tableResult.checkboxHost, false)

  // 原地更新 TextNode 增删链接及退化为无链接
  await page.evaluate(() => {
    window.__n1.nodeValue = '主链接 https://xhslink.com/o/57baA6M6wqQ 追加 https://v.douyin.com/abc/'
  })
  await page.waitForFunction(
    () =>
      document.querySelector('#cell1 .qn-links-host')?.shadowRoot.querySelectorAll('a').length === 2
  )
  assert.equal(
    await page.locator('#cell1 .next-table-cell-wrapper').textContent(),
    '主链接 https://xhslink.com/o/57baA6M6wqQ 追加 https://v.douyin.com/abc/'
  )
  await page.evaluate(() => {
    window.__n1.nodeValue = '无链接普通文案'
  })
  await page.waitForFunction(() => !document.querySelector('#cell1 .qn-links-host'))
  assert.equal(
    await page.locator('#cell1 .next-table-cell-wrapper').evaluate((el) => el.dataset.qnLinks),
    undefined
  )

  // 单元格进入编辑态插入 input 后自动清理恢复
  await page.evaluate(() => {
    const input = document.createElement('input')
    document.querySelector('#cell2').append(input)
  })
  await page.waitForFunction(() => !document.querySelector('#cell2 .qn-links-host'))
  assert.equal(await page.locator('#cell2').evaluate((el) => el.dataset.qnLinks), undefined)

  // 恢复 cell1 为带链接状态后验证开关热关闭与重开
  await page.evaluate(() => {
    window.__n1.nodeValue = '恢复 https://xhslink.com/o/57baA6M6wqQ'
  })
  await hosts.first().waitFor()
  await linkFlag.uncheck()
  await hosts.first().waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-qn-links]').count(), 0)
  await linkFlag.check()
  await hosts.first().waitFor()
  assert.equal(await hosts.count(), 1)

  assert.deepEqual(errors, [])
  console.log('PASS 表格链接精简、导出零污染、动态更新、编辑态退避、开关热切换')

  // 验证导出弹窗默认勾选订单编号与淘宝账号，且不勾选解密敏感数据，支持手动取消与复用重开。
  await page.evaluate(() => {
    document.body.replaceChildren()
    window.__exportChanges = []
    const dialog = document.createElement('div')
    dialog.className = 'next-dialog next-closeable next-overlay-inner'
    dialog.setAttribute('role', 'alertdialog')
    dialog.setAttribute('aria-hidden', 'false')
    dialog.innerHTML = `
      <div class="next-dialog-header">选择下载的数据</div>
      <div class="next-dialog-body">
        <div class="download-content">
          <div class="next-form-item">
            <div class="next-form-item-label"><label>下载列</label></div>
            <div class="next-form-item-control">
              <span class="next-checkbox-group">
                <label class="next-checkbox-wrapper checked">
                  <input type="checkbox" class="next-checkbox-input" value="input_vqS6" checked />
                  <span class="next-checkbox-label">宣传链接</span>
                </label>
                <label class="next-checkbox-wrapper">
                  <input type="checkbox" class="next-checkbox-input" value="orderSelect_DBYO" />
                  <span class="next-checkbox-label">淘宝订单编号</span>
                </label>
                <label class="next-checkbox-wrapper">
                  <input type="checkbox" class="next-checkbox-input" value="taobaoAccount_Th7f" />
                  <span class="next-checkbox-label">淘宝账号</span>
                </label>
                <label class="next-checkbox-wrapper">
                  <input type="checkbox" class="next-checkbox-input" value="other_col" />
                  <span class="next-checkbox-label">其他未选列</span>
                </label>
              </span>
            </div>
          </div>
          <div class="next-form-item">
            <div class="next-form-item-label"><label>是否解密敏感数据</label></div>
            <div class="next-form-item-control">
              <label class="next-checkbox-wrapper">
                <input type="checkbox" class="next-checkbox-input" value="" />
                <span class="next-checkbox-label">解密敏感数据</span>
              </label>
            </div>
          </div>
        </div>
      </div>`
    for (const input of dialog.querySelectorAll('input[type="checkbox"]')) {
      input.addEventListener('change', () => {
        const text = input.closest('label').querySelector('.next-checkbox-label').textContent.trim()
        window.__exportChanges.push({ value: input.value, text, checked: input.checked })
      })
    }
    document.body.append(dialog)
  })

  const orderBox = page.locator('input[value="orderSelect_DBYO"]')
  const accountBox = page.locator('input[value="taobaoAccount_Th7f"]')
  const otherBox = page.locator('input[value="other_col"]')
  const decryptBox = page.locator('label:has-text("解密敏感数据") input')
  await page.waitForFunction(
    () =>
      document.querySelector('input[value="orderSelect_DBYO"]')?.checked &&
      document.querySelector('input[value="taobaoAccount_Th7f"]')?.checked
  )
  assert.equal(await orderBox.isChecked(), true)
  assert.equal(await accountBox.isChecked(), true)
  assert.equal(await otherBox.isChecked(), false)
  assert.equal(await decryptBox.isChecked(), false)
  const changes = await page.evaluate(() => window.__exportChanges)
  assert.deepEqual(changes, [
    { value: 'orderSelect_DBYO', text: '淘宝订单编号', checked: true },
    { value: 'taobaoAccount_Th7f', text: '淘宝账号', checked: true },
  ])

  // 手动取消勾选后不会被强行勾回
  await orderBox.uncheck()
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)))
  assert.equal(await orderBox.isChecked(), false)

  // 模拟弹窗隐藏再复用打开后重新自动勾选
  await page.evaluate(() => {
    document.querySelector('[role="alertdialog"]').setAttribute('aria-hidden', 'true')
  })
  await page.evaluate(() => {
    document.querySelector('[role="alertdialog"]').setAttribute('aria-hidden', 'false')
  })
  await page.waitForFunction(() => document.querySelector('input[value="orderSelect_DBYO"]')?.checked)
  assert.equal(await decryptBox.isChecked(), false)

  // 关闭导出开关后再打开弹窗，不再自动勾选
  await exportFlag.uncheck()
  await page.evaluate(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    dialog.setAttribute('aria-hidden', 'true')
    dialog.querySelector('input[value="orderSelect_DBYO"]').checked = false
    dialog.querySelector('input[value="taobaoAccount_Th7f"]').checked = false
    dialog.setAttribute('aria-hidden', 'false')
  })
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)))
  assert.equal(await orderBox.isChecked(), false)
  assert.equal(await accountBox.isChecked(), false)

  assert.deepEqual(errors, [])
  console.log('PASS 导出默认勾选订单与账号、解密不默认勾选、手动取消保留、复用重开、开关热关闭')
}

async function run() {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-extension-debugging'],
    ignoreDefaultArgs: ['--disable-extensions'],
  })
  try {
    await verify(context)
  } finally {
    await context.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
