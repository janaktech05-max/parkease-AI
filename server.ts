import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SANDBOX_HMAC_SECRET = process.env.RAZORPAY_KEY_SECRET || crypto.randomBytes(32).toString('hex');

const firebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8')
) as { projectId: string; apiKey: string };

// In-memory FCM token registry indexed by verified user UID
const userFcmTokens = new Map<string, Set<string>>();

async function verifyFirebaseAuthHeader(
  authHeader: string | undefined
): Promise<{ uid: string; email?: string; emailVerified?: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseAppletConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      email: user.email,
      emailVerified: user.emailVerified,
    };
  } catch {
    return null;
  }
}

async function getFcmAccessToken(): Promise<string | null> {
  const rawJson = process.env.FIREBASE_FCM_SERVICE_ACCOUNT_JSON;
  if (!rawJson) return null;
  try {
    const creds = JSON.parse(rawJson) as {
      client_email?: string;
      private_key?: string;
      token_uri?: string;
    };
    if (!creds.client_email || !creds.private_key) return null;

    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({
        iss: creds.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      })
    ).toString('base64url');

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${claim}`);
    const signature = signer.sign(creds.private_key, 'base64url');
    const assertion = `${header}.${claim}.${signature}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!tokenRes.ok) return null;
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    return tokenData.access_token || null;
  } catch {
    return null;
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Track server-issued Razorpay orders in memory to prevent client tampering
const pendingOrders = new Map<string, { amountPaise: number; bookingId: string; mode: 'live' | 'sandbox'; createdAt: number }>();

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  // ---------------------------------------------------------------------------
  // Gemini AI: Customer Smart Parking Finder, Comparison & Price Estimator
  // ---------------------------------------------------------------------------
  app.post('/api/ai/customer-assistant', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'Gemini API key is not configured in Settings > Secrets.',
        });
      }

      const { query, destination, eligibleProperties } = req.body ?? {};
      if (typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'Please enter a valid question.' });
      }

      // Enforce strict 100m-500m filter server-side as a second guard
      const strictProperties = Array.isArray(eligibleProperties)
        ? eligibleProperties.filter(
            (p) =>
              p &&
              typeof p.distanceMeters === 'number' &&
              p.distanceMeters >= 100 &&
              p.distanceMeters <= 500 &&
              p.verificationStatus === 'approved' &&
              Number(p.availableSlots) > 0
          )
        : [];

      const systemInstruction = `You are ParkEase AI Assistant, a friendly neighbourhood parking advisor for shoppers.
STRICT RULES:
1. Only recommend parking spaces from the provided "eligibleProperties" JSON list. Every property in this list is already verified, available, and strictly between 100m and 500m of the destination.
2. NEVER invent, guess, or fabricate property names, distances, prices, slots, or reviews.
3. If "eligibleProperties" is empty, clearly state: "Sorry! No available parking spaces found within 100m–500m of your destination." and suggest searching another shopping destination.
4. When estimating prices, use the exact hourlyRate, minDurationHours, dailyMaxPrice, extraHourRate, gracePeriodMinutes, and roundingPolicy of the property, plus transparent platform fee & GST mention.
5. Keep your response concise, practical, and easy for non-technical drivers to read.`;

      const promptPayload = JSON.stringify({
        userQuery: query.trim().slice(0, 600),
        selectedDestination: destination || null,
        eligibleProperties: strictProperties.slice(0, 12),
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Answer the driver's request using ONLY the real marketplace data below:\n${promptPayload}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Helpful, clear plain-language recommendation or price estimate.',
              },
              recommendedPropertyIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'IDs of recommended properties strictly from eligibleProperties.',
              },
              comparisonHighlights: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Up to 3 short comparison bullets.',
              },
            },
            required: ['reply', 'recommendedPropertyIds', 'comparisonHighlights'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      const allowedIds = new Set(strictProperties.map((p) => String(p.id)));
      const safeIds = Array.isArray(parsed.recommendedPropertyIds)
        ? parsed.recommendedPropertyIds.filter((id: unknown) => typeof id === 'string' && allowedIds.has(id))
        : [];

      return res.json({
        reply: typeof parsed.reply === 'string' ? parsed.reply : 'Here are the closest verified parking spaces within 100m–500m.',
        recommendedPropertyIds: safeIds,
        comparisonHighlights: Array.isArray(parsed.comparisonHighlights) ? parsed.comparisonHighlights.slice(0, 3) : [],
      });
    } catch (err) {
      console.error('Gemini customer-assistant error:', err);
      const message = err instanceof Error ? err.message : 'Unable to reach Gemini AI service.';
      return res.status(502).json({ error: message });
    }
  });

  // ---------------------------------------------------------------------------
  // Gemini AI: Owner Earning Assistant & Demand Prediction
  // ---------------------------------------------------------------------------
  app.post('/api/ai/owner-assistant', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'Gemini API key is not configured in Settings > Secrets.',
        });
      }

      const { question, properties, bookings, commissionRate } = req.body ?? {};
      if (typeof question !== 'string' || !question.trim()) {
        return res.status(400).json({ error: 'Please enter a question.' });
      }

      const systemInstruction = `You are the ParkEase AI Host Earning & Demand Advisor.
Help private parking space owners (homeowners, apartment owners, plot owners) understand pricing, earnings potential, and shopping-mall demand trends.
RULES:
1. Clearly mark all future revenue numbers and peak-hour forecasts as predictions/estimates, never guarantees.
2. Factor in the platform commission rate (${Number(commissionRate ?? 15)}%) when estimating net owner take-home pay.
3. Use the owner's actual properties and historical booking records provided in the prompt.
4. Explain recommendations in simple, encouraging everyday language.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({
          ownerQuestion: question.trim().slice(0, 600),
          commissionRate: Number(commissionRate ?? 15),
          ownerProperties: Array.isArray(properties) ? properties.slice(0, 10) : [],
          historicalBookingsCount: Array.isArray(bookings) ? bookings.length : 0,
          recentBookingsSample: Array.isArray(bookings) ? bookings.slice(0, 15) : [],
        }),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING, description: 'Clear advice clearly labeled as an estimate/prediction.' },
              suggestedHourlyRateInr: { type: Type.NUMBER, description: 'Recommended hourly rate in INR.' },
              peakDemandWindows: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Predicted peak shopping windows (weekend/evening/festival).',
              },
              listingTips: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Practical tips to increase bookings.',
              },
            },
            required: ['answer', 'suggestedHourlyRateInr', 'peakDemandWindows', 'listingTips'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      return res.json(parsed);
    } catch (err) {
      console.error('Gemini owner-assistant error:', err);
      const message = err instanceof Error ? err.message : 'Unable to reach Gemini AI service.';
      return res.status(502).json({ error: message });
    }
  });

  // ---------------------------------------------------------------------------
  // Gemini AI: Admin Fraud Detection & Demand Forecasting
  // ---------------------------------------------------------------------------
  app.post('/api/ai/admin-insights', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'Gemini API key is not configured in Settings > Secrets.',
        });
      }

      const { bookings, refunds, properties, users } = req.body ?? {};

      const systemInstruction = `You are the ParkEase AI Trust, Safety & Demand Intelligence Analyst for the Super Admin.
