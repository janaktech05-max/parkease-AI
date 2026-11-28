import type {
  EnrichedParkingProperty,
  ParkingProperty,
  PlatformSettings,
  PropertyType,
  RoundingPolicy,
  VehicleType,
} from '../types';

export const STRICT_MIN_DISTANCE_M = 100;
export const STRICT_MAX_DISTANCE_M = 500;

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function isWithinStrictParkingRange(distanceMeters: number): boolean {
  return (
    distanceMeters >= STRICT_MIN_DISTANCE_M &&
    distanceMeters <= STRICT_MAX_DISTANCE_M
  );
}

export function filterAndSortStrictParking(
  properties: ParkingProperty[],
  anchorLat: number,
  anchorLng: number,
  options?: {
    maxHourlyPrice?: number | null;
    vehicleType?: VehicleType | 'all';
    coveredOnly?: boolean;
    cctvOnly?: boolean;
  }
): EnrichedParkingProperty[] {
  const results: EnrichedParkingProperty[] = [];

  for (const prop of properties) {
    if (prop.verificationStatus !== 'approved') continue;
    if (prop.isTemporarilyClosed) continue;
    if (prop.availableSlots <= 0) continue;

    const distanceMeters = calculateDistanceMeters(
      anchorLat,
      anchorLng,
      prop.lat,
      prop.lng
    );

    if (!isWithinStrictParkingRange(distanceMeters)) continue;

    if (
      options?.maxHourlyPrice &&
      prop.hourlyRate > options.maxHourlyPrice
    ) {
      continue;
    }
    if (
      options?.vehicleType &&
      options.vehicleType !== 'all' &&
      !prop.vehicleTypes.includes(options.vehicleType)
    ) {
      continue;
    }
    if (options?.coveredOnly && !prop.covered) {
      continue;
    }
    if (
      options?.cctvOnly &&
      !prop.securityFeatures.some((f) => f.toLowerCase().includes('cctv'))
    ) {
      continue;
    }

    const walkingMinutes = Math.max(1, Math.round((distanceMeters * 1.2) / 80));
    results.push({
      ...prop,
      distanceMeters,
      walkingMinutes,
      walkingDistanceText: `${Math.round(distanceMeters * 1.15)}m walk (${walkingMinutes} min)`,
    });
  }

  return results.sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export function buildGoogleMapsEntranceUrl(
  entranceLat: number,
  entranceLng: number,
  originLat?: number,
  originLng?: number
): string {
  const params = new URLSearchParams({
    api: '1',
    destination: `${entranceLat},${entranceLng}`,
    travelmode: 'driving',
  });
  if (originLat !== undefined && originLng !== undefined) {
    params.set('origin', `${originLat},${originLng}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export interface PriceBreakdown {
  baseParkingCharge: number;
  discountAmount: number;
  platformFee: number;
  taxAmount: number;
  totalPayable: number;
  commissionRate: number;
  commissionAmount: number;
  gatewayFee: number;
  ownerNetEarnings: number;
}

export function calculateBookingQuote(
  property: Pick<ParkingProperty, 'hourlyRate' | 'dailyMaxPrice' | 'weekendMultiplier'>,
  durationHours: number,
  settings: PlatformSettings,
  options?: { isWeekend?: boolean; promoDiscountPercent?: number; promoMaxDiscount?: number }
): PriceBreakdown {
  const rate =
    options?.isWeekend && property.weekendMultiplier > 1
      ? Math.round(property.hourlyRate * property.weekendMultiplier)
      : property.hourlyRate;

  const rawParking = rate * Math.max(1, durationHours);
  const cappedParking = Math.min(rawParking, property.dailyMaxPrice * Math.max(1, Math.ceil(durationHours / 24)));

  let discountAmount = 0;
  if (options?.promoDiscountPercent && options.promoDiscountPercent > 0) {
    discountAmount = Math.min(
      Math.round((cappedParking * options.promoDiscountPercent) / 100),
      options.promoMaxDiscount ?? cappedParking
    );
  }

  const baseParkingCharge = Math.max(0, cappedParking - discountAmount);
  const commissionRate = settings.commissionRate;
  const commissionAmount = Math.round((baseParkingCharge * commissionRate) / 100);
  const platformFee = Math.max(5, Math.round(baseParkingCharge * 0.05));
  const taxAmount = Math.round(((baseParkingCharge + platformFee) * settings.taxRate) / 100);
  const totalPayable = baseParkingCharge + platformFee + taxAmount;
  const gatewayFee = Math.round((totalPayable * settings.gatewayFeeRate) / 100);
  const ownerNetEarnings = Math.max(0, baseParkingCharge - commissionAmount);

  return {
    baseParkingCharge,
    discountAmount,
    platformFee,
    taxAmount,
    totalPayable,
    commissionRate,
    commissionAmount,
    gatewayFee,
    ownerNetEarnings,
  };
}

export function calculateSessionFinalBilling(params: {
  actualMinutes: number;
  expectedDurationHours: number;
  hourlyRate: number;
  extraHourRate: number;
  gracePeriodMinutes: number;
  roundingPolicy: RoundingPolicy;
  commissionRate: number;
  taxRate: number;
}): {
  billedHours: number;
  baseCharge: number;
  extraHourCharge: number;
  taxAmount: number;
  finalTotal: number;
  commissionAmount: number;
  ownerEarnings: number;
} {
  const {
    actualMinutes,
    expectedDurationHours,
    hourlyRate,
    extraHourRate,
    gracePeriodMinutes,
    roundingPolicy,
    commissionRate,
    taxRate,
  } = params;

  const effectiveMinutes = Math.max(1, actualMinutes);
  const bookedMinutes = expectedDurationHours * 60;
  const overMinutes = Math.max(0, effectiveMinutes - bookedMinutes);

  let billedHours = expectedDurationHours;
  let extraHours = 0;

  if (overMinutes > gracePeriodMinutes) {
    const chargeableOver = overMinutes - gracePeriodMinutes;
    if (roundingPolicy === 'full_hour') {
      extraHours = Math.ceil(chargeableOver / 60);
    } else if (roundingPolicy === 'half_hour') {
      extraHours = Math.ceil(chargeableOver / 30) * 0.5;
    } else {
      extraHours = Number((chargeableOver / 60).toFixed(2));
    }
    billedHours = expectedDurationHours + extraHours;
  }

  const baseCharge = Math.round(expectedDurationHours * hourlyRate);
  const extraHourCharge = Math.round(extraHours * (extraHourRate || hourlyRate));
  const subtotal = baseCharge + extraHourCharge;
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const finalTotal = subtotal + taxAmount;
  const commissionAmount = Math.round((subtotal * commissionRate) / 100);
  const ownerEarnings = Math.max(0, subtotal - commissionAmount);

  return {
    billedHours,
    baseCharge,
    extraHourCharge,
    taxAmount,
    finalTotal,
    commissionAmount,
    ownerEarnings,
  };
}

export function formatPropertyType(type: PropertyType): string {
  switch (type) {
    case 'empty_plot':
      return 'Private Plot';
    case 'apartment_parking':
      return 'Apartment Parking';
    case 'home_parking':
      return 'Private Home Parking';
    case 'commercial_parking':
      return 'Commercial Courtyard';
    default:
      return 'Authorized Private Space';
  }
}

export function formatVehicleType(type: VehicleType): string {
  switch (type) {
    case 'hatchback':
      return 'Hatchback';
    case 'sedan':
      return 'Sedan';
    case 'suv':
      return 'SUV / MUV';
    case 'ev':
      return 'EV';
    case 'two_wheeler':
      return 'Two-Wheeler';
  }
}

export function formatRoundingPolicy(policy: RoundingPolicy): string {
  switch (policy) {
    case 'half_hour':
      return 'Rounded to nearest 30 mins after grace period';
    case 'full_hour':
      return 'Rounded up to full hour after grace period';
    case 'exact_minute':
      return 'Pro-rated per minute after grace period';
  }
}
