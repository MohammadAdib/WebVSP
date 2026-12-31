// Desktop builds of the site (site/, scripts/site.mjs: OpenVSP at the root, the legacy OpenVSP 3.43 in legacy/),
// published to GitHub Releases, which is also the update feed. .github/workflows/pages.yml releases one for every push
// to main, numbered by the run (1.0.<run>, set in package.json before it builds).

export default {
  appId: 'com.mohammadadib.webvsp',
  productName: 'WebVSP',
  copyright: 'Copyright © 2026 Mohammad Adib. OpenVSP: NASA Open Source Agreement 1.3.',
  directories: { output: 'release', buildResources: 'build' },
  files: ['main.cjs', 'preload.cjs', 'smoke.cjs', 'package.json'],
  extraResources: [{ from: 'site', to: 'web', filter: ['**/*', '!**/coi-sw.js', '!**/manifest.webmanifest'] }],
  electronLanguages: ['en-US', 'en'], // the app is in English only, and the rest are a good part of the download

  publish: { provider: 'github', owner: 'MohammadAdib', repo: 'WebVSP', releaseType: 'draft' }, // the workflow publishes it once every platform has uploaded

  // OpenVSP's models open in WebVSP from the computer, each in a window of its own
  fileAssociations: [{ ext: 'vsp3', name: 'OpenVSP model', description: 'OpenVSP model', role: 'Editor', icon: 'file', mimeType: 'application/x-openvsp' }],

  win: {
    icon: 'build/icon.ico',
    target: 'nsis',
    // File Explorer previews of .vsp3 files (thumbnails/): the handler, and vspthumb, which draws them (built with the
    // engine, web/wasm/build_wasm.ps1). build/installer.nsh registers them.
    extraResources: [
      { from: 'thumbnails/dll/target/release/webvsp_thumbs.dll', to: 'thumbnails/webvsp_thumbs.dll' },
      { from: 'thumbnails', to: 'thumbnails', filter: ['vspthumb.cjs', 'vspthumb.js', 'vspthumb.wasm'] },
    ],
  },
  nsis: { oneClick: true, perMachine: false, artifactName: 'WebVSP-Setup-${version}.${ext}', shortcutName: 'WebVSP', uninstallDisplayName: 'WebVSP', include: 'build/installer.nsh' },

  mac: {
    icon: 'build/icon-mac.png',
    category: 'public.app-category.developer-tools',
    target: [
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] }, // the zip is what updates download
    ],
    // Not signed with an Apple Developer ID yet: ad-hoc sign so Apple Silicon will run it.
    // To sign and notarize, set identity to your "Developer ID Application" name (or CSC_LINK in CI),
    // turn hardenedRuntime back on, set MAC_SIGNED = true in main.cjs.
    identity: '-',
    hardenedRuntime: false,
  },
  dmg: { artifactName: 'WebVSP-${version}-${arch}.${ext}' },

  linux: {
    icon: 'build/icon.png',
    category: 'Science;Engineering;',
    executableName: 'webvsp',
    target: 'AppImage', // the format that can update itself
  },
  appImage: { artifactName: 'WebVSP-${version}-${arch}.${ext}' },
}
