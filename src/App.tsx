import React, { useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BellRing,
  Building2,
  CalendarCheck2,
  Car,
  Compass,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { BookingCheckoutModal } from './components/BookingCheckoutModal';
import { CustomerViews, type CustomerTab } from './components/CustomerViews';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OwnerViews, type OwnerTab } from './components/OwnerViews';
import { QrSessionModal } from './components/QrSessionModal';
import { RealtimeAlertsBell } from './components/RealtimeAlertsBell';
import {
  DEFAULT_PLATFORM_SETTINGS,
  SAMPLE_DESTINATIONS,
  SAMPLE_PROMOTIONS,
  SAMPLE_PROPERTIES,
  SAMPLE_REVIEWS,
  SAMPLE_SLOTS,
  seedSampleMarketplaceIfAdmin,
} from './data/seedData';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { filterAndSortStrictParking } from './lib/geo';
import {
  getFcmCapabilityState,
  registerForFcmNotifications,
  showBrowserNotification,
  subscribeForegroundFcm,
  type FcmRegistrationState,
} from './lib/messaging';
import type {
  AppNotification,
  AppUser,
  Booking,
  CommissionRecord,
  EnrichedParkingProperty,
  OwnerPayout,
  ParkingProperty,
  ParkingSession,
  ParkingSlot,
  PaymentRecord,
  PlatformSettings,
  Promotion,
  PropertyOwner,
  RealtimeAlert,
  RefundRecord,
  Review,
  ShoppingDestination,
  SupportTicket,
  UserRole,
  Vehicle,
  VehicleType,
  VerificationDocument,
} from './types';

function mergeById<T extends { id: string }>(samples: T[], live: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of samples) {
    map.set(item.id, item);
  }
  for (const item of live) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

