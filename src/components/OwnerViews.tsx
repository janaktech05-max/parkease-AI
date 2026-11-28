import React, { useMemo, useState } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  FileCheck2,
  IndianRupee,
  Lock,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Star,
  UploadCloud,
  Wallet,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { formatPropertyType, formatVehicleType } from '../lib/geo';
import type {
  AppNotification,
  AppUser,
  Booking,
  CommissionRecord,
  OwnerPayout,
  ParkingProperty,
  ParkingSession,
  ParkingSlot,
  PlatformSettings,
  PropertyOwner,
  PropertyType,
  RoundingPolicy,
  ShoppingDestination,
  VehicleType,
  VerificationDocument,
} from '../types';

export type OwnerTab = 'dashboard' | 'properties' | 'bookings' | 'earnings' | 'profile';

interface OwnerViewsProps {
  activeTab: OwnerTab;
  onChangeTab: (tab: OwnerTab) => void;
  currentUser: AppUser | null;
  ownerProfile: PropertyOwner | null;
  destinations: ShoppingDestination[];
  properties: ParkingProperty[];
  slots: ParkingSlot[];
  bookings: Booking[];
  sessions: ParkingSession[];
  commissions: CommissionRecord[];
  payouts: OwnerPayout[];
  verificationDocs: VerificationDocument[];
  notifications: AppNotification[];
  settings: PlatformSettings;
  onOpenQrModal: (booking: Booking) => void;
  onRequireAuth: () => void;
}

const PRESET_PROPERTY_PHOTOS: { label: string; url: string }[] = [
  {
    label: 'Private Open Plot',
    url: '/src/assets/images/parking_private_plot_1795858952651.jpg',
  },
  {
    label: 'Covered Apartment Bay',
    url: '/src/assets/images/parking_apartment_covered_1795858952462.jpg',
  },
  {
    label: 'Home Driveway',
    url: '/src/assets/images/parking_home_driveway_1795858953331.jpg',
  },
  {
    label: 'Commercial Courtyard',
    url: '/src/assets/images/parking_commercial_lot_1795858954722.jpg',
  },
];

const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ALL_VEHICLE_TYPES: VehicleType[] = ['hatchback', 'sedan', 'suv', 'ev', 'two_wheeler'];
const SECURITY_OPTIONS = [
  '24/7 CCTV',
  'Gated Entry',
  'Security Guard',
  'Floodlit Compound',
  'Covered Shade',
  'EV Socket',
];

