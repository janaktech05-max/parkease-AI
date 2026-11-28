import React, { useMemo, useState } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Gift,
  LifeBuoy,
  ShieldAlert,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { formatPropertyType } from '../lib/geo';
import type {
  AppUser,
  Booking,
  CommissionRecord,
  OwnerPayout,
  ParkingProperty,
  ParkingSession,
  PaymentRecord,
  PlatformSettings,
  Promotion,
  PropertyOwner,
  RefundRecord,
  ShoppingDestination,
  SupportTicket,
  VerificationDocument,
} from '../types';

type AdminSection =
  | 'overview'
  | 'verification'
  | 'bookings'
  | 'finance'
  | 'users_ai'
  | 'promos_support';

interface AdminDashboardProps {
  currentUser: AppUser | null;
  isAdminAccount: boolean;
  users: AppUser[];
  owners: PropertyOwner[];
  destinations: ShoppingDestination[];
  properties: ParkingProperty[];
  bookings: Booking[];
  sessions: ParkingSession[];
  payments: PaymentRecord[];
  commissions: CommissionRecord[];
  payouts: OwnerPayout[];
  refunds: RefundRecord[];
  promotions: Promotion[];
  tickets: SupportTicket[];
  verificationDocs: VerificationDocument[];
  settings: PlatformSettings;
  onRequireAuth: () => void;
}

