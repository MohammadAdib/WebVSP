// Screenshots of the desktop app's window for the README, title bar and window buttons included:
//   SHOTS='[["js", "..."], ["shot", "desktop-1"]]' electron scripts/shots.cjs <model.vsp3> <folder>
// Opens the model (use a copy: nothing is saved, but it's the app's own file then), runs the steps in SHOTS and saves
// each shot as <name>.png in the folder (without steps, one: desktop.png). Runs main.cjs with site/ as it is
// (scripts/site.mjs), with settings of its own.
'use strict'

const path = require('node:path')
const fs = require('node:fs')

const out = path.resolve(process.argv.find((a, i) => i > 1 && !a.toLowerCase().endsWith('.vsp3') && !a.startsWith('-')) ?? 'shots')
process.env.WEBVSP_DATA ||= path.join(out, 'data')
fs.rmSync(process.env.WEBVSP_DATA, { recursive: true, force: true })
require('../main.cjs')

const { app, BrowserWindow, desktopCapturer, screen } = require('electron')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(async () => {
  try {
    let win
    while (!(win = BrowserWindow.getAllWindows()[0])) await wait(50)
    const wc = win.webContents
    const js = (code) => wc.executeJavaScript(code)
    const until = async (code) => {
      for (;;) {
        if (await js(code).catch(() => false)) return
        await wait(100)
      }
    }
    // 2880 x 1728 on the screen, like the README's other screenshots
    const { scaleFactor } = screen.getPrimaryDisplay()
    win.setBounds({ x: 0, y: 0, width: Math.round(2880 / scaleFactor), height: Math.round(1728 / scaleFactor) })
    await until(`document.querySelector('.topbar')?.dataset.ready === '1'`)
    await until(`__webvspEngine.request('GET', '/model').then((t) => !!t.fileName)`)
    const shot = async (name) => {
      await wait(2500)
      const size = win.getBounds()
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) } })
      const src = sources.find((s) => s.id === win.getMediaSourceId())
      fs.writeFileSync(path.join(out, `${name}.png`), src.thumbnail.toPNG())
      console.log(`${name}.png ${JSON.stringify(src.thumbnail.getSize())}`)
    }
    // SHOTS: what to do, as JSON: [["js", "<code run in the page>"], ["wait", ms], ["shot", "<name>"], ...]
    const steps = JSON.parse(process.env.SHOTS || '[]')
    for (const [kind, arg] of steps) {
      if (kind === 'shot') await shot(arg)
      else if (kind === 'js') await js(arg)
      else if (kind === 'wait') await wait(arg)
    }
    if (!steps.length) await shot('desktop')
  } catch (err) {
    console.error(err)
  }
  app.exit(0)
})
