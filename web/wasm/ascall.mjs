// Rewrites OpenVSP's AngelScript registrations to WebVSP's calling-convention macros (src/geom_core/ScriptCall.h),
// which register every function through a generic wrapper in WebAssembly (and natively elsewhere):
//   asMETHOD( C, m ), asCALL_THISCALL          ->  VSP_MFN( C, m )
//   asFUNCTIONPR( f, ( int ), void ), asCALL_CDECL  ->  VSP_FN_PR( f, ( int ), void )   and so on.
// For merging an OpenVSP release: take its src/geom_core/ScriptMgr.cpp, run this on it, and add back WebVSP's own
// lines (#include "ScriptCall.h" after "ScriptMgr.h", and the Cylinder's CYLINDER_GEOM_SCREEN):
//   node web/wasm/ascall.mjs <in.cpp> <out.cpp>
// The message callback stays native (AngelScript calls it itself, not a script).
import fs from 'node:fs'

const [, , inFile, outFile] = process.argv
if (!inFile || !outFile) {
  console.error('usage: node ascall.mjs <in.cpp> <out.cpp>')
  process.exit(1)
}
const src = fs.readFileSync(inFile, 'utf8')
const MAP = {
  'asFUNCTION:asCALL_CDECL': 'VSP_FN',
  'asFUNCTIONPR:asCALL_CDECL': 'VSP_FN_PR',
  'asMETHOD:asCALL_THISCALL': 'VSP_MFN',
  'asMETHODPR:asCALL_THISCALL': 'VSP_MFN_PR',
  'asMETHOD:asCALL_THISCALL_ASGLOBAL': 'VSP_MFN_GLOBAL',
  'asMETHODPR:asCALL_THISCALL_ASGLOBAL': 'VSP_MFN_GLOBAL_PR',
  'asFUNCTION:asCALL_CDECL_OBJFIRST': 'VSP_OBJ_FIRST',
  'asFUNCTIONPR:asCALL_CDECL_OBJFIRST': 'VSP_OBJ_FIRST_PR',
  'asFUNCTION:asCALL_CDECL_OBJLAST': 'VSP_OBJ_LAST',
  'asFUNCTIONPR:asCALL_CDECL_OBJLAST': 'VSP_OBJ_LAST_PR',
}

let out = ''
let at = 0
let rewritten = 0
const re = /\b(asFUNCTIONPR|asFUNCTION|asMETHODPR|asMETHOD)\s*\(/g
for (let m; (m = re.exec(src)); ) {
  // The macro's arguments, parentheses balanced, then its calling convention
  let j = m.index + m[0].length
  for (let depth = 1; depth && j < src.length; j++) depth += src[j] === '(' ? 1 : src[j] === ')' ? -1 : 0
  const args = src.slice(m.index + m[0].length - 1, j)
  const conv = src.slice(j).match(/^\s*,\s*(asCALL_\w+)/)
  const macro = conv && MAP[`${m[1]}:${conv[1]}`]
  if (!macro) continue
  out += src.slice(at, m.index) + macro + args
  at = j + conv[0].length
  re.lastIndex = at
  rewritten++
}
out += src.slice(at)
fs.writeFileSync(outFile, out)
const left = (out.match(/\basCALL_(CDECL|THISCALL)\w*/g) ?? []).length
console.log(`${rewritten} registrations rewritten; ${left} native calling convention(s) left (1 expected: the message callback)`)
