import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  Car,
  CheckCircle2,
  Compass,
  Flag,
  Footprints,
  Heart,
  HelpCircle,
  MapPin,
  MessageSquareLock,
  Navigation,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { dispatchRealtimeAlert } from '../lib/messaging';
import {
  buildGoogleMapsEntranceUrl,
  formatPropertyType,
  formatVehicleType,
} from '../lib/geo';
import type {
  AppNotification,
  AppUser,
  Booking,
  EnrichedParkingProperty,
  ParkingProperty,
  ParkingSession,
  ParkingSlot,
  PlatformSettings,
  Review,
  ShoppingDestination,
  SupportTicket,
  Vehicle,
  VehicleType,
} from '../types';
import { DestinationSearchInput } from './DestinationSearchInput';
import { ParkingMap } from './ParkingMap';

export type CustomerTab = 'home' | 'explore' | 'bookings' | 'ai' | 'profile';

interface CustomerViewsProps {
  activeTab: CustomerTab;
  onChangeTab: (tab: CustomerTab) => void;
  currentUser: AppUser | null;
  destinations: ShoppingDestination[];
  selectedDestination: ShoppingDestination;
  onSelectDestination: (d: ShoppingDestination) => void;
  onUseCurrentLocation: () => void;
  locating: boolean;
  userLocation: { lat: number; lng: number } | null;
  nearbyProperties: EnrichedParkingProperty[];
  allProperties: ParkingProperty[];
  slots: ParkingSlot[];
  bookings: Booking[];
  sessions: ParkingSession[];
  vehicles: Vehicle[];
  reviews: Review[];
  notifications: AppNotification[];
  tickets: SupportTicket[];
  settings: PlatformSettings;
  vehicleFilter: VehicleType | 'all';
  onChangeVehicleFilter: (v: VehicleType | 'all') => void;
  maxPriceFilter: number | null;
  onChangeMaxPriceFilter: (p: number | null) => void;
  coveredOnly: boolean;
  onChangeCoveredOnly: (v: boolean) => void;
  cctvOnly: boolean;
  onChangeCctvOnly: (v: boolean) => void;
  onBookProperty: (prop: EnrichedParkingProperty) => void;
  onOpenQrModal: (booking: Booking) => void;
  onRequireAuth: () => void;
  onResetSearchDestination: () => void;
}

interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  recommendedIds?: string[];
  highlights?: string[];
}

