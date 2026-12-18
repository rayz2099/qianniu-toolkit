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
  await popup.locator('input:enabled').waitFor()
  assert.equal(await flag.isChecked(), true)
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
  assert.equal(await dialog.getAttribute('data-opinion'), `手写\n${reasons[0]}\n${reasons[2]}`)
  await toggle(1)
  assert.equal(await primary.textContent(), reasons[0])
  assert.equal(await field.inputValue(), `手写\n${reasons[2]}`)
  await field.fill('手写\n改过的理由')
  await toggle(3)
  assert.equal(await field.inputValue(), '手写\n改过的理由\n其他')
  await toggle(2)
  await toggle(0)
  await toggle(3)
  assert.equal(await primary.textContent(), '')
  assert.equal(await field.inputValue(), '手写\n改过的理由')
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
  assert.equal(await field.inputValue(), `手写\n${reasons[2]}`)
  await page.evaluate(openReview, { reasons })
  assert.equal(await boxes.count(), 0)
  await popup.reload()
  await popup.locator('input:enabled').waitFor()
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
  assert.deepEqual(errors, [])
  console.log('PASS 扩展加载、主理由补位、备注编辑与撤销、重开、字数限制、窄屏、通过弹窗隔离、防闪烁、无提交')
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
