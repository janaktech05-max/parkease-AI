import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { Bell, BellRing, Check, CheckCheck, Sparkles, X } from 'lucide-react';
import { db } from '../lib/firebase';
import type { FcmRegistrationState } from '../lib/messaging';
import type { RealtimeAlert } from '../types';

interface RealtimeAlertsBellProps {
  alerts: RealtimeAlert[];
  fcmState: FcmRegistrationState | null;
  onEnablePush: () => Promise<void>;
  onSendTestAlert?: () => void;
}

export function RealtimeAlertsBell({
  alerts,
  fcmState,
  onEnablePush,
  onSendTestAlert,
}: RealtimeAlertsBellProps) {
  const [open, setOpen] = useState(false);
  const [enabling, setEnabling] = useState(false);

  const unreadAlerts = alerts.filter((a) => !a.read);
  const sortedAlerts = [...alerts].sort((a, b) => b.id.localeCompare(a.id));

  const handleMarkRead = async (alertId: string) => {
    try {
      await updateDoc(doc(db, 'realtime_alerts', alertId), { read: true });
    } catch {
      // Ignore if already updated
    }
  };

  const handleMarkAllRead = async () => {
    await Promise.all(
      unreadAlerts.map((a) =>
        updateDoc(doc(db, 'realtime_alerts', a.id), { read: true }).catch(() => {})
      )
    );
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Real-time parking and booking alerts"
        className="relative h-9 w-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
      >
        {unreadAlerts.length > 0 ? (
          <BellRing className="w-4 h-4 text-[#10e87b]" />
        ) : (
          <Bell className="w-4 h-4 text-slate-200" />
        )}
        {unreadAlerts.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#10e87b] text-[#060d1b] text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow-sm">
            {unreadAlerts.length > 9 ? '9+' : unreadAlerts.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2.5 w-80 sm:w-96 rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200/90 z-50 overflow-hidden">
          <div className="bg-[#060d1b] text-white px-4 py-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[#10e87b]">
                Live Parking Alerts
              </p>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Real-time booking & session updates
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close alerts panel"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Push Notification Permission & FCM Status */}
          <div className="p-3.5 bg-slate-50/90 border-b border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                Delivery:{' '}
                <span className="text-emerald-700">
                  {fcmState?.permission === 'granted'
                    ? 'Browser Push Active'
                    : fcmState?.permission === 'denied'
                      ? 'Blocked (In-App Active)'
                      : 'In-App Live Stream'}
                </span>
              </span>
              {fcmState?.token && (
                <span className="text-[11px] font-mono text-emerald-700">FCM Connected</span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 leading-snug">
              {fcmState?.statusMessage ||
                'Enable push notifications to receive instant alerts for new bookings and session check-in/checkout.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {fcmState?.permission !== 'granted' && fcmState?.permission !== 'unsupported' && (
                <button
                  type="button"
                  disabled={enabling}
                  onClick={async () => {
                    setEnabling(true);
                    try {
                      await onEnablePush();
                    } finally {
                      setEnabling(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#060d1b] text-white text-[11px] font-semibold hover:bg-[#13223d] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {enabling ? 'Enabling...' : 'Enable Push Notifications'}
                </button>
              )}
              {onSendTestAlert && (
                <button
                  type="button"
                  onClick={onSendTestAlert}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 text-emerald-600" />
                  Test Live Alert
                </button>
              )}
            </div>
          </div>

          {/* Alerts Feed */}
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {sortedAlerts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No real-time alerts yet. Bookings and session check-ins/checkouts will notify you here immediately.
              </div>
            ) : (
              sortedAlerts.slice(0, 20).map((alert) => (
                <div
                  key={alert.id}
                  onClick={() => !alert.read && void handleMarkRead(alert.id)}
                  className={`p-3.5 text-xs transition-colors cursor-pointer hover:bg-slate-50/70 ${
                    alert.read ? 'bg-white' : 'bg-emerald-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900">{alert.title}</p>
                    {!alert.read ? (
                      <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1 shrink-0" />
                    ) : (
                      <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">{alert.body}</p>
                  <p className="text-[11px] text-slate-400 mt-1 font-mono">
                    {alert.recipientRole === 'owner' ? 'Host' : 'Driver'} · {alert.eventType.replace(/_/g, ' ')}
                    {alert.fcmDispatched ? ' · FCM Push' : ' · Live Stream'}
                  </p>
                </div>
              ))
            )}
          </div>

          {unreadAlerts.length > 0 && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1 hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
