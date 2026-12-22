'use client'

import type { ObjectRendererProps } from './types'
import dynamic from 'next/dynamic'
import { RichTextArea, FILLS } from './text'
import { cn } from '@/lib/utils'

// Attached-file notes (PDF/doc/sheet viewers) are rare; their renderers load
// on first use instead of riding along with every sticky note.
const FileObject = dynamic(() => import('./file-view').then((m) => m.FileObject), { ssr: false })

export function NoteObject(props: ObjectRendererProps) {
  // Session document elements ride the note kind (HTML surface on canvas).
  if (props.object.metadata.render === 'file') return <FileObject {...props} />
  const color = (props.object.metadata.color as string) ?? 'amber'
  return (
    <div
      className={cn(
        'relative h-full w-full rounded-xl p-3 hairline shadow-sm',
        FILLS[color] ?? FILLS.amber
      )}
    >
      <RichTextArea
        {...props}
        placeholder="Write a note…"
        padY={24 /* p-3 top + bottom, so the box grows before clipping */}
        className="text-[13.5px]"
      />
    </div>
  )
}
