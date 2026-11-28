import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import type { DestinationCategory, ShoppingDestination } from '../types';

interface DestinationSearchInputProps {
  destinations: ShoppingDestination[];
  selectedDestination: ShoppingDestination;
  onSelectDestination: (dest: ShoppingDestination) => void;
  onUseCurrentLocation: () => void;
  locating?: boolean;
}

export function DestinationSearchInput({
  destinations,
  selectedDestination,
  onSelectDestination,
  onUseCurrentLocation,
  locating = false,
}: DestinationSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const [queryText, setQueryText] = useState(selectedDestination.name);
  const [isOpen, setIsOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<DestinationCategory | 'all'>('all');
  const [placeSuggestions, setPlaceSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQueryText(selectedDestination.name);
  }, [selectedDestination.name]);

  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Modern Places API (New) AutocompleteSuggestion with session tokens
  useEffect(() => {
    if (!placesLib || !isOpen) return;
    const trimmed = queryText.trim();
    if (trimmed.length < 2) {
      setPlaceSuggestions([]);
      return;
    }

    let cancelled = false;
    const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new AutocompleteSessionToken();
    }

    const timer = setTimeout(() => {
      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current ?? undefined,
      })
        .then((res) => {
          if (!cancelled) {
            setPlaceSuggestions(res.suggestions.slice(0, 4));
          }
        })
        .catch((err: unknown) => {
          const msg = String(err);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          if (!cancelled) setPlaceSuggestions([]);
        });
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, queryText, isOpen]);

  const handleSelectPlaceSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        sessionTokenRef.current = null;
        if (place.location) {
          onSelectDestination({
            id: `gplace-${place.id || Date.now()}`,
            name: place.displayName || suggestion.placePrediction.text.text,
            category: 'shopping_centre',
            area: place.formattedAddress || 'Google Maps Destination',
            city: '',
            lat: place.location.lat(),
            lng: place.location.lng(),
            isSampleData: false,
          });
          setIsOpen(false);
        }
      } catch (err) {
        const msg = String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    },
    [placesLib, onSelectDestination]
  );

  const filteredLocalDestinations = destinations.filter((d) => {
    const matchesCat = categoryFilter === 'all' || d.category === categoryFilter;
    const q = queryText.trim().toLowerCase();
    const matchesText =
      !q ||
      q === selectedDestination.name.toLowerCase() ||
      d.name.toLowerCase().includes(q) ||
      d.area.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q);
    return matchesCat && matchesText;
  });

  const categories: Array<{ id: DestinationCategory | 'all'; label: string }> = [
    { id: 'all', label: 'All Places' },
    { id: 'mall', label: 'Malls' },
    { id: 'shopping_centre', label: 'Centres' },
    { id: 'supermarket', label: 'Supermarkets' },
    { id: 'cinema', label: 'Cinemas' },
    { id: 'shopping_area', label: 'Shopping Areas' },
  ];

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="bg-white rounded-2xl p-1.5 shadow-xl shadow-slate-950/25 border border-white/20 flex flex-col sm:flex-row items-stretch gap-1.5">
        <div className="relative flex-1 flex items-center">
          <Search className="w-4.5 h-4.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={queryText}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setQueryText(e.target.value);
              setIsOpen(true);
            }}
            placeholder="Search mall, shopping centre, supermarket, or cinema..."
            aria-label="Where do you want to park?"
            className="w-full h-11 pl-10 pr-10 rounded-xl bg-transparent text-slate-900 text-sm sm:text-[15px] font-medium placeholder:text-slate-400 focus:outline-none"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => {
                setQueryText('');
                setIsOpen(true);
              }}
              aria-label="Clear destination search"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onUseCurrentLocation}
          disabled={locating}
          className="h-11 px-4 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
        >
          <LocateFixed className="w-4 h-4 text-[#10e87b]" />
          <span>{locating ? 'Detecting GPS...' : 'Use Current Location'}</span>
        </button>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex items-center gap-1.5 mt-3 overflow-x-auto pb-1">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              setCategoryFilter(cat.id);
              setIsOpen(true);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer ${
              categoryFilter === cat.id
                ? 'bg-[#10e87b] text-[#060d1b] font-semibold shadow-xs'
                : 'bg-white/12 text-slate-200 hover:bg-white/20 backdrop-blur-sm'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Dropdown */}
      {isOpen && (
        <div className="absolute left-0 right-0 mt-2 bg-white text-slate-900 rounded-2xl border border-slate-200/90 shadow-2xl z-30 overflow-hidden max-h-80 overflow-y-auto">
          <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-100 text-xs font-medium text-slate-500 flex items-center justify-between gap-2">
            <span>Verified Shopping Destinations</span>
            <span className="text-emerald-700 font-semibold">Strict 100m–500m radius</span>
          </div>

          {filteredLocalDestinations.map((dest) => (
            <button
              key={dest.id}
              type="button"
              onClick={() => {
                onSelectDestination(dest);
                setQueryText(dest.name);
                setIsOpen(false);
              }}
              className="w-full text-left px-4 py-3 hover:bg-emerald-50/60 flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{dest.name}</p>
                  <p className="text-xs text-slate-500 truncate capitalize">
                    {dest.area} · {dest.category.replace('_', ' ')}
                    {dest.isSampleData ? ' · Sample' : ''}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-emerald-700 shrink-0">Select</span>
            </button>
          ))}

          {placeSuggestions.length > 0 && (
            <>
              <div className="px-4 py-2 bg-slate-50 border-t border-b border-slate-100 text-xs font-medium text-slate-500">
                Google Maps Places
              </div>
              {placeSuggestions.map((sug, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void handleSelectPlaceSuggestion(sug)}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center gap-3 border-b border-slate-100 last:border-b-0 cursor-pointer transition-colors"
                >
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="text-sm text-slate-800 truncate">
                    {sug.placePrediction?.text.text}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
