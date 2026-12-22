// The chart object's data model and type list, without recharts — the
// inspector edits charts on every page, so these must not pull the renderer
// (and recharts) into the notebook's first-load bundle.

import type React from 'react'
import {
  BarChart3,
  LineChart as LineChartIcon,
  AreaChart as AreaChartIcon,
  ScatterChart as ScatterChartIcon,
  PieChart as PieChartIcon,
} from 'lucide-react'

export type ChartType = 'bar' | 'line' | 'area' | 'scatter' | 'pie'

export interface Series {
  name: string
  values: number[]
}

export const splitList = (s: string) => s.split(';').map((c) => c.trim()).filter((c) => c.length > 0)

/** `series` param shape: series separated by "||", each "Name|v1;v2;v3". */
export function parseSeries(raw: string): Series[] {
  if (!raw.trim()) return []
  return raw.split('||').map((part) => {
    const i = part.indexOf('|')
    const name = (i >= 0 ? part.slice(0, i) : 'Series').trim()
    // Blank = missing (NaN → a gap / no bar), not a fake zero.
    const values = (i >= 0 ? part.slice(i + 1) : part).split(';').map((v) => {
      const t = v.trim()
      const n = Number(t)
      return t === '' || !Number.isFinite(n) ? NaN : n
    })
    return { name: name || 'Series', values }
  })
}

export function serializeSeries(list: Series[]): string {
  return list.map((s) => `${s.name}|${s.values.map((v) => (Number.isFinite(v) ? v : '')).join(';')}`).join('||')
}

export const CHART_TYPES: { id: ChartType; icon: React.ComponentType<{ className?: string }>; label: string }[] = [
  { id: 'bar', icon: BarChart3, label: 'Bar' },
  { id: 'line', icon: LineChartIcon, label: 'Line' },
  { id: 'area', icon: AreaChartIcon, label: 'Area' },
  { id: 'scatter', icon: ScatterChartIcon, label: 'Scatter' },
  { id: 'pie', icon: PieChartIcon, label: 'Pie' },
]