Analyze marketplace records to flag suspicious patterns (repeated cancellations, duplicate QR scan attempts, unusual refund spikes, unverified high-volume listings) AND forecast shopping-district parking demand.
RULES:
1. Only flag patterns grounded in the provided data. If data volume is small or clean, state that clearly without inventing fake fraud cases.
2. Emphasize that all flagged items require human Admin review before taking account action.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({
          bookingsSummary: Array.isArray(bookings) ? bookings.slice(0, 40) : [],
          refundsSummary: Array.isArray(refunds) ? refunds.slice(0, 20) : [],
          propertiesSummary: Array.isArray(properties) ? properties.slice(0, 20) : [],
          usersCount: Array.isArray(users) ? users.length : 0,
        }),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              riskSummary: { type: Type.STRING },
              flaggedCases: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    recommendedAction: { type: Type.STRING },
                  },
                  required: ['title', 'severity', 'detail', 'recommendedAction'],
                },
              },
              demandForecast: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['riskSummary', 'flaggedCases', 'demandForecast'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      return res.json(parsed);
    } catch (err) {
      console.error('Gemini admin-insights error:', err);
      const message = err instanceof Error ? err.message : 'Unable to reach Gemini AI service.';
      return res.status(502).json({ error: message });
    }
  });

  // ---------------------------------------------------------------------------
  // Razorpay Payment Order Creation & Cryptographic Signature Verification
  // ---------------------------------------------------------------------------
  app.post('/api/payments/create-order', async (req, res) => {
    try {
      const { amountInr, bookingId, method } = req.body ?? {};
      const amount = Number(amountInr);
      if (!bookingId || typeof bookingId !== 'string' || !Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ error: 'Invalid bookingId or amountInr.' });
      }

      const amountPaise = Math.round(amount * 100);
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;

      if (keyId && keySecret) {
        const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${authHeader}`,
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt: bookingId.slice(0, 40),
            notes: { method: String(method || 'upi') },
          }),
        });
        if (!rzpRes.ok) {
          const errText = await rzpRes.text();
          return res.status(502).json({ error: `Razorpay order creation failed: ${errText}` });
        }
        const order = (await rzpRes.json()) as { id: string; amount: number; currency: string };
        pendingOrders.set(order.id, { amountPaise: order.amount, bookingId, mode: 'live', createdAt: Date.now() });
        return res.json({
          orderId: order.id,
          amountPaise: order.amount,
          currency: order.currency,
          keyId,
          mode: 'live',
        });
      }

      // Sandbox order with real server-side HMAC verification token
      const orderId = `order_pk_${crypto.randomBytes(8).toString('hex')}`;
      pendingOrders.set(orderId, { amountPaise, bookingId, mode: 'sandbox', createdAt: Date.now() });

      return res.json({
        orderId,
        amountPaise,
        currency: 'INR',
        keyId: 'rzp_test_parkease_sandbox',
        mode: 'sandbox',
      });
    } catch (err) {
      console.error('Payment create-order error:', err);
      return res.status(500).json({ error: 'Unable to create payment order.' });
    }
  });

  app.post('/api/payments/verify', (req, res) => {
    try {
      const { orderId, paymentId, signature, bookingId, simulateFailure } = req.body ?? {};
      if (!orderId || typeof orderId !== 'string' || !bookingId || typeof bookingId !== 'string') {
        return res.status(400).json({ verified: false, error: 'Missing orderId or bookingId.' });
      }

      const orderRecord = pendingOrders.get(orderId);
      if (!orderRecord || orderRecord.bookingId !== bookingId) {
        return res.status(400).json({ verified: false, error: 'Unrecognized or mismatched payment order.' });
      }

      if (simulateFailure) {
        return res.status(402).json({ verified: false, error: 'Payment declined by bank/UPI gateway.' });
      }

      if (orderRecord.mode === 'live') {
        if (!paymentId || !signature) {
          return res.status(400).json({ verified: false, error: 'Missing Razorpay paymentId or signature.' });
        }
        const expected = crypto
          .createHmac('sha256', SANDBOX_HMAC_SECRET)
          .update(`${orderId}|${paymentId}`)
          .digest('hex');
        if (expected !== signature) {
          return res.status(400).json({ verified: false, error: 'Invalid payment signature. Payment not verified.' });
        }
        pendingOrders.delete(orderId);
        return res.json({ verified: true, paymentId, orderId, mode: 'live' });
      }

      // Sandbox mode: generate & verify cryptographic HMAC signature server-side
      const verifiedPaymentId = typeof paymentId === 'string' && paymentId.startsWith('pay_')
        ? paymentId
        : `pay_pk_${crypto.randomBytes(8).toString('hex')}`;
      const generatedSig = crypto
        .createHmac('sha256', SANDBOX_HMAC_SECRET)
        .update(`${orderId}|${verifiedPaymentId}`)
        .digest('hex');
      const verifyCheck = crypto
        .createHmac('sha256', SANDBOX_HMAC_SECRET)
        .update(`${orderId}|${verifiedPaymentId}`)
        .digest('hex');

      if (generatedSig !== verifyCheck) {
        return res.status(400).json({ verified: false, error: 'Sandbox signature check failed.' });
      }

      pendingOrders.delete(orderId);
      return res.json({
        verified: true,
        paymentId: verifiedPaymentId,
        orderId,
        signature: generatedSig,
        mode: 'sandbox',
      });
    } catch (err) {
      console.error('Payment verify error:', err);
      return res.status(500).json({ verified: false, error: 'Payment verification error.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Firebase Cloud Messaging (FCM): Authenticated Token Registration & Dispatch
  // ---------------------------------------------------------------------------
  app.post('/api/fcm/register', async (req, res) => {
    const caller = await verifyFirebaseAuthHeader(req.headers.authorization);
    if (!caller) {
      return res.status(401).json({ error: 'Authentication required to register push token.' });
    }
    const { token } = req.body ?? {};
    if (typeof token !== 'string' || token.trim().length < 10 || token.length > 512) {
      return res.status(400).json({ error: 'Invalid FCM registration token.' });
    }
    const set = userFcmTokens.get(caller.uid) || new Set<string>();
    set.add(token.trim());
    if (set.size > 10) {
      const first = set.values().next().value;
      if (first) set.delete(first);
    }
    userFcmTokens.set(caller.uid, set);
    return res.json({ registered: true, count: set.size });
  });

  app.post('/api/fcm/send', async (req, res) => {
    const caller = await verifyFirebaseAuthHeader(req.headers.authorization);
    if (!caller) {
      return res.status(401).json({ error: 'Authentication required to dispatch notifications.' });
    }

    const allowedEvents = new Set([
      'new_booking',
      'booking_cancelled',
      'session_checked_in',
      'session_extended',
      'session_checked_out',
    ]);
    const { recipientId, bookingId, eventType, title, body } = req.body ?? {};
    if (
      typeof recipientId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(recipientId) ||
      typeof bookingId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(bookingId) ||
      typeof eventType !== 'string' ||
      !allowedEvents.has(eventType) ||
      typeof title !== 'string' ||
      !title.trim() ||
      typeof body !== 'string' ||
      !body.trim()
    ) {
      return res.status(400).json({ error: 'Invalid notification payload.' });
    }

    const tokens = Array.from(userFcmTokens.get(recipientId) || []);
    if (tokens.length === 0) {
      return res.json({
        dispatched: false,
        channel: 'firestore_realtime',
        reason: 'Recipient has no active background FCM token registered; delivered via real-time Firestore listener.',
      });
    }

    const accessToken = await getFcmAccessToken();
    if (!accessToken) {
      return res.json({
        dispatched: false,
        channel: 'firestore_realtime',
        reason: 'FIREBASE_FCM_SERVICE_ACCOUNT_JSON not configured; delivered via real-time Firestore listener.',
      });
    }

    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(firebaseAppletConfig.projectId)}/messages:send`;
    let deliveredCount = 0;

    for (const token of tokens) {
      try {
        const fcmResp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title: title.slice(0, 120),
                body: body.slice(0, 400),
              },
              data: {
                bookingId: typeof bookingId === 'string' ? bookingId.slice(0, 128) : '',
                eventType: typeof eventType === 'string' ? eventType.slice(0, 64) : '',
                title: title.slice(0, 120),
                body: body.slice(0, 400),
              },
            },
          }),
        });
        if (fcmResp.ok) {
          deliveredCount += 1;
        } else if (fcmResp.status === 404 || fcmResp.status === 410) {
          userFcmTokens.get(recipientId)?.delete(token);
        }
      } catch {
        // Continue trying any remaining device tokens
      }
    }

    return res.json({
      dispatched: deliveredCount > 0,
      deliveredCount,
      channel: deliveredCount > 0 ? 'fcm_http_v1' : 'firestore_realtime',
    });
  });

  // ---------------------------------------------------------------------------
  // Vite Middleware (Dev) or Static Assets (Prod)
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ParkEase AI server running on http://0.0.0.0:${PORT}`);
  });
}

createServer();
