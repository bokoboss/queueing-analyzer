import katex from 'katex'
import type { Section } from './types'

export type Formula = { data: string; width: number; height: number }

/** Use KaTeX's semantic output and the browser's MathML layout for portable print figures. */
async function raster(source: string, host: HTMLElement): Promise<Formula> {
  katex.render(source, host, { output: 'mathml', throwOnError: true, trust: false })
  const node = host.querySelector('math')!
  const bounds = node.getBoundingClientRect()
  const w = Math.ceil(bounds.width) + 14,
    h = Math.ceil(bounds.height) + 10
  if (w <= 14 || h <= 10 || w > 4096) throw Error('FORMULA_BOUNDS')
  const math = new XMLSerializer().serializeToString(node)
  const svg =
    '<svg width="' +
    w * 3 +
    '" height="' +
    h * 3 +
    '" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" xmlns="http://www.w3.org/2000/svg"><foreignObject width="100%" height="100%">' +
    '<div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;line-height:1;font-size:20px;padding:5px 7px;color:#193F36">' +
    math +
    '</div></foreignObject></svg>'
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = w * 3
  canvas.height = h * 3
  const g = canvas.getContext('2d')!
  g.drawImage(img, 0, 0)
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height).data
  if (!pixels.some((v, i) => i % 4 === 3 && v > 16)) throw Error('FORMULA_EMPTY')
  return { data: canvas.toDataURL(), width: w, height: h }
}

export async function formulas(sections: Section[]) {
  const images = new Map<string, Formula>()
  const equations = sections.find((s) => s.number === 9)
  if (!equations || typeof document === 'undefined') return images
  const host = document.createElement('div')
  host.style.cssText =
    'position:fixed;left:-100000px;top:0;display:flex;line-height:1;font-size:20px;width:max-content;'
  host.setAttribute('aria-hidden', 'true')
  document.body.append(host)
  try {
    for (const row of equations.tables[0]?.rows ?? []) {
      const source = String(row[1])
      if (images.has(source)) continue
      try {
        images.set(source, await raster(source, host))
      } catch {
        /* A linear equation is included if the browser restricts canvas exports. */
      }
    }
  } finally {
    host.remove()
  }
  return images
}
