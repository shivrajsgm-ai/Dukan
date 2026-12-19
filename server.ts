import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import QRCode from 'qrcode';
import { fileURLToPath } from 'node:url';
import type { Order, PaymentMethod, Shop, UserRole } from './src/types.ts';
import {
  createRateLimiter,
  getAllowedOrigins,
  hashPassword,
  isValidNepalPhone,
  isValidSafeUrl,
  sanitizeBodyMiddleware,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type SessionPayload,
} from './server/security.ts';
import { db } from './server/store.ts';
import {
  cancelPendingTransactionsForOrder,
  executeSandboxOutcome,
  getPaymentGatewayConfig,
  initiateEsewaPayment,
  initiateKhaltiPayment,
  sanitizeTransactionForClient,
  verifyEsewaPayment,
  verifyKhaltiPayment,
} from './server/payments.ts';
import {
  analyzeFeedbackCollection,
  classifyFeedbackLocally,
  computeBusinessInsights,
  runCulturalRecommendations,
  runMarketingGenerator,
  runShoppingAssistant,
} from './server/ai.ts';
import { openApiSpec } from './server/openapi.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProd = process.env.NODE_ENV === 'production';

declare global {
  namespace Express {
    interface Request {
      authUser?: SessionPayload;
    }
  }
}

const app = express();
app.set('trust proxy', 1);

// 1. Security Headers via Helmet
app.use(
  helmet({
    contentSecurityPolicy: isProd
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
            connectSrc: [
              "'self'",
              'https://rc-epay.esewa.com.np',
              'https://epay.esewa.com.np',
              'https://dev.khalti.com',
              'https://khalti.com',
            ],
            formAction: [
              "'self'",
              'https://rc-epay.esewa.com.np',
              'https://epay.esewa.com.np',
              'https://dev.khalti.com',
              'https://khalti.com',
            ],
            frameAncestors: ["'self'", 'https://*.google.com', 'https://aistudio.google.com'],
          },
        }
      : false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: false, // Allow embedding in AI Studio preview iframe
  }),
);

// 2. Strict CORS Allowlist
const allowedOrigins = getAllowedOrigins();
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes(origin) || origin.endsWith('.run.app'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With',
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// 3. Request size limit & sanitization
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '256kb' }));
app.use(sanitizeBodyMiddleware);

// Track basic API call count
app.use('/api', (_req, _res, next) => {
  db.usage.apiCallsToday += 1;
  next();
});

// 4. Rate Limiters
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 25, label: 'auth' });
const paymentLimiter = createRateLimiter({ windowMs: 60_000, max: 40, label: 'payments' });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 30, label: 'ai' });
const generalLimiter = createRateLimiter({ windowMs: 60_000, max: 180, label: 'api' });

app.use('/api', generalLimiter);

// Standardized API helpers
function ok<T>(res: Response, data: T, status = 200) {
  res.status(status).json({ success: true, data });
}

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ success: false, error: { code, message } });
}

function getAppBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim() || null;
}

function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (token) {
    const payload = verifySessionToken(token);
    if (payload) {
      const existing = db.users.find((u) => u.id === payload.userId && u.status === 'active');
      if (existing) {
        req.authUser = {
          ...payload,
          role: existing.role,
          shopId: existing.shopId,
        };
      }
    }
  }
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    fail(res, 401, 'UNAUTHORIZED', 'Please sign in to perform this action.');
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    fail(res, 401, 'INVALID_TOKEN', 'Your session has expired. Please sign in again.');
    return;
  }
  const existing = db.users.find((u) => u.id === payload.userId);
  if (!existing || existing.status !== 'active') {
    fail(res, 403, 'ACCOUNT_SUSPENDED', 'This account is inactive or suspended.');
    return;
  }
  req.authUser = {
    ...payload,
    role: existing.role,
    shopId: existing.shopId,
  };
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      fail(res, 403, 'FORBIDDEN', 'You do not have permission to access this resource.');
      return;
    }
    next();
  };
}

function canManageShop(user: SessionPayload, shopId: string): boolean {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'shopkeeper') return false;
  const shop = db.shops.find((s) => s.id === shopId);
  if (!shop) return false;
  return shop.ownerId === user.userId || user.shopId === shopId;
}

// ============================================================
// API HEALTH & OPENAPI DOCS
// ============================================================
app.get('/api/health', (_req, res) => {
  ok(res, {
    status: 'ok',
    service: 'DukaanMitra AI API',
    payments: getPaymentGatewayConfig(),
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY',
    ),
  });
});

app.get('/api/docs', (_req, res) => {
  res.json(openApiSpec);
});

// ============================================================
// AUTHENTICATION ROUTES
// ============================================================
app.post('/api/auth/register', authLimiter, (req, res) => {
  const { name, email, password, role, phone, city } = req.body ?? {};
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    fail(res, 400, 'INVALID_NAME', 'Name must be between 2 and 80 characters.');
    return;
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    fail(res, 400, 'INVALID_EMAIL', 'Please enter a valid email address.');
    return;
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    fail(res, 400, 'WEAK_PASSWORD', 'Password must be at least 8 characters long.');
    return;
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    fail(res, 409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    return;
  }
  // Never allow self-registration as super_admin
  const safeRole: UserRole = role === 'shopkeeper' ? 'shopkeeper' : 'customer';

  const newUser = {
    id: db.newId('usr'),
    name: name.trim(),
    email: normalizedEmail,
    passwordHash: hashPassword(password),
    role: safeRole,
    phone: typeof phone === 'string' ? phone.trim().slice(0, 20) : undefined,
    city: typeof city === 'string' ? city.trim().slice(0, 40) : 'Biratnagar',
    status: 'active' as const,
    consentAiMemory: false,
    preferences: {
      language: 'auto' as const,
      preferredCategories: [],
    },
    createdAt: new Date().toISOString(),
  };
  db.users.push(newUser);
  db.addSecurityLog({
    severity: 'info',
    event: 'USER_REGISTERED',
    actor: newUser.id,
    ip: req.ip,
    detail: `New ${safeRole} account registered (${normalizedEmail}).`,
  });

  const token = signSessionToken({
    userId: newUser.id,
    role: newUser.role,
    email: newUser.email,
    name: newUser.name,
  });

  ok(res, { token, user: db.publicUser(newUser) }, 201);
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    fail(res, 400, 'INVALID_CREDENTIALS', 'Email and password are required.');
    return;
  }
  const normalizedEmail = email.trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    db.usage.failedAuthAttempts24h += 1;
    db.addSecurityLog({
      severity: 'warning',
      event: 'AUTH_FAILURE',
      actor: normalizedEmail,
      ip: req.ip,
      detail: 'Failed login attempt with invalid email or password.',
    });
    fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    return;
  }
  if (user.status !== 'active') {
    fail(res, 403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
    return;
  }

  const token = signSessionToken({
    userId: user.id,
    role: user.role,
    shopId: user.shopId,
    email: user.email,
    name: user.name,
  });

  db.addSecurityLog({
    severity: 'info',
    event: 'AUTH_SUCCESS',
    actor: user.id,
    ip: req.ip,
    detail: `Signed in as ${user.role}.`,
  });

  ok(res, { token, user: db.publicUser(user) });
});

