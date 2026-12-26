'use client'

import React from 'react'

interface FinanceBackdropProps {
  opacity?: number
  light?: boolean
}

export default function FinanceBackdrop({ opacity: _opacity, light: _light }: FinanceBackdropProps = {}) {
  return (
    <div
      className="fixed inset-0 z-0 bg-gradient-to-b from-white via-slate-50 to-white"
      aria-hidden="true"
    />
  )
}
