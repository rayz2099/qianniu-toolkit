/// <reference path="./features.js" />
const controls = new Map()
const panel = document.querySelector('main')
const template = document.querySelector('template')
const statusLine = document.querySelector('footer')
document.querySelector('#version').textContent = `v${chrome.runtime.getManifest().version}`

// 功能开关由注册表生成，新增功能无需重复实现设置页和存储逻辑。
for (const [key, feature] of Object.entries(features)) {
  const label = template.content.firstElementChild.cloneNode(true)
  const input = label.querySelector('input')
  label.querySelector('strong').textContent = feature.name
  label.querySelector('span').textContent = feature.description
  input.setAttribute('aria-label', feature.name)
  input.addEventListener('change', async () => {
    const checked = input.checked
    input.disabled = true
    try {
      await chrome.storage.local.set({ [key]: checked })
      statusLine.textContent = `${feature.name}已${checked ? '开启' : '关闭'}`
    } catch {
      input.checked = !checked
      statusLine.textContent = '保存失败，请重试。'
    } finally {
      input.disabled = false
    }
  })
  panel.append(label)
  controls.set(key, input)
}

watchFlags((key, enabled) => {
  const input = controls.get(key)
  input.checked = enabled
  input.disabled = false
}).catch(() => {
  statusLine.textContent = '无法读取设置，请重新打开插件。'
})
