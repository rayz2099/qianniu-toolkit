// 弹窗和内容脚本共享配置。键名是已安装用户的持久化设置，文案可独立调整。
const features = {
  reviewMultiSelect: {
    name: '驳回理由多选',
    description: '在服务登记中展开所有理由，首项为主理由，其余追加到审批意见。',
    enabled: true,
  },
  tableLinkExtract: {
    name: '表格链接精简',
    description: '提取表格文本中的 http/https 链接并展示为「链接 1」「链接 2」，不影响表格导出。',
    enabled: true,
  },
  exportDefaultColumns: {
    name: '导出默认勾选订单与账号',
    description: '打开「选择下载的数据」时自动勾选淘宝订单编号与淘宝账号，不勾选解密敏感数据。',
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
