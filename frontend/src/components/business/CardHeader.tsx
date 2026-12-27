import React from 'react'

interface CardHeaderProps {
  title: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  /** Pastille d'état ou libellé affiché au-dessus du titre. */
  badge?: React.ReactNode
  /** light : carte blanche ; dark : carte verte mise en avant ; muted : outil pas encore disponible. */
  tone?: 'light' | 'dark' | 'muted'
}

const TONES = {
  light: {
    band: 'bg-[#f4f1e6] border-[#e6dfca]',
    icon: 'bg-[#4d553e] text-[#f4e9c8]',
    title: 'text-slate-900',
  },
  dark: {
    band: 'bg-black/15 border-white/15',
    icon: 'bg-amber-200 text-[#3a4030]',
    title: 'text-white',
  },
  muted: {
    band: 'bg-slate-50 border-slate-200',
    icon: 'bg-slate-200 text-slate-600',
    title: 'text-slate-700',
  },
}

/** En-tête des cartes du projet : icône dédiée et titre, sans média à télécharger. */
export default function CardHeader({ title, icon: Icon, badge, tone = 'light' }: CardHeaderProps) {
  const t = TONES[tone]

  return (
    <div className={`relative -mx-6 -mt-6 mb-5 flex min-h-[112px] items-center gap-4 border-b px-6 py-5 ${t.band}`}>
      <div className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl ${t.icon}`}>
        <Icon className="h-8 w-8" strokeWidth={1.75} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        {badge}
        <h3 className={`text-xl font-bold leading-tight ${t.title}`}>{title}</h3>
      </div>
    </div>
  )
}
