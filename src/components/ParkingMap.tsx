import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { APILoadingStatus } from '@vis.gl/react-google-maps';
import { Navigation, ShieldCheck, Star, Footprints, MapPin } from 'lucide-react';
import type { EnrichedParkingProperty } from '../types';
import { buildGoogleMapsEntranceUrl, formatPropertyType } from '../lib/geo';

interface ParkingMapProps {
  center: { lat: number; lng: number };
  destinationName: string;
  properties: EnrichedParkingProperty[];
  selectedPropertyId: string | null;
  onSelectProperty: (propertyId: string) => void;
  onBookProperty: (property: EnrichedParkingProperty) => void;
  userLocation?: { lat: number; lng: number } | null;
  heightClassName?: string;
}

function RangeCirclesAndRoute({
  center,
  selectedProperty,
  onRouteComputed,
}: {
  center: { lat: number; lng: number };
  selectedProperty: EnrichedParkingProperty | null;
  onRouteComputed: (info: { distanceMeters: number; durationText: string } | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  // Draw 100m inner exclusion ring & 500m outer search radius ring
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Circle) return;

    const ringCenter = { lat: center.lat, lng: center.lng };
    const innerCircle = new google.maps.Circle({
      map,
      center: ringCenter,
      radius: 100,
      strokeColor: '#f59e0b',
      strokeOpacity: 0.7,
      strokeWeight: 1.5,
      fillColor: '#f59e0b',
      fillOpacity: 0.06,
      clickable: false,
    });

    const outerCircle = new google.maps.Circle({
      map,
      center: ringCenter,
      radius: 500,
      strokeColor: '#10e87b',
      strokeOpacity: 0.85,
      strokeWeight: 2,
      fillColor: '#10e87b',
      fillOpacity: 0.05,
      clickable: false,
    });

    return () => {
      innerCircle.setMap(null);
      outerCircle.setMap(null);
    };
  }, [map, center.lat, center.lng]);

  // Recenter smoothly when destination changes
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: center.lat, lng: center.lng });
  }, [map, center.lat, center.lng]);

  // Compute walking route from parking entrance to shopping destination via Routes API (Route.computeRoutes)
  const selectedId = selectedProperty?.id ?? null;
  const entranceLat = selectedProperty?.entranceLat ?? null;
  const entranceLng = selectedProperty?.entranceLng ?? null;
  const fallbackDistanceMeters = selectedProperty?.distanceMeters ?? 0;

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    onRouteComputed(null);

    if (!map || !routesLib || !selectedId || entranceLat === null || entranceLng === null) return;

    let cancelled = false;
    const request = {
      origin: { lat: entranceLat, lng: entranceLng },
      destination: { lat: center.lat, lng: center.lng },
      travelMode: 'WALKING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    const RouteClass = routesLib.Route as unknown as {
      computeRoutes: (req: unknown) => Promise<{
        routes: Array<{
          distanceMeters?: number;
          durationMillis?: number;
          viewport?: google.maps.LatLngBounds;
          createPolylines: () => google.maps.Polyline[];
        }>;
      }>;
    };

    if (typeof RouteClass?.computeRoutes !== 'function') return;

    RouteClass.computeRoutes(request)
      .then(({ routes }) => {
        if (cancelled || !routes || routes.length === 0) return;
        const primary = routes[0];
        const newPolylines = primary.createPolylines();
        newPolylines.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: '#10e87b',
            strokeWeight: 5,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        const mins = Math.max(1, Math.round((primary.durationMillis ?? 120000) / 60000));
        const meters = primary.distanceMeters ?? fallbackDistanceMeters;
        onRouteComputed({
          distanceMeters: meters,
          durationText: `${meters}m route · ${mins} min walk`,
        });
      })
      .catch((err: unknown) => {
        const msg = String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, routesLib, selectedId, entranceLat, entranceLng, fallbackDistanceMeters, center.lat, center.lng, onRouteComputed]);

  return null;
}

