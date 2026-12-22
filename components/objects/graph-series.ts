// The graph object's palette and series parsing, without the renderer.
// The inspector, probe layer, chart and 3D surface only need these; importing
// them from graph.tsx pulled recharts (and the graph renderer) into the
// notebook's first-load bundle even on pages with no graph.

import { readBuffer } from '@/lib/physics/bus'
import { parseBindings, type Binding } from '@/lib/scene/bindings'
import { getString, type ObjectRendererProps } from './types'

export const GRAPH_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]
export const splitList = (s: string) =>
  s
    .split(';')
    .map((c) => c.trim())
    .filter(Boolean)
/** A graph series is just a binding — one object's one channel. */
export type GraphSeries = Binding

/** Parse the `series` param, falling back to legacy sourceId+yChannels. */
export function parseSeries(object: ObjectRendererProps['object']): GraphSeries[] {
  const bound = parseBindings(getString(object, 'series'))
  if (bound.length > 0) return bound
  // Legacy format: one source, comma/semicolon-separated channels.
  const sourceId = getString(object, 'sourceId')
  if (!sourceId) return []
  const channels = getString(object, 'yChannels')
    .split(/[,;]/)
    .map((c) => c.trim())
    .filter(Boolean)
  const chs = channels.length > 0 ? channels : (readBuffer(sourceId)?.channelNames.slice(0, 2) ?? [])
  return chs.map((channel) => ({ objectId: sourceId, channel }))
}

