import React, { useMemo, useState } from 'react';
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Lock,
  ShieldCheck,
  Smartphone,
  Building2,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { dispatchRealtimeAlert } from '../lib/messaging';
import {
  calculateBookingQuote,
  formatPropertyType,
  formatRoundingPolicy,
  formatVehicleType,
} from '../lib/geo';
import type {
  Booking,
  EnrichedParkingProperty,
  ParkingSlot,
  PlatformSettings,
  Promotion,
  Vehicle,
  VehicleType,
} from '../types';

interface BookingCheckoutModalProps {
  property: EnrichedParkingProperty;
  slots: ParkingSlot[];
  vehicles: Vehicle[];
  promotions: Promotion[];
  settings: PlatformSettings;
  onClose: () => void;
  onRequireAuth: () => void;
  onBookingCompleted: (booking: Booking) => void;
}

export function BookingCheckoutModal({
  property,
  slots,
  vehicles,
  promotions,
  settings,
  onClose,
  onRequireAuth,
  onBookingCompleted,
}: BookingCheckoutModalProps) {
  const propertySlots = useMemo(
    () => slots.filter((s) => s.propertyId === property.id),
    [slots, property.id]
  );

  const availableSlots = useMemo(
    () => propertySlots.filter((s) => s.status === 'available'),
    [propertySlots]
  );

  const [step, setStep] = useState<'details' | 'payment' | 'confirmed'>('details');
  const [selectedVehicleType, setSelectedVehicleType] = useState<VehicleType>(
    property.vehicleTypes[0] || 'sedan'
  );
  const [vehicleNumber, setVehicleNumber] = useState(
    vehicles[0]?.plateNumber || 'KA-05-MN-4821'
  );
  const [selectedSlotId, setSelectedSlotId] = useState(
    availableSlots[0]?.id || ''
  );
  const [arrivalTime, setArrivalTime] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() + 15);
    return now.toISOString().slice(0, 16);
  });
  const [durationHours, setDurationHours] = useState(
    Math.max(property.minDurationHours, 3)
  );
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<Promotion | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'netbanking' | 'wallet'>('upi');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [heldBooking, setHeldBooking] = useState<Booking | null>(null);
  const [verifiedPaymentId, setVerifiedPaymentId] = useState<string | null>(null);

  const isWeekend = useMemo(() => {
    const day = new Date(arrivalTime).getDay();
    return day === 0 || day === 6;
  }, [arrivalTime]);

  const quote = useMemo(
    () =>
      calculateBookingQuote(property, durationHours, settings, {
        isWeekend,
        promoDiscountPercent: appliedPromo?.discountPercent,
        promoMaxDiscount: appliedPromo?.maxDiscount,
      }),
    [property, durationHours, settings, isWeekend, appliedPromo]
  );

  const handleApplyPromo = () => {
    setErrorMsg(null);
    const code = promoCodeInput.trim().toUpperCase();
    const match = promotions.find((p) => p.active && p.code.toUpperCase() === code);
    if (!match) {
      setAppliedPromo(null);
      setErrorMsg('Promo code not found or inactive.');
      return;
    }
    setAppliedPromo(match);
  };

  const handleProceedToPayment = async () => {
    setErrorMsg(null);
    if (!auth.currentUser) {
      onRequireAuth();
      return;
    }

    if (!vehicleNumber.trim() || vehicleNumber.trim().length < 4) {
      setErrorMsg('Please enter a valid vehicle registration number.');
      return;
    }

    const slot = propertySlots.find((s) => s.id === selectedSlotId);
    if (!slot || slot.status !== 'available') {
      setErrorMsg('Selected slot is no longer available. Please pick another slot.');
      return;
    }

    setBusy(true);
    try {
      const bookingId = `bk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const bookingCode = `PK-${Math.floor(100000 + Math.random() * 900000)}`;
      const qrPayload = `PARKEASE|${bookingId}|${bookingCode}|${property.id}|${slot.slotCode}`;
      const heldUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();

      const newBooking: Booking = {
        id: bookingId,
        bookingCode,
        customerId: auth.currentUser.uid,
        customerName: auth.currentUser.displayName || auth.currentUser.email || 'Driver',
        propertyId: property.id,
        propertyName: property.name,
        ownerId: property.ownerId,
        slotId: slot.id,
        slotCode: slot.slotCode,
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        vehicleType: selectedVehicleType,
        arrivalTime,
        expectedDurationHours: durationHours,
        hourlyRate: property.hourlyRate,
        estimatedParkingCharge: quote.baseParkingCharge,
        platformFee: quote.platformFee,
        taxAmount: quote.taxAmount,
        totalEstimatedAmount: quote.totalPayable,
        finalAmount: quote.totalPayable,
        commissionRate: quote.commissionRate,
        commissionAmount: quote.commissionAmount,
        ownerEarnings: quote.ownerNetEarnings,
        status: 'held',
        paymentStatus: 'pending',
        qrPayload,
      };

      // Atomic slot hold transaction to prevent double booking
      await runTransaction(db, async (tx) => {
        const slotRef = doc(db, 'parking_slots', slot.id);
        const slotSnap = await tx.get(slotRef);
        if (!slotSnap.exists()) {
          throw new Error('Slot record does not exist.');
        }
        const currentStatus = slotSnap.data().status;
        if (currentStatus !== 'available') {
          throw new Error('This slot was just held by another driver. Please choose another bay.');
        }

        tx.update(slotRef, {
          status: 'held',
          currentBookingId: bookingId,
          heldUntil,
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(db, 'bookings', bookingId), {
          ...newBooking,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      setHeldBooking(newBooking);
      setStep('payment');
    } catch (err) {
      if (err instanceof Error && !err.message.includes('held by another driver')) {
        try {
          handleFirestoreError(err, OperationType.WRITE, 'bookings');
        } catch (wrapped) {
          setErrorMsg(wrapped instanceof Error ? wrapped.message : 'Could not hold parking slot.');
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to hold slot.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndPay = async (simulateFailure = false) => {
    if (!heldBooking || !auth.currentUser) return;
    setErrorMsg(null);
    setBusy(true);

    try {
      // 1. Create order on server
      const orderRes = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountInr: heldBooking.totalEstimatedAmount,
          bookingId: heldBooking.id,
          method: paymentMethod,
        }),
      });
      const orderData = (await orderRes.json()) as {
        orderId?: string;
        error?: string;
      };
      if (!orderRes.ok || !orderData.orderId) {
        throw new Error(orderData.error || 'Failed to initiate Razorpay order.');
      }

      const paymentDocId = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'payments', paymentDocId), {
        id: paymentDocId,
        bookingId: heldBooking.id,
        customerId: auth.currentUser.uid,
        ownerId: heldBooking.ownerId,
        amount: heldBooking.totalEstimatedAmount,
        method: paymentMethod,
        gateway: 'razorpay',
        razorpayOrderId: orderData.orderId,
        verified: false,
        status: 'created',
        createdAt: serverTimestamp(),
      });

      // 2. Cryptographically verify payment on server
      const verifyRes = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: orderData.orderId,
          bookingId: heldBooking.id,
          simulateFailure,
        }),
      });
      const verifyData = (await verifyRes.json()) as {
        verified?: boolean;
        paymentId?: string;
        error?: string;
      };

      if (!verifyRes.ok || !verifyData.verified || !verifyData.paymentId) {
        await updateDoc(doc(db, 'payments', paymentDocId), {
          verified: false,
          status: 'failed',
        });
        throw new Error(verifyData.error || 'Payment verification failed. Booking remains unconfirmed.');
      }

      // 3. Mark payment verified, confirm booking, record commission ledger, and notify customer
      await updateDoc(doc(db, 'payments', paymentDocId), {
        razorpayPaymentId: verifyData.paymentId,
        verified: true,
        status: 'verified',
      });

      await updateDoc(doc(db, 'bookings', heldBooking.id), {
        status: 'confirmed',
        paymentStatus: 'paid',
        updatedAt: serverTimestamp(),
      });

      const commissionId = `comm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'commissions', commissionId), {
        id: commissionId,
        bookingId: heldBooking.id,
        paymentId: paymentDocId,
        propertyId: property.id,
        ownerId: property.ownerId,
        grossAmount: heldBooking.totalEstimatedAmount,
        commissionRate: quote.commissionRate,
        commissionAmount: quote.commissionAmount,
        taxAmount: quote.taxAmount,
        gatewayFee: quote.gatewayFee,
        ownerNetAmount: quote.ownerNetEarnings,
        createdAt: serverTimestamp(),
      });

      const notifId = `notif-${Date.now()}`;
      await setDoc(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: auth.currentUser.uid,
        title: 'Booking Confirmed',
        message: `${property.name} (Bay ${heldBooking.slotCode}) is reserved. Show your QR ticket on arrival.`,
        category: 'booking',
        read: false,
        createdAt: serverTimestamp(),
      });

      // Dispatch real-time FCM + Firestore alerts to Property Owner and Customer
      await Promise.all([
        dispatchRealtimeAlert({
          bookingId: heldBooking.id,
          recipientId: property.ownerId,
          recipientRole: 'owner',
          eventType: 'new_booking',
          title: `New Booking: Bay ${heldBooking.slotCode}`,
          body: `${heldBooking.customerName} (${heldBooking.vehicleNumber}) booked ${property.name} for ${heldBooking.expectedDurationHours}h · Net ₹${quote.ownerNetEarnings}.`,
        }),
        dispatchRealtimeAlert({
          bookingId: heldBooking.id,
          recipientId: auth.currentUser.uid,
          recipientRole: 'customer',
          eventType: 'new_booking',
          title: 'Parking Pass Ready',
          body: `${property.name} (Bay ${heldBooking.slotCode}) confirmed for ${heldBooking.expectedDurationHours}h. Scan QR on arrival.`,
        }),
      ]);

      const confirmed: Booking = {
        ...heldBooking,
        status: 'confirmed',
        paymentStatus: 'paid',
      };
      setHeldBooking(confirmed);
      setVerifiedPaymentId(verifyData.paymentId);
      setStep('confirmed');
      onBookingCompleted(confirmed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Payment error occurred.');
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseHoldAndClose = async () => {
    if (heldBooking && step === 'payment' && auth.currentUser) {
      try {
        await updateDoc(doc(db, 'parking_slots', heldBooking.slotId), {
          status: 'available',
          currentBookingId: '',
          heldUntil: '',
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'bookings', heldBooking.id), {
          status: 'cancelled',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // best effort release
      }
    }
    onClose();
  };

  const handleDownloadReceipt = () => {
    if (!heldBooking) return;
    const text = [
      'PARKEASE AI — OFFICIAL PARKING RECEIPT',
      '======================================',
      `Booking ID: ${heldBooking.bookingCode}`,
      `Property: ${heldBooking.propertyName}`,
      `Slot Bay: ${heldBooking.slotCode}`,
      `Vehicle: ${heldBooking.vehicleNumber} (${formatVehicleType(heldBooking.vehicleType)})`,
      `Arrival: ${heldBooking.arrivalTime.replace('T', ' ')}`,
      `Booked Duration: ${heldBooking.expectedDurationHours} hour(s)`,
      '--------------------------------------',
      `Parking Charge: ₹${heldBooking.estimatedParkingCharge}`,
      `Platform Fee: ₹${heldBooking.platformFee}`,
      `GST / Taxes: ₹${heldBooking.taxAmount}`,
      `Total Paid: ₹${heldBooking.totalEstimatedAmount}`,
      `Razorpay Payment ID: ${verifiedPaymentId || 'Verified'}`,
      '======================================',
      'Thank you for parking with ParkEase AI!',
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ParkEase-Receipt-${heldBooking.bookingCode}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white text-slate-900 rounded-3xl max-w-xl w-full shadow-2xl border border-slate-200/90 overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-[#060d1b] text-white px-6 py-4.5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-[#10e87b] font-semibold">
                {step === 'details'
                  ? 'Step 1 of 2 · Reserve Private Bay'
                  : step === 'payment'
                    ? 'Step 2 of 2 · Verified Razorpay Checkout'
                    : 'Booking Confirmed · QR Pass Ready'}
              </p>
              <h3 className="text-lg font-bold truncate mt-0.5">{property.name}</h3>
            </div>
            <button
              type="button"
              onClick={() => void handleReleaseHoldAndClose()}
              aria-label="Close booking modal"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['details', 'payment', 'confirmed'] as const).map((s, i) => {
              const stepIdx = step === 'details' ? 0 : step === 'payment' ? 1 : 2;
              return (
                <div
                  key={s}
                  className={`h-1 rounded-full transition-colors ${
                    i <= stepIdx ? 'bg-[#10e87b]' : 'bg-white/15'
                  }`}
                />
              );
            })}
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {step === 'details' && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span>{formatPropertyType(property.propertyType)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{property.distanceMeters}m from destination</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-700 tabular-nums">₹{property.hourlyRate}/hour</span>
              </div>

              {/* Vehicle Type & Plate */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Vehicle Type
                  </label>
                  <select
                    value={selectedVehicleType}
                    onChange={(e) => setSelectedVehicleType(e.target.value as VehicleType)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {property.vehicleTypes.map((vt) => (
                      <option key={vt} value={vt}>
                        {formatVehicleType(vt)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Vehicle Registration Number
                  </label>
                  <input
                    type="text"
                    value={vehicleNumber}
                    onChange={(e) => setVehicleNumber(e.target.value)}
                    placeholder="KA-05-MN-4821"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm font-mono uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Slot Picker */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Select Available Parking Bay
                  </label>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {availableSlots.length} of {propertySlots.length} available
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {propertySlots.map((slot) => {
                    const isAvail = slot.status === 'available';
                    const isPicked = selectedSlotId === slot.id;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={!isAvail}
                        onClick={() => setSelectedSlotId(slot.id)}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all duration-150 ${
                          !isAvail
                            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed line-through'
                            : isPicked
                              ? 'bg-[#060d1b] text-[#10e87b] border-[#060d1b] shadow-sm cursor-pointer'
                              : 'bg-white border-slate-200 text-slate-800 hover:border-emerald-500 hover:bg-emerald-50/40 cursor-pointer'
                        }`}
                      >
                        Bay {slot.slotCode}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Arrival Time & Duration */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Arrival Time
                  </label>
                  <input
                    type="datetime-local"
                    value={arrivalTime}
                    onChange={(e) => setArrivalTime(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Expected Duration (Min {property.minDurationHours}h)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDurationHours((h) => Math.max(property.minDurationHours, h - 1))
                      }
                      className="w-11 h-11 rounded-xl border border-slate-200 font-bold text-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      −
                    </button>
                    <div className="flex-1 h-11 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-center font-semibold text-sm tabular-nums">
                      {durationHours} {durationHours === 1 ? 'hour' : 'hours'}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDurationHours((h) => Math.min(24, h + 1))}
                      className="w-11 h-11 rounded-xl border border-slate-200 font-bold text-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Promo Code */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Promo Code (Optional — try PARKEASE20)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value)}
                    placeholder="Enter promo code"
                    className="flex-1 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm uppercase font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="px-4 h-10 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              </div>

              {/* Transparent Billing & Policy Summary */}
              <div className="rounded-2xl bg-slate-50/90 border border-slate-200/90 p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">
                    Parking charge (₹{property.hourlyRate}/hr × {durationHours}h
                    {isWeekend && property.weekendMultiplier > 1 ? ` × ${property.weekendMultiplier} weekend` : ''})
                  </span>
                  <span className="font-semibold tabular-nums">₹{quote.baseParkingCharge + quote.discountAmount}</span>
                </div>
                {quote.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Promo discount ({appliedPromo?.code})</span>
                    <span className="font-semibold tabular-nums">−₹{quote.discountAmount}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">Platform convenience fee</span>
                  <span className="font-semibold tabular-nums">₹{quote.platformFee}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">GST & taxes ({settings.taxRate}%)</span>
                  <span className="font-semibold tabular-nums">₹{quote.taxAmount}</span>
                </div>
                <div className="border-t border-slate-200 pt-2.5 flex justify-between text-base font-bold text-slate-900">
                  <span>Total Estimated Charge</span>
                  <span className="tabular-nums">₹{quote.totalPayable}</span>
                </div>
                <p className="text-xs text-slate-500 pt-1 leading-relaxed">
                  Billing policy: {property.gracePeriodMinutes}-min grace period · {formatRoundingPolicy(property.roundingPolicy)} · Extra hour ₹{property.extraHourRate}/hr · Daily max ₹{property.dailyMaxPrice}.
                </p>
              </div>

              <button
                type="button"
                disabled={busy || availableSlots.length === 0}
                onClick={() => void handleProceedToPayment()}
                className="w-full h-12 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Lock className="w-4 h-4 text-[#10e87b]" />
                {busy
                  ? 'Holding Bay...'
                  : auth.currentUser
                    ? `Hold Bay & Proceed to Pay ₹${quote.totalPayable}`
                    : 'Sign In with Google to Book'}
              </button>
            </>
          )}

          {step === 'payment' && heldBooking && (
            <>
              <div className="p-4 rounded-2xl bg-emerald-50/90 border border-emerald-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-900 text-sm">
                  <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    Bay <strong>{heldBooking.slotCode}</strong> is temporarily held for you (Booking{' '}
                    <span className="font-mono font-semibold">{heldBooking.bookingCode}</span>).
                  </span>
                </div>
                <span className="text-base font-extrabold text-emerald-950 tabular-nums shrink-0">
                  ₹{heldBooking.totalEstimatedAmount}
                </span>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Choose Razorpay Payment Method
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { id: 'upi', label: 'UPI (GPay / PhonePe)', icon: Smartphone },
                    { id: 'card', label: 'Debit / Credit Card', icon: CreditCard },
                    { id: 'netbanking', label: 'Net Banking', icon: Building2 },
                    { id: 'wallet', label: 'Digital Wallets', icon: Wallet },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = paymentMethod === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          setPaymentMethod(item.id as 'upi' | 'card' | 'netbanking' | 'wallet')
                        }
                        className={`p-3.5 rounded-xl border text-left flex items-center gap-2.5 text-xs font-semibold transition-all duration-150 cursor-pointer ${
                          active
                            ? 'bg-[#060d1b] text-white border-[#060d1b] shadow-xs'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        <Icon className={`w-4 h-4 ${active ? 'text-[#10e87b]' : 'text-slate-500'}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-3.5 text-xs text-slate-600 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Transparent Marketplace Split</span>
                </div>
                <p className="tabular-nums">
                  Host receives ₹{heldBooking.ownerEarnings} · Platform commission ({heldBooking.commissionRate}%) ₹{heldBooking.commissionAmount} · Taxes ₹{heldBooking.taxAmount}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleVerifyAndPay(false)}
                  className="flex-1 h-12 rounded-xl bg-[#10e87b] hover:bg-emerald-400 text-[#060d1b] font-bold text-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Verifying Payment...' : `Pay ₹${heldBooking.totalEstimatedAmount} via Razorpay`}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleVerifyAndPay(true)}
                  className="px-4 h-12 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Test Failed Payment
                </button>
              </div>
            </>
          )}

          {step === 'confirmed' && heldBooking && (
            <div className="text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h4 className="text-xl font-bold text-slate-900">Booking Confirmed</h4>
                <p className="text-sm text-slate-600 mt-1">
                  Pass <span className="font-mono font-semibold text-slate-900">{heldBooking.bookingCode}</span> · Bay{' '}
                  <strong>{heldBooking.slotCode}</strong>
                </p>
              </div>

              <div className="inline-block p-5 rounded-3xl bg-slate-50 border border-slate-200/90 shadow-xs">
                <div className="p-3 bg-white rounded-2xl border border-slate-200/80">
                  <QRCodeSVG value={heldBooking.qrPayload} size={156} level="M" />
                </div>
              </div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Scan this QR pass at the parking entrance to start your automatic hourly timer.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleDownloadReceipt}
                  className="flex-1 h-11 rounded-xl border border-slate-200 text-slate-800 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Receipt
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 h-11 rounded-xl bg-[#060d1b] text-white font-semibold text-sm hover:bg-[#13223d] transition-colors cursor-pointer"
                >
                  View in My Bookings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
