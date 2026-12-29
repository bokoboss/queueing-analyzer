import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const pkg = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages
const lines = [
  'Queueing Analyzer 2.0 · packaged dependency notices',
  'Includes license information for installed runtime dependencies. Some packages are Node-specific and are not part of the browser bundle.',
  '',
  readFileSync('src/report/fonts/OFL.txt', 'utf8'),
]
for (const [path, p] of Object.entries(pkg)) {
  if (!path || p.dev || !existsSync(path)) continue
  const name = path.split('node_modules/').at(-1)
  const licenses = readdirSync(path, { withFileTypes: true }).filter(
    (f) => f.isFile() && /^(licen[cs]e|notice|copying)(\..*)?$/i.test(f.name),
  )
  lines.push(
    '',
    '-----',
    name + ' ' + p.version + ' · ' + (p.license ?? 'see package license'),
    'https://www.npmjs.com/package/' + name + '/v/' + p.version,
  )
  for (const f of licenses) lines.push(readFileSync(join(path, f.name), 'utf8'))
  if (!licenses.length && !p.license) throw Error('Missing notice ' + name)
}
if (!readFileSync('dist/index.html', 'utf8').includes('/queueing-analyzer/'))
  throw Error('Missing static base path')
for (const unexpected of ['QA2', 'legacy', 'tmp', 'output', 'tests'])
  if (existsSync('dist/' + unexpected)) throw Error('Private directory in build')
writeFileSync('dist/THIRD-PARTY-NOTICES.txt', lines.join('\n'))
console.log('Notices built and distribution checked.')