app.post('/api/auth/logout', optionalAuth, (req, res) => {
  if (req.authUser) {
    db.addSecurityLog({
      severity: 'info',
      event: 'AUTH_LOGOUT',
      actor: req.authUser.userId,
      detail: 'Session signed out cleanly.',
    });
  }
  ok(res, { loggedOut: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = db.users.find((u) => u.id === req.authUser!.userId);
  if (!user) {
    fail(res, 404, 'NOT_FOUND', 'User not found.');
    return;
  }
  ok(res, db.publicUser(user));
});

app.patch('/api/auth/preferences', requireAuth, (req, res) => {
  const user = db.users.find((u) => u.id === req.authUser!.userId);
  if (!user) {
    fail(res, 404, 'NOT_FOUND', 'User not found.');
    return;
  }
  const { consentAiMemory, language, preferredCategories, budgetCeilingNpr } = req.body ?? {};
  if (typeof consentAiMemory === 'boolean') user.consentAiMemory = consentAiMemory;
  if (['auto', 'en', 'ne', 'roman_ne'].includes(language)) user.preferences.language = language;
  if (Array.isArray(preferredCategories)) {
    user.preferences.preferredCategories = preferredCategories
      .filter((c): c is string => typeof c === 'string')
      .slice(0, 8);
  }
  if (typeof budgetCeilingNpr === 'number' && budgetCeilingNpr >= 0 && budgetCeilingNpr <= 500000) {
    user.preferences.budgetCeilingNpr = budgetCeilingNpr;
  }
  ok(res, db.publicUser(user));
});

// Public announcements for active banners
app.get('/api/announcements', (_req, res) => {
  ok(res, db.announcements.filter((a) => a.active));
});

// ============================================================
// SHOPS & QR CODES
// ============================================================
app.get('/api/shops', (req, res) => {
  const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
  const category =
    typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const qr = typeof req.query.qr === 'string' ? req.query.qr.trim() : '';

  let list = db.shops.filter((s) => s.status === 'active');
  if (qr) {
    list = list.filter((s) => s.publicQrToken === qr || s.feedbackQrToken === qr);
  }
  if (city) list = list.filter((s) => s.city.toLowerCase().includes(city));
  if (category && category !== 'all') {
    list = list.filter((s) => s.category.toLowerCase() === category);
  }
  ok(res, list);
});

app.get('/api/shops/:id', (req, res) => {
  const id = req.params.id;
  const shop = db.shops.find(
    (s) => s.id === id || s.publicQrToken === id || s.feedbackQrToken === id,
  );
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  ok(res, shop);
});

app.post('/api/shops', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const { name, category, city, province, address, phone, description } = req.body ?? {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    fail(res, 400, 'INVALID_SHOP_NAME', 'Shop name is required.');
    return;
  }
  const allowedCategories: Shop['category'][] = [
    'Grocery',
    'Clothing',
    'Electronics',
    'Mobile Accessories',
    'General',
  ];
  const safeCat: Shop['category'] = allowedCategories.includes(category) ? category : 'General';
  const imageByCat: Record<Shop['category'], string> = {
    Grocery: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
    Clothing: '/src/assets/images/shop_kathmandu_clothing_1797678949357.jpg',
    Electronics: '/src/assets/images/shop_pokhara_electronics_1797678948532.jpg',
    'Mobile Accessories': '/src/assets/images/shop_lalitpur_mobile_1797678948881.jpg',
    General: '/src/assets/images/hero_nepal_store_1797678947488.jpg',
  };

  const shop: Shop = {
    id: db.newId('shop'),
    publicQrToken: db.newQrToken('qr', name),
    feedbackQrToken: db.newQrToken('fb', name),
    ownerId: req.authUser!.userId,
    name: name.trim().slice(0, 80),
    category: safeCat,
    city: typeof city === 'string' && city.trim() ? city.trim().slice(0, 40) : 'Biratnagar',
    province: typeof province === 'string' && province.trim() ? province.trim().slice(0, 40) : 'Koshi Province',
    address: typeof address === 'string' ? address.trim().slice(0, 120) : '',
    phone: typeof phone === 'string' ? phone.trim().slice(0, 20) : '',
    description: typeof description === 'string' ? description.trim().slice(0, 300) : '',
    heroImage: imageByCat[safeCat],
    status: 'active',
    subscriptionTier: 'Free',
    deliveryFeeNpr: 60,
    freeDeliveryThresholdNpr: 1500,
    paymentSettings: { esewaEnabled: true, khaltiEnabled: true, codEnabled: true },
    rating: 5.0,
    createdAt: new Date().toISOString(),
  };

  db.shops.unshift(shop);
  const owner = db.users.find((u) => u.id === req.authUser!.userId);
  if (owner && !owner.shopId) owner.shopId = shop.id;

  ok(res, shop, 201);
});

app.put('/api/shops/:id', requireAuth, (req, res) => {
  const shop = db.shops.find((s) => s.id === req.params.id);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  if (!canManageShop(req.authUser!, shop.id)) {
    fail(res, 403, 'FORBIDDEN', 'You cannot modify another shop.');
    return;
  }
  const { name, city, address, phone, description, deliveryFeeNpr, freeDeliveryThresholdNpr, paymentSettings } =
    req.body ?? {};
  if (typeof name === 'string' && name.trim().length >= 2) shop.name = name.trim().slice(0, 80);
  if (typeof city === 'string' && city.trim()) shop.city = city.trim().slice(0, 40);
  if (typeof address === 'string') shop.address = address.trim().slice(0, 120);
  if (typeof phone === 'string') shop.phone = phone.trim().slice(0, 20);
  if (typeof description === 'string') shop.description = description.trim().slice(0, 300);
  if (typeof deliveryFeeNpr === 'number' && deliveryFeeNpr >= 0 && deliveryFeeNpr <= 2000) {
    shop.deliveryFeeNpr = Math.round(deliveryFeeNpr);
  }
  if (
    typeof freeDeliveryThresholdNpr === 'number' &&
    freeDeliveryThresholdNpr >= 0 &&
    freeDeliveryThresholdNpr <= 100000
  ) {
    shop.freeDeliveryThresholdNpr = Math.round(freeDeliveryThresholdNpr);
  }
  if (paymentSettings && typeof paymentSettings === 'object') {
    if (typeof paymentSettings.esewaEnabled === 'boolean') {
      shop.paymentSettings.esewaEnabled = paymentSettings.esewaEnabled;
    }
    if (typeof paymentSettings.khaltiEnabled === 'boolean') {
      shop.paymentSettings.khaltiEnabled = paymentSettings.khaltiEnabled;
    }
    if (typeof paymentSettings.codEnabled === 'boolean') {
      shop.paymentSettings.codEnabled = paymentSettings.codEnabled;
    }
  }
  ok(res, shop);
});

app.get('/api/shops/:id/qr', async (req, res) => {
  const shop = db.shops.find((s) => s.id === req.params.id);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  const baseUrl = getAppBaseUrl(req);
  const storefrontUrl = `${baseUrl}/?shopQr=${encodeURIComponent(shop.publicQrToken)}`;
  const feedbackUrl = `${baseUrl}/?feedbackQr=${encodeURIComponent(shop.feedbackQrToken)}`;

  try {
    const [storefrontQrDataUrl, feedbackQrDataUrl] = await Promise.all([
      QRCode.toDataURL(storefrontUrl, { width: 320, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } }),
      QRCode.toDataURL(feedbackUrl, { width: 320, margin: 2, color: { dark: '#047857', light: '#ffffff' } }),
    ]);
    ok(res, {
      shopId: shop.id,
      shopName: shop.name,
      storefrontUrl,
      feedbackUrl,
      storefrontQrDataUrl,
      feedbackQrDataUrl,
      publicQrToken: shop.publicQrToken,
      feedbackQrToken: shop.feedbackQrToken,
    });
  } catch {
    fail(res, 500, 'QR_ERROR', 'Unable to generate QR code right now.');
  }
});

