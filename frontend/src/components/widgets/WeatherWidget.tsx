'use client';

import React, { useState, useEffect } from 'react';
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
import axios from '@/lib/axios';
import { Sun, Moon, Cloud, CloudRain, CloudLightning, MapPin, RefreshCw } from 'lucide-react';

interface ForecastItem {
  dt: number;
  temp_max: number;
  temp_min: number;
  description: string;
  icon: string;
}

interface WeatherData {
  temperature: number;
  feels_like: number;
  humidity: number;
  weather_description: string;
  weather_icon: string;
  wind_speed: number;
  updated_at: string;
  forecast: ForecastItem[];
}

const GABON_CITIES = [
  { name: 'Libreville', province: 'Estuaire' },
  { name: 'Port-Gentil', province: 'Ogooué-Maritime' },
  { name: 'Oyem', province: 'Woleu-Ntem' },
  { name: 'Franceville', province: 'Haut-Ogooué' }
];

// Composant d'icône météo simple sans animation
const WeatherIcon = ({ icon, size = 'lg' }: { icon: string; size?: 'sm' | 'md' | 'lg' | 'xl' }) => {
  const sizeClasses = {
    sm: 'w-5 h-5',
    md: 'w-8 h-8',
    lg: 'w-12 h-12',
    xl: 'w-14 h-14'
  };
  
  const iconMap: { [key: string]: React.ReactNode } = {
    '01d': <Sun className={`${sizeClasses[size]} text-amber-400`} />,
    '01n': <Moon className={`${sizeClasses[size]} text-indigo-300`} />,
    '02d': <Cloud className={`${sizeClasses[size]} text-gray-400`} />,
    '02n': <Cloud className={`${sizeClasses[size]} text-gray-500`} />,
    '03d': <Cloud className={`${sizeClasses[size]} text-gray-400`} />,
    '03n': <Cloud className={`${sizeClasses[size]} text-gray-500`} />,
    '04d': <Cloud className={`${sizeClasses[size]} text-gray-500`} />,
    '04n': <Cloud className={`${sizeClasses[size]} text-gray-600`} />,
    '09d': <CloudRain className={`${sizeClasses[size]} text-blue-400`} />,
    '09n': <CloudRain className={`${sizeClasses[size]} text-blue-500`} />,
    '10d': <CloudRain className={`${sizeClasses[size]} text-blue-400`} />,
    '10n': <CloudRain className={`${sizeClasses[size]} text-blue-500`} />,
    '11d': <CloudLightning className={`${sizeClasses[size]} text-yellow-500`} />,
    '11n': <CloudLightning className={`${sizeClasses[size]} text-yellow-400`} />,
  };
  
  return iconMap[icon] || <Sun className={`${sizeClasses[size]} text-amber-400`} />;
};

const freshness = (updatedAt: string): string => {
  const minutes = Math.floor((Date.now() - Date.parse(updatedAt)) / 60000);
  if (minutes < 5) return 'à l’instant';
  return minutes < 60 ? `il y a ${minutes} min` : `il y a ${Math.floor(minutes / 60)} h`;
};

const formatTemperature = (temp: number): string => Math.round(temp) + '°';

