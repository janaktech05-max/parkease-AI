import React, { useEffect, useRef, useState } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  LogIn,
  LogOut,
  PlusCircle,
  QrCode,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { dispatchRealtimeAlert } from '../lib/messaging';
import {
  calculateSessionFinalBilling,
  formatRoundingPolicy,
  formatVehicleType,
} from '../lib/geo';
import type {
  Booking,
  ParkingProperty,
  ParkingSession,
  PlatformSettings,
} from '../types';

interface QrSessionModalProps {
  booking: Booking;
  property: ParkingProperty | undefined;
  session: ParkingSession | undefined;
  settings: PlatformSettings;
  mode: 'customer' | 'owner';
  onClose: () => void;
}

export function QrSessionModal({
  booking,
  property,
  session,
  settings,
  mode,
  onClose,
}: QrSessionModalProps) {
  const [scanInput, setScanInput] = useState(booking.qrPayload);
  const [cameraActive, setCameraActive] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [simulatedDurationMin, setSimulatedDurationMin] = useState<number>(150); // 2h 30m default test helper
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!session || session.status !== 'active') return;
    const entryMs = new Date(session.entryTime).getTime();
    const updateTimer = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - entryMs) / 1000)));
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [session]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startCameraScanner = async () => {
    setErrorMsg(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Camera access not supported in this browser; use instant QR verification below.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      if (Detector && videoRef.current) {
        const detector = new Detector({ formats: ['qr_code'] });
        const poll = setInterval(async () => {
          if (!videoRef.current || !streamRef.current) {
            clearInterval(poll);
            return;
          }
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              setScanInput(codes[0].rawValue);
              setStatusMessage('QR code detected from camera.');
              streamRef.current.getTracks().forEach((t) => t.stop());
              setCameraActive(false);
              clearInterval(poll);
            }
          } catch {
            // keep scanning
          }
        }, 600);
      }
    } catch {
      setErrorMsg('Camera permission declined or unavailable; verify using the QR pass code below.');
    }
  };

  const handleCheckIn = async () => {
    setErrorMsg(null);
    if (scanInput.trim() !== booking.qrPayload) {
      setErrorMsg('QR payload mismatch. Please scan or enter the exact booking QR pass.');
      return;
    }
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const sessionId = `sess-${booking.id}`;
      await setDoc(doc(db, 'parking_sessions', sessionId), {
        id: sessionId,
        bookingId: booking.id,
        propertyId: booking.propertyId,
        ownerId: booking.ownerId,
        customerId: booking.customerId,
        slotId: booking.slotId,
        entryTime: nowIso,
        extendedHours: 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'bookings', booking.id), {
        status: 'checked_in',
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'parking_slots', booking.slotId), {
        status: 'occupied',
        currentBookingId: booking.id,
        updatedAt: serverTimestamp(),
      });

      await Promise.all([
        dispatchRealtimeAlert({
          bookingId: booking.id,
          recipientId: booking.customerId,
          recipientRole: 'customer',
          eventType: 'session_checked_in',
          title: 'Parking Session Started',
          body: `Checked into ${booking.propertyName} (Bay ${booking.slotCode}). Hourly timer is now active.`,
        }),
        dispatchRealtimeAlert({
          bookingId: booking.id,
          recipientId: booking.ownerId,
          recipientRole: 'owner',
          eventType: 'session_checked_in',
          title: `Vehicle Checked In: ${booking.vehicleNumber}`,
          body: `${booking.customerName} arrived at ${booking.propertyName} (Bay ${booking.slotCode}).`,
        }),
      ]);

      setStatusMessage('Checked in! Parking timer started and bay marked occupied.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to check in.');
    } finally {
      setBusy(false);
    }
  };

  const handleExtendSession = async () => {
    if (!session || session.status !== 'active') return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const newDuration = booking.expectedDurationHours + 1;
      await updateDoc(doc(db, 'parking_sessions', session.id), {
        extendedHours: (session.extendedHours || 0) + 1,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'bookings', booking.id), {
        expectedDurationHours: newDuration,
        updatedAt: serverTimestamp(),
      });

      await Promise.all([
        dispatchRealtimeAlert({
          bookingId: booking.id,
          recipientId: booking.customerId,
          recipientRole: 'customer',
          eventType: 'session_extended',
          title: 'Session Extended (+1 Hour)',
          body: `Your stay at ${booking.propertyName} (Bay ${booking.slotCode}) is extended to ${newDuration}h total.`,
        }),
        dispatchRealtimeAlert({
          bookingId: booking.id,
          recipientId: booking.ownerId,
          recipientRole: 'owner',
          eventType: 'session_extended',
          title: `Stay Extended: Bay ${booking.slotCode}`,
          body: `${booking.vehicleNumber} extended parking at ${booking.propertyName} to ${newDuration}h total.`,
        }),
      ]);

      setStatusMessage(`Extended parking session by +1 hour (now ${newDuration}h total).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to extend session.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckout = async (useSimulatedMinutes = false) => {
    if (!session) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const entryMs = new Date(session.entryTime).getTime();
      const actualMinutes = useSimulatedMinutes
        ? simulatedDurationMin
        : Math.max(1, Math.round((Date.now() - entryMs) / 60000));

      const bill = calculateSessionFinalBilling({
        actualMinutes,
        expectedDurationHours: booking.expectedDurationHours,
        hourlyRate: booking.hourlyRate,
        extraHourRate: property?.extraHourRate ?? booking.hourlyRate,
        gracePeriodMinutes: property?.gracePeriodMinutes ?? 10,
        roundingPolicy: property?.roundingPolicy ?? 'half_hour',
        commissionRate: settings.commissionRate,
        taxRate: settings.taxRate,
      });

      const exitIso = new Date().toISOString();
      await updateDoc(doc(db, 'parking_sessions', session.id), {
        exitTime: exitIso,
        actualMinutes,
        billedHours: bill.billedHours,
        baseCharge: bill.baseCharge,
        extraHourCharge: bill.extraHourCharge,
        finalTotal: bill.finalTotal,
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'bookings', booking.id), {
        status: 'completed',
        finalAmount: bill.finalTotal,
        commissionAmount: bill.commissionAmount,
        ownerEarnings: bill.ownerEarnings,
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'parking_slots', booking.slotId), {
        status: 'available',
        currentBookingId: '',
        heldUntil: '',
        updatedAt: serverTimestamp(),
      });

      await Promise.all([
        dispatchRealtimeAlert({
          bookingId: booking.id,
          recipientId: booking.customerId,
          recipientRole: 'customer',
          eventType: 'session_checked_out',
          title: 'Session Completed · Receipt Ready',
          body: `Checked out from ${booking.propertyName} (${actualMinutes} mins · Billed ${bill.billedHours}h · Final ₹${bill.finalTotal}).`,
        }),
        dispatchRealtimeAlert({
          bookingId: booking.id,
          recipientId: booking.ownerId,
          recipientRole: 'owner',
          eventType: 'session_checked_out',
          title: `Bay ${booking.slotCode} Released`,
          body: `${booking.vehicleNumber} checked out after ${actualMinutes} mins. You earned ₹${bill.ownerEarnings} net.`,
        }),
      ]);

      setStatusMessage(
        `Checkout complete (${actualMinutes} mins · Billed ${bill.billedHours}h · Final ₹${bill.finalTotal}). Bay ${booking.slotCode} released.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete checkout.');
    } finally {
      setBusy(false);
    }
  };

  const formatTimer = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleDownloadFinalReceipt = () => {
    const text = [
      'PARKEASE AI — FINAL SESSION RECEIPT',
      '====================================',
      `Booking ID: ${booking.bookingCode}`,
      `Property: ${booking.propertyName}`,
      `Bay: ${booking.slotCode} | Vehicle: ${booking.vehicleNumber} (${formatVehicleType(booking.vehicleType)})`,
      `Status: ${booking.status.toUpperCase()}`,
      `Entry Time: ${session?.entryTime || booking.arrivalTime}`,
      `Exit Time: ${session?.exitTime || 'Active'}`,
      `Actual Duration: ${session?.actualMinutes ?? booking.expectedDurationHours * 60} mins`,
      `Billed Hours: ${session?.billedHours ?? booking.expectedDurationHours}h`,
      `Final Amount: ₹${session?.finalTotal ?? booking.finalAmount}`,
      '====================================',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ParkEase-Session-${booking.bookingCode}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white text-slate-900 rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200/90 overflow-hidden my-auto">
        <div className="bg-[#060d1b] text-white px-6 py-4.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/10 text-[#10e87b] flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#10e87b] font-semibold">
                {mode === 'owner' ? 'Host Gate Verification' : 'Digital Parking Pass'}
              </p>
              <h3 className="text-base font-bold truncate">
                {booking.bookingCode} · Bay {booking.slotCode}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
              {errorMsg}
            </div>
          )}
          {statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Realistic Digital Ticket Pass */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200/90 overflow-hidden">
            <div className="p-4 flex flex-col sm:flex-row items-center gap-4">
              <div className="p-3 bg-white rounded-2xl border border-slate-200/90 shadow-2xs shrink-0">
                <QRCodeSVG value={booking.qrPayload} size={126} level="M" />
              </div>
              <div className="space-y-1.5 text-sm min-w-0 flex-1 text-center sm:text-left">
                <p className="font-bold text-slate-900 truncate">{booking.propertyName}</p>
                <p className="text-xs text-slate-600">
                  Vehicle <span className="font-mono font-semibold text-slate-900">{booking.vehicleNumber}</span> · Bay{' '}
                  <span className="font-semibold text-slate-900">{booking.slotCode}</span>
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  Rate ₹{booking.hourlyRate}/hr · Booked {booking.expectedDurationHours}h
                </p>
                <p className="text-xs text-slate-500">
                  {property
                    ? `${property.gracePeriodMinutes}m grace · ${formatRoundingPolicy(property.roundingPolicy)}`
                    : '10m grace · Rounded to nearest 30m'}
                </p>
              </div>
            </div>
            <div className="ticket-perforation mx-3" />
            <div className="px-4 py-2.5 flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span>PASS ID: {booking.bookingCode}</span>
              <span className="font-semibold uppercase text-emerald-700">
                {booking.status.replace('_', ' ')}
              </span>
            </div>
          </div>

          {/* Live Camera Scanner Option */}
          {booking.status !== 'completed' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Gate QR Payload Verification
                </label>
                <button
                  type="button"
                  onClick={() => void startCameraScanner()}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Scan with Camera
                </button>
              </div>
              {cameraActive && (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-44 object-cover rounded-xl bg-black"
                />
              )}
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs bg-slate-50 focus:bg-white"
              />
            </div>
          )}

          {/* Active Timer & Actions */}
          {booking.status === 'confirmed' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckIn()}
              className="w-full h-12 rounded-xl bg-[#10e87b] hover:bg-emerald-400 text-[#060d1b] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              {busy ? 'Recording Entry...' : 'Scan QR & Start Parking Session'}
            </button>
          )}

          {booking.status === 'checked_in' && session && session.status === 'active' && (
            <div className="space-y-4">
              <div className="p-4.5 rounded-2xl bg-[#060d1b] text-white flex items-center justify-between shadow-sm">
                <div>
                  <p className="text-xs text-[#10e87b] font-medium">Active Parking Timer</p>
                  <p className="text-3xl font-mono font-bold tabular-nums mt-0.5 tracking-tight">
                    {formatTimer(elapsedSeconds)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleExtendSession()}
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4 text-[#10e87b]" />
                  Extend +1h
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    Test Duration Billing (mins)
                  </span>
                  <input
                    type="number"
                    min={15}
                    max={720}
                    value={simulatedDurationMin}
                    onChange={(e) => setSimulatedDurationMin(Number(e.target.value) || 60)}
                    className="w-20 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono tabular-nums text-right"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCheckout(false)}
                    className="h-11 rounded-xl bg-[#060d1b] hover:bg-[#13223d] text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-[#10e87b]" />
                    Checkout Now (Live)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCheckout(true)}
                    className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs transition-colors cursor-pointer"
                  >
                    Checkout ({simulatedDurationMin}m Demo)
                  </button>
                </div>
              </div>
            </div>
          )}

          {booking.status === 'completed' && (
            <div className="p-4.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-emerald-950">Session Completed</span>
                <span className="text-lg font-extrabold text-emerald-800 tabular-nums">
                  Final: ₹{session?.finalTotal ?? booking.finalAmount}
                </span>
              </div>
              <p className="text-xs text-emerald-800 tabular-nums">
                Actual stay: {session?.actualMinutes ?? booking.expectedDurationHours * 60} mins · Billed:{' '}
                {session?.billedHours ?? booking.expectedDurationHours} hours · Bay released
              </p>
              <button
                type="button"
                onClick={handleDownloadFinalReceipt}
                className="w-full h-11 mt-2 rounded-xl bg-emerald-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-emerald-800 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Final Itemized Receipt
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
