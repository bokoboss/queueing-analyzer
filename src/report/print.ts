import type { Cell, Table } from './types'

const symbols: Record<string, string> = {
  lambda: 'λ',
  mu: 'μ',
  rho: 'ρ',
  sigma: 'σ',
  alpha: 'α',
  beta: 'β',
  theta: 'θ',
  pi: 'π',
  ell: 'ℓ',
  Delta: 'Δ',
  Sigma: 'Σ',
  sum: 'Σ',
  prod: 'Π',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  neq: '≠',
  gt: '>',
  lt: '<',
  infty: '∞',
  times: '×',
  cdot: '·',
  div: '÷',
  to: '→',
  rightarrow: '→',
  sqrt: '√',
  ldots: '…',
  dots: '…',
  rm: '',
  quad: '   ',
  qquad: '    ',
  left: '',
  right: '',
  text: '',
  operatorname: '',
  mathrm: '',
  mathbb: '',
  overline: 'mean',
  bar: 'mean',
  hat: 'est.',
  max: 'max',
  min: 'min',
  exp: 'exp',
  log: 'log',
  mid: '|',
  vert: '|',
  lceil: 'ceil(',
  rceil: ')',
  lfloor: 'floor(',
  rfloor: ')',
  in: ' in ',
  cup: ' union ',
  bigcup: 'union',
  int: 'integral',
  approx: '≈',
  sim: '~',
  quadspace: ' ',
  pm: '±',
  frac: 'frac',
}

/** Typeset the engine's TeX subset for editable text cells. The unmodified source is retained in XLSX, JSON and MD. */
export function plainEquation(src: string) {
  let i = 0
  function group(): string {
    let out = ''
    while (i < src.length) {
      const c = src[i++]
      if (c === '}') break
      if (c === '{') {
        const scripted = src[i - 2] === '^' || src[i - 2] === '_'
        const part = group()
        out += scripted && part.length > 1 ? '(' + part + ')' : part
        continue
      }
      if (c !== '\\') {
        out += c
        continue
      }
      const token = src.slice(i).match(/^[a-zA-Z]+/)?.[0]
      if (!token) {
        const escaped = src[i++] ?? ''
        out += ',;!'.includes(escaped) ? ' ' : escaped
        continue
      }
      i += token.length
      if (token === 'frac' && src[i] === '{') {
        i++
        const top = group()
        if (src[i] === '{') {
          i++
          out += '(' + top + ')/(' + group() + ')'
        } else out += '(' + top + ')/'
      } else out += symbols[token] ?? token
    }
    return out
  }
  return group()
    .replace(/\^2(?!\d)/g, '²')
    .replace(/\^3(?!\d)/g, '³')
}

export function printable(section: number, tb: Table) {
  const rows = tb.rows.map((row) =>
    row.map((v, i) => (section === 9 && i === 1 ? plainEquation(String(v)) : String(v ?? 'N/A'))),
  )
  const weights = tb.headers.map((h, i) => {
    const max = rows.reduce((m, row) => Math.max(m, row[i].length), h.length)
    const min = tb.headers.length <= 4 ? 10 : 7
    return Math.max(min, Math.min(tb.headers.length <= 3 ? 60 : 30, max))
  })
  const total = weights.reduce((a, b) => a + b, 0)
  const widths = weights.map((w) => w / total)
  return { rows, widths }
}

const breaker =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th', { granularity: 'word' }) : null
export function pdfText(value: Cell) {
  const text = String(value ?? 'N/A')
    .replaceAll('∪', ' union ')
    .replaceAll('∩', ' intersection ')
    .replaceAll('↔', '<->')
    .replaceAll('✓', 'OK')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  if (!breaker || !/[\u0E00-\u0E7F]/.test(text)) return text
  return Array.from(breaker.segment(text), (v) => v.segment).join('\u200b')
}
