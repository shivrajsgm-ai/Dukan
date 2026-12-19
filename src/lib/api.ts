import type {
  Campaign,
  CompetitorObservation,
  Feedback,
  InventoryLog,
  Order,
  PaymentGatewayConfig,
  PaymentInitiateResult,
  PaymentTransaction,
  PaymentVerifyResult,
  Product,
  SecurityLog,
  Shop,
  User,
} from '../types.ts';

// Keep auth bearer token strictly in JS memory (never localStorage/sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  code: string;
  status: number;
  data?: unknown;

  constructor(message: string, code = 'API_ERROR', status = 400, data?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(path, { ...init, headers });
  const json = await res.json().catch(() => null);

  if (!res.ok || !json?.success) {
    throw new ApiError(
      json?.error?.message || `Request failed (${res.status})`,
      json?.error?.code || 'REQUEST_FAILED',
      res.status,
      json?.data,
    );
  }
  return json.data as T;
}

export const api = {
  // Auth
  register: (payload: {
    name: string;
    email: string;
    password: string;
    role: 'customer' | 'shopkeeper';
    phone?: string;
    city?: string;
  }) => request<{ token: string; user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<User>('/api/auth/me'),
  updatePreferences: (payload: Partial<{ consentAiMemory: boolean; language: string; preferredCategories: string[]; budgetCeilingNpr: number }>) =>
    request<User>('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify(payload) }),

  // Announcements
  announcements: () => request<Array<{ id: string; title: string; body: string; audience: string; active: boolean; createdAt: string }>>('/api/announcements'),

  // Shops & QR
  shops: (params?: { city?: string; category?: string; qr?: string }) => {
    const sp = new URLSearchParams();
    if (params?.city) sp.set('city', params.city);
    if (params?.category) sp.set('category', params.category);
    if (params?.qr) sp.set('qr', params.qr);
    const qs = sp.toString();
    return request<Shop[]>(`/api/shops${qs ? `?${qs}` : ''}`);
  },
  getShop: (idOrQr: string) => request<Shop>(`/api/shops/${encodeURIComponent(idOrQr)}`),
  createShop: (payload: Partial<Shop>) =>
    request<Shop>('/api/shops', { method: 'POST', body: JSON.stringify(payload) }),
  updateShop: (id: string, payload: Partial<Shop>) =>
    request<Shop>(`/api/shops/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  getShopQr: (id: string) =>
    request<{
      shopId: string;
      shopName: string;
      storefrontUrl: string;
      feedbackUrl: string;
      storefrontQrDataUrl: string;
      feedbackQrDataUrl: string;
      publicQrToken: string;
      feedbackQrToken: string;
    }>(`/api/shops/${encodeURIComponent(id)}/qr`),

  // Products & Inventory
  products: (params?: { shopId?: string; q?: string; category?: string; maxPrice?: number }) => {
    const sp = new URLSearchParams();
    if (params?.shopId) sp.set('shopId', params.shopId);
    if (params?.q) sp.set('q', params.q);
    if (params?.category) sp.set('category', params.category);
    if (params?.maxPrice) sp.set('maxPrice', String(params.maxPrice));
    const qs = sp.toString();
    return request<{ items: Product[]; total: number; page: number; limit: number }>(`/api/products${qs ? `?${qs}` : ''}`);
  },
  createProduct: (payload: Record<string, unknown>) =>
    request<Product>('/api/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateProduct: (id: string, payload: Record<string, unknown>) =>
    request<Product>(`/api/products/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProduct: (id: string) =>
    request<{ deletedId: string }>(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  inventoryLogs: (shopId: string) =>
    request<InventoryLog[]>(`/api/inventory/logs?shopId=${encodeURIComponent(shopId)}`),

  // Orders
  createOrder: (payload: {
    shopId: string;
    items: Array<{ productId: string; quantity: number }>;
    customerDetails: { name: string; phone: string; city: string; address: string; notes?: string };
    paymentMethod: 'esewa' | 'khalti' | 'cod';
  }) => request<Order>('/api/orders', { method: 'POST', body: JSON.stringify(payload) }),
  orders: (shopId?: string) =>
    request<Order[]>(`/api/orders${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ''}`),
  trackOrder: (trackingId: string) =>
    request<{
      id: string;
      trackingId: string;
      shopId: string;
      shopName: string;
      shopCity: string;
      customerName: string;
      maskedPhone: string;
      city: string;
      items: Order['items'];
      subtotalNpr: number;
      deliveryFeeNpr: number;
      totalNpr: number;
      status: Order['status'];
      paymentMethod: Order['paymentMethod'];
      paymentStatus: Order['paymentStatus'];
      gatewayRefId?: string;
      paymentMode?: string;
      paymentVerifiedAt?: string;
      timeline: Order['timeline'];
      createdAt: string;
      updatedAt: string;
    }>(`/api/orders/track/${encodeURIComponent(trackingId)}`),
  updateOrderStatus: (id: string, status: Order['status'], note?: string) =>
    request<Order>(`/api/orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    }),

  // Payments (eSewa ePay v2 & Khalti ePayment v2)
  paymentConfig: () => request<PaymentGatewayConfig>('/api/payments/config'),
  paymentTransactions: (shopId?: string) =>
    request<PaymentTransaction[]>(
      `/api/payments/transactions${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ''}`,
    ),
  initiateEsewa: (payload: {
    orderId?: string;
    shopId?: string;
    items?: Array<{ productId: string; quantity: number }>;
    customerDetails?: { name: string; phone: string; city: string; address: string };
  }) => request<PaymentInitiateResult>('/api/payments/esewa/initiate', { method: 'POST', body: JSON.stringify(payload) }),
  verifyEsewa: (data: string) =>
    request<PaymentVerifyResult>('/api/payments/esewa/verify', { method: 'POST', body: JSON.stringify({ data }) }),
  initiateKhalti: (payload: {
    orderId?: string;
    shopId?: string;
    items?: Array<{ productId: string; quantity: number }>;
    customerDetails?: { name: string; phone: string; city: string; address: string };
  }) => request<PaymentInitiateResult>('/api/payments/khalti/initiate', { method: 'POST', body: JSON.stringify(payload) }),
  verifyKhalti: (pidx: string, orderId?: string) =>
    request<PaymentVerifyResult>('/api/payments/khalti/verify', { method: 'POST', body: JSON.stringify({ pidx, orderId }) }),
  retryPayment: (orderId: string, gateway: 'esewa' | 'khalti') =>
    request<PaymentInitiateResult>(`/api/payments/${encodeURIComponent(orderId)}/retry`, {
      method: 'POST',
      body: JSON.stringify({ gateway }),
    }),
  paymentReceipt: (orderId: string) =>
    request<{
      orderId: string;
      trackingId: string;
      paymentMethod: string;
      paymentStatus: string;
      totalNpr: number;
      gatewayRefId?: string;
      attempts: PaymentTransaction[];
    }>(`/api/payments/${encodeURIComponent(orderId)}/receipt`),
  sandboxComplete: (
    transactionId: string,
    outcome: 'success' | 'cancelled' | 'failed' | 'expired' | 'amount_mismatch' | 'tampered_signature',
  ) =>
    request<{ ok: boolean; gateway: 'esewa' | 'khalti'; encodedData?: string; pidx?: string }>(
      '/api/payments/sandbox/complete',
      { method: 'POST', body: JSON.stringify({ transactionId, outcome }) },
    ),

  // AI
  aiChat: (payload: {
    message: string;
    shopId?: string;
    consentMemory: boolean;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
    imageBase64?: string;
    imageMimeType?: string;
  }) =>
    request<{
      mode: string;
      detectedLanguage: string;
      reply: string;
      recommendedProducts: Product[];
      matchedOrder: { trackingId: string; status: string; paymentStatus: string; totalNpr: number } | null;
      followUpSuggestions: string[];
    }>('/api/ai/chat', { method: 'POST', body: JSON.stringify(payload) }),
  aiRecommendations: (shopId: string) =>
    request<{
      mode: string;
      note: string;
      recommendations: Array<{ occasion: string; title: string; rationale: string; suggestedAction: string }>;
    }>('/api/ai/recommendations', { method: 'POST', body: JSON.stringify({ shopId }) }),
  aiMarketing: (payload: {
    shopId: string;
    occasion: string;
    channel: string;
    language: string;
    tone: string;
    goal?: string;
  }) =>
    request<{
      mode: string;
      title: string;
      headline: string;
      bodyCopy: string;
      offerSummary: string;
      calendarIdeas: string[];
    }>('/api/ai/marketing', { method: 'POST', body: JSON.stringify(payload) }),
  aiBusinessInsights: (shopId: string) =>
    request<{
      measured: {
        totalOrders: number;
        paidOrders: number;
        measuredRevenueNpr: number;
        pendingDigitalOrders: number;
        uniqueCustomers: number;
        repeatOrders: number;
        bestSellers: Product[];
        slowMoving: Product[];
        lowStockAlerts: Product[];
        paymentBreakdown: { esewaPaid: number; khaltiPaid: number; codOrders: number };
      };
      predictions: Array<{ label: string; detail: string }>;
    }>('/api/ai/business-insights', { method: 'POST', body: JSON.stringify({ shopId }) }),
  aiFeedbackAnalysis: (shopId: string) =>
    request<{
      totalFeedback: number;
      averageRating: number;
      sentiment: { positive: number; neutral: number; negative: number };
      categories: Record<string, number>;
      topCategory: string;
      suggestions: string[];
    }>('/api/ai/feedback-analysis', { method: 'POST', body: JSON.stringify({ shopId }) }),

  // Campaigns & Competitors
  campaigns: (shopId: string) => request<Campaign[]>(`/api/campaigns?shopId=${encodeURIComponent(shopId)}`),
  saveCampaign: (payload: Partial<Campaign>) =>
    request<Campaign>('/api/campaigns', { method: 'POST', body: JSON.stringify(payload) }),
  competitors: (shopId: string) =>
    request<CompetitorObservation[]>(`/api/competitors?shopId=${encodeURIComponent(shopId)}`),
  addCompetitor: (payload: Partial<CompetitorObservation>) =>
    request<CompetitorObservation>('/api/competitors', { method: 'POST', body: JSON.stringify(payload) }),

  // Feedback
  submitFeedback: (payload: {
    shopId: string;
    orderId?: string;
    customerName: string;
    rating: number;
    type: 'feedback' | 'product_complaint' | 'service_complaint' | 'suggestion';
    message: string;
  }) => request<Feedback>('/api/feedback', { method: 'POST', body: JSON.stringify(payload) }),
  feedback: (shopId?: string) =>
    request<Feedback[]>(`/api/feedback${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ''}`),

  // Admin
  adminDashboard: () =>
    request<{
      totalShops: number;
      activeShops: number;
      suspendedShops: number;
      totalCustomers: number;
      totalOrders: number;
      totalRevenueNpr: number;
      paymentSummary: { completed: number; failed: number; tampered: number; amountMismatch: number; pending: number };
      usage: { apiCallsToday: number; aiCallsToday: number; paymentVerificationsToday: number; failedAuthAttempts24h: number };
      settings: Record<string, boolean>;
      gateways: PaymentGatewayConfig;
      abuseReports: Array<{ id: string; reporter: string; category: string; description: string; status: string; createdAt: string }>;
      announcements: Array<{ id: string; title: string; body: string; audience: string; active: boolean; createdAt: string }>;
    }>('/api/admin/dashboard'),
  adminUsers: () => request<User[]>('/api/admin/users'),
  adminShops: () => request<Shop[]>('/api/admin/shops'),
  adminToggleShop: (id: string, status: 'active' | 'suspended') =>
    request<Shop>(`/api/admin/shops/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  adminUpdateSettings: (payload: Record<string, boolean>) =>
    request<Record<string, boolean>>('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  adminPostAnnouncement: (payload: { title: string; body: string; audience: string }) =>
    request('/api/admin/announcements', { method: 'POST', body: JSON.stringify(payload) }),
  adminSecurityLogs: () => request<SecurityLog[]>('/api/admin/security-logs'),
};

export function formatNpr(amount: number): string {
  return `NPR ${Math.round(amount).toLocaleString('en-NP')}`;
}

export function effectivePrice(product: Product): number {
  if (
    typeof product.discountPriceNpr === 'number' &&
    product.discountPriceNpr > 0 &&
    product.discountPriceNpr < product.priceNpr
  ) {
    return product.discountPriceNpr;
  }
  return product.priceNpr;
}
