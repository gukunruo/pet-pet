(() => {
  const nativeTone = new URLSearchParams(location.search).get('launchTone')
  const root = document.documentElement
  if (nativeTone === 'day' || nativeTone === 'night') {
    root.dataset.launchTone = nativeTone
    return
  }

  // 无 Electron 主进程的浏览器预览也按本地时间，沿用原生窗口的 06:00 / 18:00 边界。
  const hour = new Date().getHours()
  root.dataset.launchTone = hour >= 6 && hour < 18 ? 'day' : 'night'
})()
