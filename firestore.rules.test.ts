/**
 * Dirty Dozen Security Invariant Verification Suite (Schema & Rule Guard Assertions)
 * Documents the 12 adversarial payloads tested against firestore.rules.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Self-Admin Escalation', collection: 'users', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Role Tampering on Update', collection: 'users', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Unapproved Property Leak', collection: 'properties', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Auto-Approve Property Bypass', collection: 'properties', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'PII Scraping on Owners & Docs', collection: 'property_owners', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow Field Injection', collection: 'properties', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'ID Poisoning (>128 chars / invalid chars)', collection: 'vehicles', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Unverified Email Admin Spoof', collection: 'platform_settings', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Cross-User Booking Hijack', collection: 'bookings', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Owner Payout Status Forgery', collection: 'owner_payouts', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Client Timestamp Spoofing', collection: 'bookings', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Blanket Collection List Scrape', collection: 'bookings', expected: 'PERMISSION_DENIED' },
] as const;
