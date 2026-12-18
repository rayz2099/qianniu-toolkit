/// <reference path="./features.js" />
/// <reference path="./review.js" />
/// <reference path="./links.js" />
/// <reference path="./export.js" />
// 关闭功能时释放对应的监听器和界面，不影响其他正在使用的功能。
const starters = {
  reviewMultiSelect: startReview,
  tableLinkExtract: startTableLinks,
  exportDefaultColumns: startExportDefaults,
}
const running = new Map()

watchFlags((key, enabled) => {
  if (enabled === running.has(key)) return
  if (enabled) {
    const stop = starters[key]()
    running.set(key, stop)
  } else {
    const stop = running.get(key)
    stop()
    running.delete(key)
  }
})
