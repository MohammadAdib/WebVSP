// Automated check of a packaged build, started by scripts/smoke.mjs with a model on the command line: waits for
// OpenVSP to open it, looks at the title bar and the Help menu, saves (Ctrl+S) and switches to the other OpenVSP and
// back, and reports what it saw, with screenshots.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

module.exports = ({ app, windows, out }) => {
  fs.mkdirSync(out, { recursive: true })
  const report = { errors: [], steps: [] }
  const born = process.getCreationTime() ?? Date.now()
  const since = () => Math.round(Date.now() - born)
  const finish = (code) => {
    report.ms = since()
    fs.writeFileSync(path.join(out, 'smoke.json'), JSON.stringify(report, null, 2))
    app.exit(code)
  }
  setTimeout(() => (report.errors.push('timed out'), finish(1)), 240_000)
  app.on('web-contents-created', (_e, wc) => {
    wc.on('console-message', (e) => e.level === 'error' && report.errors.push(e.message))
    wc.on('did-fail-load', (_ev, code, desc, url) => report.errors.push(`${desc} (${code}) ${url}`))
    wc.on('render-process-gone', (_ev, d) => report.errors.push(`page stopped: ${d.reason}`))
  })
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const step = (name, data) => report.steps.push({ at: since(), name, ...data })

  app.whenReady().then(async () => {
    try {
      while (!windows.size) await wait(20)
      const [win] = windows.keys()
      const wc = win.webContents
      const js = (code) => wc.executeJavaScript(code)
      const until = async (what, code, ms = 150_000) => {
        const end = Date.now() + ms
        for (;;) {
          const v = await js(code).catch(() => null)
          if (v) return v
          if (Date.now() > end) throw new Error(`waited too long for ${what}`)
          await wait(100)
        }
      }
      const model = () => js(`__webvspEngine.request('GET', '/model').then((t) => ({ file: t.fileName, version: t.version, geoms: t.geoms?.length ?? Object.keys(t.geomsById ?? {}).length }))`)
      const shot = async (name) => {
        for (let i = 0; ; i++) {
          const img = await wc.capturePage().catch((err) => (i < 20 ? null : Promise.reject(err)))
          if (img) return fs.writeFileSync(path.join(out, `${name}.png`), img.toPNG())
          await wait(250)
        }
      }

      win.setSize(1400, 900)
      // OpenVSP started, and opened the model it was given
      await until('OpenVSP', `document.querySelector('.topbar')?.dataset.ready === '1'`)
      step('ready', { isolated: await js('crossOriginIsolated') })
      await until('the model', `__webvspEngine.request('GET', '/model').then((t) => !!t.fileName)`)
      report.opened = await model()
      step('opened', report.opened)

      // The top bar is the title bar, clear of the window's own buttons
      report.bar = await js(`(() => {
        const free = navigator.windowControlsOverlay?.getTitlebarAreaRect()
        const items = [...document.querySelectorAll('.topbar button, .topbar a')].map((e) => e.getBoundingClientRect()).filter((r) => r.width)
        const left = Math.min(...items.map((r) => r.left)), right = Math.max(...items.map((r) => r.right))
        return {
          area: free && { x: free.x, width: free.width, height: free.height },
          fits: !!free?.width && left >= free.x && right <= free.x + free.width,
          drags: getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region') === 'drag',
        }
      })()`)

      // Help has both OpenVSPs, this one checked
      report.help = await js(`(async () => {
        const help = [...document.querySelectorAll('.m-menubar .menu > button')].find((b) => b.textContent === 'Help')
        help.click()
        await new Promise((r) => setTimeout(r, 200))
        const items = [...document.querySelectorAll('.menu-list button')].map((b) => b.textContent.trim())
        help.click()
        return items
      })()`)
      await shot('smoke')

      // Ctrl+S saves the model back to its file
      const file = report.opened.file && process.argv.find((a) => a.toLowerCase().endsWith('.vsp3'))
      const before = file && fs.statSync(file).mtimeMs
      await js(`document.activeElement?.blur?.()`)
      wc.focus()
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'S', modifiers: ['control'] })
      await until('the save', `!!document.querySelector('.file-note')`, 30_000).catch(() => null)
      await wait(500)
      const after = file && fs.statSync(file).mtimeMs
      report.saved = { changed: !!file && after > before, xml: !!file && fs.readFileSync(file, 'utf8').includes('<Vsp_Geometry'), note: await js(`document.querySelector('.file-note')?.textContent ?? null`) }
      step('saved', report.saved)

      // The other OpenVSP, through Help, and back
      const switchTo = async (label) => {
        await js(`(async () => {
          const help = [...document.querySelectorAll('.m-menubar .menu > button')].find((b) => b.textContent === 'Help')
          help.click()
          await new Promise((r) => setTimeout(r, 200))
          ;[...document.querySelectorAll('.menu-list button')].find((b) => b.textContent.includes(${JSON.stringify(label)})).click()
        })()`).catch(() => null) // the page goes away
        await wait(1000)
        await until(label, `document.querySelector('.topbar')?.dataset.ready === '1'`)
        return { url: wc.getURL(), ...(await model()) }
      }
      const other = report.help.find((t) => /OpenVSP 3\./.test(t) && !t.startsWith('✓'))
      if (other) {
        report.other = await switchTo(other.replace(/^✓/, '').trim())
        step('other', report.other)
        await shot('smoke-other')
        const back = report.help.find((t) => t.startsWith('✓'))?.replace(/^✓/, '').trim()
        report.back = await switchTo(back)
        step('back', report.back)
      }
      finish(report.errors.length ? 1 : 0)
    } catch (err) {
      report.errors.push(String(err?.stack ?? err))
      finish(1)
    }
  })
}
