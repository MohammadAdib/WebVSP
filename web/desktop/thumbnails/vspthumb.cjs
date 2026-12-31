// Draws a preview of a .vsp3 file into a PNG with vspthumb (web/wasm/engine/thumb.cpp: OpenVSP compiled to
// WebAssembly, built beside this as vspthumb.js and .wasm). File Explorer's thumbnail handler (dll/) runs it with the
// app's own Node, the model on stdin and the PNG on stdout (`-`): Explorer may run handlers where they can't write files.
//   ELECTRON_RUN_AS_NODE=1 WebVSP.exe vspthumb.cjs <model.vsp3 | -> <out.png | -> [size]
// Exits as vspthumb does: 0 with the PNG written, 2 if the model has nothing to draw, 1 if it couldn't be read.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const [input, output, size = '256'] = process.argv.slice(2)
if (!input || !output) {
  console.error('usage: vspthumb.cjs <model.vsp3 | -> <out.png | -> [size]')
  process.exit(1)
}

/** All of a pipe or file descriptor, written out (pipes can take less than asked). */
function writeAll(fd, data) {
  for (let at = 0; at < data.length; ) at += fs.writeSync(fd, data, at, data.length - at)
}

require(path.join(__dirname, 'vspthumb.js'))({ noInitialRun: true, print: () => {}, printErr: () => {} })
  .then((p) => {
    p.FS.writeFile('/in.vsp3', fs.readFileSync(input === '-' ? 0 : input))
    const code = p.callMain(['/in.vsp3', '/out.png', String(size)])
    if (code === 0) {
      const png = p.FS.readFile('/out.png')
      if (output === '-') writeAll(1, png)
      else fs.writeFileSync(output, png)
    }
    process.exit(code ?? 1)
  })
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
