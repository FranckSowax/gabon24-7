'use client'

import React, { useState, useEffect } from 'react'
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
import axios from '@/lib/axios'
import { supabase } from '@/lib/supabase'

interface YouTubeVideo {
  id: string
  title: string
  thumbnail: string
  url: string
  publishedAt: string
  duration?: string
}

interface YouTubeWidgetProps {
  className?: string
}

const SLOW_SERVER_MS = 4000

const FALLBACK_VIDEO: YouTubeVideo = {
  id: 'fallback-journal',
  title: 'Journal télévisé - Gabon 24',
  thumbnail: '/369309819_1696052364152294_5673051963922538250_n.jpg',
  url: 'https://www.youtube.com/@gabon24',
  publishedAt: '',
}

// Images à essayer dans l'ordre : `maxresdefault` n'existe pas pour toutes les
// vidéos, `hqdefault` toujours.
function thumbnailsOf(video: YouTubeVideo): string[] {
  const candidates = [video.thumbnail]
  if (/^[\w-]{11}$/.test(video.id)) candidates.push(`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`)
  candidates.push(FALLBACK_VIDEO.thumbnail)
  return candidates.filter(Boolean)
}

export default function YouTubeWidget({ className = '' }: YouTubeWidgetProps) {
  const [latestVideo, setLatestVideo] = useState<YouTubeVideo | null>(null)
  const [brokenThumbnails, setBrokenThumbnails] = useState<string[]>([])

  useEffect(() => {
    let active = true
    let received = false

    // Dernière vidéo enregistrée : affichée si le serveur est lent ou en panne.
    const showSaved = async () => {
      const { data } = await supabase
        .from('youtube_cache')
        .select('video_id, title, thumbnail, url, published_at, duration')
        .eq('is_active', true)
        .order('published_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!active || received || !data) return
      setLatestVideo((current) => current && current.id !== FALLBACK_VIDEO.id ? current : {
        id: data.video_id,
        title: data.title,
        thumbnail: data.thumbnail,
        url: data.url,
        publishedAt: data.published_at,
        duration: data.duration,
      })
    }

    const load = async () => {
      const slow = window.setTimeout(() => { showSaved().catch(() => {}) }, SLOW_SERVER_MS)
      try {
        const response = await axios.get(`${API_URL}/api/youtube`, { timeout: 25000 })
        const video = Array.isArray(response.data) ? response.data[0] : null
        if (!video) throw new Error('Aucune vidéo')
        if (!active) return
        received = true
        setLatestVideo(video)
      } catch {
        await showSaved().catch(() => {})
        if (active) setLatestVideo((current) => current ?? FALLBACK_VIDEO)
      } finally {
        window.clearTimeout(slow)
      }
    }

    load()
    const interval = window.setInterval(load, 5 * 60 * 1000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [])

  const thumbnail = latestVideo
    ? thumbnailsOf(latestVideo).find((url) => !brokenThumbnails.includes(url))
    : undefined

  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString)
      return date.toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      })
    } catch {
      return 'Date inconnue'
    }
  }

  const handleVideoClick = () => {
    if (latestVideo?.url) {
      window.open(latestVideo.url, '_blank', 'noopener,noreferrer')
    }
  }

  if (!latestVideo) {
    return (
      <div className={`bg-white rounded-lg shadow-sm border border-gray-200 p-4 ${className}`}>
        <div className="flex items-center space-x-2 mb-3">
          <div className="w-6 h-6 bg-red-500 rounded-full flex items-center justify-center">
            <span className="text-white text-xs font-bold">▶</span>
          </div>
          <h3 className="font-semibold text-gray-900">Journal TV</h3>
        </div>
        <div className="animate-pulse">
          <div className="bg-gray-300 rounded-lg aspect-video mb-3"></div>
          <div className="h-4 bg-gray-300 rounded mb-2"></div>
          <div className="h-3 bg-gray-300 rounded w-2/3"></div>
        </div>
      </div>
    )
  }

  return (
    <div className={`bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden hover:shadow-md transition-shadow flex flex-col ${className}`}>
      {/* Header */}
      <div className="p-4 pb-3">
        <div className="flex items-center space-x-2 mb-3">
          <div className="w-6 h-6 bg-red-500 rounded-full flex items-center justify-center">
            <span className="text-white text-xs font-bold">▶</span>
          </div>
          <h3 className="font-semibold text-gray-900">Journal TV</h3>
          <span className="text-xs text-green-600 bg-green-100 px-2 py-1 rounded-full font-medium">
            DERNIER
          </span>
        </div>
      </div>

      {/* Video Thumbnail */}
      <div
        className="relative cursor-pointer group flex-1 min-h-0"
        onClick={handleVideoClick}
      >
        <div className="bg-gray-900 relative overflow-hidden w-full h-full min-h-[160px]">
          {thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnail}
              onError={() => setBrokenThumbnails((list) => [...list, thumbnail])}
              onLoad={(event) => {
                // Vidéo retirée : YouTube renvoie une image grise de 120 px au lieu d'une erreur.
                if (thumbnail !== FALLBACK_VIDEO.thumbnail && event.currentTarget.naturalWidth <= 120) {
                  setBrokenThumbnails((list) => [...list, thumbnail])
                }
              }}
              alt={latestVideo.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-red-500 to-red-600 flex items-center justify-center">
              <span className="text-white text-4xl">▶</span>
            </div>
          )}
          
          {/* Play Overlay */}
          <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all duration-300 flex items-center justify-center">
            <div className="w-16 h-16 bg-red-500 bg-opacity-90 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 transform group-hover:scale-110">
              <span className="text-white text-xl ml-1">▶</span>
            </div>
          </div>

          {/* Duration Badge (if available) */}
          {latestVideo.duration && latestVideo.duration !== 'N/A' && (
            <div className="absolute bottom-2 right-2 bg-black bg-opacity-75 text-white text-xs px-2 py-1 rounded">
              {latestVideo.duration}
            </div>
          )}
        </div>
      </div>

      {/* Video Info */}
      <div className="p-4 pt-3">
        <h4 
          className="font-medium text-sm text-gray-900 line-clamp-2 cursor-pointer hover:text-red-600 transition-colors"
          onClick={handleVideoClick}
        >
          {latestVideo.title}
        </h4>
        <div className="flex items-center justify-between mt-2">
          <span className="text-xs text-gray-500">
            Gabon 24
          </span>
          <span className="text-xs text-gray-500">
            {latestVideo.publishedAt && formatDate(latestVideo.publishedAt)}
          </span>
        </div>
      </div>

      {/* Action Button */}
      <div className="px-4 pb-4">
        <button
          onClick={handleVideoClick}
          className="w-full bg-red-500 hover:bg-red-600 text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors duration-200 flex items-center justify-center space-x-2"
        >
          <span>▶</span>
          <span>Regarder sur YouTube</span>
        </button>
      </div>
    </div>
  )
}
