const { app, BrowserWindow } = require('electron')
const { execFileSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')

const desktop = resolve(__dirname, '../../apps/desktop')
const output = join(desktop, 'build')
const profile = mkdtempSync(join(tmpdir(), 'pet-pet-icon-'))
const mark = readFileSync(join(desktop, 'src/renderer/assets/pet-pet-mark.svg'), 'utf8')
const paths = [...mark.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1])
if (paths.length !== 2) throw new Error('品牌图形需要两个封闭轮廓')
const palettes = require('../../apps/desktop/src/shared/app-icon-palettes.json')
const colorPets = ['#fbefda', '#d6e2b7']

function appIcon({ top, base, shadow, pets = colorPets }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0.6" y2="1" gradientUnits="objectBoundingBox">
      <stop stop-color="${top}" />
      <stop offset="1" stop-color="${base}" />
    </linearGradient>
    <filter id="shadow" x="-15%" y="-15%" width="130%" height="144%">
      <feGaussianBlur stdDeviation="17"/>
    </filter>
  </defs>
  <rect x="105" y="120" width="814" height="814" rx="190" opacity=".24" fill="${shadow}" filter="url(#shadow)"/>
  <rect x="96" y="96" width="832" height="832" rx="197" fill="url(#tile)"/>
  <rect x="98" y="98" width="828" height="828" rx="195" fill="none" stroke="#fff" opacity=".18" stroke-width="3"/>
  <g transform="translate(192 275) scale(6.58)" fill-rule="evenodd">
    <path fill="${pets[0]}" d="${paths[0]}"/>
    <path fill="${pets[1]}" d="${paths[1]}"/>
  </g>
</svg>`
}

// 菜单栏模板用透明背景和黑色轮廓，系统会按浅色或深色模式着色。
const trayIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <g transform="translate(0 11)" fill-rule="evenodd" fill="#000">
    ${paths.map((path) => `<path d="${path}"/>`).join('')}
  </g>
</svg>`

app.setPath('userData', profile)
if (process.platform === 'darwin') app.setActivationPolicy('accessory')

void app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
  await window.loadURL('about:blank')
  mkdirSync(output, { recursive: true })

  async function render(svg, size, path) {
    const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
    const png = await window.webContents.executeJavaScript(`(async () => {
      const image = new Image()
      image.src = ${JSON.stringify(url)}
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = ${size}
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
      return canvas.toDataURL('image/png').split(',')[1]
    })()`)
    writeFileSync(path, Buffer.from(png, 'base64'))
  }

  const defaultIcon = appIcon(palettes.monochrome)
  await render(defaultIcon, 1024, join(output, 'icon.png'))
  for (const [id, palette] of Object.entries(palettes)) {
    if (id !== 'monochrome') await render(appIcon(palette), 1024, join(output, `icon-${id}.png`))
  }
  await render(trayIcon, 16, join(output, 'tray.png'))
  await render(trayIcon, 32, join(output, 'tray@2x.png'))

  if (process.platform === 'darwin') {
    const iconset = join(profile, 'pet-pet.iconset')
    mkdirSync(iconset)
    for (const size of [16, 32, 128, 256, 512]) {
      await render(defaultIcon, size, join(iconset, `icon_${size}x${size}.png`))
      await render(defaultIcon, size * 2, join(iconset, `icon_${size}x${size}@2x.png`))
    }
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(output, 'icon.icns')])
  }
  app.quit()
}).catch((error) => {
  console.error(error)
  app.exit(1)
})