// ============================================================
// PRODUCTS & INVENTORY
// ============================================================
app.get('/api/products', (req, res) => {
  const shopId = typeof req.query.shopId === 'string' ? req.query.shopId.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

  let list = [...db.products];
  if (shopId) list = list.filter((p) => p.shopId === shopId);
  if (category && category !== 'all') {
    list = list.filter((p) => p.category.toLowerCase() === category);
  }
  if (q) {
    list = list.filter((p) =>
      `${p.name} ${p.description} ${p.sku} ${p.category} ${p.tags.join(' ')}`
        .toLowerCase()
        .includes(q),
    );
  }
  if (maxPrice && Number.isFinite(maxPrice) && maxPrice > 0) {
    list = list.filter((p) => db.effectiveUnitPrice(p) <= maxPrice);
  }

  const total = list.length;
  const start = (page - 1) * limit;
  const items = list.slice(start, start + limit);

  ok(res, { items, total, page, limit });
});

app.post('/api/products', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const {
    shopId,
    name,
    sku,
    category,
    description,
    imageUrl,
    priceNpr,
    discountPriceNpr,
    stock,
    lowStockThreshold,
    tags,
  } = req.body ?? {};
  const targetShopId = typeof shopId === 'string' ? shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, targetShopId)) {
    fail(res, 403, 'FORBIDDEN', 'You can only add products to your own shop.');
    return;
  }
  const shop = db.shops.find((s) => s.id === targetShopId);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  if (typeof name !== 'string' || name.trim().length < 2) {
    fail(res, 400, 'INVALID_PRODUCT', 'Product name is required.');
    return;
  }
  const numPrice = Number(priceNpr);
  if (!Number.isFinite(numPrice) || numPrice <= 0 || numPrice > 1000000) {
    fail(res, 400, 'INVALID_PRICE', 'Selling price must be a positive NPR amount.');
    return;
  }
  const numDiscount =
    discountPriceNpr !== undefined && discountPriceNpr !== '' && discountPriceNpr !== null
      ? Number(discountPriceNpr)
      : undefined;
  if (numDiscount !== undefined && (!Number.isFinite(numDiscount) || numDiscount <= 0 || numDiscount >= numPrice)) {
    fail(res, 400, 'INVALID_DISCOUNT', 'Discount price must be lower than the selling price.');
    return;
  }
  const numStock = Math.max(0, Math.floor(Number(stock) || 0));
  const safeImage =
    typeof imageUrl === 'string' && isValidSafeUrl(imageUrl) ? imageUrl.trim() : shop.heroImage;

  const product = {
    id: db.newId('prod'),
    shopId: targetShopId,
    name: name.trim().slice(0, 100),
    sku: typeof sku === 'string' && sku.trim() ? sku.trim().toUpperCase().slice(0, 24) : `SKU-${Date.now().toString(36).toUpperCase()}`,
    category: typeof category === 'string' && category.trim() ? category.trim().slice(0, 40) : shop.category,
    description: typeof description === 'string' ? description.trim().slice(0, 500) : '',
    imageUrl: safeImage,
    priceNpr: Math.round(numPrice),
    discountPriceNpr: numDiscount ? Math.round(numDiscount) : undefined,
    stock: numStock,
    lowStockThreshold: Math.max(1, Math.floor(Number(lowStockThreshold) || 5)),
    available: numStock > 0,
    tags: Array.isArray(tags)
      ? tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim().toLowerCase()).slice(0, 12)
      : typeof tags === 'string'
        ? tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12)
        : [],
    soldCount: 0,
    updatedAt: new Date().toISOString(),
  };

  db.products.unshift(product);
  db.inventoryLogs.unshift({
    id: db.newId('inv'),
    shopId: targetShopId,
    productId: product.id,
    productName: product.name,
    delta: numStock,
    previousStock: 0,
    newStock: numStock,
    reason: 'Initial product listing',
    actor: req.authUser!.name,
    timestamp: product.updatedAt,
  });

  ok(res, product, 201);
});

app.put('/api/products/:id', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const product = db.products.find((p) => p.id === req.params.id);
  if (!product) {
    fail(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    return;
  }
  if (!canManageShop(req.authUser!, product.shopId)) {
    fail(res, 403, 'FORBIDDEN', 'You can only edit products in your own shop.');
    return;
  }
  const { name, description, category, priceNpr, discountPriceNpr, stock, available, lowStockThreshold, stockReason } =
    req.body ?? {};
  const previousStock = product.stock;

  if (typeof name === 'string' && name.trim().length >= 2) product.name = name.trim().slice(0, 100);
  if (typeof description === 'string') product.description = description.trim().slice(0, 500);
  if (typeof category === 'string' && category.trim()) product.category = category.trim().slice(0, 40);
  if (typeof priceNpr === 'number' && priceNpr > 0) product.priceNpr = Math.round(priceNpr);
  if (discountPriceNpr === null || discountPriceNpr === '') {
    product.discountPriceNpr = undefined;
  } else if (typeof discountPriceNpr === 'number' && discountPriceNpr > 0 && discountPriceNpr < product.priceNpr) {
    product.discountPriceNpr = Math.round(discountPriceNpr);
  }
  if (typeof stock === 'number' && Number.isFinite(stock) && stock >= 0) {
    product.stock = Math.floor(stock);
  }
  if (typeof lowStockThreshold === 'number' && lowStockThreshold >= 0) {
    product.lowStockThreshold = Math.floor(lowStockThreshold);
  }
  if (typeof available === 'boolean') product.available = available;
  product.updatedAt = new Date().toISOString();

  if (product.stock !== previousStock) {
    db.inventoryLogs.unshift({
      id: db.newId('inv'),
      shopId: product.shopId,
      productId: product.id,
      productName: product.name,
      delta: product.stock - previousStock,
      previousStock,
      newStock: product.stock,
      reason: typeof stockReason === 'string' && stockReason.trim() ? stockReason.trim() : 'Manual stock adjustment',
      actor: req.authUser!.name,
      timestamp: product.updatedAt,
    });
  }

  ok(res, product);
});

