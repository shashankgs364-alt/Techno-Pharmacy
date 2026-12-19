export const FIRST_ADMIN_EMAIL = 'shashankgs364@gmail.com';

export const HOME_CATEGORIES = [
  'Medicines',
  'Baby Care',
  'Personal Care',
  'Women Care',
  'Health & Nutrition',
  'OTC',
  'Vitamins & Supplements',
  'Diabetic Care',
  'Household',
  'Ayurvedic',
  'Devices',
  'Combo Packs',
] as const;

export type HomeCategory = (typeof HOME_CATEGORIES)[number];

export const LEGACY_PRODUCT_CATEGORIES = [
  'Pain & Fever',
  'Cold & Allergy',
  'Antibiotics',
  'Vitamins & Wellness',
  'First Aid',
  'Digestive Care',
  'Skin Care',
  'Chronic Care',
  'Medical Devices',
] as const;

export const PRODUCT_CATEGORIES = [
  ...HOME_CATEGORIES,
  ...LEGACY_PRODUCT_CATEGORIES,
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

const HOME_TO_DB_CATEGORY_MAP: Record<string, string[]> = {
  Medicines: ['Medicines', 'Pain & Fever', 'Cold & Allergy', 'Antibiotics', 'Digestive Care', 'Chronic Care'],
  'Baby Care': ['Baby Care'],
  'Personal Care': ['Personal Care', 'Skin Care'],
  'Women Care': ['Women Care'],
  'Health & Nutrition': ['Health & Nutrition', 'Vitamins & Wellness'],
  OTC: ['OTC', 'Pain & Fever', 'Cold & Allergy', 'First Aid', 'Digestive Care', 'Skin Care'],
  'Vitamins & Supplements': ['Vitamins & Supplements', 'Vitamins & Wellness'],
  'Diabetic Care': ['Diabetic Care', 'Chronic Care'],
  Household: ['Household', 'First Aid'],
  Ayurvedic: ['Ayurvedic'],
  Devices: ['Devices', 'Medical Devices'],
  'Combo Packs': ['Combo Packs'],
};

export function getMatchingFirestoreCategories(selectedCategory: string): string[] {
  if (!selectedCategory || selectedCategory === 'All') return [];
  return HOME_TO_DB_CATEGORY_MAP[selectedCategory] || [selectedCategory];
}

export const CATALOG_PAGE_SIZE = 20;
export const FREE_DELIVERY_THRESHOLD = 35;
export const STANDARD_DELIVERY_FEE = 3.99;
export const MAX_UNIQUE_ORDER_ITEMS = 8;

export const VALIDATION_LIMITS = {
  SKU_MIN: 1,
  SKU_MAX: 64,
  NAME_MIN: 2,
  NAME_MAX: 120,
  BRAND_MAX: 100,
  COMPOSITION_MAX: 250,
  GENERIC_MAX: 120,
  DESCRIPTION_MAX: 1200,
  DOSAGE_MAX: 100,
  MANUFACTURER_MAX: 100,
  PRICE_MAX: 100000,
  STOCK_MAX: 100000,
  URL_MAX: 500,
  SEARCH_TOKENS_MAX: 30,
  PHONE_MIN: 10,
  PHONE_MAX: 10,
  HOUSE_MIN: 1,
  HOUSE_MAX: 120,
  STREET_MIN: 2,
  STREET_MAX: 200,
  AREA_MIN: 2,
  AREA_MAX: 120,
  CITY_MIN: 2,
  CITY_MAX: 80,
  STATE_MIN: 2,
  STATE_MAX: 80,
  PINCODE_MIN: 5,
  PINCODE_MAX: 6,
  POSTAL_MIN: 5,
  POSTAL_MAX: 6,
  NOTES_MAX: 200,
  VEHICLE_MIN: 2,
  VEHICLE_MAX: 30,
  LICENSE_MIN: 3,
  LICENSE_MAX: 40,
} as const;

export type AddressLabel = 'Home' | 'Work' | 'Other';

export interface DeliveryAddress {
  id?: string;
  userId?: string;
  label?: AddressLabel;
  fullName: string;
  phone: string;
  house?: string;
  street: string;
  area?: string;
  city: string;
  state?: string;
  pincode?: string;
  postalCode: string;
  notes: string;
  isDefault?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  sku?: string;
  name: string;
  nameLower?: string;
  brand?: string;
  composition?: string;
  genericName?: string;
  category: ProductCategory;
  description: string;
  dosage?: string;
  manufacturer?: string;
  price: number;
  mrp?: number;
  stock: number;
  requiresPrescription: boolean;
  imageUrl: string;
  active: boolean;
  isSample?: boolean;
  searchTokens?: string[];
  lastOrderId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface FirestoreCartItem {
  id: string;
  userId: string;
  productId: string;
  name: string;
  category?: string;
  price: number;
  mrp?: number;
  stock?: number;
  requiresPrescription: boolean;
  imageUrl: string;
  quantity: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type OrderStatus =
  | 'placed'
  | 'prescription_verified'
  | 'rejected'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PrescriptionStatus = 'not_required' | 'pending' | 'approved' | 'rejected';

export function isOrderDeliveredStatus(rawStatus: unknown): boolean {
  return typeof rawStatus === 'string' && rawStatus.trim().toLowerCase() === 'delivered';
}

export function normalizeOrderStatus(rawStatus: unknown): OrderStatus {
  const cleaned =
    typeof rawStatus === 'string'
      ? rawStatus.trim().toLowerCase().replace(/[\s-]+/g, '_')
      : '';
  switch (cleaned) {
    case 'delivered':
      return 'delivered';
    case 'out_for_delivery':
      return 'out_for_delivery';
    case 'packed':
      return 'packed';
    case 'prescription_verified':
    case 'rx_verified':
    case 'verified':
      return 'prescription_verified';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'rejected':
      return 'rejected';
    case 'placed':
    case 'order_placed':
    case 'pending':
    default:
      return 'placed';
  }
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  requiresPrescription: boolean;
  imageUrl: string;
}

export interface OrderStatusEvent {
  status: OrderStatus;
  at: string;
  byRole: 'customer' | 'admin' | 'rider';
  note: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId?: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  deliveryAddress: DeliveryAddress;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  paymentMethod: 'COD';
  requiresPrescription: boolean;
  hasPrescription?: boolean;
  prescriptionUrl: string;
  prescriptionImage?: string;
  prescriptionImageUrl?: string;
  prescriptionStatus: PrescriptionStatus;
  prescriptionNote: string;
  status: OrderStatus;
  riderId: string;
  riderName: string;
  riderPhone: string;
  deliveryOtp?: string;
  otpVerified?: boolean;
  robotPassword?: string;
  statusHistory: OrderStatusEvent[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const DEFAULT_ROBOT_UNLOCK_PASSWORD = '4021';

export type VehicleType = 'bike' | 'scooter' | 'car' | 'bicycle';
export type RiderStatus = 'pending' | 'approved' | 'rejected';

export interface RiderProfile {
  uid: string;
  email: string;
  displayName: string;
  phone: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenseNumber: string;
  status: RiderStatus;
  reviewedBy?: string;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  phoneE164?: string;
  phoneVerified?: boolean;
  profileCompleted?: boolean;
  defaultAddressId?: string;
  savedAddress?: DeliveryAddress;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Banner {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl: string;
  targetCategory?: string;
  targetBrand?: string;
  sortOrder: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HealthArticle {
  id: string;
  title: string;
  summary: string;
  content?: string;
  imageUrl: string;
  publishedDate: string;
  category?: string;
  published: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PrescriptionRequestStatus =
  | 'pending_callback'
  | 'called_back'
  | 'converted_to_order'
  | 'cancelled';

export interface PrescriptionRequest {
  id: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: DeliveryAddress;
  prescriptionUrl: string;
  notes: string;
  status: PrescriptionRequestStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreSettings {
  supportPhone: string;
  storeName?: string;
  updatedAt?: unknown;
}

export function normalizeTenDigitPhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 10);
}

export function isValidTenDigitPhone(raw: string): boolean {
  return /^[0-9]{10}$/.test(raw.trim());
}

export function isValidPincode(raw: string): boolean {
  return /^[0-9]{5,6}$/.test(raw.trim());
}

export function formatFullAddress(addr: DeliveryAddress): string {
  const lineParts = [addr.house, addr.street, addr.area, addr.city, addr.state]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  const pin = (addr.pincode || addr.postalCode || '').trim();
  const base = lineParts.join(', ');
  return pin ? `${base} - ${pin}` : base;
}

export function isAddressComplete(addr: DeliveryAddress | undefined | null): boolean {
  if (!addr) return false;
  return (
    addr.fullName.trim().length >= VALIDATION_LIMITS.NAME_MIN &&
    isValidTenDigitPhone(addr.phone) &&
    typeof addr.house === 'string' &&
    addr.house.trim().length >= VALIDATION_LIMITS.HOUSE_MIN &&
    addr.street.trim().length >= VALIDATION_LIMITS.STREET_MIN &&
    typeof addr.area === 'string' &&
    addr.area.trim().length >= VALIDATION_LIMITS.AREA_MIN &&
    addr.city.trim().length >= VALIDATION_LIMITS.CITY_MIN &&
    typeof addr.state === 'string' &&
    addr.state.trim().length >= VALIDATION_LIMITS.STATE_MIN &&
    isValidPincode(addr.pincode || addr.postalCode)
  );
}

export function isUserProfileComplete(
  profile: UserProfile | null,
  addresses: DeliveryAddress[]
): boolean {
  if (!profile) return false;
  if (profile.profileCompleted !== true) return false;
  if (!profile.displayName || profile.displayName.trim().length < VALIDATION_LIMITS.NAME_MIN) {
    return false;
  }
  if (!profile.phone || !isValidTenDigitPhone(profile.phone)) return false;
  if (addresses.length > 0) {
    return addresses.some((a) => isAddressComplete(a));
  }
  return isAddressComplete(profile.savedAddress);
}

export function normalizeSku(raw: string): string {
  return raw.trim().toUpperCase();
}

export function skuToDocId(rawSku: string): string {
  const cleaned = rawSku
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) {
    return `sku_${Date.now().toString(36)}`;
  }
  return `sku_${cleaned}`.slice(0, 128);
}

export function buildSearchTokens(fields: {
  name: string;
  brand?: string;
  composition?: string;
  sku?: string;
}): string[] {
  const tokens = new Set<string>();
  const addWordPrefixes = (word: string) => {
    const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (clean.length < 2) return;
    tokens.add(clean.slice(0, 40));
    const maxPrefix = Math.min(clean.length, 8);
    for (let len = 2; len <= maxPrefix; len += 1) {
      tokens.add(clean.slice(0, len));
      if (tokens.size >= VALIDATION_LIMITS.SEARCH_TOKENS_MAX) return;
    }
  };

  if (fields.sku) {
    const skuClean = fields.sku.trim().toLowerCase().slice(0, 40);
    if (skuClean.length >= 2) tokens.add(skuClean);
    const skuAlpha = skuClean.replace(/[^a-z0-9]/g, '');
    if (skuAlpha.length >= 2) tokens.add(skuAlpha);
    for (const part of skuClean.split(/[\s\-_/]+/)) {
      if (tokens.size >= VALIDATION_LIMITS.SEARCH_TOKENS_MAX) break;
      addWordPrefixes(part);
    }
  }

  const combined = `${fields.name} ${fields.brand || ''} ${fields.composition || ''}`;
  for (const part of combined.split(/[\s,+/()\-]+/)) {
    if (tokens.size >= VALIDATION_LIMITS.SEARCH_TOKENS_MAX) break;
    addWordPrefixes(part);
  }

  return Array.from(tokens).slice(0, VALIDATION_LIMITS.SEARCH_TOKENS_MAX);
}

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Math.abs(safe % 1) < 0.005 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function getDiscountPercent(price: number, mrp?: number): number {
  if (typeof mrp !== 'number' || !(mrp > price) || mrp <= 0) return 0;
  return Math.max(1, Math.round(((mrp - price) / mrp) * 100));
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return new Date(ts).toLocaleString();
  }
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? ts : d.toLocaleString();
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return new Date((ts as { seconds: number }).seconds * 1000).toLocaleString();
  }
  return 'Just now';
}
