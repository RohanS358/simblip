'use client'

// Renders one open page by its kind: infinite Board, paged Doc, PDF reader,
// image, spreadsheet, or presentation. Shared by the desktop split panes and
// the mobile shell so every surface shows the same thing the same way.

import dynamic from 'next/dynamic'
import { useWorkspaceStore, findPageMeta } from '@/lib/store/workspace'
import { InfiniteCanvas } from './canvas'

// The board is the default surface and stays in the main bundle. Every other
// kind is its own chunk, fetched the first time a page of that kind opens —
// a board-only session no longer downloads the doc, PDF, spreadsheet,
// presentation, web and course editors up front.
const fill = () => <div className="min-h-0 flex-1" />
const DocView = dynamic(() => import('./doc-view').then((m) => m.DocView), { ssr: false, loading: fill })
const PdfView = dynamic(() => import('./pdf-view').then((m) => m.PdfView), { ssr: false, loading: fill })
const ImageView = dynamic(() => import('./image-view').then((m) => m.ImageView), { ssr: false, loading: fill })
const XlsxView = dynamic(() => import('./xlsx-view').then((m) => m.XlsxView), { ssr: false, loading: fill })
const PresentationView = dynamic(() => import('./presentation-view').then((m) => m.PresentationView), { ssr: false, loading: fill })
const WebView = dynamic(() => import('./web-view').then((m) => m.WebView), { ssr: false, loading: fill })
const CourseView = dynamic(() => import('./course-view').then((m) => m.CourseView), { ssr: false, loading: fill })

export function PageView({ pageId }: { pageId: string }) {
  const kind = useWorkspaceStore((s) => findPageMeta(s.nodes, pageId)?.pageKind ?? 'board')
  if (kind === 'doc') return <DocView key={pageId} pageId={pageId} />
  if (kind === 'pdf') return <PdfView key={pageId} pageId={pageId} />
  if (kind === 'image') return <ImageView key={pageId} pageId={pageId} />
  if (kind === 'xlsx') return <XlsxView key={pageId} pageId={pageId} />
  if (kind === 'pptx') return <PresentationView key={pageId} pageId={pageId} />
  if (kind === 'web') return <WebView key={pageId} pageId={pageId} />
  if (kind === 'course') return <CourseView key={pageId} pageId={pageId} />
  return <InfiniteCanvas key={pageId} pageId={pageId} />
}