app.delete('/api/products/:id', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const idx = db.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    fail(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    return;
  }
  const product = db.products[idx];
  if (!canManageShop(req.authUser!, product.shopId)) {
    fail(res, 403, 'FORBIDDEN', 'You can only delete products in your own shop.');
    return;
  }
  db.products.splice(idx, 1);
  ok(res, { deletedId: product.id });
});

app.get('/api/inventory/logs', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const shopId = typeof req.query.shopId === 'string' ? req.query.shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Cannot view inventory logs for another shop.');
    return;
  }
  ok(res, db.inventoryLogs.filter((l) => l.shopId === shopId).slice(0, 60));
});

// ============================================================
// ORDERS
// ============================================================
app.post('/api/orders', optionalAuth, (req, res) => {
  const { shopId, items, customerDetails, paymentMethod } = req.body ?? {};
  const shop = db.shops.find((s) => s.id === shopId && s.status === 'active');
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Selected shop is unavailable.');
    return;
  }
  if (!customerDetails || typeof customerDetails !== 'object') {
    fail(res, 400, 'INVALID_CUSTOMER', 'Customer delivery details are required.');
    return;
  }
  const name = typeof customerDetails.name === 'string' ? customerDetails.name.trim() : '';
  const phone = typeof customerDetails.phone === 'string' ? customerDetails.phone.trim() : '';
  const city = typeof customerDetails.city === 'string' ? customerDetails.city.trim() : '';
  const address = typeof customerDetails.address === 'string' ? customerDetails.address.trim() : '';
  if (name.length < 2 || !isValidNepalPhone(phone) || city.length < 2 || address.length < 4) {
    fail(
      res,
      400,
      'INVALID_DELIVERY_FIELDS',
      'Provide a valid name, Nepal mobile number (98/97/96xxxxxxxx), city, and delivery address.',
    );
    return;
  }
  const safeMethod: PaymentMethod = ['esewa', 'khalti', 'cod'].includes(paymentMethod)
    ? paymentMethod
    : 'cod';

  const customerId = req.authUser?.userId || `guest_${phone.replace(/\D/g, '').slice(-6)}`;
  const built = db.buildAuthoritativeOrder({
    shop,
    customerId,
    customerDetails: {
      name: name.slice(0, 80),
      phone,
      city: city.slice(0, 40),
      address: address.slice(0, 180),
      notes: typeof customerDetails.notes === 'string' ? customerDetails.notes.trim().slice(0, 200) : undefined,
    },
    requestedItems: Array.isArray(items) ? items : [],
    paymentMethod: safeMethod,
  });

  if (built.error || !built.order) {
    fail(res, 400, 'ORDER_VALIDATION_ERROR', built.error || 'Could not create order.');
    return;
  }

  // COD orders reserve stock immediately on order placement
  if (safeMethod === 'cod') {
    const now = built.order.createdAt;
    for (const item of built.order.items) {
      const product = db.products.find((p) => p.id === item.productId && p.shopId === shop.id);
      if (product) {
        const previousStock = product.stock;
        product.stock = Math.max(0, product.stock - item.quantity);
        product.soldCount += item.quantity;
        product.updatedAt = now;
        db.inventoryLogs.unshift({
          id: db.newId('inv'),
          shopId: shop.id,
          productId: product.id,
          productName: product.name,
          delta: -item.quantity,
          previousStock,
          newStock: product.stock,
          reason: `COD order ${built.order.trackingId}`,
          actor: name,
          timestamp: now,
        });
      }
    }
  }

  db.orders.unshift(built.order);
  ok(res, built.order, 201);
});

app.get('/api/orders', requireAuth, (req, res) => {
  const user = req.authUser!;
  const shopIdFilter = typeof req.query.shopId === 'string' ? req.query.shopId : '';

  let list = [...db.orders];
  if (user.role === 'super_admin') {
    if (shopIdFilter) list = list.filter((o) => o.shopId === shopIdFilter);
  } else if (user.role === 'shopkeeper') {
    const managedShopId = shopIdFilter || user.shopId || '';
    if (!canManageShop(user, managedShopId)) {
      fail(res, 403, 'FORBIDDEN', 'Cannot access orders for another shop.');
      return;
    }
    list = list.filter((o) => o.shopId === managedShopId);
  } else {
    list = list.filter((o) => o.customerId === user.userId);
  }

  ok(res, list);
});

app.get('/api/orders/track/:trackingId', (req, res) => {
  const trackingId = req.params.trackingId.trim().toUpperCase();
  const order = db.orders.find((o) => o.trackingId.toUpperCase() === trackingId);
  if (!order) {
    fail(res, 404, 'ORDER_NOT_FOUND', `No order found with tracking ID ${trackingId}.`);
    return;
  }
  const shop = db.shops.find((s) => s.id === order.shopId);
  const tx = order.paymentTransactionId
    ? db.paymentTransactions.find((t) => t.id === order.paymentTransactionId)
    : undefined;

  // Mask full phone for public tracking endpoint
  const maskedPhone = `${order.customerDetails.phone.slice(0, 3)}****${order.customerDetails.phone.slice(-3)}`;

  ok(res, {
    id: order.id,
    trackingId: order.trackingId,
    shopId: order.shopId,
    shopName: shop?.name || 'Local Shop',
    shopCity: shop?.city || '',
    customerName: order.customerDetails.name,
    maskedPhone,
    city: order.customerDetails.city,
    items: order.items,
    subtotalNpr: order.subtotalNpr,
    deliveryFeeNpr: order.deliveryFeeNpr,
    totalNpr: order.totalNpr,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    gatewayRefId: order.gatewayRefId,
    paymentMode: tx?.mode,
    paymentVerifiedAt: tx?.verifiedAt,
    timeline: order.timeline,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  });
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) {
    fail(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
    return;
  }
  const user = req.authUser!;
  if (
    user.role !== 'super_admin' &&
    order.customerId !== user.userId &&
    !canManageShop(user, order.shopId)
  ) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized to view this order.');
    return;
  }
  ok(res, order);
});