export function WeatherWidget() {
  const [selectedCity, setSelectedCity] = useState('Libreville');
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  // En cas de panne, le module le dit : jamais de météo inventée.
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    axios.get(`${API_URL}/api/weather/${encodeURIComponent(selectedCity)}`, { timeout: 15000, signal: controller.signal })
      .then(({ data }) => setWeatherData(data.success ? data.data : null))
      .catch(() => { if (!controller.signal.aborted) setWeatherData(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selectedCity, reload]);

  const selectCity = (city: string) => {
    if (city === selectedCity) return;
    setWeatherData(null);
    setSelectedCity(city);
  };
  const forecast = weatherData?.forecast || [];

  // État pour les styles dynamiques basés sur l'heure (évite hydration mismatch)
  const [timeBasedStyles, setTimeBasedStyles] = useState({
    gradient: 'from-sky-50 via-blue-50 to-indigo-100', // Valeur par défaut (jour)
    isNight: false
  });

  // Calcul des styles côté client uniquement
  useEffect(() => {
    const updateTimeStyles = () => {
      const hour = new Date().getHours();
      let gradient = 'from-sky-50 via-blue-50 to-indigo-100';
      if (hour >= 6 && hour < 12) gradient = 'from-amber-50 via-orange-50 to-sky-100';
      else if (hour >= 12 && hour < 18) gradient = 'from-sky-50 via-blue-50 to-indigo-100';
      else if (hour >= 18 && hour < 21) gradient = 'from-orange-100 via-rose-100 to-purple-200';
      else gradient = 'from-indigo-900 via-purple-900 to-slate-900';

      setTimeBasedStyles({
        gradient,
        isNight: hour >= 21 || hour < 6
      });
    };

    updateTimeStyles();
    // Mettre à jour toutes les minutes
    const interval = setInterval(updateTimeStyles, 60000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div
      className={`rounded-3xl h-[500px] w-full overflow-hidden
        bg-gradient-to-br ${timeBasedStyles.gradient}
        ${timeBasedStyles.isNight ? 'text-white' : 'text-gray-800'}
        shadow-xl border border-white/20`}
    >
      {/* Contenu principal */}
      <div className="p-4 h-full box-border">
        {/* Header */}
        <div className="flex items-center justify-between mb-3 w-full">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className={`p-1.5 sm:p-2 rounded-xl ${timeBasedStyles.isNight ? 'bg-white/10' : 'bg-white/50'} flex-shrink-0`}>
              <MapPin className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold opacity-90">Météo Gabon</h3>
              <p className={`text-xs ${timeBasedStyles.isNight ? 'text-white/60' : 'text-gray-500'} truncate`}>
                {weatherData ? `Mis à jour ${freshness(weatherData.updated_at)}` : loading ? 'Chargement…' : 'Indisponible'}
              </p>
            </div>
          </div>
          <button
            aria-label="Actualiser la météo"
            onClick={() => setReload((n) => n + 1)}
            disabled={loading}
            className={`p-1.5 sm:p-2 rounded-xl flex-shrink-0 ml-2
              ${timeBasedStyles.isNight ? 'bg-white/10 hover:bg-white/20' : 'bg-white/50 hover:bg-white/70'} 
              transition-all disabled:opacity-50`}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Sélection des villes */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          {GABON_CITIES.map((city) => (
            <button
              key={city.name}
              onClick={() => selectCity(city.name)}
              className={`p-2 rounded-xl text-xs font-medium transition-all
                ${selectedCity === city.name
                  ? `${timeBasedStyles.isNight ? 'bg-white/20' : 'bg-white/70'} shadow-lg`
                  : `${timeBasedStyles.isNight ? 'bg-white/5 hover:bg-white/10' : 'bg-white/30 hover:bg-white/50'}`
                }`}
            >
              {city.name}
            </button>
          ))}
        </div>

        {weatherData && (
          <div>
              {/* Zone météo principale */}
              <div className={`rounded-2xl p-3 mb-3 ${timeBasedStyles.isNight ? 'bg-white/5' : 'bg-white/40'}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <WeatherIcon icon={weatherData.weather_icon} size="xl" />
                    <div>
                      <div className="text-3xl font-light">
                        {formatTemperature(weatherData.temperature)}
                      </div>
                      <p className={`text-sm ${timeBasedStyles.isNight ? 'text-white/70' : 'text-gray-600'}`}>
                        {weatherData.weather_description}
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-sm">
                    <p className="font-semibold">{selectedCity}</p>
                    <p className={`text-xs ${timeBasedStyles.isNight ? 'text-white/60' : 'text-gray-500'}`}>
                      {GABON_CITIES.find(c => c.name === selectedCity)?.province}
                    </p>
                  </div>
                </div>

                {/* Stats météo */}
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <div className={`p-2 rounded-xl ${timeBasedStyles.isNight ? 'bg-white/5' : 'bg-white/30'}`}>
                    <p className={`text-xs ${timeBasedStyles.isNight ? 'text-white/60' : 'text-gray-500'}`}>Ressenti</p>
                    <p className="text-sm font-medium">{formatTemperature(weatherData.feels_like)}</p>
                  </div>
                  <div className={`p-2 rounded-xl ${timeBasedStyles.isNight ? 'bg-white/5' : 'bg-white/30'}`}>
                    <p className={`text-xs ${timeBasedStyles.isNight ? 'text-white/60' : 'text-gray-500'}`}>Humidité</p>
                    <p className="text-sm font-medium">{weatherData.humidity}%</p>
                  </div>
                  <div className={`p-2 rounded-xl ${timeBasedStyles.isNight ? 'bg-white/5' : 'bg-white/30'}`}>
                    <p className={`text-xs ${timeBasedStyles.isNight ? 'text-white/60' : 'text-gray-500'}`}>Vent</p>
                    <p className="text-sm font-medium">{weatherData.wind_speed} km/h</p>
                  </div>
                </div>
              </div>

              {/* Prévisions 5 jours */}
              {forecast.length > 0 && (
                <div className={`rounded-2xl p-3 ${timeBasedStyles.isNight ? 'bg-white/5' : 'bg-white/40'}`}>
                  <p className={`text-xs font-medium mb-2 ${timeBasedStyles.isNight ? 'text-white/70' : 'text-gray-600'}`}>
                    Prévisions 5 jours
                  </p>
                  <div className="grid grid-cols-5 gap-1">
                    {forecast.slice(0, 5).map((item, index) => {
                      const date = new Date(item.dt * 1000);
                      const isToday = index === 0;
                      const dayName = isToday ? 'Auj.' : date.toLocaleDateString('fr-FR', { weekday: 'short' });
                      
                      return (
                        <div key={index} className="text-center p-1">
                          <p className={`text-xs mb-1 ${timeBasedStyles.isNight ? 'text-white/60' : 'text-gray-500'}`}>
                            {dayName}
                          </p>
                          <div className="flex justify-center mb-1">
                            <WeatherIcon icon={item.icon} size="sm" />
                          </div>
                          <p className="text-sm font-semibold">
                            {formatTemperature(item.temp_max)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
        )}

        {!weatherData && (
          <div className="text-center py-12" role="status">
            {loading
              ? <RefreshCw className="w-8 h-8 animate-spin mx-auto opacity-60" />
              : <p className="text-sm">La météo est momentanément indisponible. Réessayez dans quelques minutes.</p>}
          </div>
        )}

        {/* Mention exigée par la licence des données */}
        <p className={`text-[11px] mt-2 ${timeBasedStyles.isNight ? 'text-white/70' : 'text-gray-600'}`}>
          Données : <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer" className="underline">MET Norway</a>,{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noopener noreferrer" className="underline">CC BY 4.0</a>
        </p>
      </div>
    </div>
  );
}

export default WeatherWidget;