function ParkEaseWorkspace() {
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [activeRole, setActiveRole] = useState<UserRole>('customer');
  const [customerTab, setCustomerTab] = useState<CustomerTab>('home');
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('dashboard');

  // Public Marketplace State
  const [liveDestinations, setLiveDestinations] = useState<ShoppingDestination[]>([]);
  const [liveApprovedProps, setLiveApprovedProps] = useState<ParkingProperty[]>([]);
  const [liveSlots, setLiveSlots] = useState<ParkingSlot[]>([]);
  const [liveReviews, setLiveReviews] = useState<Review[]>([]);
  const [livePromotions, setLivePromotions] = useState<Promotion[]>([]);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);

  // Search & Filter State
  const [selectedDestination, setSelectedDestination] = useState<ShoppingDestination>(
    SAMPLE_DESTINATIONS[0]
  );
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState<VehicleType | 'all'>('all');
  const [maxPriceFilter, setMaxPriceFilter] = useState<number | null>(null);
  const [coveredOnly, setCoveredOnly] = useState(false);
  const [cctvOnly, setCctvOnly] = useState(false);

  // Authenticated User / Owner / Admin State
  const [currentUserDoc, setCurrentUserDoc] = useState<AppUser | null>(null);
  const [ownerProfile, setOwnerProfile] = useState<PropertyOwner | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [customerBookings, setCustomerBookings] = useState<Booking[]>([]);
  const [customerSessions, setCustomerSessions] = useState<ParkingSession[]>([]);
  const [customerTickets, setCustomerTickets] = useState<SupportTicket[]>([]);

  const [ownerProperties, setOwnerProperties] = useState<ParkingProperty[]>([]);
  const [ownerBookings, setOwnerBookings] = useState<Booking[]>([]);
  const [ownerSessions, setOwnerSessions] = useState<ParkingSession[]>([]);
  const [ownerCommissions, setOwnerCommissions] = useState<CommissionRecord[]>([]);
  const [ownerPayouts, setOwnerPayouts] = useState<OwnerPayout[]>([]);
  const [ownerDocs, setOwnerDocs] = useState<VerificationDocument[]>([]);

  const [adminUsers, setAdminUsers] = useState<AppUser[]>([]);
  const [adminOwners, setAdminOwners] = useState<PropertyOwner[]>([]);
  const [adminProperties, setAdminProperties] = useState<ParkingProperty[]>([]);
  const [adminBookings, setAdminBookings] = useState<Booking[]>([]);
  const [adminSessions, setAdminSessions] = useState<ParkingSession[]>([]);
  const [adminPayments, setAdminPayments] = useState<PaymentRecord[]>([]);
  const [adminCommissions, setAdminCommissions] = useState<CommissionRecord[]>([]);
  const [adminPayouts, setAdminPayouts] = useState<OwnerPayout[]>([]);
  const [adminRefunds, setAdminRefunds] = useState<RefundRecord[]>([]);
  const [adminPromos, setAdminPromos] = useState<Promotion[]>([]);
  const [adminTickets, setAdminTickets] = useState<SupportTicket[]>([]);
  const [adminDocs, setAdminDocs] = useState<VerificationDocument[]>([]);

  // Modals & Real-time FCM Alerts
  const [bookingModalProp, setBookingModalProp] = useState<EnrichedParkingProperty | null>(null);
  const [qrModalBooking, setQrModalBooking] = useState<{
    booking: Booking;
    mode: 'customer' | 'owner';
  } | null>(null);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [realtimeAlerts, setRealtimeAlerts] = useState<RealtimeAlert[]>([]);
  const [fcmState, setFcmState] = useState<FcmRegistrationState | null>(null);
  const [liveToast, setLiveToast] = useState<{ title: string; body: string } | null>(null);
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const alertsInitializedRef = useRef(false);

  const isAdminAccount = Boolean(
    authUser?.email === BOOTSTRAP_ADMIN_EMAIL && authUser?.emailVerified
  );

  // Listen for Google Maps Tier 1 quota exceeded event
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Initialize FCM state & foreground listener
  useEffect(() => {
    let unsubFcm: (() => void) | undefined;
    void getFcmCapabilityState().then(setFcmState);
    void subscribeForegroundFcm((payload) => {
      setLiveToast({ title: payload.title, body: payload.body });
      showBrowserNotification(payload.title, payload.body, payload.bookingId);
      setTimeout(() => setLiveToast(null), 6000);
    }).then((unsub) => {
      unsubFcm = unsub;
    });
    return () => {
      if (unsubFcm) unsubFcm();
    };
  }, []);

  // Firebase Auth bootstrap + user doc creation
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthLoading(false);

      if (!user) {
        setCurrentUserDoc(null);
        setOwnerProfile(null);
        setVehicles([]);
        setNotifications([]);
        setCustomerBookings([]);
        setCustomerSessions([]);
        setCustomerTickets([]);
        setOwnerProperties([]);
        setOwnerBookings([]);
        setOwnerSessions([]);
        setOwnerCommissions([]);
        setOwnerPayouts([]);
        setOwnerDocs([]);
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        const isBootstrapAdmin = user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified;

        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: user.displayName || user.email?.split('@')[0] || 'ParkEase User',
            email: user.email || 'user@parkease.local',
            phone: user.phoneNumber || '',
            role: isBootstrapAdmin ? 'admin' : 'customer',
            status: 'active',
            favorites: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (isBootstrapAdmin) {
          void seedSampleMarketplaceIfAdmin();
        }
      } catch (err) {
        console.error('User profile bootstrap error:', err);
      }
    });
    return () => unsub();
  }, []);

  // Public Marketplace Firestore Subscriptions
  useEffect(() => {
    const unsubDest = onSnapshot(
      collection(db, 'shopping_destinations'),
      (snap) => {
        setLiveDestinations(snap.docs.map((d) => d.data() as ShoppingDestination));
      },
      (err) => console.warn('Destinations listener fallback to sample:', err.message)
    );

    const unsubProps = onSnapshot(
      query(collection(db, 'properties'), where('verificationStatus', '==', 'approved')),
      (snap) => {
        setLiveApprovedProps(snap.docs.map((d) => d.data() as ParkingProperty));
      },
      (err) => console.warn('Approved properties listener fallback:', err.message)
    );

    const unsubSlots = onSnapshot(
      collection(db, 'parking_slots'),
      (snap) => {
        setLiveSlots(snap.docs.map((d) => d.data() as ParkingSlot));
      },
      (err) => console.warn('Slots listener fallback:', err.message)
    );

    const unsubReviews = onSnapshot(
      collection(db, 'reviews'),
      (snap) => {
        setLiveReviews(snap.docs.map((d) => d.data() as Review));
      },
      (err) => console.warn('Reviews listener fallback:', err.message)
    );

    const unsubPromos = onSnapshot(
      query(collection(db, 'promotions'), where('active', '==', true)),
      (snap) => {
        setLivePromotions(snap.docs.map((d) => d.data() as Promotion));
      },
      (err) => console.warn('Promotions listener fallback:', err.message)
    );

    const unsubSettings = onSnapshot(
      doc(db, 'platform_settings', 'config'),
      (snap) => {
        if (snap.exists()) {
          setSettings(snap.data() as PlatformSettings);
        }
      },
      (err) => console.warn('Platform settings fallback:', err.message)
    );

    return () => {
      unsubDest();
      unsubProps();
      unsubSlots();
      unsubReviews();
      unsubPromos();
      unsubSettings();
    };
  }, []);

  // Authenticated User & Owner Subscriptions
  useEffect(() => {
    if (!authUser) return;
    const uid = authUser.uid;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) setCurrentUserDoc(snap.data() as AppUser);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const unsubOwner = onSnapshot(
      doc(db, 'property_owners', uid),
      (snap) => {
        setOwnerProfile(snap.exists() ? (snap.data() as PropertyOwner) : null);
      },
      (err) => console.warn('Owner profile read:', err.message)
    );

    const unsubVehicles = onSnapshot(
      query(collection(db, 'vehicles'), where('userId', '==', uid)),
      (snap) => setVehicles(snap.docs.map((d) => d.data() as Vehicle)),
      (err) => console.warn('Vehicles query:', err.message)
    );

    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('userId', '==', uid)),
      (snap) => setNotifications(snap.docs.map((d) => d.data() as AppNotification)),
      (err) => console.warn('Notifications query:', err.message)
    );

    const unsubCustBookings = onSnapshot(
      query(collection(db, 'bookings'), where('customerId', '==', uid)),
      (snap) => setCustomerBookings(snap.docs.map((d) => d.data() as Booking)),
      (err) => console.warn('Customer bookings query:', err.message)
    );

    const unsubCustSessions = onSnapshot(
      query(collection(db, 'parking_sessions'), where('customerId', '==', uid)),
      (snap) => setCustomerSessions(snap.docs.map((d) => d.data() as ParkingSession)),
      (err) => console.warn('Customer sessions query:', err.message)
    );

    const unsubCustTickets = onSnapshot(
      query(collection(db, 'support_tickets'), where('userId', '==', uid)),
      (snap) => setCustomerTickets(snap.docs.map((d) => d.data() as SupportTicket)),
      (err) => console.warn('Customer tickets query:', err.message)
    );

    const unsubOwnerProps = onSnapshot(
      query(collection(db, 'properties'), where('ownerId', '==', uid)),
      (snap) => setOwnerProperties(snap.docs.map((d) => d.data() as ParkingProperty)),
      (err) => console.warn('Owner properties query:', err.message)
    );

    const unsubOwnerBookings = onSnapshot(
      query(collection(db, 'bookings'), where('ownerId', '==', uid)),
      (snap) => setOwnerBookings(snap.docs.map((d) => d.data() as Booking)),
      (err) => console.warn('Owner bookings query:', err.message)
    );

    const unsubOwnerSessions = onSnapshot(
      query(collection(db, 'parking_sessions'), where('ownerId', '==', uid)),
      (snap) => setOwnerSessions(snap.docs.map((d) => d.data() as ParkingSession)),
      (err) => console.warn('Owner sessions query:', err.message)
    );

    const unsubOwnerComm = onSnapshot(
      query(collection(db, 'commissions'), where('ownerId', '==', uid)),
      (snap) => setOwnerCommissions(snap.docs.map((d) => d.data() as CommissionRecord)),
      (err) => console.warn('Owner commissions query:', err.message)
    );

    const unsubOwnerPayouts = onSnapshot(
      query(collection(db, 'owner_payouts'), where('ownerId', '==', uid)),
      (snap) => setOwnerPayouts(snap.docs.map((d) => d.data() as OwnerPayout)),
      (err) => console.warn('Owner payouts query:', err.message)
    );

    const unsubOwnerDocs = onSnapshot(
      query(collection(db, 'verification_documents'), where('ownerId', '==', uid)),
      (snap) => setOwnerDocs(snap.docs.map((d) => d.data() as VerificationDocument)),
      (err) => console.warn('Owner docs query:', err.message)
    );

    alertsInitializedRef.current = false;
    seenAlertIdsRef.current.clear();
    const unsubRealtimeAlerts = onSnapshot(
      query(collection(db, 'realtime_alerts'), where('recipientId', '==', uid)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as RealtimeAlert);
        setRealtimeAlerts(list);

        if (!alertsInitializedRef.current) {
          list.forEach((a) => seenAlertIdsRef.current.add(a.id));
          alertsInitializedRef.current = true;
          return;
        }

        for (const alert of list) {
          if (!seenAlertIdsRef.current.has(alert.id)) {
            seenAlertIdsRef.current.add(alert.id);
            if (!alert.read) {
              setLiveToast({ title: alert.title, body: alert.body });
              showBrowserNotification(alert.title, alert.body, alert.bookingId);
              setTimeout(() => setLiveToast(null), 6500);
            }
          }
        }
      },
      (err) => console.warn('Realtime alerts query:', err.message)
    );

    return () => {
      unsubUser();
      unsubOwner();
      unsubVehicles();
      unsubNotifs();
      unsubCustBookings();
      unsubCustSessions();
      unsubCustTickets();
      unsubOwnerProps();
      unsubOwnerBookings();
      unsubOwnerSessions();
      unsubOwnerComm();
      unsubOwnerPayouts();
      unsubOwnerDocs();
      unsubRealtimeAlerts();
    };
  }, [authUser]);

  // Keep FCM device token role synchronized when user switches between Driver / Property Host / Admin
  useEffect(() => {
    if (!authUser) return;
    void registerForFcmNotifications(authUser.uid, activeRole, false).then(setFcmState);
  }, [authUser, activeRole]);

  // Super Admin Full-Collection Subscriptions (strictly guarded)
  useEffect(() => {
    if (!isAdminAccount) return;

    const unsubs = [
      onSnapshot(collection(db, 'users'), (s) =>
        setAdminUsers(s.docs.map((d) => d.data() as AppUser))
      ),
      onSnapshot(collection(db, 'property_owners'), (s) =>
        setAdminOwners(s.docs.map((d) => d.data() as PropertyOwner))
      ),
      onSnapshot(collection(db, 'properties'), (s) =>
        setAdminProperties(s.docs.map((d) => d.data() as ParkingProperty))
      ),
      onSnapshot(collection(db, 'bookings'), (s) =>
        setAdminBookings(s.docs.map((d) => d.data() as Booking))
      ),
      onSnapshot(collection(db, 'parking_sessions'), (s) =>
        setAdminSessions(s.docs.map((d) => d.data() as ParkingSession))
      ),
      onSnapshot(collection(db, 'payments'), (s) =>
        setAdminPayments(s.docs.map((d) => d.data() as PaymentRecord))
      ),
      onSnapshot(collection(db, 'commissions'), (s) =>
        setAdminCommissions(s.docs.map((d) => d.data() as CommissionRecord))
      ),
      onSnapshot(collection(db, 'owner_payouts'), (s) =>
        setAdminPayouts(s.docs.map((d) => d.data() as OwnerPayout))
      ),
      onSnapshot(collection(db, 'refunds'), (s) =>
        setAdminRefunds(s.docs.map((d) => d.data() as RefundRecord))
      ),
      onSnapshot(collection(db, 'promotions'), (s) =>
        setAdminPromos(s.docs.map((d) => d.data() as Promotion))
      ),
      onSnapshot(collection(db, 'support_tickets'), (s) =>
        setAdminTickets(s.docs.map((d) => d.data() as SupportTicket))
      ),
      onSnapshot(collection(db, 'verification_documents'), (s) =>
        setAdminDocs(s.docs.map((d) => d.data() as VerificationDocument))
      ),
    ];

    return () => unsubs.forEach((u) => u());
  }, [isAdminAccount]);

  const destinations = useMemo(
    () => mergeById(SAMPLE_DESTINATIONS, liveDestinations),
    [liveDestinations]
  );

  const allApprovedProperties = useMemo(
    () =>
      mergeById(
        SAMPLE_PROPERTIES.filter((p) => p.verificationStatus === 'approved'),
        liveApprovedProps
      ),
    [liveApprovedProps]
  );

  const slots = useMemo(() => mergeById(SAMPLE_SLOTS, liveSlots), [liveSlots]);
  const reviews = useMemo(() => mergeById(SAMPLE_REVIEWS, liveReviews), [liveReviews]);
  const promotions = useMemo(
    () => mergeById(SAMPLE_PROMOTIONS, livePromotions),
    [livePromotions]
  );

  const strictlyFilteredProperties = useMemo(
    () =>
      filterAndSortStrictParking(
        allApprovedProperties,
        selectedDestination.lat,
        selectedDestination.lng,
        {
          vehicleType: vehicleFilter,
          maxHourlyPrice: maxPriceFilter,
          coveredOnly,
          cctvOnly,
        }
      ),
    [
      allApprovedProperties,
      selectedDestination.lat,
      selectedDestination.lng,
      vehicleFilter,
      maxPriceFilter,
      coveredOnly,
      cctvOnly,
    ]
  );

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setAuthError('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserLocation({ lat: latitude, lng: longitude });
        setSelectedDestination({
          id: 'dest-current-gps',
          name: 'My Current Location',
          category: 'shopping_area',
          area: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
          city: 'Current GPS',
          lat: latitude,
          lng: longitude,
          isSampleData: false,
        });
        setLocating(false);
      },
      () => {
        // Graceful fallback to Orion Mall Bengaluru demo coordinates if GPS blocked
        setSelectedDestination(SAMPLE_DESTINATIONS[0]);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setShowAuthPrompt(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveRole('customer');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Google Maps Case A Quota Exceeded Sticky Banner */}
      {quotaExceeded && (
        <div className="bg-amber-400 text-[#060d1b] px-4 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-center gap-2 z-50">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            This app's free Google Maps preview quota has been reached. To continue using the map, please switch to your own Google Cloud API key.
          </span>
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-bold"
          >
            Setup Guide
          </a>
        </div>
      )}

      {/* Clean 3-Zone Top Header Bar */}
      <header className="sticky top-0 z-30 bg-[#060d1b]/95 backdrop-blur-md text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          {/* Left: Single-Line Brand Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#10e87b] to-emerald-500 text-[#060d1b] flex items-center justify-center shadow-sm">
              <svg viewBox="0 0 24 24" className="w-4.5 h-4.5 fill-none stroke-current" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 21s-6-5.35-6-10a6 6 0 1 1 12 0c0 4.65-6 10-6 10Z" />
                <path d="M10.5 13V8.5h2.25a1.5 1.5 0 0 1 0 3H10.5" />
              </svg>
            </div>
            <span className="font-extrabold text-base tracking-tight whitespace-nowrap">
              ParkEase <span className="text-[#10e87b]">AI</span>
            </span>
          </div>

          {/* Center: 3-Interface Switcher */}
          <nav
            aria-label="Interface Switcher"
            className="flex items-center bg-white/8 p-1 rounded-xl border border-white/10"
          >
            {(
              [
                ['customer', 'Driver'],
                ['owner', 'Property Host'],
                ['admin', 'Admin'],
              ] as [UserRole, string][]
            ).map(([roleKey, label]) => (
              <button
                key={roleKey}
                type="button"
                onClick={() => setActiveRole(roleKey)}
                className={`px-2.5 sm:px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${
                  activeRole === roleKey
                    ? 'bg-[#10e87b] text-[#060d1b] shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Right: Real-time FCM Bell & Auth Action */}
          <div className="flex items-center gap-2 shrink-0">
            {authUser && (
              <RealtimeAlertsBell
                alerts={realtimeAlerts}
                fcmState={fcmState}
                onEnablePush={async () => {
                  const next = await registerForFcmNotifications(authUser.uid, activeRole, true);
                  setFcmState(next);
                }}
                onSendTestAlert={() => {
                  const title =
                    activeRole === 'owner'
                      ? 'New Booking Alert (Test)'
                      : 'Parking Session Active (Test)';
                  const body =
                    activeRole === 'owner'
                      ? 'Driver KA-05-MN-4821 reserved Bay A-01 for 2h near Orion Mall.'
                      : 'Your parking timer at Brigade Side Private Plot is now active.';
                  setLiveToast({ title, body });
                  showBrowserNotification(title, body, 'test-alert');
                  setTimeout(() => setLiveToast(null), 5500);
                }}
              />
            )}
            {authLoading ? (
              <span className="text-xs text-slate-400 whitespace-nowrap">Loading...</span>
            ) : authUser ? (
              <div className="flex items-center gap-2">
                <div className="hidden md:flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-xl bg-white/6 border border-white/10">
                  {authUser.photoURL ? (
                    <img
                      src={authUser.photoURL}
                      alt={authUser.displayName || 'Account'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-[#10e87b] text-[11px] font-bold flex items-center justify-center">
                      {(authUser.displayName || authUser.email || 'U').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="text-xs text-slate-200 max-w-[120px] truncate font-medium">
                    {authUser.displayName || authUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                className="h-9 px-3.5 rounded-xl bg-[#10e87b] hover:bg-emerald-400 text-[#060d1b] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Desktop Sub-Nav for Customer & Owner (Light Architectural Surface) */}
        {activeRole === 'customer' && (
          <div className="hidden lg:block bg-white/95 backdrop-blur-md text-slate-700 border-t border-slate-200/80 shadow-2xs">
            <div className="max-w-7xl mx-auto px-6 h-11 flex items-center gap-7 text-xs font-semibold">
              {(
                [
                  ['home', 'Home Search', <MapPin className="w-3.5 h-3.5" />],
                  ['explore', 'Explore & Compare', <Compass className="w-3.5 h-3.5" />],
                  ['bookings', 'My Bookings & QR', <CalendarCheck2 className="w-3.5 h-3.5" />],
                  ['ai', 'AI Assistant', <Sparkles className="w-3.5 h-3.5" />],
                  ['profile', 'Profile & Vehicles', <UserIcon className="w-3.5 h-3.5" />],
                ] as [CustomerTab, string, React.ReactNode][]
              ).map(([tabId, label, icon]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setCustomerTab(tabId)}
                  className={`h-full inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    customerTab === tabId
                      ? 'border-[#060d1b] text-[#060d1b] font-bold'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <span className={customerTab === tabId ? 'text-emerald-600' : 'text-slate-400'}>
                    {icon}
                  </span>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeRole === 'owner' && (
          <div className="hidden lg:block bg-white/95 backdrop-blur-md text-slate-700 border-t border-slate-200/80 shadow-2xs">
            <div className="max-w-7xl mx-auto px-6 h-11 flex items-center gap-7 text-xs font-semibold">
              {(
                [
                  ['dashboard', 'Host Dashboard', <LayoutDashboard className="w-3.5 h-3.5" />],
                  ['properties', 'My Properties', <Building2 className="w-3.5 h-3.5" />],
                  ['bookings', 'Gate Bookings & QR', <CalendarCheck2 className="w-3.5 h-3.5" />],
                  ['earnings', 'Earnings & Payouts', <Wallet className="w-3.5 h-3.5" />],
                  ['profile', 'KYC & Docs', <ShieldCheck className="w-3.5 h-3.5" />],
                ] as [OwnerTab, string, React.ReactNode][]
              ).map(([tabId, label, icon]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setOwnerTab(tabId)}
                  className={`h-full inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    ownerTab === tabId
                      ? 'border-[#060d1b] text-[#060d1b] font-bold'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <span className={ownerTab === tabId ? 'text-emerald-600' : 'text-slate-400'}>
                    {icon}
                  </span>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {authError && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {authError}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6">
        {activeRole === 'customer' && (
          <CustomerViews
            activeTab={customerTab}
            onChangeTab={setCustomerTab}
            currentUser={currentUserDoc}
            destinations={destinations}
            selectedDestination={selectedDestination}
            onSelectDestination={setSelectedDestination}
            onUseCurrentLocation={handleUseCurrentLocation}
            locating={locating}
            userLocation={userLocation}
            nearbyProperties={strictlyFilteredProperties}
            allProperties={allApprovedProperties}
            slots={slots}
            bookings={customerBookings}
            sessions={customerSessions}
            vehicles={vehicles}
            reviews={reviews}
            notifications={notifications}
            tickets={customerTickets}
            settings={settings}
            vehicleFilter={vehicleFilter}
            onChangeVehicleFilter={setVehicleFilter}
            maxPriceFilter={maxPriceFilter}
            onChangeMaxPriceFilter={setMaxPriceFilter}
            coveredOnly={coveredOnly}
            onChangeCoveredOnly={setCoveredOnly}
            cctvOnly={cctvOnly}
            onChangeCctvOnly={setCctvOnly}
            onBookProperty={(prop) => setBookingModalProp(prop)}
            onOpenQrModal={(booking) => setQrModalBooking({ booking, mode: 'customer' })}
            onRequireAuth={() => setShowAuthPrompt(true)}
            onResetSearchDestination={() => {
              setSelectedDestination(SAMPLE_DESTINATIONS[0]);
              setVehicleFilter('all');
              setMaxPriceFilter(null);
              setCoveredOnly(false);
              setCctvOnly(false);
            }}
          />
        )}

        {activeRole === 'owner' && (
          <OwnerViews
            activeTab={ownerTab}
            onChangeTab={setOwnerTab}
            currentUser={currentUserDoc}
            ownerProfile={ownerProfile}
            destinations={destinations}
            properties={ownerProperties}
            slots={slots}
            bookings={ownerBookings}
            sessions={ownerSessions}
            commissions={ownerCommissions}
            payouts={ownerPayouts}
            verificationDocs={ownerDocs}
            notifications={notifications}
            settings={settings}
            onOpenQrModal={(booking) => setQrModalBooking({ booking, mode: 'owner' })}
            onRequireAuth={() => setShowAuthPrompt(true)}
          />
        )}

        {activeRole === 'admin' && (
          <AdminDashboard
            currentUser={currentUserDoc}
            isAdminAccount={isAdminAccount}
            users={adminUsers}
            owners={adminOwners}
            destinations={destinations}
            properties={mergeById(SAMPLE_PROPERTIES, adminProperties)}
            bookings={adminBookings}
            sessions={adminSessions}
            payments={adminPayments}
            commissions={adminCommissions}
            payouts={adminPayouts}
            refunds={adminRefunds}
            promotions={mergeById(SAMPLE_PROMOTIONS, adminPromos)}
            tickets={adminTickets}
            verificationDocs={adminDocs}
            settings={settings}
            onRequireAuth={() => setShowAuthPrompt(true)}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation — Customer (5 items) */}
      {activeRole === 'customer' && (
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md text-slate-500 border-t border-slate-200/90 shadow-lg grid grid-cols-5 h-14">
          {(
            [
              ['home', 'Home', <MapPin className="w-4 h-4" />],
              ['explore', 'Explore', <Compass className="w-4 h-4" />],
              ['bookings', 'Bookings', <Car className="w-4 h-4" />],
              ['ai', 'AI Help', <Sparkles className="w-4 h-4" />],
              ['profile', 'Profile', <UserIcon className="w-4 h-4" />],
            ] as [CustomerTab, string, React.ReactNode][]
          ).map(([tabId, label, icon]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setCustomerTab(tabId)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                customerTab === tabId ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Mobile Bottom Navigation — Owner (5 items) */}
      {activeRole === 'owner' && (
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md text-slate-500 border-t border-slate-200/90 shadow-lg grid grid-cols-5 h-14">
          {(
            [
              ['dashboard', 'Dashboard', <LayoutDashboard className="w-4 h-4" />],
              ['properties', 'Spaces', <Building2 className="w-4 h-4" />],
              ['bookings', 'Gate QR', <CalendarCheck2 className="w-4 h-4" />],
              ['earnings', 'Earnings', <Wallet className="w-4 h-4" />],
              ['profile', 'KYC', <UserIcon className="w-4 h-4" />],
            ] as [OwnerTab, string, React.ReactNode][]
          ).map(([tabId, label, icon]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setOwnerTab(tabId)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                ownerTab === tabId ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Booking & Payment Modal */}
      {bookingModalProp && (
        <BookingCheckoutModal
          property={bookingModalProp}
          slots={slots}
          vehicles={vehicles}
          promotions={promotions}
          settings={settings}
          onClose={() => setBookingModalProp(null)}
          onRequireAuth={() => setShowAuthPrompt(true)}
          onBookingCompleted={() => {
            setCustomerTab('bookings');
          }}
        />
      )}

      {/* QR Check-in / Checkout Modal */}
      {qrModalBooking && (
        <QrSessionModal
          booking={qrModalBooking.booking}
          property={[...allApprovedProperties, ...ownerProperties].find(
            (p) => p.id === qrModalBooking.booking.propertyId
          )}
          session={[...customerSessions, ...ownerSessions].find(
            (s) => s.bookingId === qrModalBooking.booking.id
          )}
          settings={settings}
          mode={qrModalBooking.mode}
          onClose={() => setQrModalBooking(null)}
        />
      )}

      {/* Sign-In Prompt Modal */}
      {showAuthPrompt && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-7 text-center space-y-4 border border-slate-200/90 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-[#060d1b] text-[#10e87b] flex items-center justify-center mx-auto shadow-sm">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-slate-900">Sign in to ParkEase AI</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Reserve verified private parking bays, generate QR gate passes, save vehicles, or list your own property.
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                className="w-full h-11 rounded-xl bg-[#060d1b] text-white text-xs font-bold hover:bg-[#13223d] transition-colors cursor-pointer"
              >
                Continue with Google
              </button>
              <button
                type="button"
                onClick={() => setShowAuthPrompt(false)}
                className="w-full h-10 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Live Real-Time FCM Push Toast */}
      {liveToast && (
        <div className="fixed bottom-18 lg:bottom-6 right-4 z-50 max-w-sm w-[calc(100%-2rem)] bg-[#060d1b]/95 backdrop-blur-md text-white p-4 rounded-2xl shadow-2xl border border-emerald-400/50 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#10e87b] text-[#060d1b] flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-[#10e87b]">{liveToast.title}</p>
            <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">{liveToast.body}</p>
          </div>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <ErrorBoundary>
      <APIProvider
        apiKey={mapsApiKey}
        libraries={['places', 'marker', 'routes']}
        language="en"
        region="IN"
      >
        <ParkEaseWorkspace />
      </APIProvider>
    </ErrorBoundary>
  );
}
