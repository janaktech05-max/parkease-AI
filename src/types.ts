export type UserRole = 'customer' | 'owner' | 'admin';

export type VehicleType = 'hatchback' | 'sedan' | 'suv' | 'ev' | 'two_wheeler';

export type PropertyType =
  | 'empty_plot'
  | 'apartment_parking'
  | 'home_parking'
  | 'commercial_parking'
  | 'other_private';

export type RoundingPolicy = 'half_hour' | 'full_hour' | 'exact_minute';

export type VerificationStatus = 'pending' | 'approved' | 'rejected';

export type DestinationCategory =
  | 'mall'
  | 'shopping_centre'
  | 'supermarket'
  | 'cinema'
  | 'shopping_area';

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: 'active' | 'suspended';
  favorites?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PropertyOwner {
  ownerId: string;
  fullName: string;
  phone: string;
  email: string;
  address: string;
  payoutMethod: 'upi' | 'bank';
  payoutHandle: string;
  kycStatus: 'pending' | 'verified' | 'rejected';
  legalComplianceAccepted: boolean;
  verifiedBadge: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShoppingDestination {
  id: string;
  name: string;
  category: DestinationCategory;
  area: string;
  city: string;
  lat: number;
  lng: number;
  isSampleData: boolean;
}

export interface ParkingProperty {
  id: string;
  ownerId: string;
  ownerAlias: string;
  name: string;
  propertyType: PropertyType;
  address: string;
  lat: number;
  lng: number;
  entranceLat: number;
  entranceLng: number;
  nearbyDestinationId: string;
  nearbyDestinationName: string;
  photoUrls: string[];
  totalSlots: number;
  availableSlots: number;
  vehicleTypes: VehicleType[];
  hourlyRate: number;
  minDurationHours: number;
  dailyMaxPrice: number;
  overnightPrice: number;
  weekendMultiplier: number;
  extraHourRate: number;
  gracePeriodMinutes: number;
  roundingPolicy: RoundingPolicy;
  availableDays: string[];
  openTime: string;
  closeTime: string;
  isTemporarilyClosed: boolean;
  covered: boolean;
  securityFeatures: string[];
  legalPermissionConfirmed: boolean;
  safetyChecklistCompleted: boolean;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
  ratingAvg: number;
  reviewCount: number;
  isSampleData: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EnrichedParkingProperty extends ParkingProperty {
  distanceMeters: number;
  walkingMinutes: number;
  walkingDistanceText: string;
}

export interface ParkingSlot {
  id: string;
  propertyId: string;
  ownerId: string;
  slotCode: string;
  vehicleType: VehicleType;
  status: 'available' | 'held' | 'occupied' | 'maintenance';
  currentBookingId?: string;
  heldUntil?: string;
  updatedAt?: unknown;
}

export type BookingStatus =
  | 'held'
  | 'confirmed'
  | 'checked_in'
  | 'completed'
  | 'cancelled'
  | 'refunded';

export interface Booking {
  id: string;
  bookingCode: string;
  customerId: string;
  customerName: string;
  propertyId: string;
  propertyName: string;
  ownerId: string;
  slotId: string;
  slotCode: string;
  vehicleId?: string;
  vehicleNumber: string;
  vehicleType: VehicleType;
  arrivalTime: string;
  expectedDurationHours: number;
  hourlyRate: number;
  estimatedParkingCharge: number;
  platformFee: number;
  taxAmount: number;
  totalEstimatedAmount: number;
  finalAmount: number;
  commissionRate: number;
  commissionAmount: number;
  ownerEarnings: number;
  status: BookingStatus;
  paymentStatus: 'pending' | 'paid' | 'refunded';
  qrPayload: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ParkingSession {
  id: string;
  bookingId: string;
  propertyId: string;
  ownerId: string;
  customerId: string;
  slotId: string;
  entryTime: string;
  exitTime?: string;
  extendedHours: number;
  actualMinutes?: number;
  billedHours?: number;
  baseCharge?: number;
  extraHourCharge?: number;
  finalTotal?: number;
  status: 'active' | 'completed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Vehicle {
  id: string;
  userId: string;
  label: string;
  plateNumber: string;
  vehicleType: VehicleType;
  createdAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  customerId: string;
  ownerId: string;
  amount: number;
  method: 'upi' | 'card' | 'netbanking' | 'wallet';
  gateway: 'razorpay';
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  verified: boolean;
  status: 'created' | 'verified' | 'failed' | 'refunded';
  createdAt?: unknown;
}

export interface CommissionRecord {
  id: string;
  bookingId: string;
  paymentId: string;
  propertyId: string;
  ownerId: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  taxAmount: number;
  gatewayFee: number;
  ownerNetAmount: number;
  createdAt?: unknown;
}

export interface OwnerPayout {
  id: string;
  ownerId: string;
  amount: number;
  payoutMethod: 'upi' | 'bank';
  payoutHandle: string;
  status: 'requested' | 'processing' | 'paid' | 'rejected';
  referenceId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RefundRecord {
  id: string;
  bookingId: string;
  paymentId?: string;
  customerId: string;
  amount: number;
  reason: string;
  status: 'requested' | 'approved' | 'processed' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Review {
  id: string;
  propertyId: string;
  bookingId: string;
  customerId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt?: unknown;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: 'booking' | 'session' | 'payment' | 'payout' | 'property' | 'system';
  read: boolean;
  createdAt?: unknown;
}

export interface SupportTicket {
  id: string;
  userId: string;
  targetId?: string;
  type: 'complaint' | 'report_listing' | 'lost_vehicle' | 'owner_message';
  subject: string;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Promotion {
  id: string;
  code: string;
  title: string;
  discountPercent: number;
  maxDiscount: number;
  active: boolean;
  validUntil: string;
  createdAt?: unknown;
}

export interface VerificationDocument {
  id: string;
  ownerId: string;
  propertyId: string;
  docType: 'government_id' | 'ownership_proof' | 'noc_permission' | 'safety_photo';
  fileName: string;
  summaryNote?: string;
  status: 'pending' | 'verified' | 'rejected';
  createdAt?: unknown;
}

export interface PlatformSettings {
  commissionRate: number;
  taxRate: number;
  gatewayFeeRate: number;
  updatedAt?: unknown;
}

export interface FcmDeviceToken {
  id: string;
  userId: string;
  role: UserRole;
  token: string;
  platform: 'web';
  status: 'active' | 'revoked';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RealtimeAlertEventType =
  | 'new_booking'
  | 'booking_cancelled'
  | 'session_checked_in'
  | 'session_extended'
  | 'session_checked_out';

export interface RealtimeAlert {
  id: string;
  bookingId: string;
  senderId: string;
  recipientId: string;
  recipientRole: 'customer' | 'owner';
  eventType: RealtimeAlertEventType;
  title: string;
  body: string;
  read: boolean;
  fcmDispatched: boolean;
  createdAt?: unknown;
}
