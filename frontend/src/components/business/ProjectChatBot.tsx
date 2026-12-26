'use client'

import React, { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { MessageCircle, X, Send, Zap, Sparkles, Bot, User, AlertCircle, CheckCircle } from 'lucide-react'
import { AIModelType, ChatMessage, AI_MODELS, ChatContextData } from '@/types/project-chat'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

interface ProjectChatBotProps {
  projectId: string
  userId: string
  projectData: {
    titre: string
    description: string
    secteur: string
    budget: string
    phase: string
    progression: number
    cumulative_context?: any[]
    plan_action_steps?: any[]
  }
  documents?: any[]
  notes?: any[]
  userCredits: number
  onCreditsChange?: () => void
}

export default function ProjectChatBot({
  projectId,
  userId,
  projectData,
  documents = [],
  notes = [],
  userCredits,
  onCreditsChange
}: ProjectChatBotProps) {
  const [isOpen, setIsOpen] = useState(true)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputMessage, setInputMessage] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [totalCreditsUsed, setTotalCreditsUsed] = useState(0)
  const [costPerMessage, setCostPerMessage] = useState(2) // grille tarifaire (chat_message), confirmé par le backend
  const [remainingCredits, setRemainingCredits] = useState(userCredits) // solde réel restant
  useEffect(() => { setRemainingCredits(userCredits) }, [userCredits])
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Refs pour archiver automatiquement la conversation au démontage
  // (changement d'onglet, fermeture du projet, fermeture de l'app)
  const conversationIdRef = useRef<string | null>(null)
  const messageCountRef = useRef(0)
  const endedRef = useRef(false)
  useEffect(() => { conversationIdRef.current = conversationId }, [conversationId])
  useEffect(() => { messageCountRef.current = messages.length }, [messages])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages])

  // Archivage automatique (résumé IA + stockage dans Mes Documents) à la sortie
  useEffect(() => {
    const archive = () => {
      const cid = conversationIdRef.current
      if (!cid || messageCountRef.current === 0 || endedRef.current) return
      endedRef.current = true
      try {
        const payload = JSON.stringify({ conversationId: cid, projectId })
        if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
          navigator.sendBeacon(`${API_URL}/api/project-chat/end-conversation`, new Blob([payload], { type: 'application/json' }))
        } else {
          fetch(`${API_URL}/api/project-chat/end-conversation`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true
          })
        }
      } catch { /* noop */ }
    }
    if (typeof window !== 'undefined') window.addEventListener('beforeunload', archive)
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('beforeunload', archive)
      archive() // démontage du composant (changement d'onglet/section)
    }
  }, [projectId])

  const buildContextData = (): ChatContextData => {
    return {
      project: {
        titre: projectData.titre,
        description: projectData.description,
        secteur: projectData.secteur,
        budget: projectData.budget,
        phase: projectData.phase,
        progression: projectData.progression
      },
      cumulativeContext: (projectData.cumulative_context || []).map(ctx => ({
        type: ctx.type,
        content: ctx.content,
        date: ctx.date
      })),
      documents: documents.map(doc => ({
        type: doc.document_type,
        title: doc.title,
        summary: doc.content?.substring(0, 300) || ''
      })),
      planActionSteps: projectData.plan_action_steps,
      notes: notes?.map(note => ({
        content: note.note_content,
        date: note.created_at
      }))
    }
  }

  const handleSendMessage = async () => {
    if (!inputMessage.trim() || isSending) return

    // Les crédits sont débités côté backend selon la grille (chat_message)

    setIsSending(true)

    try {
      const response = await fetch(`${API_URL}/api/project-chat/send-message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId,
          projectId,
          userId,
          modelType: 'gpt-4.1-mini',
          message: inputMessage,
          contextData: buildContextData()
        })
      })

      const data = await response.json()

      if (data.success) {
        // Ajouter message utilisateur
        setMessages(prev => [...prev, {
          id: Date.now().toString(),
          conversation_id: data.conversationId,
          role: 'user',
          content: inputMessage,
          credits_consumed: 0,
          created_at: new Date().toISOString()
        }])

        // Ajouter réponse assistant
        setMessages(prev => [...prev, data.message])
        
        setConversationId(data.conversationId)
        if (typeof data.creditsUsed === 'number') {
          setCostPerMessage(data.creditsUsed)
          setTotalCreditsUsed(prev => prev + data.creditsUsed)
        }
        if (typeof data.remainingCredits === 'number') setRemainingCredits(data.remainingCredits)
        onCreditsChange?.() // resynchronise le solde affiché ailleurs (sidebar)
        setInputMessage('')
      } else {
        alert(data.error || 'Erreur lors de l\'envoi du message')
      }
    } catch (error) {
      console.error('Erreur send message:', error)
      alert('Erreur réseau')
    } finally {
      setIsSending(false)
    }
  }

  const handleEndConversation = async () => {
    if (!conversationId || messages.length === 0) {
      setMessages([])
      setConversationId(null)
      return
    }

    if (!confirm('Terminer la conversation ? Un résumé sera généré par l\'IA et ajouté à vos documents.')) {
      return
    }

    try {
      endedRef.current = true // évite le double archivage par le démontage
      const res = await fetch(`${API_URL}/api/project-chat/end-conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId, projectId })
      })
      const data = await res.json().catch(() => ({}))

      // Nouvelle conversation (le panneau reste ouvert)
      setMessages([])
      setConversationId(null)
      setTotalCreditsUsed(0)
      endedRef.current = false
      if (data?.success && !data?.empty) {
        alert('✅ Résumé de la conversation ajouté à vos documents.')
      }
    } catch (error) {
      console.error('Erreur end conversation:', error)
      endedRef.current = false
    }
  }

  return (
    <>
      {/* Modal Chat - Toujours ouvert */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="w-full h-full flex items-center justify-center"
          >
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              className="bg-white border rounded-2xl w-full max-w-4xl h-[85vh] flex flex-col shadow-2xl border border-slate-200"
            >
              {/* Header */}
              <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-[#697357] to-[#4d553e] text-white">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center p-2">
                    <img src="/logo-gabon-insight.png" alt="Gabon Insight" className="w-full h-full object-contain" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-lg">Gabon Insight</h3>
                    <p className="text-xs text-white/80">
                      Conseiller IA pour votre projet
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    title={`${costPerMessage} crédits par message${totalCreditsUsed > 0 ? ` · ${totalCreditsUsed} utilisés cette session` : ''}`}
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg ${
                      remainingCredits < costPerMessage ? 'bg-red-500/30 text-red-50' : 'bg-white/15 text-white'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-200" />
                    Solde : {remainingCredits} cr
                  </span>
                  {messages.length > 0 && (
                    <button
                      onClick={handleEndConversation}
                      title="Terminer la conversation et enregistrer un résumé dans vos documents"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 text-white px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <CheckCircle className="w-4 h-4" />
                      Terminer & résumer
                    </button>
                  )}
                </div>
              </div>

              {/* Messages */}
              <>
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {messages.length === 0 && (
                      <div className="text-center py-12">
                        <div className="text-6xl mb-4">🤖</div>
                        <h4 className="text-lg font-bold text-slate-900 mb-2">
                          Commencez la conversation
                        </h4>
                        <p className="text-slate-500 text-sm mb-3">
                          Posez toutes vos questions sur votre projet
                        </p>
                        <div className="max-w-md mx-auto p-3 bg-[#697357]/10 rounded-lg border border-[#697357]/20">
                          <p className="text-xs text-[#697357]">
                            💡 L'assistant a accès à tout le contexte : documents, historique, notes, plan d'action
                          </p>
                        </div>
                      </div>
                    )}

                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        {msg.role === 'assistant' && (
                          <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0 p-1">
                            <img src="/logo-gabon-insight.png" alt="Gabon Insight" className="w-full h-full object-contain" />
                          </div>
                        )}
                        
                        <div className={`max-w-[80%] ${msg.role === 'user' ? 'bg-[#697357]' : 'bg-slate-100'} rounded-2xl px-4 py-3`}>
                          <p className={`text-sm whitespace-pre-wrap ${msg.role === 'user' ? 'text-white' : 'text-slate-900'}`}>{msg.content}</p>
                        </div>

                        {msg.role === 'user' && (
                          <div className="w-8 h-8 rounded-full bg-gradient-to-r from-[#8a9576] to-[#697357] flex items-center justify-center flex-shrink-0">
                            <User className="w-5 h-5 text-white" />
                          </div>
                        )}
                      </div>
                    ))}

                    {isSending && (
                      <div className="flex gap-3">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center p-1">
                          <img src="/logo-gabon-insight.png" alt="Gabon Insight" className="w-full h-full object-contain" />
                        </div>
                        <div className="bg-slate-100 rounded-2xl px-4 py-3">
                          <div className="flex gap-1">
                            <div className="w-2 h-2 bg-[#697357] rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                            <div className="w-2 h-2 bg-[#697357] rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                            <div className="w-2 h-2 bg-[#697357] rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                          </div>
                        </div>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>

                  {/* Input */}
                  <div className="p-4 border-t border-slate-200 bg-slate-50">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={inputMessage}
                        onChange={(e) => setInputMessage(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
                        placeholder="Posez votre question..."
                        className="flex-1 px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#697357]"
                        disabled={isSending}
                      />
                      <button
                        onClick={handleSendMessage}
                        disabled={!inputMessage.trim() || isSending}
                        className="px-4 py-3 bg-gradient-to-r from-[#697357] to-[#4d553e] text-white rounded-xl hover:from-[#4d553e] hover:to-[#3a4030] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Send className="w-5 h-5" />
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-slate-500 text-center">
                      Gabon Insight • Conseiller IA • {costPerMessage} crédits / message
                    </p>
                  </div>
                </>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    )
  }