app.patch('/api/orders/:id/status', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) {
    fail(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
    return;
  }
  if (!canManageShop(req.authUser!, order.shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Cannot update orders for another shop.');
    return;
  }
  const allowedStatuses: Order['status'][] = [
    'pending',
    'confirmed',
    'processing',
    'ready_for_delivery',
    'shipped',
    'delivered',
    'cancelled',
  ];
  const nextStatus = req.body?.status as Order['status'];
  if (!allowedStatuses.includes(nextStatus)) {
    fail(res, 400, 'INVALID_STATUS', 'Unsupported order status.');
    return;
  }
  // Guard: Prevent shipping/delivering unpaid digital orders
  if (
    order.paymentMethod !== 'cod' &&
    order.paymentStatus !== 'paid' &&
    ['shipped', 'delivered', 'ready_for_delivery'].includes(nextStatus)
  ) {
    fail(
      res,
      400,
      'PAYMENT_NOT_VERIFIED',
      'Digital orders (eSewa/Khalti) must be cryptographically verified as Paid before dispatch.',
    );
    return;
  }

  const now = new Date().toISOString();
  order.status = nextStatus;
  order.updatedAt = now;
  // If COD is delivered, mark cash collected
  if (order.paymentMethod === 'cod' && nextStatus === 'delivered') {
    order.paymentStatus = 'paid';
  }
  order.timeline.push({
    status: nextStatus,
    note:
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim().slice(0, 160)
        : `Order status updated to ${nextStatus.replace(/_/g, ' ')}`,
    timestamp: now,
    actor: req.authUser!.name,
  });

  ok(res, order);
});

// ============================================================
// PAYMENT GATEWAYS: eSewa ePay v2 & Khalti ePayment v2
// ============================================================
app.get('/api/payments/config', (_req, res) => {
  ok(res, getPaymentGatewayConfig());
});

// Shopkeeper & Admin transaction ledger
app.get('/api/payments/transactions', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const user = req.authUser!;
  const shopIdFilter = typeof req.query.shopId === 'string' ? req.query.shopId : '';
  let list = [...db.paymentTransactions];
  if (user.role === 'super_admin') {
    if (shopIdFilter) list = list.filter((t) => t.shopId === shopIdFilter);
  } else {
    const targetShop = shopIdFilter || user.shopId || '';
    if (!canManageShop(user, targetShop)) {
      fail(res, 403, 'FORBIDDEN', 'Cannot view payment logs for another shop.');
      return;
    }
    list = list.filter((t) => t.shopId === targetShop);
  }
  ok(res, list.map(sanitizeTransactionForClient));
});

app.post('/api/payments/esewa/initiate', paymentLimiter, optionalAuth, (req, res) => {
  if (!db.platformSettings.esewaEnabled) {
    fail(res, 503, 'GATEWAY_DISABLED', 'eSewa payments are temporarily disabled.');
    return;
  }
  const { orderId, shopId, items, customerDetails } = req.body ?? {};
  let order: Order | undefined;
  let shop: Shop | undefined;

  if (typeof orderId === 'string' && orderId) {
    order = db.orders.find((o) => o.id === orderId);
    if (!order) {
      fail(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
      return;
    }
    if (order.paymentStatus === 'paid') {
      fail(res, 400, 'ALREADY_PAID', 'This order is already paid.');
      return;
    }
    if (
      req.authUser &&
      req.authUser.role !== 'super_admin' &&
      order.customerId !== req.authUser.userId &&
      !order.customerId.startsWith('guest_')
    ) {
      fail(res, 403, 'FORBIDDEN', 'Unauthorized to initiate payment for this order.');
      return;
    }
    shop = db.shops.find((s) => s.id === order!.shopId);
  } else {
    shop = db.shops.find((s) => s.id === shopId && s.status === 'active');
    if (!shop) {
      fail(res, 404, 'SHOP_NOT_FOUND', 'Selected shop not found.');
      return;
    }
    if (!shop.paymentSettings.esewaEnabled) {
      fail(res, 400, 'SHOP_GATEWAY_DISABLED', 'This shop is not accepting eSewa right now.');
      return;
    }
    if (
      !customerDetails ||
      typeof customerDetails.name !== 'string' ||
      customerDetails.name.trim().length < 2 ||
      typeof customerDetails.phone !== 'string' ||
      !isValidNepalPhone(customerDetails.phone) ||
      typeof customerDetails.city !== 'string' ||
      customerDetails.city.trim().length < 2 ||
      typeof customerDetails.address !== 'string' ||
      customerDetails.address.trim().length < 4
    ) {
      fail(
        res,
        400,
        'INVALID_DELIVERY_FIELDS',
        'Provide a valid name, Nepal mobile number (98/97/96xxxxxxxx), city, and delivery address.',
      );
      return;
    }
    const customerId =
      req.authUser?.userId || `guest_${customerDetails.phone.replace(/\D/g, '').slice(-6)}`;
    const built = db.buildAuthoritativeOrder({
      shop,
      customerId,
      customerDetails: {
        name: customerDetails.name.trim().slice(0, 80),
        phone: customerDetails.phone.trim(),
        city: customerDetails.city.trim().slice(0, 40),
        address: customerDetails.address.trim().slice(0, 180),
      },
      requestedItems: Array.isArray(items) ? items : [],
      paymentMethod: 'esewa',
    });
    if (built.error || !built.order) {
      fail(res, 400, 'ORDER_VALIDATION_ERROR', built.error || 'Could not build order.');
      return;
    }
    order = built.order;
    db.orders.unshift(order);
  }

  if (!shop || !order) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }

  const initiated = initiateEsewaPayment({
    order,
    shop,
    appBaseUrl: getAppBaseUrl(req),
  });
  ok(res, initiated, 201);
});

app.post('/api/payments/esewa/verify', paymentLimiter, optionalAuth, async (req, res) => {
  const { data } = req.body ?? {};
  if (typeof data !== 'string' || data.trim().length < 16) {
    fail(res, 400, 'MISSING_DATA', 'Missing Base64 callback payload from eSewa.');
    return;
  }
  const result = await verifyEsewaPayment({
    encodedData: data.trim(),
    requesterId: req.authUser?.userId || 'guest_callback',
    requesterRole: req.authUser?.role || 'customer',
  });
  if (!result.verified) {
    res.status(result.status === 'tampered' || result.status === 'amount_mismatch' ? 400 : 422).json({
      success: false,
      data: {
        ...result,
        transaction: result.transaction ? sanitizeTransactionForClient(result.transaction) : undefined,
      },
      error: {
        code: result.errorCode || 'VERIFICATION_FAILED',
        message: result.errorMessage || 'eSewa payment verification failed.',
      },
    });
    return;
  }
  ok(res, {
    ...result,
    transaction: result.transaction ? sanitizeTransactionForClient(result.transaction) : undefined,
  });
});

