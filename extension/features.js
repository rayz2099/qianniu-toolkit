// 弹窗和内容脚本共享配置。键名是已安装用户的持久化设置，文案可独立调整。
const features = {
  reviewMultiSelect: {
    name: '驳回理由多选',
    description: '在服务登记中展开所有理由，首项为主理由，其余追加到审批意见。',
    enabled: true,
  },
}

// 每个功能单独写入，多个窗口同时切换不同功能时不会互相覆盖。
function watchFlags(apply) {
  const defaults = {}
  for (const [key, feature] of Object.entries(features)) defaults[key] = feature.enabled
  const storage = chrome.storage.local
  let revision = 0
  async function refresh() {
    const request = ++revision
    const flags = await storage.get(defaults)
    if (request !== revision) return
    for (const key of Object.keys(features)) apply(key, flags[key])
  }
  storage.onChanged.addListener(refresh)
  return refresh()
}
