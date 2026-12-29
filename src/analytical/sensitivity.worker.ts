import { sensitivity } from './engine'
import type { QuickInput } from './schema'

self.onmessage = ({ data }: MessageEvent<QuickInput>) => {
  self.postMessage(sensitivity(data))
}
