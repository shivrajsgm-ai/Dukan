export type UserRole = 'customer' | 'shopkeeper' | 'super_admin';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'ready_for_delivery'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'esewa' | 'khalti' | 'cod';

export type PaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refund_required'
  | 'refunded';

export type PaymentTxStatus =
  | 'initiated'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'tampered'
  | 'amount_mismatch'
  | 'expired'
  | 'refund_required';

export type GatewayMode = 'live' | 'sandbox';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  shopId?: string;
  phone?: string;
  city?: string;
  status: 'active' | 'suspended';
  consentAiMemory: boolean;
  preferences: {
    language: 'auto' | 'en' | 'ne' | 'roman_ne';
    preferredCategories: string[];
    budgetCeilingNpr?: number;
  };
  createdAt: string;
}

export interface Shop {
  id: string;
  publicQrToken: string;
  feedbackQrToken: string;
  ownerId: string;
  name: string;
  category: 'Grocery' | 'Clothing' | 'Electronics' | 'Mobile Accessories' | 'General';
  city: string;
  province: string;
  address: string;
  phone: string;
  description: string;
  heroImage: string;
  status: 'active' | 'suspended';
  subscriptionTier: 'Free' | 'Growth' | 'Pro';
  deliveryFeeNpr: number;
  freeDeliveryThresholdNpr: number;
  paymentSettings: {
    esewaEnabled: boolean;
    khaltiEnabled: boolean;
    codEnabled: boolean;
  };
  rating: number;
  createdAt: string;
}

export interface Product {
  id: string;
  shopId: string;
  name: string;
  sku: string;
  category: string;
  description: string;
  imageUrl: string;
  priceNpr: number;
  discountPriceNpr?: number;
  stock: number;
  lowStockThreshold: number;
  available: boolean;
  tags: string[];
  soldCount: number;
  updatedAt: string;
}

export interface OrderItem {
  productId: string;
  name: string;
  sku: string;
  unitPriceNpr: number;
  quantity: number;
  lineTotalNpr: number;
}

export interface OrderTimelineEvent {
  status: string;
  note: string;
  timestamp: string;
  actor: string;
}

export interface Order {
  id: string;
  trackingId: string;
  shopId: string;
  customerId: string;
  customerDetails: {
    name: string;
    phone: string;
    city: string;
    address: string;
    notes?: string;
  };
  items: OrderItem[];
  subtotalNpr: number;
  deliveryFeeNpr: number;
  totalNpr: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentTransactionId?: string;
  gatewayRefId?: string;
  timeline: OrderTimelineEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentTransaction {
  id: string;
  orderId: string;
  trackingId: string;
  shopId: string;
  customerId: string;
  gateway: PaymentMethod;
  mode: GatewayMode;
  amountNpr: number;
  amountPaisa: number;
  transactionUuid: string;
  pidx?: string;
  gatewayRefId?: string;
  status: PaymentTxStatus;
  signatureVerified: boolean;
  serverVerified: boolean;
  verificationTokenHash?: string;
  errorCode?: string;
  errorMessage?: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
}

export interface Campaign {
  id: string;
  shopId: string;
  title: string;
  occasion: string;
  channel: 'Facebook' | 'Instagram' | 'TikTok' | 'WhatsApp / SMS' | 'In-Store Banner';
  language: 'en' | 'ne' | 'roman_ne' | 'mixed';
  tone: 'Warm Local' | 'Festive' | 'Direct Offer' | 'Minimal Editorial';
  headline: string;
  bodyCopy: string;
  offerSummary: string;
  status: 'draft' | 'active' | 'completed';
  createdAt: string;
}

export type FeedbackCategory =
  | 'Product quality'
  | 'Pricing'
  | 'Customer service'
  | 'Delivery'
  | 'Availability'
  | 'Other';

export interface Feedback {
  id: string;
  shopId: string;
  orderId?: string;
  customerId?: string;
  customerName: string;
  rating: number;
  type: 'feedback' | 'product_complaint' | 'service_complaint' | 'suggestion';
  message: string;
  aiCategory: FeedbackCategory;
  aiSentiment: 'positive' | 'neutral' | 'negative';
  aiSummary?: string;
  createdAt: string;
}

export interface InventoryLog {
  id: string;
  shopId: string;
  productId: string;
  productName: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  actor: string;
  timestamp: string;
}

export interface CompetitorObservation {
  id: string;
  shopId: string;
  competitorName: string;
  sourceLabel: string;
  productName: string;
  advertisedPriceNpr: number;
  publicPromotion: string;
  positioningNote: string;
  observedDate: string;
}

export interface SecurityLog {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  event: string;
  actor?: string;
  ip?: string;
  detail: string;
  timestamp: string;
}

export interface AbuseReport {
  id: string;
  shopId?: string;
  reporter: string;
  category: string;
  description: string;
  status: 'open' | 'reviewing' | 'resolved';
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'shopkeepers' | 'customers';
  active: boolean;
  createdAt: string;
}

export interface PaymentGatewayConfig {
  esewa: {
    enabled: boolean;
    mode: GatewayMode;
    endpointLabel: string;
  };
  khalti: {
    enabled: boolean;
    mode: GatewayMode;
    endpointLabel: string;
  };
  cod: {
    enabled: boolean;
  };
}

export interface PaymentInitiateResult {
  orderId: string;
  trackingId: string;
  transactionId: string;
  gateway: 'esewa' | 'khalti';
  mode: GatewayMode;
  amountNpr: number;
  amountPaisa: number;
  transactionUuid: string;
  pidx?: string;
  formUrl?: string;
  formFields?: Record<string, string>;
  paymentUrl?: string;
  sandboxSession?: {
    gateway: 'esewa' | 'khalti';
    transactionId: string;
    orderId: string;
    trackingId: string;
    shopName: string;
    amountNpr: number;
    amountPaisa: number;
    transactionUuid: string;
    pidx?: string;
    productCode?: string;
    signedFieldNames?: string;
    signature?: string;
  };
}

export interface PaymentVerifyResult {
  verified: boolean;
  alreadySettled?: boolean;
  status: PaymentTxStatus;
  order?: Order;
  transaction?: PaymentTransaction;
  errorCode?: string;
  errorMessage?: string;
}