export function ParkingMap({
  center,
  destinationName,
  properties,
  selectedPropertyId,
  onSelectProperty,
  onBookProperty,
  userLocation,
  heightClassName = 'h-[400px] lg:h-[520px]',
}: ParkingMapProps) {
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();
  const [markerMap, setMarkerMap] = useState<Record<string, google.maps.marker.AdvancedMarkerElement | null>>({});
  const [routeSummary, setRouteSummary] = useState<{ distanceMeters: number; durationText: string } | null>(null);
  const markerRefCallbacks = useRef<Record<string, (el: google.maps.marker.AdvancedMarkerElement | null) => void>>({});

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) ?? null,
    [properties, selectedPropertyId]
  );

  const setMarkerRef = useCallback((id: string) => {
    if (!markerRefCallbacks.current[id]) {
      markerRefCallbacks.current[id] = (el: google.maps.marker.AdvancedMarkerElement | null) => {
        setMarkerMap((prev) => {
          if (prev[id] === el) return prev;
          return { ...prev, [id]: el };
        });
      };
    }
    return markerRefCallbacks.current[id];
  }, []);

  const handleRouteComputed = useCallback(
    (info: { distanceMeters: number; durationText: string } | null) => {
      setRouteSummary((prev) => {
        if (prev === null && info === null) return prev;
        if (
          prev &&
          info &&
          prev.distanceMeters === info.distanceMeters &&
          prev.durationText === info.durationText
        ) {
          return prev;
        }
        return info;
      });
    },
    []
  );

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  if (!apiKey || status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div
        className={`relative w-full ${heightClassName} rounded-2xl overflow-hidden border border-slate-800 bg-gradient-to-br from-[#060d1b] via-[#0b1528] to-[#111f38] text-white p-6 flex flex-col justify-between shadow-sm`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 50%, rgba(16, 232, 123, 0.25) 0, transparent 58%), repeating-radial-gradient(circle at 50% 50%, rgba(148, 163, 184, 0.25) 0 1px, transparent 1px 64px)',
          }}
        />
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#10e87b]">Interactive Radar View · 100m–500m Radius</p>
            <h3 className="text-lg font-semibold mt-0.5">{destinationName}</h3>
          </div>
          <span className="text-xs text-slate-300 font-mono tabular-nums bg-white/8 px-2.5 py-1 rounded-lg border border-white/10">
            {center.lat.toFixed(4)}, {center.lng.toFixed(4)}
          </span>
        </div>

        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 my-4">
          {properties.map((prop) => {
            const isSelected = prop.id === selectedPropertyId;
            return (
              <button
                key={prop.id}
                type="button"
                onClick={() => onSelectProperty(prop.id)}
                className={`text-left p-3.5 rounded-xl border transition-all duration-200 cursor-pointer backdrop-blur-sm ${
                  isSelected
                    ? 'bg-emerald-500/15 border-[#10e87b] shadow-md'
                    : 'bg-white/6 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm truncate">{prop.name}</span>
                  <span className="text-sm font-bold text-[#10e87b] tabular-nums shrink-0">
                    ₹{prop.hourlyRate}/hr
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1 tabular-nums">
                  {prop.distanceMeters}m away · {prop.availableSlots} bays open
                </p>
              </button>
            );
          })}
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          Interactive map tiles unavailable in this view; select any space above to inspect or launch directions.
        </p>
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClassName} rounded-2xl overflow-hidden border border-slate-200/90 bg-slate-900 shadow-sm`}>
      {!isLoaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0b1528]/90 text-white text-sm font-medium">
          Loading interactive map...
        </div>
      )}

      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={center}
        defaultZoom={16}
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <RangeCirclesAndRoute
          center={center}
          selectedProperty={selectedProperty}
          onRouteComputed={handleRouteComputed}
        />

        {/* Selected Shopping Destination Anchor Marker */}
        <AdvancedMarker position={center} zIndex={500} title={destinationName}>
          <div className="flex flex-col items-center">
            <div className="px-3 py-1.5 rounded-xl bg-[#060d1b] text-white text-xs font-semibold shadow-lg border border-emerald-400/70 flex items-center gap-1.5 whitespace-nowrap">
              <MapPin className="w-3.5 h-3.5 text-[#10e87b]" />
              <span className="max-w-[160px] truncate">{destinationName}</span>
            </div>
            <div className="w-2.5 h-2.5 rotate-45 bg-[#060d1b] border-r border-b border-emerald-400/70 -mt-1.5" />
          </div>
        </AdvancedMarker>

        {/* User GPS Location Marker if available */}
        {userLocation && (
          <AdvancedMarker position={userLocation} zIndex={450} title="Your current location">
            <div className="w-4 h-4 rounded-full bg-sky-500 border-2 border-white shadow-md" />
          </AdvancedMarker>
        )}

        {/* Private Parking Markers (strictly 100m-500m approved & available) */}
        {properties.map((prop, index) => {
          const isSelected = prop.id === selectedPropertyId;
          return (
            <AdvancedMarker
              key={prop.id}
              ref={setMarkerRef(prop.id)}
              position={{ lat: prop.entranceLat, lng: prop.entranceLng }}
              zIndex={isSelected ? 1000 : 100 + index}
              onClick={() => onSelectProperty(prop.id)}
              title={`${prop.name} · ₹${prop.hourlyRate}/hr`}
            >
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  className={`px-2.5 py-1 rounded-xl font-mono text-xs font-bold shadow-lg border transition-transform duration-150 cursor-pointer tabular-nums whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#060d1b] text-[#10e87b] border-[#10e87b] scale-110'
                      : 'bg-white text-slate-900 border-slate-200 hover:scale-105'
                  }`}
                >
                  ₹{prop.hourlyRate}/hr · {prop.availableSlots}
                </button>
                <div
                  className={`w-2 h-2 rotate-45 -mt-1 border-r border-b ${
                    isSelected ? 'bg-[#060d1b] border-[#10e87b]' : 'bg-white border-slate-200'
                  }`}
                />
              </div>
            </AdvancedMarker>
          );
        })}

        {/* Property Preview InfoWindow */}
        {selectedProperty && markerMap[selectedProperty.id] && (
          <InfoWindow
            anchor={markerMap[selectedProperty.id]}
            pixelOffset={[0, -8]}
            onCloseClick={() => onSelectProperty('')}
          >
            <div className="w-64 text-slate-900 space-y-2.5">
              {selectedProperty.photoUrls[0] && (
                <div className="h-24 w-full rounded-xl overflow-hidden bg-slate-100">
                  <img
                    src={selectedProperty.photoUrls[0]}
                    alt={selectedProperty.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-bold text-sm leading-snug">{selectedProperty.name}</h4>
                  <span className="text-sm font-extrabold text-emerald-700 tabular-nums shrink-0">
                    ₹{selectedProperty.hourlyRate}/hr
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-600 mt-1">
                  <span>{formatPropertyType(selectedProperty.propertyType)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{selectedProperty.distanceMeters}m</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 tabular-nums font-medium text-slate-800">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {selectedProperty.ratingAvg > 0 ? selectedProperty.ratingAvg.toFixed(1) : 'New'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                  <Footprints className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{routeSummary?.durationText || selectedProperty.walkingDistanceText}</span>
                </p>
                <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium mt-1">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{selectedProperty.availableSlots} bays open · Entrance pinned</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={buildGoogleMapsEntranceUrl(
                    selectedProperty.entranceLat,
                    selectedProperty.entranceLng,
                    userLocation?.lat,
                    userLocation?.lng
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 text-slate-800 text-xs font-semibold hover:bg-slate-50"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  Directions
                </a>
                <button
                  type="button"
                  onClick={() => onBookProperty(selectedProperty)}
                  className="px-2.5 py-2 rounded-xl bg-[#060d1b] text-white text-xs font-semibold hover:bg-[#13223d] cursor-pointer"
                >
                  Book Now
                </button>
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Map Distance Legend */}
      <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur-md text-slate-800 px-3 py-2 rounded-xl border border-slate-200/90 shadow-lg text-xs font-medium flex flex-wrap items-center gap-3 pointer-events-none">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full border border-amber-500 bg-amber-400/35" />
          100m min buffer
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full border border-emerald-600 bg-emerald-400/35" />
          500m max radius
        </span>
      </div>
    </div>
  );
}
