# ParkEase AI — Security Specification & Dirty Dozen Invariants

## 1. Core Data Invariants
1. **Approved-Only Public Visibility**: Unapproved (`pending` or `rejected`) private parking properties must never be readable by customers or unauthenticated visitors; only the owning host (`ownerId == request.auth.uid`) or a verified admin (`isAdmin()`) may read them.
2. **PII & Document Isolation**: Personal phone numbers, addresses, bank/UPI handles (`property_owners`), government IDs/ownership deeds (`verification_documents`), user emails (`users`), and financial records (`payments`, `commissions`, `owner_payouts`, `refunds`) are strictly restricted to the owning user or an admin.
3. **No Self-Assigned Privilege Escalation**: A user creating their profile in `/users/{uid}` may only assign `role` as `'customer'` or `'owner'` (never `'admin'`), and may never mutate `role` or `status` on update.
4. **Immutable Ownership & Timestamps**: `ownerId`, `customerId`, `userId`, and `createdAt` cannot be modified after creation. All `createdAt` and `updatedAt` timestamps must match `request.time` (server timestamps).
5. **Booking & Payment Integrity**: Bookings can only be created by the authenticated `customerId` for an existing property and slot; payment verification status (`verified: true`) and refund approvals cannot be forged by unauthenticated users, and completed/refunded bookings lock against arbitrary customer mutation.
6. **Bounded Arrays & Safe IDs**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string and array has explicit `.size()` bounds.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Self-Admin Escalation**: Creating `/users/attacker` with `role: "admin"` from a non-admin account.
2. **Role Tampering on Update**: Updating own `/users/{uid}` document to change `role` from `"customer"` to `"admin"` or `status` from `"active"` to `"suspended"`.
3. **Unapproved Property Leak**: Customer querying `/properties` with `where("verificationStatus", "==", "pending")` or reading another owner's pending property.
4. **Auto-Approve Property Bypass**: Owner creating a `/properties/{id}` with `verificationStatus: "approved"` directly without admin approval.
5. **PII Scraping**: Signed-in customer attempting `get` or `list` on `/property_owners` or `/verification_documents` belonging to another owner.
6. **Shadow Field Injection**: Updating `/properties/{id}` with an undocumented ghost field `isVerified: true` or `ratingAvg: 5.0`.
7. **ID Poisoning**: Creating `/vehicles/../../etc/passwd` or a 250-character document ID.
8. **Spoofed Email Admin Claim**: Accessing admin routes with a token whose `email` is the admin email but `email_verified` is `false`.
9. **Double/Cross-User Booking Hijack**: Creating a `/bookings/{id}` where `customerId` is set to another user's UID.
10. **Payout Forgery**: Owner updating their own `/owner_payouts/{id}` document status from `"requested"` to `"paid"`.
11. **Timestamp Spoofing**: Creating a booking or review with a backdated client timestamp instead of `serverTimestamp()` (`request.time`).
12. **Blanket Query Scraping**: Querying `/bookings` or `/notifications` without a `customerId`/`ownerId`/`userId` filter matching `request.auth.uid`.
