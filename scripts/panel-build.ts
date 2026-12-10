import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const dir = '.myelin/dist'
mkdirSync(dir, { recursive: true })
const result = await build({
  entryPoints: ['panel/app.ts'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
})
const html = readFileSync('panel/view.html', 'utf8')
  .replace('/* PANEL_STYLE */', () => readFileSync('panel/style.css', 'utf8'))
  .replace(
    '<script>/* PANEL_SCRIPT */</script>',
    () =>
      '<script type="module">' +
      result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') +
      '</script>',
  )
writeFileSync(dir + '/panel.html', html)
console.log('Built native panel · ' + Buffer.byteLength(html) + ' bytes')
await build({
  entryPoints: ['panel/host.ts'],
  outfile: dir + '/host.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
})
