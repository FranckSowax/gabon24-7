'use client'

import { ReactNode, useState } from 'react'
import Header from '@/components/layout/Header'
import Sidebar from '@/components/layout/Sidebar'
import Footer from '@/components/layout/Footer'

/** Cadre commun des pages de veille : en-tête, menu, pied de page. */
export default function VeilleShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <div className="min-h-screen bg-white flex flex-col">
      <Header onMobileMenuToggle={() => setMenuOpen(true)} />
      <div className="flex flex-1">
        <Sidebar isMobileOpen={menuOpen} onMobileClose={() => setMenuOpen(false)} />
        <div className="flex-1 lg:ml-64 min-w-0 flex flex-col">
          <main className="flex-1">{children}</main>
          <Footer />
        </div>
      </div>
    </div>
  )
}