app.post('/api/payments/khalti/initiate', paymentLimiter, optionalAuth, async (req, res) => {
  if (!db.platformSettings.khaltiEnabled) {
    fail(res, 503, 'GATEWAY_DISABLED', 'Khalti payments are temporarily disabled.');
    return;
  }
  const { orderId, shopId, items, customerDetails } = req.body ?? {};
  let order: Order | undefined;
  let shop: Shop | undefined;

  if (typeof orderId === 'string' && orderId) {
    order = db.orders.find((o) => o.id === orderId);
    if (!order) {
      fail(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
      return;
    }
    if (order.paymentStatus === 'paid') {
      fail(res, 400, 'ALREADY_PAID', 'This order is already paid.');
      return;
    }
    shop = db.shops.find((s) => s.id === order!.shopId);
  } else {
    shop = db.shops.find((s) => s.id === shopId && s.status === 'active');
    if (!shop) {
      fail(res, 404, 'SHOP_NOT_FOUND', 'Selected shop not found.');
      return;
    }
    if (!shop.paymentSettings.khaltiEnabled) {
      fail(res, 400, 'SHOP_GATEWAY_DISABLED', 'This shop is not accepting Khalti right now.');
      return;
    }
    if (
      !customerDetails ||
      typeof customerDetails.name !== 'string' ||
      customerDetails.name.trim().length < 2 ||
      typeof customerDetails.phone !== 'string' ||
      !isValidNepalPhone(customerDetails.phone) ||
      typeof customerDetails.city !== 'string' ||
      customerDetails.city.trim().length < 2 ||
      typeof customerDetails.address !== 'string' ||
      customerDetails.address.trim().length < 4
    ) {
      fail(
        res,
        400,
        'INVALID_DELIVERY_FIELDS',
        'Provide a valid name, Nepal mobile number (98/97/96xxxxxxxx), city, and delivery address.',
      );
      return;
    }
    const customerId =
      req.authUser?.userId || `guest_${customerDetails.phone.replace(/\D/g, '').slice(-6)}`;
    const built = db.buildAuthoritativeOrder({
      shop,
      customerId,
      customerDetails: {
        name: customerDetails.name.trim().slice(0, 80),
        phone: customerDetails.phone.trim(),
        city: customerDetails.city.trim().slice(0, 40),
        address: customerDetails.address.trim().slice(0, 180),
      },
      requestedItems: Array.isArray(items) ? items : [],
      paymentMethod: 'khalti',
    });
    if (built.error || !built.order) {
      fail(res, 400, 'ORDER_VALIDATION_ERROR', built.error || 'Could not build order.');
      return;
    }
    order = built.order;
    db.orders.unshift(order);
  }

  if (!shop || !order) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }

  const initiated = await initiateKhaltiPayment({
    order,
    shop,
    appBaseUrl: getAppBaseUrl(req),
  });
  if (initiated.error || !initiated.result) {
    fail(res, 502, initiated.code || 'KHALTI_INITIATE_FAILED', initiated.error || 'Failed to initiate Khalti payment.');
    return;
  }
  ok(res, initiated.result, 201);
});

app.post('/api/payments/khalti/verify', paymentLimiter, optionalAuth, async (req, res) => {
  const { pidx, orderId } = req.body ?? {};
  if (typeof pidx !== 'string' || pidx.trim().length < 6) {
    fail(res, 400, 'MISSING_PIDX', 'Missing Khalti payment index (pidx).');
    return;
  }
  const result = await verifyKhaltiPayment({
    pidx: pidx.trim(),
    orderId: typeof orderId === 'string' ? orderId : undefined,
    requesterId: req.authUser?.userId || 'guest_callback',
    requesterRole: req.authUser?.role || 'customer',
  });
  if (!result.verified) {
    res.status(result.status === 'tampered' || result.status === 'amount_mismatch' ? 400 : 422).json({
      success: false,
      data: {
        ...result,
        transaction: result.transaction ? sanitizeTransactionForClient(result.transaction) : undefined,
      },
      error: {
        code: result.errorCode || 'VERIFICATION_FAILED',
        message: result.errorMessage || 'Khalti payment verification failed.',
      },
    });
    return;
  }
  ok(res, {
    ...result,
    transaction: result.transaction ? sanitizeTransactionForClient(result.transaction) : undefined,
  });
});

