import type { Vehicle } from './types'
import { roundProduct } from '../decimal'

// Heap for changing service/availability events. A sorted demand stream is merged
// with the heap in the simulation loop. Position 0 is the next event.
export interface Change {
  t: number
  kind: 'boundary' | 'departure' | 'open' | 'pause' | 'planned'
  lane: number
}
const priority = { departure: 0, open: 1, pause: 2, planned: 2, boundary: 3 }
function before(a: Change, b: Change) {
  return (a.t - b.t || priority[a.kind] - priority[b.kind] || a.lane - b.lane) < 0
}

export class Agenda {
  private items: Change[] = []
  get time() {
    return this.items[0]?.t ?? Infinity
  }
  insert(item: Change) {
    let index = this.items.length
    while (index > 0) {
      const parent = (index - 1) >>> 1
      if (!before(item, this.items[parent])) break
      this.items[index] = this.items[parent]
      index = parent
    }
    this.items[index] = item
  }
  pop() {
    const first = this.items[0]
    const tail = this.items.pop()!
    const n = this.items.length
    if (n > 0) {
      let index = 0
      for (;;) {
        let child = index * 2 + 1
        if (child >= n) break
        if (child + 1 < n && before(this.items[child + 1], this.items[child])) child++
        if (!before(this.items[child], tail)) break
        this.items[index] = this.items[child]
        index = child
      }
      this.items[index] = tail
    }
    return first
  }
}

// A queue is an ordered tree, so a long spillback does not trigger a full scan
// at every arrival. Distances are integer micrometres. Each node carries its
// subtree's length, demand for work and mask of eligible lanes.
export const um = (m: number) => roundProduct(m, 1e6)
export const metres = (x: number) => x / 1e6

export interface Eligibility {
  low: number
  high: number
}
export function mask(lanes: number[]): Eligibility {
  let low = 0
  let high = 0
  for (const lane of lanes) {
    if (lane <= 32) low |= 1 << (lane - 1)
    else high |= 1 << (lane - 33)
  }
  return { low, high }
}
function canServe(set: Eligibility, lane: number) {
  return lane <= 32 ? set.low & (1 << (lane - 1)) : set.high & (1 << (lane - 33))
}

class Node implements Eligibility {
  left: Node | null = null
  right: Node | null = null
  size = 1
  sum: number
  work: number
  low: number
  high: number
  rank: number
  headGap: number
  constructor(
    readonly car: Vehicle,
    readonly length: number,
    readonly gap: number,
    readonly allowed: Eligibility,
    readonly mean: number,
  ) {
    this.sum = length + gap
    this.headGap = gap
    this.work = mean
    this.low = allowed.low
    this.high = allowed.high
    // Deterministic balancing priority. No consumption of simulation random streams.
    let x = Math.imul(car.id, 0x9e3779b1)
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
    this.rank = (x ^ (x >>> 13)) >>> 0
  }
  refresh() {
    const { left, right } = this
    this.size = 1 + (left?.size ?? 0) + (right?.size ?? 0)
    this.sum = this.length + this.gap + (left?.sum ?? 0) + (right?.sum ?? 0)
    this.headGap = left?.headGap ?? this.gap
    this.work = this.mean + (left?.work ?? 0) + (right?.work ?? 0)
    this.low = this.allowed.low | (left?.low ?? 0) | (right?.low ?? 0)
    this.high = this.allowed.high | (left?.high ?? 0) | (right?.high ?? 0)
    return this
  }
}

function join(a: Node | null, b: Node | null): Node | null {
  if (!a || !b) return a || b
  if (a.rank > b.rank) {
    a.right = join(a.right, b)
    return a.refresh()
  }
  b.left = join(a, b.left)
  return b.refresh()
}

export class Line {
  private root: Node | null = null
  get size() {
    return this.root?.size ?? 0
  }
  get distance() {
    return this.root?.sum ?? 0
  }
  get gap() {
    return this.root?.headGap ?? 0
  }
  get work() {
    return this.root?.work ?? 0
  }
  push(car: Vehicle, length: number, gap: number, allowed: Eligibility, mean: number) {
    this.root = join(this.root, new Node(car, length, gap, allowed, mean))
  }

  // First eligible FCFS against the union of subtree lane masks.
  shift(lane: number) {
    let car: Vehicle | null = null
    function remove(node: Node): Node | null {
      if (node.left && canServe(node.left, lane)) node.left = remove(node.left)
      else if (canServe(node.allowed, lane)) {
        car = node.car
        return join(node.left, node.right)
      } else node.right = remove(node.right!)
      return node.refresh()
    }
    if (this.root && canServe(this.root, lane)) this.root = remove(this.root)
    return car as Vehicle | null
  }

  // Number of waiting vehicles whose rear is strictly beyond the boundary.
  over(available: number) {
    let n = this.root
    let fit = 0
    while (n) {
      const prefix = (n.left?.sum ?? 0) + n.length + n.gap
      if (prefix <= available) {
        fit += (n.left?.size ?? 0) + 1
        available -= prefix
        n = n.right
      } else n = n.left
    }
    return this.size - fit
  }
}
