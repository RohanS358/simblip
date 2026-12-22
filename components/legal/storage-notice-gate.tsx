'use client'

// Keeps the storage notice (and framer-motion, which only it used among the
// root-layout components) out of every page's first-load bundle. It is shown
// once per browser, so for nearly every visit it never loads at all.

import dynamic from 'next/dynamic'
import { useRef } from 'react'
import { useAuthStore } from '@/lib/auth/store'
import { useConsent } from '@/lib/store/consent'

const StorageNotice = dynamic(() => import('./storage-notice').then((m) => m.StorageNotice), { ssr: false })

export function StorageNoticeGate() {
  const authed = useAuthStore((s) => s.status === 'authed' && s.profile?.role !== 'board')
  const seen = useConsent((s) => s.storageNoticeSeen)
  // Once mounted it stays mounted, so its exit animation still plays.
  const mounted = useRef(false)
  if (authed && !seen) mounted.current = true
  return mounted.current ? <StorageNotice /> : null
}
