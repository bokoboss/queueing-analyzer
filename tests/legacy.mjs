import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { strict as assert } from 'node:assert'
const html = readFileSync('legacy/index.html', 'utf8')
const lib = html.slice(html.indexOf('function factorial'), html.indexOf('function showError'))
const { calculateMM1, calculateMMk, calculateMD1, calculateMM1K } = runInNewContext(
  lib + ';({calculateMM1,calculateMMk,calculateMD1,calculateMM1K})',
)
assert.equal(calculateMM1(300, 450).Wq * 3600, 16)
assert.equal(calculateMMk(650, 450, 2).Lq.toFixed(6), '1.574910')
assert.equal(calculateMD1(300, 450).Wq.toFixed(5), '0.00222')
assert.equal(calculateMM1K(450, 450, 5).L, 2.5)
console.log(
  'Legacy checks passed. Observed defects at zero, near unity and large c:',
  calculateMMk(0, 450, 2).Wq,
  calculateMM1K(450.000001, 450, 5).L,
  calculateMMk(80000, 450, 200).Lq,
)