export function CustomerViews({
  activeTab,
  onChangeTab,
  currentUser,
  destinations,
  selectedDestination,
  onSelectDestination,
  onUseCurrentLocation,
  locating,
  userLocation,
  nearbyProperties,
  allProperties,
  bookings,
  sessions,
  vehicles,
  reviews,
  notifications,
  tickets,
  vehicleFilter,
  onChangeVehicleFilter,
  maxPriceFilter,
  onChangeMaxPriceFilter,
  coveredOnly,
  onChangeCoveredOnly,
  cctvOnly,
  onChangeCctvOnly,
  onBookProperty,
  onOpenQrModal,
  onRequireAuth,
  onResetSearchDestination,
}: CustomerViewsProps) {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    nearbyProperties[0]?.id ?? null
  );
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi! I'm ParkEase AI Assistant. Ask me to find, compare, or estimate parking within 100m–500m of ${selectedDestination.name}.`,
    },
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Vehicle & support forms
  const [newVehicleLabel, setNewVehicleLabel] = useState('');
  const [newVehiclePlate, setNewVehiclePlate] = useState('');
  const [newVehicleType, setNewVehicleType] = useState<VehicleType>('sedan');
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [ticketModal, setTicketModal] = useState<{
    type: SupportTicket['type'];
    targetId?: string;
    title: string;
  } | null>(null);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketBody, setTicketBody] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const favorites = currentUser?.favorites || [];

  const mapCenter = useMemo(
    () => ({ lat: selectedDestination.lat, lng: selectedDestination.lng }),
    [selectedDestination.lat, selectedDestination.lng]
  );

  const notifyToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const toggleFavorite = async (propertyId: string) => {
    if (!auth.currentUser || !currentUser) {
      onRequireAuth();
      return;
    }
    const next = favorites.includes(propertyId)
      ? favorites.filter((id) => id !== propertyId)
      : [...favorites, propertyId].slice(0, 50);
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      favorites: next,
      updatedAt: serverTimestamp(),
    });
  };

  const handleToggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev
    );
  };

  const handleSendAiQuery = async (customPrompt?: string) => {
    const q = (customPrompt ?? aiInput).trim();
    if (!q || aiLoading) return;
    if (!customPrompt) setAiInput('');

    const userMsg: AiMessage = { id: `u-${Date.now()}`, role: 'user', text: q };
    setAiMessages((prev) => [...prev, userMsg]);
    setAiLoading(true);

    try {
      const res = await fetch('/api/ai/customer-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          destination: {
            name: selectedDestination.name,
            area: selectedDestination.area,
            category: selectedDestination.category,
          },
          eligibleProperties: nearbyProperties,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        recommendedPropertyIds?: string[];
        comparisonHighlights?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'AI Assistant could not respond.');
      }
      setAiMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'Here are the matching verified spaces.',
          recommendedIds: data.recommendedPropertyIds || [],
          highlights: data.comparisonHighlights || [],
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach ParkEase AI right now.',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleRequestRefund = async (booking: Booking) => {
    if (!auth.currentUser) {
      onRequireAuth();
      return;
    }
    const reason = 'Driver requested cancellation & refund prior to session check-in.';
    const refundId = `ref-${Date.now()}`;
    await setDoc(doc(db, 'refunds', refundId), {
      id: refundId,
      bookingId: booking.id,
      customerId: auth.currentUser.uid,
      amount: booking.totalEstimatedAmount,
      reason,
      status: 'requested',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'bookings', booking.id), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'parking_slots', booking.slotId), {
      status: 'available',
      currentBookingId: '',
      heldUntil: '',
      updatedAt: serverTimestamp(),
    });
    await dispatchRealtimeAlert({
      bookingId: booking.id,
      recipientId: booking.ownerId,
      recipientRole: 'owner',
      eventType: 'booking_cancelled',
      title: `Booking Cancelled: Bay ${booking.slotCode}`,
      body: `${booking.customerName} cancelled booking ${booking.bookingCode} at ${booking.propertyName}. Bay ${booking.slotCode} is open again.`,
    });
    notifyToast('Booking cancelled and refund request submitted to Admin.');
  };

  const handleSubmitReview = async (booking: Booking) => {
    if (!auth.currentUser || !reviewComment.trim()) return;
    const revId = `rev-${Date.now()}`;
    await setDoc(doc(db, 'reviews', revId), {
      id: revId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      customerId: auth.currentUser.uid,
      customerName: auth.currentUser.displayName || 'Driver',
      rating: reviewRating,
      comment: reviewComment.trim().slice(0, 500),
      createdAt: serverTimestamp(),
    });
    setReviewBookingId(null);
    setReviewComment('');
    notifyToast('Thank you! Your review has been published.');
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) {
      onRequireAuth();
      return;
    }
    if (!newVehicleLabel.trim() || !newVehiclePlate.trim()) return;
    const id = `veh-${Date.now()}`;
    await setDoc(doc(db, 'vehicles', id), {
      id,
      userId: auth.currentUser.uid,
      label: newVehicleLabel.trim().slice(0, 60),
      plateNumber: newVehiclePlate.trim().toUpperCase().slice(0, 24),
      vehicleType: newVehicleType,
      createdAt: serverTimestamp(),
    });
    setNewVehicleLabel('');
    setNewVehiclePlate('');
    notifyToast('Vehicle saved to your profile.');
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !ticketModal) {
      onRequireAuth();
      return;
    }
    if (!ticketSubject.trim() || !ticketBody.trim()) return;
    const id = `tkt-${Date.now()}`;
    await setDoc(doc(db, 'support_tickets', id), {
      id,
      userId: auth.currentUser.uid,
      targetId: ticketModal.targetId || '',
      type: ticketModal.type,
      subject: ticketSubject.trim().slice(0, 140),
      message: ticketBody.trim().slice(0, 800),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setTicketModal(null);
    setTicketSubject('');
    setTicketBody('');
    notifyToast('Message securely logged without exposing personal phone numbers.');
  };

  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const renderPropertyCard = (prop: EnrichedParkingProperty) => {
    const isFav = favorites.includes(prop.id);
    const isSelected = selectedPropertyId === prop.id;
    const isCompared = compareIds.includes(prop.id);
    const propReviews = reviews.filter((r) => r.propertyId === prop.id);
    const liveReviewCount = prop.reviewCount + propReviews.filter((r) => !r.id.startsWith('rev-sample')).length;
    const hasImage = Boolean(prop.photoUrls[0]) && !failedImages[prop.id];

    return (
      <article
        key={prop.id}
        onClick={() => setSelectedPropertyId(prop.id)}
        className={`group rounded-2xl bg-white border transition-all duration-200 overflow-hidden flex flex-col cursor-pointer ${
          isSelected
            ? 'border-[#060d1b] ring-2 ring-emerald-400/50 shadow-md'
            : 'border-slate-200/90 shadow-xs hover:shadow-md hover:border-slate-300 hover:-translate-y-0.5'
        }`}
      >
        <div className="relative aspect-[16/10] bg-gradient-to-br from-[#0b1528] via-[#13223d] to-[#1e355b] overflow-hidden">
          {hasImage ? (
            <img
              src={prop.photoUrls[0]}
              alt={prop.name}
              referrerPolicy="no-referrer"
              onError={() => setFailedImages((prev) => ({ ...prev, [prop.id]: true }))}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 gap-1.5">
              <Car className="w-7 h-7 text-[#10e87b]" />
              <span className="text-xs font-medium">{formatPropertyType(prop.propertyType)}</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/15 pointer-events-none" />

          <div className="absolute top-3 left-3">
            <span className="px-2.5 py-1 rounded-lg bg-slate-950/70 backdrop-blur-md text-white text-[11px] font-medium">
              {formatPropertyType(prop.propertyType)}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void toggleFavorite(prop.id);
            }}
            aria-label="Save favourite parking"
            className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 backdrop-blur-md text-slate-800 shadow-sm flex items-center justify-center hover:bg-white transition-colors cursor-pointer"
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
          </button>

          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white text-xs font-medium">
            <span className="inline-flex items-center gap-1 bg-slate-950/65 backdrop-blur-md px-2.5 py-1 rounded-lg tabular-nums">
              <Footprints className="w-3.5 h-3.5 text-[#10e87b]" />
              {prop.distanceMeters}m · {prop.walkingDistanceText}
            </span>
            {prop.isSampleData && (
              <span className="bg-slate-950/65 backdrop-blur-md px-2 py-1 rounded-lg text-[11px] text-slate-200">
                Sample
              </span>
            )}
          </div>
        </div>

        <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 leading-snug truncate">
                  {prop.name}
                </h3>
                <p className="text-xs text-slate-500 truncate mt-0.5">{prop.address}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-lg font-extrabold text-slate-900 tabular-nums leading-none">
                  ₹{prop.hourlyRate}
                  <span className="text-xs font-medium text-slate-500">/hr</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 pt-0.5">
              <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-slate-900">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {prop.ratingAvg > 0 ? prop.ratingAvg.toFixed(1) : 'New'}
                <span className="font-normal text-slate-500">({liveReviewCount})</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-emerald-700 tabular-nums">
                {prop.availableSlots} of {prop.totalSlots} bays open
              </span>
              <span aria-hidden="true">·</span>
              <span>{prop.covered ? 'Covered' : 'Open'}</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Verified Host
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{prop.securityFeatures.slice(0, 3).join(' · ')}</span>
            </div>

            <p className="text-xs text-slate-500 truncate">
              Accepts {prop.vehicleTypes.map(formatVehicleType).join(' · ')}
            </p>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <div className="grid grid-cols-2 gap-2">
              <a
                href={buildGoogleMapsEntranceUrl(
                  prop.entranceLat,
                  prop.entranceLng,
                  userLocation?.lat,
                  userLocation?.lng
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="h-10 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 transition-colors"
              >
                <Navigation className="w-3.5 h-3.5 text-slate-600" />
                Directions
              </a>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onBookProperty(prop);
                }}
                className="h-10 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Book Bay
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleCompare(prop.id);
                }}
                className={`font-medium transition-colors cursor-pointer ${
                  isCompared ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
                }`}
              >
                {isCompared ? '✓ Added to Compare' : '+ Compare'}
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTicketModal({
                      type: 'owner_message',
                      targetId: prop.ownerId,
                      title: `Protected Message to ${prop.ownerAlias}`,
                    });
                    setTicketSubject(`Question about ${prop.name}`);
                  }}
                  className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <MessageSquareLock className="w-3.5 h-3.5" />
                  Contact
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTicketModal({
                      type: 'report_listing',
                      targetId: prop.id,
                      title: `Report Listing: ${prop.name}`,
                    });
                    setTicketSubject(`Safety or accuracy concern: ${prop.name}`);
                  }}
                  className="inline-flex items-center gap-1 hover:text-red-700 transition-colors cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  Report
                </button>
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-8 pb-24 lg:pb-10">
      {toastMsg && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-40 bg-[#060d1b] text-white px-4 py-3 rounded-xl shadow-xl border border-[#10e87b] text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#10e87b]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* HOME TAB */}
      {activeTab === 'home' && (
        <>
          {/* Hero Search Section */}
          <section className="relative rounded-3xl overflow-hidden bg-[#060d1b] text-white border border-slate-800/80 shadow-lg">
            <img
              src="/src/assets/images/hero_parking_aerial_1795858951876.jpg"
              alt="Private neighbourhood parking near urban shopping district"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-45"
            />
            <div className="relative z-10 bg-gradient-to-r from-[#060d1b]/95 via-[#060d1b]/82 to-[#060d1b]/50 p-6 sm:p-9 lg:p-11 space-y-6">
              <div className="max-w-2xl space-y-2.5">
                <p className="text-xs sm:text-sm font-semibold text-[#10e87b]">
                  Turn Empty Spaces into Earning Spaces
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-[1.1] text-balance">
                  Where do you want to park?
                </h1>
                <p className="text-sm sm:text-base text-slate-200 max-w-xl leading-relaxed">
                  Book verified private driveways, apartment bays, and plots strictly within 100m–500m of shopping malls and centres—skip crowded mall queues.
                </p>
              </div>

              <div className="max-w-3xl">
                <DestinationSearchInput
                  destinations={destinations}
                  selectedDestination={selectedDestination}
                  onSelectDestination={(d) => {
                    onSelectDestination(d);
                    setSelectedPropertyId(null);
                  }}
                  onUseCurrentLocation={onUseCurrentLocation}
                  locating={locating}
                />
              </div>

              {/* Filter Strip */}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <select
                  value={vehicleFilter}
                  onChange={(e) => onChangeVehicleFilter(e.target.value as VehicleType | 'all')}
                  aria-label="Filter by vehicle type"
                  className="h-9 px-3 rounded-xl bg-white/10 backdrop-blur-md text-white border border-white/15 font-medium focus:outline-none focus:ring-2 focus:ring-[#10e87b]"
                >
                  <option value="all" className="text-slate-900">All Vehicles</option>
                  <option value="hatchback" className="text-slate-900">Hatchback</option>
                  <option value="sedan" className="text-slate-900">Sedan</option>
                  <option value="suv" className="text-slate-900">SUV / MUV</option>
                  <option value="ev" className="text-slate-900">EV</option>
                  <option value="two_wheeler" className="text-slate-900">Two-Wheeler</option>
                </select>

                <select
                  value={maxPriceFilter ?? ''}
                  onChange={(e) =>
                    onChangeMaxPriceFilter(e.target.value ? Number(e.target.value) : null)
                  }
                  aria-label="Filter by max hourly price"
                  className="h-9 px-3 rounded-xl bg-white/10 backdrop-blur-md text-white border border-white/15 font-medium focus:outline-none focus:ring-2 focus:ring-[#10e87b]"
                >
                  <option value="" className="text-slate-900">Any Price</option>
                  <option value="20" className="text-slate-900">Under ₹20/hr</option>
                  <option value="25" className="text-slate-900">Under ₹25/hr</option>
                  <option value="35" className="text-slate-900">Under ₹35/hr</option>
                </select>

                <button
                  type="button"
                  onClick={() => onChangeCoveredOnly(!coveredOnly)}
                  className={`h-9 px-3.5 rounded-xl border font-medium transition-colors cursor-pointer ${
                    coveredOnly
                      ? 'bg-[#10e87b] text-[#060d1b] border-[#10e87b] font-semibold'
                      : 'bg-white/10 backdrop-blur-md text-slate-100 border-white/15 hover:bg-white/20'
                  }`}
                >
                  Covered Only
                </button>

                <button
                  type="button"
                  onClick={() => onChangeCctvOnly(!cctvOnly)}
                  className={`h-9 px-3.5 rounded-xl border font-medium transition-colors cursor-pointer ${
                    cctvOnly
                      ? 'bg-[#10e87b] text-[#060d1b] border-[#10e87b] font-semibold'
                      : 'bg-white/10 backdrop-blur-md text-slate-100 border-white/15 hover:bg-white/20'
                  }`}
                >
                  CCTV Secured
                </button>

                <button
                  type="button"
                  onClick={() => onChangeTab('ai')}
                  className="h-9 px-4 rounded-xl bg-white text-[#060d1b] font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 transition-colors cursor-pointer sm:ml-auto shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  Ask ParkEase AI
                </button>
              </div>
            </div>
          </section>

          {/* Search Results + Interactive Map */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-1 border-b border-slate-200/80">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                  Private Parking near {selectedDestination.name}
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  Strict 100m–500m walking radius · Verified private hosts · Entrance coordinates pinned
                </p>
              </div>
              <span className="text-sm font-semibold text-emerald-700 tabular-nums shrink-0">
                {nearbyProperties.length} verified{' '}
                {nearbyProperties.length === 1 ? 'space' : 'spaces'} open
              </span>
            </div>

            {nearbyProperties.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-10 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                  <MapPin className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-lg font-bold text-slate-900">
                    No available parking spaces found within 100m–500m of your destination
                  </h3>
                  <p className="text-sm text-slate-600 max-w-lg mx-auto">
                    We keep the walking radius strictly between 100m and 500m and show approved spaces only so your walk stays short and reliable.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onResetSearchDestination}
                  className="px-5 py-2.5 rounded-xl bg-[#060d1b] text-white text-sm font-semibold hover:bg-[#13223d] transition-colors cursor-pointer"
                >
                  Reset Filters & Search Again
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 lg:sticky lg:top-32">
                  <ParkingMap
                    center={mapCenter}
                    destinationName={selectedDestination.name}
                    properties={nearbyProperties}
                    selectedPropertyId={selectedPropertyId}
                    onSelectProperty={(id) => setSelectedPropertyId(id || null)}
                    onBookProperty={onBookProperty}
                    userLocation={userLocation}
                  />
                </div>
                <div className="lg:col-span-5 space-y-4">
                  {nearbyProperties.map(renderPropertyCard)}
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* EXPLORE TAB */}
      {activeTab === 'explore' && (
        <section className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Explore Shopping Districts</h2>
              <p className="text-sm text-slate-600">
                Switch between popular malls, supermarkets, and cinemas to compare private parking options within 100m–500m.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {destinations.map((dest) => (
                <button
                  key={dest.id}
                  type="button"
                  onClick={() => onSelectDestination(dest)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    selectedDestination.id === dest.id
                      ? 'bg-[#060d1b] text-[#10e87b] border-[#060d1b]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {dest.name.split(',')[0]}
                </button>
              ))}
            </div>
          </div>

          <ParkingMap
            center={mapCenter}
            destinationName={selectedDestination.name}
            properties={nearbyProperties}
            selectedPropertyId={selectedPropertyId}
            onSelectProperty={(id) => setSelectedPropertyId(id || null)}
            onBookProperty={onBookProperty}
            userLocation={userLocation}
            heightClassName="h-[420px]"
          />

          {/* Side-by-side comparison */}
          {compareIds.length > 0 && (
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-3 overflow-x-auto">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Side-by-Side Comparison ({compareIds.length}/3)
                </h3>
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Clear Comparison
                </button>
              </div>
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-4">Property</th>
                    <th className="py-2.5 px-3 text-right">Distance</th>
                    <th className="py-2.5 px-3 text-right">Price/hr</th>
                    <th className="py-2.5 px-3 text-right">Open Bays</th>
                    <th className="py-2.5 px-3">Cover</th>
                    <th className="py-2.5 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {nearbyProperties
                    .filter((p) => compareIds.includes(p.id))
                    .map((p) => (
                      <tr key={p.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60 transition-colors">
                        <td className="py-3 pr-4 font-semibold text-slate-900">{p.name}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-600">{p.distanceMeters}m</td>
                        <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums">
                          ₹{p.hourlyRate}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-700">{p.availableSlots}</td>
                        <td className="py-3 px-3 text-slate-600">{p.covered ? 'Covered' : 'Open'}</td>
                        <td className="py-3 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => onBookProperty(p)}
                            className="px-3 py-1.5 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Book
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {nearbyProperties.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-3">
              <p className="text-base font-bold text-slate-900">
                Sorry! No available parking spaces found within 100m–500m of your destination.
              </p>
              <button
                type="button"
                onClick={onResetSearchDestination}
                className="px-4 py-2 rounded-xl bg-[#060d1b] text-white text-xs font-semibold cursor-pointer"
              >
                Search Another Shopping Destination
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {nearbyProperties.map(renderPropertyCard)}
            </div>
          )}
        </section>
      )}

      {/* BOOKINGS TAB */}
      {activeTab === 'bookings' && (
        <section className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">My Parking Bookings & Passes</h2>
              <p className="text-sm text-slate-600">
                Scan QR codes to start or end sessions, extend duration, download receipts, or rate your host.
              </p>
            </div>
            {!currentUser && (
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-4 py-2.5 rounded-xl bg-[#060d1b] text-white text-xs font-semibold cursor-pointer"
              >
                Sign In to Sync Bookings
              </button>
            )}
          </div>

          {bookings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
              <Compass className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No parking bookings yet</h3>
              <p className="text-sm text-slate-600">
                Search near a shopping destination and book a verified private space to get your instant QR pass.
              </p>
              <button
                type="button"
                onClick={() => onChangeTab('home')}
                className="px-5 py-2.5 rounded-xl bg-[#10e87b] text-[#060d1b] font-bold text-sm cursor-pointer"
              >
                Find Parking Now
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {bookings.map((bk) => {
                const sess = sessions.find((s) => s.bookingId === bk.id);
                const prop = allProperties.find((p) => p.id === bk.propertyId);
                return (
                  <div
                    key={bk.id}
                    className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-4 hover:shadow-sm transition-shadow"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              bk.status === 'checked_in'
                                ? 'bg-emerald-500'
                                : bk.status === 'confirmed'
                                  ? 'bg-sky-500'
                                  : bk.status === 'completed'
                                    ? 'bg-slate-400'
                                    : 'bg-rose-500'
                            }`}
                          />
                          <span>{bk.bookingCode}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans font-semibold capitalize text-slate-700">
                            {bk.status.replace('_', ' ')}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 truncate mt-1">
                          {bk.propertyName}
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                          Bay {bk.slotCode} · {bk.vehicleNumber} · {bk.expectedDurationHours}h booked
                        </p>
                      </div>
                      <span className="text-lg font-extrabold text-emerald-700 tabular-nums shrink-0">
                        ₹{bk.finalAmount}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenQrModal(bk)}
                        className="px-3.5 py-2 rounded-xl bg-[#060d1b] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#13223d] transition-colors cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#10e87b]" />
                        {bk.status === 'confirmed'
                          ? 'QR Check-In'
                          : bk.status === 'checked_in'
                            ? 'Live Timer & Checkout'
                            : 'View Receipt & QR'}
                      </button>

                      {prop && (
                        <a
                          href={buildGoogleMapsEntranceUrl(prop.entranceLat, prop.entranceLng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          Entrance Directions
                        </a>
                      )}

                      {bk.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => void handleRequestRefund(bk)}
                          className="px-3.5 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
                        >
                          Cancel & Refund
                        </button>
                      )}

                      {bk.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => setReviewBookingId(bk.id)}
                          className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                          Rate Host
                        </button>
                      )}
                    </div>

                    {sess && (
                      <p className="text-xs text-slate-500 border-t border-slate-100 pt-2.5 tabular-nums">
                        Session: {sess.status === 'active' ? 'In progress' : `Completed (${sess.actualMinutes || 0} mins · Billed ${sess.billedHours || bk.expectedDurationHours}h)`}
                      </p>
                    )}

                    {reviewBookingId === bk.id && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-700">Rating:</span>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setReviewRating(n)}
                              className="cursor-pointer"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  n <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                        <textarea
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="Share how smooth the entry, lighting, and walking distance were..."
                          rows={2}
                          className="w-full p-2.5 rounded-lg border border-slate-300 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSubmitReview(bk)}
                            className="px-3 py-1.5 rounded-lg bg-[#060d1b] text-white text-xs font-semibold cursor-pointer"
                          >
                            Submit Review
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewBookingId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* AI ASSISTANT TAB */}
      {activeTab === 'ai' && (
        <section className="max-w-4xl mx-auto space-y-4">
          <div className="rounded-3xl bg-gradient-to-br from-[#060d1b] via-[#0b1528] to-[#13223d] text-white p-6 sm:p-7 border border-slate-800 shadow-sm">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-[#10e87b] text-[#060d1b] flex items-center justify-center shrink-0 shadow-sm">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-bold">ParkEase AI Parking Advisor</h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  Compare hourly rates, covered SUV bays, and walking times strictly within 100m–500m of{' '}
                  <strong className="text-white">{selectedDestination.name}</strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mt-5">
              {[
                `Find cheap parking near ${selectedDestination.name.split(',')[0]}.`,
                'Show parking under ₹25 per hour.',
                'Find covered parking for my SUV.',
                'How much will 4 hours of parking cost?',
                'Which available parking is closest to my shopping centre?',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void handleSendAiQuery(prompt)}
                  className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs text-slate-100 border border-white/10 cursor-pointer transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-3xl bg-white border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4 min-h-[380px] flex flex-col justify-between">
            <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
              {aiMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#060d1b] text-white rounded-br-sm'
                        : 'bg-slate-100 text-slate-900 rounded-bl-sm'
                    }`}
                  >
                    <p className="whitespace-pre-line">{msg.text}</p>
                    {msg.highlights && msg.highlights.length > 0 && (
                      <ul className="mt-2.5 space-y-1 text-xs text-slate-700 list-disc pl-4">
                        {msg.highlights.map((h, i) => (
                          <li key={i}>{h}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {msg.recommendedIds && msg.recommendedIds.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2.5 w-full max-w-2xl">
                      {msg.recommendedIds
                        .map((id) => nearbyProperties.find((p) => p.id === id))
                        .filter((p): p is EnrichedParkingProperty => Boolean(p))
                        .map((p) => (
                          <div
                            key={p.id}
                            className="p-3 rounded-2xl border border-slate-200/90 bg-white shadow-2xs flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {p.photoUrls[0] && (
                                <img
                                  src={p.photoUrls[0]}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-100"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 truncate">{p.name}</p>
                                <p className="text-xs text-slate-600 tabular-nums mt-0.5">
                                  {p.distanceMeters}m · ₹{p.hourlyRate}/hr · {p.availableSlots} bays
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onBookProperty(p)}
                              className="px-3.5 py-2 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                            >
                              Book
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              ))}
              {aiLoading && (
                <div className="text-xs text-slate-500">
                  Comparing verified spaces within 100m–500m...
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendAiQuery();
              }}
              className="flex gap-2 pt-3 border-t border-slate-100"
            >
              <input
                type="text"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="Ask about price estimates, CCTV, SUV bays, or nearest parking..."
                className="flex-1 h-11 px-4 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={aiLoading || !aiInput.trim()}
                className="h-11 px-5 rounded-xl bg-[#10e87b] text-[#060d1b] font-bold text-sm inline-flex items-center gap-1.5 hover:bg-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                Ask
              </button>
            </form>
          </div>
        </section>
      )}

      {/* PROFILE TAB */}
      {activeTab === 'profile' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-6">
            {/* Saved Vehicles */}
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Car className="w-4 h-4 text-emerald-600" />
                  My Vehicles
                </h3>
              </div>
              <form onSubmit={(e) => void handleAddVehicle(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newVehicleLabel}
                  onChange={(e) => setNewVehicleLabel(e.target.value)}
                  placeholder="e.g. Family Creta"
                  className="h-10 px-3 rounded-xl border border-slate-300 text-xs"
                />
                <input
                  type="text"
                  value={newVehiclePlate}
                  onChange={(e) => setNewVehiclePlate(e.target.value)}
                  placeholder="KA-05-MN-4821"
                  className="h-10 px-3 rounded-xl border border-slate-300 text-xs font-mono uppercase"
                />
                <div className="flex gap-2">
                  <select
                    value={newVehicleType}
                    onChange={(e) => setNewVehicleType(e.target.value as VehicleType)}
                    className="flex-1 h-10 px-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="hatchback">Hatchback</option>
                    <option value="sedan">Sedan</option>
                    <option value="suv">SUV</option>
                    <option value="ev">EV</option>
                    <option value="two_wheeler">2-Wheeler</option>
                  </select>
                  <button
                    type="submit"
                    className="px-3 h-10 rounded-xl bg-[#060d1b] text-white text-xs font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {vehicles.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">{v.label}</p>
                      <p className="text-slate-500 font-mono">
                        {v.plateNumber} · {formatVehicleType(v.vehicleType)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteDoc(doc(db, 'vehicles', v.id))}
                      aria-label="Remove vehicle"
                      className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {vehicles.length === 0 && (
                  <p className="text-xs text-slate-500">No saved vehicles yet.</p>
                )}
              </div>
            </div>

            {/* Favourite Parking */}
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Heart className="w-4 h-4 text-emerald-600" />
                Saved Favourite Locations
              </h3>
              {favorites.length === 0 ? (
                <p className="text-xs text-slate-500">Tap the heart icon on any parking card to save it here.</p>
              ) : (
                <div className="space-y-2">
                  {favorites
                    .map((id) => allProperties.find((p) => p.id === id))
                    .filter((p): p is ParkingProperty => Boolean(p))
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{p.name}</p>
                          <p className="text-slate-500">
                            Near {p.nearbyDestinationName} · ₹{p.hourlyRate}/hr
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(p.id)}
                          className="text-red-600 font-semibold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-6">
            {/* Notifications */}
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Bell className="w-4 h-4 text-emerald-600" />
                Notifications
              </h3>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={() =>
                      !n.read &&
                      void updateDoc(doc(db, 'notifications', n.id), { read: true })
                    }
                    className={`p-3 rounded-xl border text-xs cursor-pointer ${
                      n.read ? 'bg-white border-slate-200' : 'bg-emerald-50 border-emerald-200'
                    }`}
                  >
                    <p className="font-semibold text-slate-900">{n.title}</p>
                    <p className="text-slate-600 mt-0.5">{n.message}</p>
                  </div>
                ))}
                {notifications.length === 0 && (
                  <p className="text-xs text-slate-500">You're all caught up on booking and payment alerts.</p>
                )}
              </div>
            </div>

            {/* Trust, Support & Lost Vehicle Assistance */}
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-emerald-600" />
                Safety, Lost Vehicle & Protected Support
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Emergency helpline: <span className="font-mono font-semibold">1800-103-PARK</span> · Host phone numbers are masked for privacy. All messages and disputes are routed through ParkEase Trust & Safety.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTicketModal({ type: 'lost_vehicle', title: 'Lost Vehicle / Gate Lock Assistance' });
                    setTicketSubject('Need urgent gate or vehicle assistance');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Lost Vehicle Help
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTicketModal({ type: 'complaint', title: 'File Customer Complaint' });
                    setTicketSubject('Parking issue or billing dispute');
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  File Complaint
                </button>
              </div>
              {tickets.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  {tickets.slice(0, 3).map((t) => (
                    <div key={t.id} className="text-xs flex justify-between text-slate-600">
                      <span className="truncate pr-2">{t.subject}</span>
                      <span className="font-semibold uppercase shrink-0">{t.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Support / Protected Owner Message Modal */}
      {ticketModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSubmitTicket(e)}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 border border-slate-200/90 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900">{ticketModal.title}</h3>
            <p className="text-xs text-slate-500">
              Your phone number and the property owner's phone number remain private and protected.
            </p>
            <input
              type="text"
              required
              value={ticketSubject}
              onChange={(e) => setTicketSubject(e.target.value)}
              placeholder="Subject"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/60 text-sm focus:bg-white"
            />
            <textarea
              required
              rows={4}
              value={ticketBody}
              onChange={(e) => setTicketBody(e.target.value)}
              placeholder="Describe your question or issue..."
              className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50/60 text-sm focus:bg-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTicketModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs font-semibold cursor-pointer"
              >
                Send Securely
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