app.post('/api/payments/:orderId/retry', paymentLimiter, optionalAuth, async (req, res) => {
  const order = db.orders.find((o) => o.id === req.params.orderId);
  if (!order) {
    fail(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
    return;
  }
  if (order.paymentStatus === 'paid') {
    fail(res, 400, 'ALREADY_PAID', 'This order is already settled.');
    return;
  }
  const shop = db.shops.find((s) => s.id === order.shopId);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  const gateway: 'esewa' | 'khalti' = req.body?.gateway === 'khalti' ? 'khalti' : 'esewa';
  cancelPendingTransactionsForOrder(order.id);

  if (gateway === 'esewa') {
    const result = initiateEsewaPayment({ order, shop, appBaseUrl: getAppBaseUrl(req) });
    ok(res, result);
    return;
  }
  const khaltiRes = await initiateKhaltiPayment({ order, shop, appBaseUrl: getAppBaseUrl(req) });
  if (khaltiRes.error || !khaltiRes.result) {
    fail(res, 502, khaltiRes.code || 'RETRY_FAILED', khaltiRes.error || 'Could not retry Khalti payment.');
    return;
  }
  ok(res, khaltiRes.result);
});

app.get('/api/payments/:orderId/receipt', optionalAuth, (req, res) => {
  const order = db.orders.find((o) => o.id === req.params.orderId);
  if (!order) {
    fail(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
    return;
  }
  const transactions = db.paymentTransactions
    .filter((t) => t.orderId === order.id)
    .map(sanitizeTransactionForClient);
  ok(res, {
    orderId: order.id,
    trackingId: order.trackingId,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    totalNpr: order.totalNpr,
    gatewayRefId: order.gatewayRefId,
    attempts: transactions,
  });
});

// Signed Sandbox Simulator endpoint (strictly disabled when live merchant secrets are set)
app.post('/api/payments/sandbox/complete', paymentLimiter, optionalAuth, (req, res) => {
  const { transactionId, outcome } = req.body ?? {};
  const allowedOutcomes = [
    'success',
    'cancelled',
    'failed',
    'expired',
    'amount_mismatch',
    'tampered_signature',
  ];
  if (typeof transactionId !== 'string' || !allowedOutcomes.includes(outcome)) {
    fail(res, 400, 'INVALID_SANDBOX_REQUEST', 'Valid transactionId and outcome are required.');
    return;
  }
  const tx = db.paymentTransactions.find((t) => t.id === transactionId);
  const effectiveRequester =
    req.authUser?.userId ||
    (tx && tx.customerId.startsWith('guest_') ? tx.customerId : 'guest_callback');

  const out = executeSandboxOutcome({
    transactionId,
    outcome,
    requesterId: effectiveRequester,
    requesterRole: req.authUser?.role || 'customer',
  });
  if (!out.ok) {
    fail(res, out.status || 400, 'SANDBOX_ERROR', out.error || 'Sandbox outcome failed.');
    return;
  }
  ok(res, out);
});

// ============================================================
// AI ENDPOINTS (SERVER-SIDE GEMINI INTERACTIONS API)
// ============================================================
app.post('/api/ai/chat', aiLimiter, optionalAuth, async (req, res) => {
  const { message, shopId, history, consentMemory, imageBase64, imageMimeType } = req.body ?? {};
  if (typeof message !== 'string' || message.trim().length < 1 || message.trim().length > 1000) {
    fail(res, 400, 'INVALID_MESSAGE', 'Please enter a message (max 1,000 characters).');
    return;
  }
  try {
    const result = await runShoppingAssistant({
      message: message.trim(),
      shopId: typeof shopId === 'string' && shopId ? shopId : undefined,
      userId: req.authUser?.userId,
      consentMemory: Boolean(consentMemory),
      history: Array.isArray(history) ? history.slice(-6) : [],
      imageBase64: typeof imageBase64 === 'string' ? imageBase64 : undefined,
      imageMimeType: typeof imageMimeType === 'string' ? imageMimeType : undefined,
    });
    ok(res, result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI assistant error.';
    fail(res, 502, 'AI_ERROR', msg);
  }
});

app.post('/api/ai/recommendations', aiLimiter, requireAuth, requireRole('shopkeeper', 'super_admin'), async (req, res) => {
  const shopId = typeof req.body?.shopId === 'string' ? req.body.shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  const shop = db.shops.find((s) => s.id === shopId);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  try {
    const result = await runCulturalRecommendations(shop);
    ok(res, result);
  } catch (err) {
    fail(res, 502, 'AI_ERROR', err instanceof Error ? err.message : 'Recommendation error.');
  }
});

app.post('/api/ai/marketing', aiLimiter, requireAuth, requireRole('shopkeeper', 'super_admin'), async (req, res) => {
  const { shopId, occasion, channel, language, tone, goal } = req.body ?? {};
  const targetShopId = typeof shopId === 'string' ? shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, targetShopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  const shop = db.shops.find((s) => s.id === targetShopId);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  try {
    const result = await runMarketingGenerator({
      shop,
      occasion: typeof occasion === 'string' && occasion.trim() ? occasion.trim() : 'Dashain',
      channel: ['Facebook', 'Instagram', 'TikTok', 'WhatsApp / SMS', 'In-Store Banner'].includes(channel)
        ? channel
        : 'Facebook',
      language: ['en', 'ne', 'roman_ne', 'mixed'].includes(language) ? language : 'mixed',
      tone: ['Warm Local', 'Festive', 'Direct Offer', 'Minimal Editorial'].includes(tone)
        ? tone
        : 'Warm Local',
      goal: typeof goal === 'string' ? goal.trim().slice(0, 160) : undefined,
    });
    ok(res, result);
  } catch (err) {
    fail(res, 502, 'AI_ERROR', err instanceof Error ? err.message : 'Marketing generation error.');
  }
});

app.post('/api/ai/business-insights', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const shopId = typeof req.body?.shopId === 'string' ? req.body.shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  ok(res, computeBusinessInsights(shopId));
});

app.post('/api/ai/feedback-analysis', requireAuth, requireRole('shopkeeper', 'super_admin'), async (req, res) => {
  const shopId = typeof req.body?.shopId === 'string' ? req.body.shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  ok(res, await analyzeFeedbackCollection(shopId));
});

// ============================================================
// CAMPAIGNS & COMPETITOR OBSERVATIONS
// ============================================================
app.get('/api/campaigns', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const shopId = typeof req.query.shopId === 'string' ? req.query.shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  ok(res, db.campaigns.filter((c) => c.shopId === shopId));
});

app.post('/api/campaigns', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const { shopId, title, occasion, channel, language, tone, headline, bodyCopy, offerSummary } =
    req.body ?? {};
  const targetShopId = typeof shopId === 'string' ? shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, targetShopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  const campaign = {
    id: db.newId('camp'),
    shopId: targetShopId,
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 100) : 'Untitled Campaign',
    occasion: typeof occasion === 'string' ? occasion.trim().slice(0, 60) : 'Seasonal',
    channel: ['Facebook', 'Instagram', 'TikTok', 'WhatsApp / SMS', 'In-Store Banner'].includes(channel)
      ? channel
      : 'Facebook',
    language: ['en', 'ne', 'roman_ne', 'mixed'].includes(language) ? language : 'mixed',
    tone: ['Warm Local', 'Festive', 'Direct Offer', 'Minimal Editorial'].includes(tone)
      ? tone
      : 'Warm Local',
    headline: typeof headline === 'string' ? headline.trim().slice(0, 160) : '',
    bodyCopy: typeof bodyCopy === 'string' ? bodyCopy.trim().slice(0, 1200) : '',
    offerSummary: typeof offerSummary === 'string' ? offerSummary.trim().slice(0, 200) : '',
    status: 'active' as const,
    createdAt: new Date().toISOString(),
  };
  db.campaigns.unshift(campaign);
  ok(res, campaign, 201);
});

app.put('/api/campaigns/:id', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const camp = db.campaigns.find((c) => c.id === req.params.id);
  if (!camp) {
    fail(res, 404, 'NOT_FOUND', 'Campaign not found.');
    return;
  }
  if (!canManageShop(req.authUser!, camp.shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  if (['draft', 'active', 'completed'].includes(req.body?.status)) camp.status = req.body.status;
  if (typeof req.body?.bodyCopy === 'string') camp.bodyCopy = req.body.bodyCopy.slice(0, 1200);
  ok(res, camp);
});

app.get('/api/competitors', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const shopId = typeof req.query.shopId === 'string' ? req.query.shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, shopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  ok(res, db.competitorObservations.filter((c) => c.shopId === shopId));
});

app.post('/api/competitors', requireAuth, requireRole('shopkeeper', 'super_admin'), (req, res) => {
  const { shopId, competitorName, sourceLabel, productName, advertisedPriceNpr, publicPromotion, positioningNote } =
    req.body ?? {};
  const targetShopId = typeof shopId === 'string' ? shopId : req.authUser!.shopId || '';
  if (!canManageShop(req.authUser!, targetShopId)) {
    fail(res, 403, 'FORBIDDEN', 'Unauthorized shop access.');
    return;
  }
  if (typeof competitorName !== 'string' || typeof productName !== 'string') {
    fail(res, 400, 'INVALID_ENTRY', 'Competitor name and product name are required.');
    return;
  }
  const obs = {
    id: db.newId('comp'),
    shopId: targetShopId,
    competitorName: competitorName.trim().slice(0, 80),
    sourceLabel:
      typeof sourceLabel === 'string' && sourceLabel.trim()
        ? sourceLabel.trim().slice(0, 80)
        : 'Publicly advertised storefront listing',
    productName: productName.trim().slice(0, 80),
    advertisedPriceNpr: Math.max(0, Math.round(Number(advertisedPriceNpr) || 0)),
    publicPromotion: typeof publicPromotion === 'string' ? publicPromotion.trim().slice(0, 120) : 'None listed',
    positioningNote: typeof positioningNote === 'string' ? positioningNote.trim().slice(0, 200) : '',
    observedDate: new Date().toISOString(),
  };
  db.competitorObservations.unshift(obs);
  ok(res, obs, 201);
});

