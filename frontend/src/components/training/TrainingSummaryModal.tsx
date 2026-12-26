"use client"

import React, { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, BookOpen, Printer } from 'lucide-react'

interface TrainingSummaryModalProps {
  open: boolean
  onClose: () => void
  training: any
  trainingId: string | null
}

export default function TrainingSummaryModal({ open, onClose, training, trainingId }: TrainingSummaryModalProps) {
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [open])

  const modules = Array.isArray(training?.modules) ? training.modules : []
  const moduleCount = modules.length

  const openTraining = () => {
    if (!trainingId) {
      alert('Formation manquante. Veuillez régénérer la formation.')
      return
    }
    // Une formation pas encore enregistrée est lue depuis la session.
    if (trainingId.startsWith('temp_')) {
      sessionStorage.setItem(`training_${trainingId}`, JSON.stringify(training))
    }
    window.location.href = `/training/${trainingId}?purchased=true`
  }

  const handlePrint = () => {
    try {
      window.print()
    } catch (e) {}
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {/* Overlay */}
          <div className="absolute inset-0 bg-black/60" onClick={onClose} />

          {/* Modal */}
          <motion.div
            className="relative z-10 w-full max-w-3xl mx-4 bg-white/10 backdrop-blur-xl border border-white/20 rounded-2xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
            initial={{ scale: 0.95, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 20 }}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-slate-900/60 to-slate-800/40">
              <h3 className="text-2xl font-bold">
                <span className="bg-gradient-to-r from-yellow-400 to-orange-500 bg-clip-text text-transparent">
                  {training?.title || 'Sommaire de la formation'}
                </span>
              </h3>
              <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10 text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 text-white overflow-y-auto flex-1" style={{ WebkitOverflowScrolling: 'touch' }}>
              <p className="mb-6 p-4 rounded-xl bg-blue-500/20 border border-blue-400/30 text-sm text-gray-200">
                Votre formation est prête : tous les modules sont inclus. Le contenu de chaque module se crée à son ouverture, sans crédit supplémentaire.
              </p>

              {/* Meta */}
              <div className="flex flex-wrap items-center gap-3 text-sm text-gray-300 mb-4">
                <span className="px-3 py-1 rounded-full bg-white/10 border border-white/10">{moduleCount} modules</span>
                {training?.execution_margin && (
                  <span className="px-3 py-1 rounded-full bg-white/10 border border-white/10">Marge: {training.execution_margin}</span>
                )}
              </div>

              {/* Modules list */}
              <ol className="space-y-3 list-decimal pl-5 mb-6">
                {modules.map((m: any, idx: number) => (
                  <li key={idx} className="rounded-lg border p-4 bg-white/5 border-white/10">
                    <div className="font-semibold text-yellow-300 mb-1">{m.competence}</div>
                    {m.objective && <div className="text-sm text-gray-300">{m.objective}</div>}
                    <div className="flex items-center gap-3 mt-2 text-xs text-gray-400">
                      <span>⏱️ {m.duration}</span>
                      <span>📊 {m.priority}</span>
                      <span>🎯 {m.level}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* Footer avec boutons */}
            <div className="px-6 py-4 border-t border-white/10 bg-gradient-to-r from-slate-900/60 to-slate-800/40">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-gradient-to-r from-blue-600 to-purple-600 text-white font-semibold hover:from-blue-700 hover:to-purple-700 transition-all shadow-lg"
                  onClick={openTraining}
                >
                  <BookOpen className="w-5 h-5" />
                  Ouvrir ma formation
                </button>
                <button
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-white/10 border border-white/20 hover:bg-white/20 text-white transition-all"
                  onClick={handlePrint}
                >
                  <Printer className="w-5 h-5" />
                  Imprimer
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
