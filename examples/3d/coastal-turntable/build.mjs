import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

/** Bundle the browser viewport and its installed Three.js dependency into
 * an offline HTML file. CSS and JavaScript are inlined for file:// playback. */
async function buildDemo() {
  const output = new URL('../../../outputs/coastal-turntable/index.html', import.meta.url)
  const [template, css, demoLicense, threeLicense, bundle] = await Promise.all([
    readFile(new URL('./index.html', import.meta.url), 'utf8'),
    readFile(new URL('./styles.css', import.meta.url), 'utf8'),
    readFile(new URL('../../../LICENSE', import.meta.url), 'utf8'),
    readFile(new URL('../LICENSE', import.meta.resolve('three')), 'utf8'),
    build({
      entryPoints: [fileURLToPath(new URL('./main.mjs', import.meta.url))],
      bundle: true,
      format: 'iife',
      target: 'es2022',
      minify: true,
      legalComments: 'inline',
      write: false,
    }),
  ])
  const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const html = template
    .replace('</html>', () => `</html>\n<!--\n${demoLicense.trim()}\n\n${threeLicense.trim()}\n-->`)
    .replace('<!-- styles -->', () => `<style>\n${css}</style>`)
    .replace('<!-- script -->', () => `<script>\n${script}</script>`)
  await mkdir(new URL('.', output), { recursive: true })
  await writeFile(output, html)
  console.log(fileURLToPath(output))
}

await buildDemo()