// ============================================================
// FEEDBACK
// ============================================================
app.post('/api/feedback', optionalAuth, (req, res) => {
  const { shopId, orderId, customerName, rating, type, message } = req.body ?? {};
  const shop = db.shops.find((s) => s.id === shopId || s.feedbackQrToken === shopId);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  const numRating = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));
  if (typeof message !== 'string' || message.trim().length < 3) {
    fail(res, 400, 'INVALID_FEEDBACK', 'Please share a brief comment (at least 3 characters).');
    return;
  }
  const analysis = classifyFeedbackLocally(message.trim(), numRating);
  const entry = {
    id: db.newId('fb'),
    shopId: shop.id,
    orderId: typeof orderId === 'string' ? orderId : undefined,
    customerId: req.authUser?.userId,
    customerName:
      typeof customerName === 'string' && customerName.trim()
        ? customerName.trim().slice(0, 60)
        : req.authUser?.name || 'Local Customer',
    rating: numRating,
    type: ['feedback', 'product_complaint', 'service_complaint', 'suggestion'].includes(type)
      ? type
      : 'feedback',
    message: message.trim().slice(0, 600),
    aiCategory: analysis.category,
    aiSentiment: analysis.sentiment,
    aiSummary: analysis.summary,
    createdAt: new Date().toISOString(),
  };
  db.feedback.unshift(entry);
  ok(res, entry, 201);
});

app.get('/api/feedback', (req, res) => {
  const shopId = typeof req.query.shopId === 'string' ? req.query.shopId : '';
  const list = shopId ? db.feedback.filter((f) => f.shopId === shopId) : db.feedback;
  ok(res, list);
});

app.get('/api/feedback/analytics', async (req, res) => {
  const shopId = typeof req.query.shopId === 'string' ? req.query.shopId : 'shop_biratnagar';
  ok(res, await analyzeFeedbackCollection(shopId));
});

// ============================================================
// SUPER ADMIN ROUTES (STRICT ROLE CHECK)
// ============================================================
app.get('/api/admin/dashboard', requireAuth, requireRole('super_admin'), (_req, res) => {
  const totalRevenueNpr = db.orders
    .filter((o) => o.paymentStatus === 'paid')
    .reduce((sum, o) => sum + o.totalNpr, 0);
  const paymentSummary = {
    completed: db.paymentTransactions.filter((t) => t.status === 'completed').length,
    failed: db.paymentTransactions.filter((t) => t.status === 'failed').length,
    tampered: db.paymentTransactions.filter((t) => t.status === 'tampered').length,
    amountMismatch: db.paymentTransactions.filter((t) => t.status === 'amount_mismatch').length,
    pending: db.paymentTransactions.filter((t) => t.status === 'initiated').length,
  };
  ok(res, {
    totalShops: db.shops.length,
    activeShops: db.shops.filter((s) => s.status === 'active').length,
    suspendedShops: db.shops.filter((s) => s.status === 'suspended').length,
    totalCustomers: db.users.filter((u) => u.role === 'customer').length,
    totalOrders: db.orders.length,
    totalRevenueNpr,
    paymentSummary,
    usage: db.usage,
    settings: db.platformSettings,
    gateways: getPaymentGatewayConfig(),
    abuseReports: db.abuseReports,
    announcements: db.announcements,
  });
});

app.get('/api/admin/users', requireAuth, requireRole('super_admin'), (_req, res) => {
  ok(res, db.users.map((u) => db.publicUser(u)));
});

app.get('/api/admin/shops', requireAuth, requireRole('super_admin'), (_req, res) => {
  ok(res, db.shops);
});

app.patch('/api/admin/shops/:id/status', requireAuth, requireRole('super_admin'), (req, res) => {
  const shop = db.shops.find((s) => s.id === req.params.id);
  if (!shop) {
    fail(res, 404, 'SHOP_NOT_FOUND', 'Shop not found.');
    return;
  }
  const nextStatus = req.body?.status === 'suspended' ? 'suspended' : 'active';
  shop.status = nextStatus;
  db.addSecurityLog({
    severity: 'info',
    event: 'SHOP_STATUS_CHANGED',
    actor: req.authUser!.userId,
    detail: `Shop "${shop.name}" status changed to ${nextStatus}.`,
  });
  ok(res, shop);
});

app.patch('/api/admin/settings', requireAuth, requireRole('super_admin'), (req, res) => {
  const body = req.body ?? {};
  for (const key of [
    'aiShoppingEnabled',
    'aiMarketingEnabled',
    'esewaEnabled',
    'khaltiEnabled',
    'codEnabled',
    'maintenanceMode',
  ] as const) {
    if (typeof body[key] === 'boolean') {
      db.platformSettings[key] = body[key];
    }
  }
  db.addSecurityLog({
    severity: 'info',
    event: 'PLATFORM_SETTINGS_UPDATED',
    actor: req.authUser!.userId,
    detail: 'Super admin updated platform feature toggles.',
  });
  ok(res, db.platformSettings);
});

app.post('/api/admin/announcements', requireAuth, requireRole('super_admin'), (req, res) => {
  const { title, body, audience } = req.body ?? {};
  if (typeof title !== 'string' || typeof body !== 'string' || title.trim().length < 2) {
    fail(res, 400, 'INVALID_ANNOUNCEMENT', 'Title and message are required.');
    return;
  }
  const ann = {
    id: db.newId('ann'),
    title: title.trim().slice(0, 100),
    body: body.trim().slice(0, 400),
    audience: ['all', 'shopkeepers', 'customers'].includes(audience) ? audience : 'all',
    active: true,
    createdAt: new Date().toISOString(),
  };
  db.announcements.unshift(ann);
  ok(res, ann, 201);
});

app.get('/api/admin/security-logs', requireAuth, requireRole('super_admin'), (_req, res) => {
  ok(res, db.securityLogs);
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  fail(res, 404, 'ROUTE_NOT_FOUND', 'API endpoint not found.');
});

// Global error handler — never leak stack traces
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server error]', err.message);
  fail(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
});

// Serve generated assets explicitly so /src/assets/images/* always resolves
app.use('/src/assets', express.static(path.resolve(__dirname, 'src/assets')));

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`DukaanMitra AI server running at http://localhost:${port}`);
  });
}

startServer();