export function OwnerViews({
  activeTab,
  onChangeTab,
  currentUser,
  ownerProfile,
  destinations,
  properties,
  slots,
  bookings,
  sessions,
  commissions,
  payouts,
  verificationDocs,
  notifications,
  settings,
  onOpenQrModal,
  onRequireAuth,
}: OwnerViewsProps) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Owner Registration / KYC state
  const [regName, setRegName] = useState(ownerProfile?.fullName || currentUser?.displayName || '');
  const [regPhone, setRegPhone] = useState(ownerProfile?.phone || '');
  const [regEmail, setRegEmail] = useState(ownerProfile?.email || currentUser?.email || '');
  const [regAddress, setRegAddress] = useState(ownerProfile?.address || '');
  const [regPayoutMethod, setRegPayoutMethod] = useState<'upi' | 'bank'>(
    ownerProfile?.payoutMethod || 'upi'
  );
  const [regPayoutHandle, setRegPayoutHandle] = useState(ownerProfile?.payoutHandle || '');
  const [regGovIdFile, setRegGovIdFile] = useState('Aadhaar_PAN_KYC.pdf');
  const [regLegalAccepted, setRegLegalAccepted] = useState(true);
  const [regSaving, setRegSaving] = useState(false);

  // 5-step Listing Wizard state
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [wizardSaving, setWizardSaving] = useState(false);
  const [propType, setPropType] = useState<PropertyType>('home_parking');
  const [propName, setPropName] = useState('');
  const [propAddress, setPropAddress] = useState('');
  const [propDestId, setPropDestId] = useState(destinations[0]?.id || 'dest-orion-mall');
  const [propLat, setPropLat] = useState(13.0132);
  const [propLng, setPropLng] = useState(77.5554);
  const [propPhotoUrl, setPropPhotoUrl] = useState(PRESET_PROPERTY_PHOTOS[2].url);
  const [propTotalSlots, setPropTotalSlots] = useState(3);
  const [propVehicleTypes, setPropVehicleTypes] = useState<VehicleType[]>([
    'hatchback',
    'sedan',
    'two_wheeler',
  ]);
  const [propHourlyRate, setPropHourlyRate] = useState(20);
  const [propMinHours, setPropMinHours] = useState(1);
  const [propDailyMax, setPropDailyMax] = useState(140);
  const [propOvernight, setPropOvernight] = useState(110);
  const [propWeekendMult, setPropWeekendMult] = useState(1.2);
  const [propExtraRate, setPropExtraRate] = useState(25);
  const [propGraceMin, setPropGraceMin] = useState(10);
  const [propRounding, setPropRounding] = useState<RoundingPolicy>('half_hour');
  const [propDays, setPropDays] = useState<string[]>(ALL_DAYS);
  const [propOpenTime, setPropOpenTime] = useState('08:00');
  const [propCloseTime, setPropCloseTime] = useState('22:30');
  const [propCovered, setPropCovered] = useState(true);
  const [propSecurity, setPropSecurity] = useState<string[]>(['24/7 CCTV', 'Gated Entry']);
  const [propLegalConfirm, setPropLegalConfirm] = useState(false);
  const [propSafetyConfirm, setPropSafetyConfirm] = useState(false);
  const [propProofFile, setPropProofFile] = useState('Property_Tax_NOC_Receipt.pdf');

  // Inline property edit state
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [editRate, setEditRate] = useState(20);
  const [editAvailSlots, setEditAvailSlots] = useState(1);

  // Payout request state
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutSaving, setPayoutSaving] = useState(false);

  // Owner AI Assistant state
  const [aiQuestion, setAiQuestion] = useState(
    'How much can I earn per month if I rent 3 driveway slots near Orion Mall at ₹25/hr?'
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<{
    answer: string;
    suggestedHourlyRateInr: number;
    peakDemandWindows: string[];
    listingTips: string[];
  } | null>(null);

  const notify = (msg: string) => {
    setErrorMsg(null);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // Owner metrics
  const metrics = useMemo(() => {
    const totalCapacity = properties.reduce((sum, p) => sum + p.totalSlots, 0);
    const availableSpaces = properties.reduce((sum, p) => sum + p.availableSlots, 0);
    const occupiedSpaces = Math.max(0, totalCapacity - availableSpaces);
    const upcomingBookings = bookings.filter((b) => b.status === 'confirmed' || b.status === 'held');
    const activeSessions = sessions.filter((s) => s.status === 'active');

    const now = new Date();
    const todayPrefix = now.toISOString().slice(0, 10);
    const monthPrefix = now.toISOString().slice(0, 7);

    let todayEarnings = 0;
    let monthlyEarnings = 0;
    let totalEarned = 0;
    let totalCommission = 0;

    for (const bk of bookings) {
      if (bk.status === 'cancelled' || bk.status === 'refunded') continue;
      if (bk.paymentStatus !== 'paid') continue;
      totalEarned += bk.ownerEarnings || 0;
      totalCommission += bk.commissionAmount || 0;
      if (bk.arrivalTime?.startsWith(todayPrefix)) {
        todayEarnings += bk.ownerEarnings || 0;
      }
      if (bk.arrivalTime?.startsWith(monthPrefix)) {
        monthlyEarnings += bk.ownerEarnings || 0;
      }
    }

    if (monthlyEarnings === 0 && totalEarned > 0) {
      monthlyEarnings = totalEarned;
    }

    const paidOrPendingPayouts = payouts
      .filter((p) => p.status !== 'rejected')
      .reduce((sum, p) => sum + p.amount, 0);
    const withdrawableBalance = Math.max(0, totalEarned - paidOrPendingPayouts);

    const ratedProps = properties.filter((p) => p.reviewCount > 0);
    const avgRating =
      ratedProps.length > 0
        ? ratedProps.reduce((sum, p) => sum + p.ratingAvg, 0) / ratedProps.length
        : 4.8;

    return {
      totalProperties: properties.length,
      totalCapacity,
      availableSpaces,
      occupiedSpaces,
      upcomingCount: upcomingBookings.length,
      activeSessionsCount: activeSessions.length,
      todayEarnings,
      monthlyEarnings,
      totalEarned,
      totalCommission,
      withdrawableBalance,
      avgRating,
    };
  }, [properties, bookings, sessions, payouts]);

  const dailyRevenueData = useMemo(() => {
    const days: { dateKey: string; dateLabel: string; netRevenue: number; bookingsCount: number }[] = [];
    const byKey = new Map<string, { dateKey: string; dateLabel: string; netRevenue: number; bookingsCount: number }>();

    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - offset);
      const dateKey = d.toISOString().slice(0, 10);
      const dateLabel = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      const row = { dateKey, dateLabel, netRevenue: 0, bookingsCount: 0 };
      days.push(row);
      byKey.set(dateKey, row);
    }

    for (const bk of bookings) {
      if (bk.status === 'cancelled' || bk.status === 'refunded') continue;
      if (bk.paymentStatus !== 'paid') continue;
      const parsed = bk.arrivalTime ? new Date(bk.arrivalTime) : null;
      const key =
        parsed && !Number.isNaN(parsed.getTime())
          ? parsed.toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
      const bucket = byKey.get(key);
      if (bucket) {
        bucket.netRevenue += bk.ownerEarnings || 0;
        bucket.bookingsCount += 1;
      }
    }

    return days;
  }, [bookings]);

  const propertyBookingFrequencyData = useMemo(() => {
    const counts = new Map<
      string,
      { name: string; totalBookings: number; completedBookings: number }
    >();

    for (const prop of properties) {
      const shortName = prop.name.length > 18 ? `${prop.name.slice(0, 16)}…` : prop.name;
      counts.set(prop.id, { name: shortName, totalBookings: 0, completedBookings: 0 });
    }

    for (const bk of bookings) {
      if (bk.status === 'cancelled' || bk.status === 'refunded') continue;
      const existing = counts.get(bk.propertyId);
      const shortName =
        bk.propertyName.length > 18 ? `${bk.propertyName.slice(0, 16)}…` : bk.propertyName;
      const target = existing || { name: shortName, totalBookings: 0, completedBookings: 0 };
      target.totalBookings += 1;
      if (bk.status === 'completed') {
        target.completedBookings += 1;
      }
      counts.set(bk.propertyId, target);
    }

    return Array.from(counts.values());
  }, [properties, bookings]);

  const handleRegisterOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) {
      onRequireAuth();
      return;
    }
    if (!regName.trim() || !regPhone.trim() || !regAddress.trim() || !regPayoutHandle.trim()) {
      setErrorMsg('Please fill in your full name, phone, address, and UPI/Bank payout handle.');
      return;
    }
    if (!regLegalAccepted) {
      setErrorMsg('Please confirm that you hold legal authority to rent your parking space.');
      return;
    }
    setRegSaving(true);
    setErrorMsg(null);
    try {
      const uid = auth.currentUser.uid;
      await setDoc(doc(db, 'property_owners', uid), {
        ownerId: uid,
        fullName: regName.trim().slice(0, 100),
        phone: regPhone.trim().slice(0, 24),
        email: (regEmail.trim() || auth.currentUser.email || 'host@parkease.local').slice(0, 160),
        address: regAddress.trim().slice(0, 300),
        payoutMethod: regPayoutMethod,
        payoutHandle: regPayoutHandle.trim().slice(0, 120),
        kycStatus: ownerProfile?.kycStatus || 'pending',
        legalComplianceAccepted: true,
        verifiedBadge: ownerProfile?.verifiedBadge || false,
        createdAt: ownerProfile?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const docId = `kyc-${uid}-${Date.now()}`;
      await setDoc(doc(db, 'verification_documents', docId), {
        id: docId,
        ownerId: uid,
        propertyId: 'owner_kyc_profile',
        docType: 'government_id',
        fileName: regGovIdFile.trim() || 'Owner_ID_Proof.pdf',
        summaryNote: `Submitted via Host Onboarding (${regPayoutMethod.toUpperCase()})`,
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      notify('Host profile & KYC submitted! You can now list your parking spaces.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save host registration.');
    } finally {
      setRegSaving(false);
    }
  };

  const handleAutoPlaceNearDestination = (destId: string) => {
    const dest = destinations.find((d) => d.id === destId);
    if (!dest) return;
    // Place ~240m northeast so it falls cleanly inside strict 100m-500m range
    setPropLat(Number((dest.lat + 0.0016).toFixed(6)));
    setPropLng(Number((dest.lng + 0.0014).toFixed(6)));
  };

  const handleCreatePropertyListing = async () => {
    if (!auth.currentUser) {
      onRequireAuth();
      return;
    }
    if (!propName.trim() || !propAddress.trim()) {
      setErrorMsg('Please enter a property name and street address.');
      return;
    }
    if (!propLegalConfirm || !propSafetyConfirm) {
      setErrorMsg('Please confirm legal land-use permission and the safety checklist.');
      return;
    }
    const uid = auth.currentUser.uid;
    const dest = destinations.find((d) => d.id === propDestId) || destinations[0];
    const propId = `prop-${Date.now()}`;
    const safeTotalSlots = Math.max(1, Math.min(500, Math.round(propTotalSlots)));
    const safeRate = Math.max(5, Math.min(5000, Number(propHourlyRate)));

    setWizardSaving(true);
    setErrorMsg(null);
    try {
      const batch = writeBatch(db);
      const propRef = doc(db, 'properties', propId);
      batch.set(propRef, {
        id: propId,
        ownerId: uid,
        ownerAlias: `${(ownerProfile?.fullName || currentUser?.displayName || 'Private Host').split(' ')[0]} · Private Host`,
        name: propName.trim().slice(0, 140),
        propertyType: propType,
        address: propAddress.trim().slice(0, 300),
        lat: Number(propLat),
        lng: Number(propLng),
        entranceLat: Number((propLat - 0.00004).toFixed(6)),
        entranceLng: Number((propLng - 0.00004).toFixed(6)),
        nearbyDestinationId: dest?.id || 'dest-orion-mall',
        nearbyDestinationName: dest?.name || 'Orion Mall, Rajajinagar',
        photoUrls: [propPhotoUrl],
        totalSlots: safeTotalSlots,
        availableSlots: safeTotalSlots,
        vehicleTypes: propVehicleTypes.length > 0 ? propVehicleTypes : ['hatchback', 'sedan'],
        hourlyRate: safeRate,
        minDurationHours: Math.max(1, Math.round(propMinHours)),
        dailyMaxPrice: Math.max(safeRate, Number(propDailyMax)),
        overnightPrice: Math.max(0, Number(propOvernight)),
        weekendMultiplier: Math.max(1, Math.min(3, Number(propWeekendMult))),
        extraHourRate: Math.max(0, Number(propExtraRate)),
        gracePeriodMinutes: Math.max(0, Math.min(60, Math.round(propGraceMin))),
        roundingPolicy: propRounding,
        availableDays: propDays.length > 0 ? propDays : ALL_DAYS,
        openTime: propOpenTime,
        closeTime: propCloseTime,
        isTemporarilyClosed: false,
        covered: propCovered,
        securityFeatures: propSecurity,
        legalPermissionConfirmed: true,
        safetyChecklistCompleted: true,
        verificationStatus: 'pending',
        ratingAvg: 0,
        reviewCount: 0,
        isSampleData: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const primaryVehicle = propVehicleTypes[0] || 'sedan';
      for (let i = 1; i <= Math.min(safeTotalSlots, 25); i++) {
        const slotId = `slot-${propId}-${i}`;
        batch.set(doc(db, 'parking_slots', slotId), {
          id: slotId,
          propertyId: propId,
          ownerId: uid,
          slotCode: `P-${String(i).padStart(2, '0')}`,
          vehicleType: primaryVehicle,
          status: 'available',
          updatedAt: serverTimestamp(),
        });
      }

      const proofDocId = `vdoc-${propId}`;
      batch.set(doc(db, 'verification_documents', proofDocId), {
        id: proofDocId,
        ownerId: uid,
        propertyId: propId,
        docType: 'ownership_proof',
        fileName: propProofFile.trim() || 'Property_Authorization_NOC.pdf',
        summaryNote: `Land-use & safety checklist submitted for ${propName.trim()}`,
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      await batch.commit();

      setShowWizard(false);
      setWizardStep(1);
      setPropName('');
      setPropAddress('');
      setPropLegalConfirm(false);
      setPropSafetyConfirm(false);
      notify('Property submitted for Super Admin verification! Once approved, drivers within 100m–500m can book it.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish property.');
    } finally {
      setWizardSaving(false);
    }
  };

  const handleSaveInlineEdit = async (prop: ParkingProperty) => {
    if (!auth.currentUser) return;
    const nextRate = Math.max(5, Math.min(5000, Number(editRate)));
    const nextAvail = Math.max(0, Math.min(prop.totalSlots, Math.round(editAvailSlots)));
    await updateDoc(doc(db, 'properties', prop.id), {
      hourlyRate: nextRate,
      availableSlots: nextAvail,
      updatedAt: serverTimestamp(),
    });
    setEditingPropId(null);
    notify('Hourly rate and available bays updated.');
  };

  const handleTogglePropertyPause = async (prop: ParkingProperty) => {
    if (!auth.currentUser) return;
    await updateDoc(doc(db, 'properties', prop.id), {
      isTemporarilyClosed: !prop.isTemporarilyClosed,
      updatedAt: serverTimestamp(),
    });
    notify(
      !prop.isTemporarilyClosed
        ? `${prop.name} paused — hidden from customer search.`
        : `${prop.name} reopened for bookings.`
    );
  };

  const handleToggleSlotMaintenance = async (slot: ParkingSlot) => {
    if (!auth.currentUser) return;
    if (slot.status === 'occupied' || slot.status === 'held') return;
    const nextStatus = slot.status === 'maintenance' ? 'available' : 'maintenance';
    await updateDoc(doc(db, 'parking_slots', slot.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    notify(`Bay ${slot.slotCode} marked ${nextStatus}.`);
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !ownerProfile) return;
    const amt = Math.round(Number(payoutAmount));
    if (!amt || amt <= 0) {
      setErrorMsg('Enter a valid payout amount.');
      return;
    }
    if (amt > metrics.withdrawableBalance) {
      setErrorMsg(`Requested amount exceeds withdrawable balance (₹${metrics.withdrawableBalance}).`);
      return;
    }
    setPayoutSaving(true);
    try {
      const id = `payo-${Date.now()}`;
      await setDoc(doc(db, 'owner_payouts', id), {
        id,
        ownerId: auth.currentUser.uid,
        amount: amt,
        payoutMethod: ownerProfile.payoutMethod,
        payoutHandle: ownerProfile.payoutHandle,
        status: 'requested',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPayoutAmount('');
      notify('Payout request sent to Super Admin for processing.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to request payout.');
    } finally {
      setPayoutSaving(false);
    }
  };

  const handleDownloadEarningsCsv = () => {
    const rows = [
      ['Booking Code', 'Property', 'Arrival Time', 'Status', 'Final Bill (INR)', 'Commission (INR)', 'Owner Net (INR)'],
      ...bookings.map((b) => [
        b.bookingCode,
        `"${b.propertyName.replace(/"/g, '""')}"`,
        b.arrivalTime,
        b.status,
        String(b.finalAmount),
        String(b.commissionAmount),
        String(b.ownerEarnings),
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ParkEase-Host-Earnings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAskOwnerAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim() || aiLoading) return;
    setAiLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/owner-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: aiQuestion,
          properties,
          bookings,
          commissionRate: settings.commissionRate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI Advisor unavailable.');
      setAiResponse(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reach AI Host Advisor.');
    } finally {
      setAiLoading(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="max-w-2xl mx-auto rounded-3xl bg-gradient-to-br from-[#060d1b] via-[#0b1528] to-[#13223d] text-white p-8 sm:p-10 border border-slate-800 shadow-lg text-center space-y-5 my-6">
        <div className="w-14 h-14 rounded-2xl bg-[#10e87b] text-[#060d1b] flex items-center justify-center mx-auto shadow-sm">
          <Building2 className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#10e87b]">Property Host Workspace</p>
          <h2 className="text-2xl sm:text-3xl font-extrabold">
            Turn Empty Spaces into Earning Spaces
          </h2>
          <p className="text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
            Have an unused home driveway, apartment stilt bay, empty plot, or shop courtyard near a shopping mall? Sign in with Google to register as a verified host and earn hourly rent.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-6 py-3 rounded-xl bg-[#10e87b] text-[#060d1b] font-bold text-sm hover:bg-emerald-400 transition-colors cursor-pointer"
        >
          Sign In to Open Host Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24 lg:pb-10">
      {toastMsg && (
        <div className="fixed bottom-18 lg:bottom-6 right-4 z-40 bg-[#060d1b]/95 backdrop-blur-md text-white px-4 py-3 rounded-xl shadow-xl border border-emerald-400/50 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#10e87b]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Onboarding Banner if owner hasn't completed KYC registration */}
      {!ownerProfile && (
        <section className="rounded-3xl bg-white border border-slate-200/90 shadow-xs p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-semibold text-emerald-700">Step 1 · Host Onboarding</p>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                Complete Host Registration & Payout Setup
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Takes under 2 minutes. Tell us where to send your hourly parking earnings.
              </p>
            </div>
            <ShieldCheck className="w-10 h-10 text-emerald-600 shrink-0" />
          </div>

          <form onSubmit={handleRegisterOwner} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
              <input
                type="text"
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="e.g. Suresh Kulkarni"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Phone Number</label>
              <input
                type="tel"
                required
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="+91 98450 12345"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email</label>
              <input
                type="email"
                required
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Government ID Document (Aadhaar / PAN / DL)
              </label>
              <input
                type="text"
                required
                value={regGovIdFile}
                onChange={(e) => setRegGovIdFile(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Residential / Business Address
              </label>
              <input
                type="text"
                required
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                placeholder="House / Flat No, Street, Area, City"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Payout Method</label>
              <select
                value={regPayoutMethod}
                onChange={(e) => setRegPayoutMethod(e.target.value as 'upi' | 'bank')}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              >
                <option value="upi">UPI ID (Instant Settlement)</option>
                <option value="bank">Bank Account (IMPS / NEFT)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {regPayoutMethod === 'upi' ? 'UPI ID' : 'Bank Account & IFSC'}
              </label>
              <input
                type="text"
                required
                value={regPayoutHandle}
                onChange={(e) => setRegPayoutHandle(e.target.value)}
                placeholder={
                  regPayoutMethod === 'upi' ? 'name@okicici' : 'A/C 50100234889 · HDFC0000123'
                }
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
              />
            </div>

            <label className="sm:col-span-2 flex items-start gap-2.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={regLegalAccepted}
                onChange={(e) => setRegLegalAccepted(e.target.checked)}
                className="mt-0.5 rounded"
              />
              <span>
                I confirm I am the rightful owner or legally authorized caretaker of any parking space I list, and comply with local residential/commercial land-use and RWA bylaws.
              </span>
            </label>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={regSaving}
                className="px-6 py-3 rounded-xl bg-[#060d1b] text-white text-sm font-bold hover:bg-[#13223d] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {regSaving ? 'Submitting KYC...' : 'Complete Host Registration'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* DASHBOARD TAB */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* Welcome Header */}
          <div className="rounded-3xl bg-gradient-to-br from-[#060d1b] via-[#0b1528] to-[#13223d] text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-slate-800 shadow-sm">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-[#10e87b] font-semibold">
                <BadgeCheck className="w-4 h-4" />
                <span>
                  {ownerProfile?.kycStatus === 'verified'
                    ? 'Verified Property Host'
                    : ownerProfile
                      ? `KYC Status: ${ownerProfile.kycStatus}`
                      : 'New Host Workspace'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold">
                Hello, {ownerProfile?.fullName || currentUser.displayName}
              </h1>
              <p className="text-sm text-slate-300">
                Manage your parking bays, check drivers in with QR, and track your net hourly earnings.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onChangeTab('properties');
                  setShowWizard(true);
                  setWizardStep(1);
                }}
                className="px-4 py-2.5 rounded-xl bg-[#10e87b] text-[#060d1b] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-400 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                List a Parking Space
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('earnings')}
                className="px-4 py-2.5 rounded-xl bg-white/10 text-white text-xs font-semibold border border-white/15 hover:bg-white/15 transition-colors cursor-pointer"
              >
                Request Payout
              </button>
            </div>
          </div>

          {/* Primary KPI Row (4 focus cards) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: "Today's Earnings", value: `₹${metrics.todayEarnings}`, sub: 'Net host share', highlight: true, icon: <IndianRupee className="w-4 h-4 text-emerald-600" /> },
              { label: 'Monthly Earnings', value: `₹${metrics.monthlyEarnings}`, sub: 'This month net', icon: <Wallet className="w-4 h-4 text-slate-500" /> },
              { label: 'Available Spaces', value: String(metrics.availableSpaces), sub: `of ${metrics.totalCapacity} total bays`, highlight: true, icon: <MapPin className="w-4 h-4 text-emerald-600" /> },
              { label: 'Current Sessions', value: String(metrics.activeSessionsCount), sub: 'Live parked vehicles', icon: <CalendarClock className="w-4 h-4 text-slate-500" /> },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-slate-500">{item.label}</p>
                  {item.icon}
                </div>
                <p
                  className={`text-2xl sm:text-3xl font-extrabold tabular-nums ${
                    item.highlight ? 'text-emerald-700' : 'text-slate-900'
                  }`}
                >
                  {item.value}
                </p>
                <p className="text-xs text-slate-400">{item.sub}</p>
              </div>
            ))}
          </div>

          {/* Secondary Operational Strip */}
          <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            {[
              { label: 'Listed Properties', value: String(metrics.totalProperties) },
              { label: 'Total Capacity', value: `${metrics.totalCapacity} bays` },
              { label: 'Occupied Bays', value: String(metrics.occupiedSpaces) },
              { label: 'Upcoming Arrivals', value: String(metrics.upcomingCount) },
              { label: `Commission (${settings.commissionRate}%)`, value: `₹${metrics.totalCommission}` },
              { label: 'Host Rating', value: `${metrics.avgRating.toFixed(1)} ★` },
            ].map((stat) => (
              <div key={stat.label} className="px-4 py-3.5">
                <p className="text-[11px] font-medium text-slate-500">{stat.label}</p>
                <p className="text-base font-bold text-slate-900 tabular-nums mt-0.5">{stat.value}</p>
              </div>
            ))}
          </div>

          {/* Live Alerts + AI Earning & Demand Assistant */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#060d1b] text-[#10e87b] flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    AI Host Earning & Demand Assistant
                  </h2>
                  <p className="text-xs text-slate-500">
                    Predict weekend mall peaks & optimize your hourly rate (estimates only, not guaranteed).
                  </p>
                </div>
              </div>

              <form onSubmit={handleAskOwnerAi} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="Ask about pricing, weekend demand, or expected monthly earnings..."
                  className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
                />
                <button
                  type="submit"
                  disabled={aiLoading}
                  className="h-11 px-5 rounded-xl bg-[#060d1b] text-white text-xs font-bold hover:bg-[#13223d] disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {aiLoading ? 'Analyzing...' : 'Get AI Forecast'}
                </button>
              </form>

              {aiResponse && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-700">
                      ESTIMATED RECOMMENDATION (NOT A GUARANTEE)
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                      Suggested Rate: ₹{aiResponse.suggestedHourlyRateInr}/hr
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">{aiResponse.answer}</p>
                  {aiResponse.peakDemandWindows?.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-700 mb-1">Predicted Peak Windows</p>
                      <ul className="text-xs text-slate-600 list-disc pl-4 space-y-0.5">
                        {aiResponse.peakDemandWindows.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {aiResponse.listingTips?.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-700 mb-1">Practical Listing Tips</p>
                      <ul className="text-xs text-slate-600 list-disc pl-4 space-y-0.5">
                        {aiResponse.listingTips.map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Recent Bookings & Live Gate Queue */}
            <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">Recent Driver Arrivals</h2>
                <button
                  type="button"
                  onClick={() => onChangeTab('bookings')}
                  className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>
              {bookings.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No driver bookings yet. Approved properties within 100m–500m of malls appear automatically in driver search.
                </p>
              ) : (
                <div className="space-y-3">
                  {bookings.slice(0, 4).map((bk) => (
                    <div
                      key={bk.id}
                      className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-mono text-slate-500">
                          {bk.bookingCode} · {bk.status.toUpperCase()}
                        </p>
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {bk.customerName} · {bk.vehicleNumber}
                        </p>
                        <p className="text-xs text-slate-500">
                          {bk.propertyName} · Bay {bk.slotCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenQrModal(bk)}
                        className="px-3 py-2 rounded-lg bg-[#060d1b] text-white text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Gate QR
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MY PROPERTIES TAB */}
      {activeTab === 'properties' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">My Parking Properties</h2>
              <p className="text-sm text-slate-600">
                Only Super Admin–approved spaces appear to drivers. Update hourly prices, slots, or pause availability anytime.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowWizard(!showWizard);
                setWizardStep(1);
              }}
              className="px-4 py-2.5 rounded-xl bg-[#060d1b] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#13223d] cursor-pointer self-start"
            >
              <Plus className="w-4 h-4 text-[#10e87b]" />
              {showWizard ? 'Close Wizard' : 'Add New Property'}
            </button>
          </div>

          {/* 5-Step Simple Listing Wizard */}
          {showWizard && (
            <div className="rounded-3xl bg-white border border-slate-200/90 shadow-md p-6 sm:p-8 space-y-6">
              <div className="space-y-3 border-b border-slate-100 pb-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-emerald-700">Step {wizardStep} of 5</p>
                    <h3 className="text-lg font-bold text-slate-900">
                      {wizardStep === 1 && 'Select Property Type'}
                      {wizardStep === 2 && 'Property Details & Mall Distance'}
                      {wizardStep === 3 && 'Set Hourly & Extra Pricing'}
                      {wizardStep === 4 && 'Set Days & Open Hours'}
                      {wizardStep === 5 && 'Legal Permission, Safety & Verification'}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setWizardStep(s as 1 | 2 | 3 | 4 | 5)}
                        className={`w-8 h-8 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          wizardStep === s
                            ? 'bg-[#060d1b] text-[#10e87b]'
                            : wizardStep > s
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-[#10e87b] transition-all duration-300"
                    style={{ width: `${(wizardStep / 5) * 100}%` }}
                  />
                </div>
              </div>

              {wizardStep === 1 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(
                    [
                      ['empty_plot', 'Empty Plot', 'Open vacant residential or commercial plot'],
                      ['apartment_parking', 'Apartment Parking', 'Unused stilt or basement flat bay'],
                      ['home_parking', 'Private Home Parking', 'Front yard, porch, or house driveway'],
                      ['commercial_parking', 'Commercial Courtyard', 'Shop/office compound unused after hours'],
                      ['other_private', 'Other Authorized Space', 'Any legally approved private space'],
                    ] as [PropertyType, string, string][]
                  ).map(([val, title, desc]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPropType(val)}
                      className={`p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
                        propType === val
                          ? 'border-[#060d1b] bg-emerald-50/50 ring-2 ring-[#10e87b]'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-900">{title}</p>
                      <p className="text-xs text-slate-600 mt-1">{desc}</p>
                    </button>
                  ))}
                </div>
              )}

              {wizardStep === 2 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Parking Name</label>
                    <input
                      type="text"
                      value={propName}
                      onChange={(e) => setPropName(e.target.value)}
                      placeholder="e.g. Lakshmi Villa Driveway"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nearby Mall / Shopping Centre
                    </label>
                    <select
                      value={propDestId}
                      onChange={(e) => {
                        setPropDestId(e.target.value);
                        handleAutoPlaceNearDestination(e.target.value);
                      }}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {destinations.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Complete Address</label>
                    <input
                      type="text"
                      value={propAddress}
                      onChange={(e) => setPropAddress(e.target.value)}
                      placeholder="Door No, Cross Road, Landmark, City"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Latitude</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={propLat}
                      onChange={(e) => setPropLat(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Longitude</label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        step="0.000001"
                        value={propLng}
                        onChange={(e) => setPropLng(Number(e.target.value))}
                        className="flex-1 h-11 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => handleAutoPlaceNearDestination(propDestId)}
                        className="px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 cursor-pointer shrink-0"
                      >
                        Pin ~240m Away
                      </button>
                    </div>
                  </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Total Available Slots
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={propTotalSlots}
                  onChange={(e) => setPropTotalSlots(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Choose Parking Photograph
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PRESET_PROPERTY_PHOTOS.map((p) => {
                    const selected = propPhotoUrl === p.url;
                    return (
                      <button
                        key={p.url}
                        type="button"
                        onClick={() => setPropPhotoUrl(p.url)}
                        className={`rounded-xl overflow-hidden border text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-[#060d1b] ring-2 ring-[#10e87b]'
                            : 'border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        <img
                          src={p.url}
                          alt={p.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-16 object-cover bg-slate-100"
                        />
                        <p className="px-2 py-1.5 text-[11px] font-semibold text-slate-800 truncate bg-white">
                          {p.label}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-2">
                      Vehicle Types Accepted
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {ALL_VEHICLE_TYPES.map((vt) => {
                        const active = propVehicleTypes.includes(vt);
                        return (
                          <button
                            key={vt}
                            type="button"
                            onClick={() =>
                              setPropVehicleTypes((prev) =>
                                prev.includes(vt) ? prev.filter((x) => x !== vt) : [...prev, vt]
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              active
                                ? 'bg-[#060d1b] text-[#10e87b] border-[#060d1b]'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {formatVehicleType(vt)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Price per Hour (₹)</label>
                    <input
                      type="number"
                      min={5}
                      value={propHourlyRate}
                      onChange={(e) => setPropHourlyRate(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Min Booking Hours</label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={propMinHours}
                      onChange={(e) => setPropMinHours(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Daily Max Price (₹)</label>
                    <input
                      type="number"
                      min={propHourlyRate}
                      value={propDailyMax}
                      onChange={(e) => setPropDailyMax(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Overnight Price (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={propOvernight}
                      onChange={(e) => setPropOvernight(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Weekend Multiplier</label>
                    <input
                      type="number"
                      step="0.05"
                      min={1}
                      max={3}
                      value={propWeekendMult}
                      onChange={(e) => setPropWeekendMult(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Extra Hour Rate (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={propExtraRate}
                      onChange={(e) => setPropExtraRate(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Grace Period (mins)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={propGraceMin}
                      onChange={(e) => setPropGraceMin(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Rounding Policy</label>
                    <select
                      value={propRounding}
                      onChange={(e) => setPropRounding(e.target.value as RoundingPolicy)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      <option value="half_hour">Nearest 30 mins</option>
                      <option value="full_hour">Full hour</option>
                      <option value="exact_minute">Exact minute</option>
                    </select>
                  </div>
                </div>
              )}

              {wizardStep === 4 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-2">Available Days</label>
                    <div className="flex flex-wrap gap-2">
                      {ALL_DAYS.map((day) => {
                        const active = propDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() =>
                              setPropDays((prev) =>
                                prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              active
                                ? 'bg-[#060d1b] text-[#10e87b] border-[#060d1b]'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Opening Time</label>
                      <input
                        type="time"
                        value={propOpenTime}
                        onChange={(e) => setPropOpenTime(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Closing Time</label>
                      <input
                        type="time"
                        value={propCloseTime}
                        onChange={(e) => setPropCloseTime(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-300 text-sm w-full cursor-pointer">
                        <input
                          type="checkbox"
                          checked={propCovered}
                          onChange={(e) => setPropCovered(e.target.checked)}
                        />
                        <span>Covered / Shaded Bays</span>
                      </label>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-2">Security Features</label>
                    <div className="flex flex-wrap gap-2">
                      {SECURITY_OPTIONS.map((feat) => {
                        const active = propSecurity.includes(feat);
                        return (
                          <button
                            key={feat}
                            type="button"
                            onClick={() =>
                              setPropSecurity((prev) =>
                                prev.includes(feat) ? prev.filter((f) => f !== feat) : [...prev, feat]
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                              active
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {feat}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {wizardStep === 5 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ownership / NOC Permission Document Name
                    </label>
                    <div className="flex items-center gap-2">
                      <UploadCloud className="w-5 h-5 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        value={propProofFile}
                        onChange={(e) => setPropProofFile(e.target.value)}
                        className="flex-1 h-11 px-3 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={propLegalConfirm}
                      onChange={(e) => setPropLegalConfirm(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong>Legal Permission & Land-Use Compliance:</strong> I confirm I have legal ownership or written authorization to rent this space for hourly parking, and that local zoning/RWA permissions are satisfied.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={propSafetyConfirm}
                      onChange={(e) => setPropSafetyConfirm(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong>Safety Checklist Completed:</strong> Entry driveway is unobstructed, adequate night lighting is available, and bay numbers are clearly marked for incoming drivers.
                    </span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <button
                  type="button"
                  disabled={wizardStep === 1}
                  onClick={() => setWizardStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4 | 5)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Back
                </button>
                {wizardStep < 5 ? (
                  <button
                    type="button"
                    onClick={() => setWizardStep((s) => Math.min(5, s + 1) as 1 | 2 | 3 | 4 | 5)}
                    className="px-5 py-2.5 rounded-xl bg-[#060d1b] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    Continue
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={wizardSaving}
                    onClick={() => void handleCreatePropertyListing()}
                    className="px-5 py-2.5 rounded-xl bg-[#10e87b] text-[#060d1b] text-xs font-bold hover:bg-[#0fd16e] disabled:opacity-50 cursor-pointer"
                  >
                    {wizardSaving ? 'Submitting...' : 'Submit for Admin Verification'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Owner Property List */}
          {properties.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
              <MapPin className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No parking spaces listed yet</h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Click "Add New Property" to list your driveway, apartment bay, or open plot in 5 simple steps.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {properties.map((prop) => {
                const propSlots = slots.filter((s) => s.propertyId === prop.id);
                const isEditing = editingPropId === prop.id;
                return (
                  <div
                    key={prop.id}
                    className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <img
                          src={prop.photoUrls[0]}
                          alt={prop.name}
                          referrerPolicy="no-referrer"
                          className="w-20 h-20 rounded-xl object-cover shrink-0 bg-slate-100"
                        />
                        <div>
                          <p className="text-xs font-semibold text-slate-500">
                            {formatPropertyType(prop.propertyType)} ·{' '}
                            <span
                              className={
                                prop.verificationStatus === 'approved'
                                  ? 'text-emerald-700'
                                  : prop.verificationStatus === 'rejected'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }
                            >
                              {prop.verificationStatus.toUpperCase()}
                            </span>
                            {prop.isTemporarilyClosed ? ' · PAUSED' : ''}
                          </p>
                          <h3 className="text-base font-bold text-slate-900">{prop.name}</h3>
                          <p className="text-xs text-slate-600">{prop.address}</p>
                          <p className="text-xs text-slate-500 mt-1 tabular-nums">
                            ₹{prop.hourlyRate}/hr · {prop.availableSlots}/{prop.totalSlots} slots open · Near {prop.nearbyDestinationName}
                          </p>
                          {prop.verificationStatus === 'rejected' && prop.rejectionReason && (
                            <p className="text-xs text-red-700 mt-1">
                              Admin Note: {prop.rejectionReason}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingPropId(null);
                            } else {
                              setEditingPropId(prop.id);
                              setEditRate(prop.hourlyRate);
                              setEditAvailSlots(prop.availableSlots);
                            }
                          }}
                          className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                        >
                          {isEditing ? 'Cancel Edit' : 'Edit Price & Slots'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTogglePropertyPause(prop)}
                          className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                        >
                          {prop.isTemporarilyClosed ? (
                            <>
                              <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                              Reopen Dates
                            </>
                          ) : (
                            <>
                              <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                              Block / Pause
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-end gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Hourly Rate (₹)
                          </label>
                          <input
                            type="number"
                            min={5}
                            value={editRate}
                            onChange={(e) => setEditRate(Number(e.target.value))}
                            className="h-10 w-32 px-3 rounded-lg border border-slate-300 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Available Bays (Max {prop.totalSlots})
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={prop.totalSlots}
                            value={editAvailSlots}
                            onChange={(e) => setEditAvailSlots(Number(e.target.value))}
                            className="h-10 w-32 px-3 rounded-lg border border-slate-300 text-sm"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSaveInlineEdit(prop)}
                          className="h-10 px-4 rounded-lg bg-[#060d1b] text-white text-xs font-bold cursor-pointer"
                        >
                          Save Changes
                        </button>
                      </div>
                    )}

                    {/* Slot Maintenance Toggles */}
                    {propSlots.length > 0 && (
                      <div className="border-t border-slate-100 pt-3">
                        <p className="text-xs font-semibold text-slate-600 mb-2">
                          Individual Bay Controls (click an open bay to mark maintenance):
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {propSlots.map((slot) => (
                            <button
                              key={slot.id}
                              type="button"
                              disabled={slot.status === 'occupied' || slot.status === 'held'}
                              onClick={() => void handleToggleSlotMaintenance(slot)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer disabled:cursor-not-allowed ${
                                slot.status === 'available'
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                  : slot.status === 'maintenance'
                                    ? 'bg-slate-200 border-slate-300 text-slate-600'
                                    : 'bg-amber-50 border-amber-300 text-amber-800'
                              }`}
                            >
                              {slot.slotCode} · {slot.status}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* BOOKINGS & CHECK-IN TAB */}
      {activeTab === 'bookings' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Bookings & Gate QR Check-Ins</h2>
            <p className="text-sm text-slate-600">
              Verify arriving vehicles, scan driver QR passes, or perform assisted checkout.
            </p>
          </div>

          {bookings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
              No bookings recorded for your properties yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {bookings.map((bk) => (
                <div
                  key={bk.id}
                  className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono text-slate-500">
                        {bk.bookingCode} · {bk.status.toUpperCase()}
                      </p>
                      <h3 className="text-base font-bold text-slate-900">
                        {bk.customerName} ({bk.vehicleNumber})
                      </h3>
                      <p className="text-xs text-slate-600">
                        {bk.propertyName} · Bay {bk.slotCode} · {bk.expectedDurationHours}h
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="text-xs text-slate-500">Your Net</p>
                      <p className="text-lg font-extrabold text-emerald-700">₹{bk.ownerEarnings}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                    <span>Arrival: {new Date(bk.arrivalTime).toLocaleString()}</span>
                    <button
                      type="button"
                      onClick={() => onOpenQrModal(bk)}
                      className="px-3.5 py-2 rounded-xl bg-[#060d1b] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#10e87b]" />
                      Manage Check-In / Out
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* EARNINGS & PAYOUTS TAB */}
      {activeTab === 'earnings' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Host Earnings & Payouts</h2>
              <p className="text-sm text-slate-600">
                Transparent split: Platform commission is {settings.commissionRate}% per completed booking.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadEarningsCsv}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer self-start"
            >
              <Download className="w-4 h-4" />
              Download CSV Report
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-[#060d1b] text-white p-5 space-y-1">
              <p className="text-xs text-slate-400">Withdrawable Balance</p>
              <p className="text-3xl font-extrabold text-[#10e87b] tabular-nums">
                ₹{metrics.withdrawableBalance}
              </p>
              <p className="text-xs text-slate-400">
                Ready to withdraw to {ownerProfile?.payoutHandle || 'your UPI/Bank'}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-1">
              <p className="text-xs text-slate-500">Total Net Host Earnings</p>
              <p className="text-3xl font-extrabold text-slate-900 tabular-nums">
                ₹{metrics.totalEarned}
              </p>
              <p className="text-xs text-slate-500">After {settings.commissionRate}% platform fee</p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-1">
              <p className="text-xs text-slate-500">Platform Commission Deducted</p>
              <p className="text-3xl font-extrabold text-slate-900 tabular-nums">
                ₹{metrics.totalCommission}
              </p>
              <p className="text-xs text-slate-500">{commissions.length} commission entries</p>
            </div>
          </div>

          {/* Earnings & Booking Frequency Visualizations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Daily Net Revenue (Last 7 Days)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Host take-home earnings (₹) after {settings.commissionRate}% platform fee
                  </p>
                </div>
                <span className="text-xs font-bold text-emerald-700 tabular-nums">
                  ₹{dailyRevenueData.reduce((s, d) => s + d.netRevenue, 0)} (7d)
                </span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={dailyRevenueData}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="dateLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickFormatter={(v) => `₹${v}`}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.1)',
                        fontSize: '12px',
                      }}
                      formatter={(value: unknown) => [`₹${Number(value ?? 0)}`, 'Net Revenue']}
                    />
                    <Line
                      type="monotone"
                      dataKey="netRevenue"
                      name="Net Revenue"
                      stroke="#060d1b"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#10e87b', stroke: '#060d1b', strokeWidth: 1.5 }}
                      activeDot={{ r: 6, fill: '#10e87b', stroke: '#060d1b', strokeWidth: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Booking Frequency by Property
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Total active vs completed bookings per listed space
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  {propertyBookingFrequencyData.length}{' '}
                  {propertyBookingFrequencyData.length === 1 ? 'property' : 'properties'}
                </span>
              </div>
              {propertyBookingFrequencyData.length === 0 ? (
                <div className="h-64 flex items-center justify-center text-xs text-slate-500 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
                  List a parking property to track per-property booking frequency.
                </div>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={propertyBookingFrequencyData}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.1)',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        dataKey="totalBookings"
                        name="Total Bookings"
                        fill="#060d1b"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="completedBookings"
                        name="Completed"
                        fill="#10e87b"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Payout Request Form */}
          <form
            onSubmit={handleRequestPayout}
            className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-end gap-4"
          >
            <div className="flex-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Request Payout Amount (₹)
              </label>
              <input
                type="number"
                min={1}
                max={Math.max(1, metrics.withdrawableBalance)}
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                placeholder={`Up to ₹${metrics.withdrawableBalance}`}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={payoutSaving || !ownerProfile || metrics.withdrawableBalance <= 0}
              className="h-11 px-5 rounded-xl bg-[#060d1b] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Wallet className="w-4 h-4 text-[#10e87b]" />
              {payoutSaving ? 'Requesting...' : 'Request Settlement'}
            </button>
          </form>

          {/* Payout History */}
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900">Payout Requests</h3>
            {payouts.length === 0 ? (
              <p className="text-xs text-slate-500">No payout requests submitted yet.</p>
            ) : (
              <div className="space-y-2">
                {payouts.map((po) => (
                  <div
                    key={po.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900 tabular-nums">
                        ₹{po.amount} · {po.payoutMethod.toUpperCase()} ({po.payoutHandle})
                      </p>
                      {po.referenceId && (
                        <p className="text-slate-500 font-mono">UTR / Ref: {po.referenceId}</p>
                      )}
                    </div>
                    <span className="font-bold uppercase text-emerald-700">{po.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PROFILE & KYC TAB */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Host KYC & Payout Account</h3>
              <span className="text-xs font-bold uppercase text-emerald-700">
                {ownerProfile?.kycStatus || 'Unregistered'}
              </span>
            </div>
            {ownerProfile ? (
              <div className="space-y-2 text-sm text-slate-700">
                <p>
                  <strong>Name:</strong> {ownerProfile.fullName}
                </p>
                <p>
                  <strong>Phone:</strong> {ownerProfile.phone}
                </p>
                <p>
                  <strong>Address:</strong> {ownerProfile.address}
                </p>
                <p>
                  <strong>Payout Handle:</strong> {ownerProfile.payoutMethod.toUpperCase()} ·{' '}
                  {ownerProfile.payoutHandle}
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Complete the onboarding form above to register.</p>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Verification Documents</h3>
            {verificationDocs.length === 0 ? (
              <p className="text-sm text-slate-500">No verification documents uploaded yet.</p>
            ) : (
              <div className="space-y-2">
                {verificationDocs.map((vd) => (
                  <div
                    key={vd.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{vd.fileName}</p>
                        <p className="text-slate-500">{vd.docType}</p>
                      </div>
                    </div>
                    <span className="font-bold uppercase text-slate-700">{vd.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