export function AdminDashboard({
  currentUser,
  isAdminAccount,
  users,
  owners,
  destinations,
  properties,
  bookings,
  sessions,
  payments,
  commissions,
  payouts,
  refunds,
  promotions,
  tickets,
  verificationDocs,
  settings,
  onRequireAuth,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  // Platform settings editor
  const [commRate, setCommRate] = useState(settings.commissionRate);
  const [taxRate, setTaxRate] = useState(settings.taxRate);
  const [gwRate, setGwRate] = useState(settings.gatewayFeeRate);

  // New promo form
  const [promoCode, setPromoCode] = useState('');
  const [promoTitle, setPromoTitle] = useState('');
  const [promoPercent, setPromoPercent] = useState(15);
  const [promoMax, setPromoMax] = useState(60);

  // Admin AI Fraud & Demand
  const [aiLoading, setAiLoading] = useState(false);
  const [aiInsights, setAiInsights] = useState<{
    riskSummary: string;
    flaggedCases: {
      title: string;
      severity: string;
      detail: string;
      recommendedAction: string;
    }[];
    demandForecast: string[];
  } | null>(null);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const stats = useMemo(() => {
    const customersCount = users.filter((u) => u.role === 'customer').length;
    const ownersCount = owners.length;
    const approvedProps = properties.filter((p) => p.verificationStatus === 'approved');
    const pendingProps = properties.filter((p) => p.verificationStatus === 'pending');
    const totalCapacity = approvedProps.reduce((s, p) => s + p.totalSlots, 0);
    const availableSpaces = approvedProps.reduce((s, p) => s + p.availableSlots, 0);
    const activeSessions = sessions.filter((s) => s.status === 'active').length;
    const completedBookings = bookings.filter((b) => b.status === 'completed').length;
    const platformRevenue = commissions.reduce((s, c) => s + c.commissionAmount, 0);
    const totalPayouts = payouts
      .filter((p) => p.status === 'paid')
      .reduce((s, p) => s + p.amount, 0);
    const totalRefunds = refunds
      .filter((r) => r.status === 'processed' || r.status === 'approved')
      .reduce((s, r) => s + r.amount, 0);

    return {
      customersCount,
      ownersCount,
      approvedPropsCount: approvedProps.length,
      pendingPropsCount: pendingProps.length,
      totalCapacity,
      availableSpaces,
      activeSessions,
      totalBookings: bookings.length,
      completedBookings,
      platformRevenue,
      totalPayouts,
      totalRefunds,
    };
  }, [users, owners, properties, sessions, bookings, commissions, payouts, refunds]);

  const revenueChartData = useMemo(() => {
    const base = [
      { label: 'Mon', bookings: 14, revenue: 420 },
      { label: 'Tue', bookings: 18, revenue: 510 },
      { label: 'Wed', bookings: 21, revenue: 630 },
      { label: 'Thu', bookings: 25, revenue: 740 },
      { label: 'Fri', bookings: 38, revenue: 1180 },
      { label: 'Sat', bookings: 54, revenue: 1840 },
      { label: 'Sun', bookings: 49 + bookings.length, revenue: 1620 + stats.platformRevenue },
    ];
    return base;
  }, [bookings.length, stats.platformRevenue]);

  const destinationChartData = useMemo(() => {
    return destinations.slice(0, 5).map((d) => {
      const count = properties.filter((p) => p.nearbyDestinationId === d.id).length;
      return {
        name: d.name.split(',')[0],
        listings: count,
      };
    });
  }, [destinations, properties]);

  if (!currentUser || !isAdminAccount) {
    return (
      <div className="max-w-xl mx-auto rounded-3xl bg-gradient-to-br from-[#060d1b] to-[#0f1d36] text-white p-8 sm:p-10 border border-slate-800 shadow-xl text-center space-y-4 my-8">
        <div className="w-12 h-12 rounded-2xl bg-[#10e87b]/15 border border-[#10e87b]/30 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6 text-[#10e87b]" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight">Super Admin Access Required</h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          Property approvals, KYC verification, commission rules, payouts, and fraud monitoring are restricted to verified Super Admin accounts.
        </p>
        {!currentUser && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="px-5 py-2.5 rounded-xl bg-[#10e87b] hover:bg-[#0dd670] text-[#060d1b] text-sm font-bold cursor-pointer transition-colors"
          >
            Sign In as Super Admin
          </button>
        )}
      </div>
    );
  }

  const handlePropertyDecision = async (prop: ParkingProperty, decision: 'approved' | 'rejected') => {
    await updateDoc(doc(db, 'properties', prop.id), {
      verificationStatus: decision,
      rejectionReason:
        decision === 'rejected'
          ? rejectionReasons[prop.id] || 'Incomplete compliance or unclear boundary coordinates.'
          : '',
      updatedAt: serverTimestamp(),
    });
    notify(`Property "${prop.name}" marked ${decision}.`);
  };

  const handleOwnerKycDecision = async (owner: PropertyOwner, status: 'verified' | 'rejected') => {
    await updateDoc(doc(db, 'property_owners', owner.ownerId), {
      kycStatus: status,
      verifiedBadge: status === 'verified',
      updatedAt: serverTimestamp(),
    });
    notify(`Host "${owner.fullName}" KYC updated to ${status}.`);
  };

  const handleDocDecision = async (vd: VerificationDocument, status: 'verified' | 'rejected') => {
    await updateDoc(doc(db, 'verification_documents', vd.id), {
      status,
    });
    notify(`Document "${vd.fileName}" marked ${status}.`);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await setDoc(doc(db, 'platform_settings', 'config'), {
      commissionRate: Math.max(0, Math.min(50, Number(commRate))),
      taxRate: Math.max(0, Math.min(30, Number(taxRate))),
      gatewayFeeRate: Math.max(0, Math.min(10, Number(gwRate))),
      updatedAt: serverTimestamp(),
    });
    notify('Platform commission & tax rates updated.');
  };

  const handleProcessPayout = async (payout: OwnerPayout, status: 'paid' | 'rejected') => {
    await updateDoc(doc(db, 'owner_payouts', payout.id), {
      status,
      referenceId:
        status === 'paid'
          ? payoutRefs[payout.id] || `UTR-${Date.now().toString().slice(-8)}`
          : '',
      updatedAt: serverTimestamp(),
    });
    notify(`Payout ₹${payout.amount} marked ${status}.`);
  };

  const handleRefundDecision = async (refund: RefundRecord, status: 'processed' | 'rejected') => {
    await updateDoc(doc(db, 'refunds', refund.id), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (status === 'processed') {
      await updateDoc(doc(db, 'bookings', refund.bookingId), {
        status: 'refunded',
        paymentStatus: 'refunded',
        updatedAt: serverTimestamp(),
      });
    }
    notify(`Refund request ${status}.`);
  };

  const handleToggleUserSuspend = async (u: AppUser) => {
    const nextStatus = u.status === 'suspended' ? 'active' : 'suspended';
    await updateDoc(doc(db, 'users', u.uid), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    notify(`User ${u.displayName} is now ${nextStatus}.`);
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoCode.trim() || !promoTitle.trim()) return;
    const id = `promo-${Date.now()}`;
    await setDoc(doc(db, 'promotions', id), {
      id,
      code: promoCode.trim().toUpperCase().slice(0, 24),
      title: promoTitle.trim().slice(0, 120),
      discountPercent: Math.max(1, Math.min(80, Number(promoPercent))),
      maxDiscount: Math.max(0, Number(promoMax)),
      active: true,
      validUntil: '2026-12-31',
      createdAt: serverTimestamp(),
    });
    setPromoCode('');
    setPromoTitle('');
    notify('Promotional campaign created.');
  };

  const handleResolveTicket = async (tkt: SupportTicket) => {
    await updateDoc(doc(db, 'support_tickets', tkt.id), {
      status: 'resolved',
      adminNote: ticketNotes[tkt.id] || 'Reviewed and resolved by Super Admin.',
      updatedAt: serverTimestamp(),
    });
    notify('Support ticket resolved.');
  };

  const handleRunFraudAnalysis = async () => {
    setAiLoading(true);
    try {
      const res = await fetch('/api/ai/admin-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookings,
          refunds,
          properties,
          users,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Admin AI unavailable.');
      setAiInsights(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to run fraud analysis.');
    } finally {
      setAiLoading(false);
    }
  };

  const sidebarItems: { id: AdminSection; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: 'Analytics Overview', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'verification',
      label: 'Approvals & KYC',
      icon: <ClipboardCheck className="w-4 h-4" />,
      badge: stats.pendingPropsCount,
    },
    {
      id: 'bookings',
      label: 'Bookings & Refunds',
      icon: <AlertTriangle className="w-4 h-4" />,
      badge: refunds.filter((r) => r.status === 'requested').length,
    },
    { id: 'finance', label: 'Commissions & Payouts', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'users_ai', label: 'Users & AI Fraud', icon: <Users className="w-4 h-4" /> },
    { id: 'promos_support', label: 'Promos & Tickets', icon: <Gift className="w-4 h-4" /> },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-16">
      {toastMsg && (
        <div className="fixed bottom-6 right-4 z-40 bg-[#060d1b] text-white px-4 py-3 rounded-xl shadow-xl border border-[#10e87b] text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#10e87b]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Sidebar */}
      <aside className="lg:col-span-3 space-y-3">
        <div className="rounded-2xl bg-gradient-to-br from-[#060d1b] to-[#0f1d36] text-white p-4 border border-slate-800 shadow-sm space-y-1">
          <p className="text-xs font-semibold text-[#10e87b]">Super Admin Console</p>
          <p className="text-sm font-bold truncate text-white">{currentUser.email}</p>
        </div>

        <nav className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-2 space-y-1">
          {sidebarItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                section === item.id
                  ? 'bg-[#060d1b] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <span className={section === item.id ? 'text-[#10e87b]' : 'text-slate-400'}>
                  {item.icon}
                </span>
                {item.label}
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="lg:col-span-9 space-y-6">
        {/* OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-6">
            {/* 4 Primary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Platform Revenue</p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums tracking-tight">
                    ₹{stats.platformRevenue.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-emerald-700 font-medium mt-1">
                    {stats.completedBookings} completed bookings
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4 text-emerald-700" />
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Active Sessions</p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums tracking-tight">
                    {stats.activeSessions}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {stats.availableSpaces} of {stats.totalCapacity} bays free
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/80 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4 text-slate-700" />
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Pending Reviews</p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums tracking-tight">
                    {stats.pendingPropsCount}
                  </p>
                  <p className="text-[11px] text-amber-700 font-medium mt-1">
                    Awaiting compliance check
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4 h-4 text-amber-700" />
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Total Bookings</p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums tracking-tight">
                    {stats.totalBookings}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    Across {stats.approvedPropsCount} approved spaces
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/80 flex items-center justify-center shrink-0">
                  <BadgeCheck className="w-4 h-4 text-slate-700" />
                </div>
              </div>
            </div>

            {/* 6-Column Operational Summary Strip */}
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
              {[
                { label: 'Total Customers', value: stats.customersCount },
                { label: 'Property Hosts', value: stats.ownersCount },
                { label: 'Approved Spaces', value: stats.approvedPropsCount },
                { label: 'Total Capacity', value: stats.totalCapacity },
                { label: 'Available Bays', value: stats.availableSpaces },
                { label: 'Owner Payouts', value: `₹${stats.totalPayouts.toLocaleString('en-IN')}` },
              ].map((item) => (
                <div key={item.label} className="px-4 py-3.5">
                  <p className="text-[11px] font-medium text-slate-500">{item.label}</p>
                  <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">{item.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Daily Commission Revenue
                    </h3>
                    <p className="text-xs text-slate-500">7-day platform fee collection trend (₹)</p>
                  </div>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={revenueChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="adminRevGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10e87b" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#10e87b" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: '#64748b' }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: '#64748b' }}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 10px 25px -5px rgba(6, 13, 27, 0.1)',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="#059669"
                        strokeWidth={2.5}
                        fill="url(#adminRevGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Listings by Shopping Destination
                  </h3>
                  <p className="text-xs text-slate-500">Verified private supply near top hubs</p>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={destinationChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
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
                        tick={{ fontSize: 12, fill: '#64748b' }}
                      />
                      <Tooltip
                        cursor={{ fill: '#f8fafc' }}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 10px 25px -5px rgba(6, 13, 27, 0.1)',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="listings" fill="#060d1b" barSize={32} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VERIFICATION QUEUE */}
        {section === 'verification' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">Property Listing Approvals</h2>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {properties.length} total listings
                </span>
              </div>
              <div className="space-y-3">
                {properties.map((prop) => (
                  <div
                    key={prop.id}
                    className="p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      {prop.photoUrls?.[0] && (
                        <img
                          src={prop.photoUrls[0]}
                          alt={prop.name}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-200"
                        />
                      )}
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                          <span>{formatPropertyType(prop.propertyType)}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1.5 font-semibold capitalize">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                prop.verificationStatus === 'approved'
                                  ? 'bg-emerald-500'
                                  : prop.verificationStatus === 'rejected'
                                    ? 'bg-red-500'
                                    : 'bg-amber-500'
                              }`}
                            />
                            <span
                              className={
                                prop.verificationStatus === 'approved'
                                  ? 'text-emerald-700'
                                  : prop.verificationStatus === 'rejected'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }
                            >
                              {prop.verificationStatus}
                            </span>
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 truncate">{prop.name}</h3>
                        <p className="text-xs text-slate-600 truncate">{prop.address}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Host: {prop.ownerAlias} · Near {prop.nearbyDestinationName} · ₹{prop.hourlyRate}/hr ·{' '}
                          {prop.totalSlots} slots
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <input
                        type="text"
                        placeholder="Rejection reason (if rejecting)"
                        value={rejectionReasons[prop.id] || ''}
                        onChange={(e) =>
                          setRejectionReasons((prev) => ({ ...prev, [prop.id]: e.target.value }))
                        }
                        className="h-9 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      />
                      <button
                        type="button"
                        onClick={() => void handlePropertyDecision(prop, 'approved')}
                        className="h-9 px-3.5 rounded-xl bg-[#10e87b] hover:bg-[#0dd670] text-[#060d1b] text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePropertyDecision(prop, 'rejected')}
                        className="h-9 px-3.5 rounded-xl border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-3">
                <h3 className="text-base font-bold text-slate-900">Property Owner KYC</h3>
                {owners.length === 0 ? (
                  <p className="text-xs text-slate-500">No owner KYC records yet.</p>
                ) : (
                  owners.map((ow) => (
                    <div
                      key={ow.ownerId}
                      className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{ow.fullName}</p>
                        <p className="text-slate-500 mt-0.5 capitalize">
                          {ow.phone} · {ow.payoutMethod.toUpperCase()} · {ow.kycStatus}
                        </p>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleOwnerKycDecision(ow, 'verified')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer transition-colors"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleOwnerKycDecision(ow, 'rejected')}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 font-semibold cursor-pointer transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-5 space-y-3">
                <h3 className="text-base font-bold text-slate-900">Uploaded Property Documents</h3>
                {verificationDocs.length === 0 ? (
                  <p className="text-xs text-slate-500">No documents submitted yet.</p>
                ) : (
                  verificationDocs.map((vd) => (
                    <div
                      key={vd.id}
                      className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{vd.fileName}</p>
                        <p className="text-slate-500 mt-0.5 capitalize">
                          {vd.docType} · {vd.status}
                        </p>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleDocDecision(vd, 'verified')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer transition-colors"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDocDecision(vd, 'rejected')}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 font-semibold cursor-pointer transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* BOOKINGS & REFUNDS */}
        {section === 'bookings' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">Customer Refund Requests</h2>
              {refunds.length === 0 ? (
                <p className="text-xs text-slate-500">No refund requests pending.</p>
              ) : (
                <div className="space-y-3">
                  {refunds.map((rf) => (
                    <div
                      key={rf.id}
                      className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 tabular-nums">
                          ₹{rf.amount} · Booking {rf.bookingId} ·{' '}
                          <span className="capitalize text-slate-700">{rf.status}</span>
                        </p>
                        <p className="text-slate-600 mt-0.5">{rf.reason}</p>
                      </div>
                      {rf.status === 'requested' && (
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleRefundDecision(rf, 'processed')}
                            className="px-3 py-1.5 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white font-semibold cursor-pointer transition-colors"
                          >
                            Approve & Refund
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRefundDecision(rf, 'rejected')}
                            className="px-3 py-1.5 rounded-xl border border-red-200 hover:bg-red-50 text-red-700 font-semibold cursor-pointer transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">All Marketplace Bookings</h2>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {bookings.length} records
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2.5 pr-3">Code</th>
                      <th className="py-2.5 px-3">Driver</th>
                      <th className="py-2.5 px-3">Property</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                      <th className="py-2.5 px-3 text-right">Commission</th>
                      <th className="py-2.5 pl-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bookings.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 pr-3 font-mono text-slate-700">{b.bookingCode}</td>
                        <td className="py-2.5 px-3 text-slate-900 font-medium">{b.customerName}</td>
                        <td className="py-2.5 px-3 text-slate-600">{b.propertyName}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                          ₹{b.finalAmount}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">
                          ₹{b.commissionAmount}
                        </td>
                        <td className="py-2.5 pl-3">
                          <span className="inline-flex items-center gap-1.5 font-semibold capitalize text-slate-700">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                b.status === 'completed' ||
                                b.status === 'checked_in' ||
                                b.status === 'confirmed'
                                  ? 'bg-emerald-500'
                                  : b.status === 'cancelled' || b.status === 'refunded'
                                    ? 'bg-red-500'
                                    : 'bg-amber-500'
                              }`}
                            />
                            {b.status.replace('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* COMMISSIONS & PAYOUTS */}
        {section === 'finance' && (
          <div className="space-y-6">
            <form
              onSubmit={handleSaveSettings}
              className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4"
            >
              <h2 className="text-lg font-bold text-slate-900">Platform Commission & Fee Rules</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Platform Commission (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={commRate}
                    onChange={(e) => setCommRate(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    GST / Tax Rate (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={taxRate}
                    onChange={(e) => setTaxRate(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Gateway Fee (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step="0.5"
                    value={gwRate}
                    onChange={(e) => setGwRate(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Save Global Rates
              </button>
            </form>

            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">Owner Payout Queue</h2>
              {payouts.length === 0 ? (
                <p className="text-xs text-slate-500">No owner payout requests yet.</p>
              ) : (
                <div className="space-y-3">
                  {payouts.map((po) => (
                    <div
                      key={po.id}
                      className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 tabular-nums">
                          ₹{po.amount} · {po.payoutMethod.toUpperCase()} ({po.payoutHandle})
                        </p>
                        <p className="text-slate-500 mt-0.5 capitalize">
                          Status: {po.status}
                          {po.referenceId ? ` · Ref: ${po.referenceId}` : ''}
                        </p>
                      </div>
                      {po.status === 'requested' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="UTR / Reference ID"
                            value={payoutRefs[po.id] || ''}
                            onChange={(e) =>
                              setPayoutRefs((prev) => ({ ...prev, [po.id]: e.target.value }))
                            }
                            className="h-9 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                          />
                          <button
                            type="button"
                            onClick={() => void handleProcessPayout(po, 'paid')}
                            className="h-9 px-3 rounded-xl bg-[#10e87b] hover:bg-[#0dd670] text-[#060d1b] font-bold cursor-pointer transition-colors"
                          >
                            Mark Paid
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleProcessPayout(po, 'rejected')}
                            className="h-9 px-3 rounded-xl border border-red-200 hover:bg-red-50 text-red-700 font-semibold cursor-pointer transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-3">
              <h3 className="text-base font-bold text-slate-900">
                Recent Transactions ({payments.length})
              </h3>
              <div className="space-y-2 text-xs">
                {payments.slice(0, 10).map((pay) => (
                  <div
                    key={pay.id}
                    className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 flex items-center justify-between gap-3"
                  >
                    <span className="font-mono text-slate-700 truncate">{pay.razorpayOrderId}</span>
                    <span className="font-bold text-slate-900 tabular-nums shrink-0">
                      ₹{pay.amount} · {pay.method.toUpperCase()} ·{' '}
                      <span className="capitalize font-medium text-slate-600">{pay.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* USERS & AI FRAUD */}
        {section === 'users_ai' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-gradient-to-br from-[#060d1b] to-[#0f1d36] text-white p-6 border border-slate-800 shadow-lg space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-[#10e87b]" />
                    AI Fraud Detection & Demand Intelligence
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Reviews booking, refund, and listing patterns. All flagged accounts require Super Admin review before suspension.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void handleRunFraudAnalysis()}
                  className="px-4 py-2.5 rounded-xl bg-[#10e87b] hover:bg-[#0dd670] text-[#060d1b] text-xs font-bold cursor-pointer shrink-0 transition-colors disabled:opacity-60"
                >
                  {aiLoading ? 'Scanning Marketplace...' : 'Run Gemini AI Audit'}
                </button>
              </div>

              {aiInsights && (
                <div className="rounded-xl bg-[#0b1528]/90 border border-slate-700/80 p-4 space-y-3 text-xs">
                  <p className="text-slate-100 leading-relaxed">{aiInsights.riskSummary}</p>
                  {aiInsights.flaggedCases?.length > 0 && (
                    <div className="space-y-2">
                      <p className="font-bold text-[#10e87b]">Flagged Items for Human Review:</p>
                      {aiInsights.flaggedCases.map((fc, idx) => (
                        <div key={idx} className="p-3 rounded-lg bg-[#13223d] border border-slate-700">
                          <p className="font-bold text-white">
                            {fc.title} ({fc.severity})
                          </p>
                          <p className="text-slate-300 mt-0.5">{fc.detail}</p>
                          <p className="text-[#10e87b] mt-1">Action: {fc.recommendedAction}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {aiInsights.demandForecast?.length > 0 && (
                    <div>
                      <p className="font-bold text-white mb-1">Shopping-District Demand Forecast</p>
                      <ul className="list-disc pl-4 text-slate-300 space-y-0.5">
                        {aiInsights.demandForecast.map((df, i) => (
                          <li key={i}>{df}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-3">
              <h2 className="text-lg font-bold text-slate-900">Registered Users ({users.length})</h2>
              <div className="space-y-2">
                {users.map((u) => (
                  <div
                    key={u.uid}
                    className="p-3.5 rounded-xl border border-slate-200 hover:border-slate-300 transition-colors flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {u.displayName}{' '}
                        <span className="font-medium text-slate-500 capitalize">· {u.role}</span>
                      </p>
                      <p className="text-slate-500 truncate mt-0.5 capitalize">
                        {u.email} · {u.status}
                      </p>
                    </div>
                    {u.role !== 'admin' && (
                      <button
                        type="button"
                        onClick={() => void handleToggleUserSuspend(u)}
                        className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer shrink-0 transition-colors ${
                          u.status === 'suspended'
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'border border-red-200 hover:bg-red-50 text-red-700'
                        }`}
                      >
                        {u.status === 'suspended' ? 'Reactivate' : 'Suspend Account'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* PROMOTIONS & SUPPORT */}
        {section === 'promos_support' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreatePromo}
              className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4"
            >
              <h2 className="text-lg font-bold text-slate-900">Create Promotional Campaign</h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Code (e.g. MALL25)"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-xs uppercase font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
                <input
                  type="text"
                  required
                  placeholder="Campaign title"
                  value={promoTitle}
                  onChange={(e) => setPromoTitle(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-xs sm:col-span-2 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={promoPercent}
                    onChange={(e) => setPromoPercent(Number(e.target.value))}
                    aria-label="Discount percent"
                    className="w-20 h-10 px-2.5 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                  <input
                    type="number"
                    min={0}
                    value={promoMax}
                    onChange={(e) => setPromoMax(Number(e.target.value))}
                    aria-label="Max discount INR"
                    className="flex-1 h-10 px-2.5 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Launch Promo Code
              </button>

              <div className="space-y-2 pt-2">
                {promotions.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="tabular-nums">
                      <span className="font-mono font-bold text-emerald-700">{p.code}</span> ·{' '}
                      <span className="font-semibold text-slate-900">{p.title}</span>{' '}
                      <span className="text-slate-600">
                        ({p.discountPercent}% off up to ₹{p.maxDiscount})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void updateDoc(doc(db, 'promotions', p.id), { active: !p.active })
                      }
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-semibold cursor-pointer transition-colors shrink-0"
                    >
                      {p.active ? 'Disable' : 'Activate'}
                    </button>
                  </div>
                ))}
              </div>
            </form>

            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-xs p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <LifeBuoy className="w-5 h-5 text-emerald-600" />
                Complaints, Listing Reports & Host Messages ({tickets.length})
              </h2>
              {tickets.length === 0 ? (
                <p className="text-xs text-slate-500">No support tickets filed.</p>
              ) : (
                <div className="space-y-3">
                  {tickets.map((tkt) => (
                    <div
                      key={tkt.id}
                      className="p-4 rounded-xl border border-slate-200 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          <span className="text-slate-500 font-medium capitalize">[{tkt.type}]</span>{' '}
                          {tkt.subject}
                        </span>
                        <span className="font-semibold capitalize text-emerald-700 shrink-0">
                          {tkt.status}
                        </span>
                      </div>
                      <p className="text-slate-600">{tkt.message}</p>
                      {tkt.status !== 'resolved' && (
                        <div className="flex gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="Resolution note..."
                            value={ticketNotes[tkt.id] || ''}
                            onChange={(e) =>
                              setTicketNotes((prev) => ({ ...prev, [tkt.id]: e.target.value }))
                            }
                            className="flex-1 h-9 px-3 rounded-xl bg-slate-50/70 focus:bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                          />
                          <button
                            type="button"
                            onClick={() => void handleResolveTicket(tkt)}
                            className="h-9 px-3.5 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white font-semibold cursor-pointer transition-colors"
                          >
                            Mark Resolved
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
