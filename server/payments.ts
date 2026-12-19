import crypto from 'node:crypto';
import type {
  GatewayMode,
  Order,
  PaymentGatewayConfig,
  PaymentInitiateResult,
  PaymentTransaction,
  PaymentVerifyResult,
  Shop,
} from '../src/types.ts';
import { safeEqualStrings, sha256Hash } from './security.ts';
import { db } from './store.ts';

// Ephemeral in-memory HMAC secret strictly for sandbox testing when live env keys are unset
const SANDBOX_ESEWA_SECRET = crypto.randomBytes(32).toString('hex');
const SANDBOX_ESEWA_PRODUCT_CODE = 'EPAYTEST_SANDBOX';

interface SandboxKhaltiRecord {
  pidx: string;
  orderId: string;
  transactionUuid: string;
  amountPaisa: number;
  status: 'Initiated' | 'Pending' | 'Completed' | 'User canceled' | 'Expired' | 'Failed';
  gatewayRefId?: string;
  reportedAmountPaisa?: number;
  createdAt: number;
}

const sandboxKhaltiLedger = new Map<string, SandboxKhaltiRecord>();
const sandboxEsewaLedger = new Map<
  string,
  { status: 'PENDING' | 'COMPLETE' | 'CANCELED' | 'FULL_REFUND' | 'NOT_FOUND'; totalAmount: number; refId?: string }
>();

export function getEsewaMode(): GatewayMode {
  return process.env.ESEWA_MERCHANT_CODE?.trim() && process.env.ESEWA_SECRET_KEY?.trim()
    ? 'live'
    : 'sandbox';
}

export function getKhaltiMode(): GatewayMode {
  return process.env.KHALTI_SECRET_KEY?.trim() ? 'live' : 'sandbox';
}

function getEsewaConfig() {
  const mode = getEsewaMode();
  const baseUrl = (process.env.ESEWA_BASE_URL?.trim() || 'https://rc-epay.esewa.com.np').replace(
    /\/+$/,
    '',
  );
  return {
    mode,
    baseUrl,
    formUrl: `${baseUrl}/api/epay/main/v2/form`,
    statusUrl: `${baseUrl}/api/epay/transaction/status/`,
    productCode:
      mode === 'live' ? process.env.ESEWA_MERCHANT_CODE!.trim() : SANDBOX_ESEWA_PRODUCT_CODE,
    secretKey: mode === 'live' ? process.env.ESEWA_SECRET_KEY!.trim() : SANDBOX_ESEWA_SECRET,
  };
}

function getKhaltiConfig() {
  const mode = getKhaltiMode();
  const baseUrl = (process.env.KHALTI_BASE_URL?.trim() || 'https://dev.khalti.com').replace(
    /\/+$/,
    '',
  );
  return {
    mode,
    baseUrl,
    initiateUrl: `${baseUrl}/api/v2/epayment/initiate/`,
    lookupUrl: `${baseUrl}/api/v2/epayment/lookup/`,
    secretKey: mode === 'live' ? process.env.KHALTI_SECRET_KEY!.trim() : '',
  };
}

export function getPaymentGatewayConfig(): PaymentGatewayConfig {
  const esewa = getEsewaConfig();
  const khalti = getKhaltiConfig();
  return {
    esewa: {
      enabled: db.platformSettings.esewaEnabled,
      mode: esewa.mode,
      endpointLabel: esewa.mode === 'live' ? 'eSewa ePay v2' : 'eSewa ePay v2 (Sandbox Simulator)',
    },
    khalti: {
      enabled: db.platformSettings.khaltiEnabled,
      mode: khalti.mode,
      endpointLabel:
        khalti.mode === 'live' ? 'Khalti ePayment v2' : 'Khalti ePayment v2 (Sandbox Simulator)',
    },
    cod: {
      enabled: db.platformSettings.codEnabled,
    },
  };
}

export function formatEsewaAmount(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

export function computeEsewaHmac(
  secretKey: string,
  signedFieldNames: string,
  fields: Record<string, string | number>,
): string {
  const names = signedFieldNames
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const message = names.map((name) => `${name}=${String(fields[name] ?? '')}`).join(',');
  return crypto.createHmac('sha256', secretKey).update(message, 'utf8').digest('base64');
}

export function verifyEsewaResponseSignature(
  secretKey: string,
  payload: Record<string, unknown>,
): boolean {
  const signedFieldNames = payload.signed_field_names;
  const incomingSignature = payload.signature;
  if (typeof signedFieldNames !== 'string' || typeof incomingSignature !== 'string') {
    return false;
  }
  const names = signedFieldNames
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Require minimum integrity fields
  if (!names.includes('transaction_uuid') || !names.includes('total_amount')) {
    return false;
  }
  const fieldMap: Record<string, string> = {};
  for (const name of names) {
    if (payload[name] === undefined || payload[name] === null) return false;
    fieldMap[name] = String(payload[name]);
  }
  const expected = computeEsewaHmac(secretKey, signedFieldNames, fieldMap);
  return safeEqualStrings(expected, incomingSignature);
}

function generateTransactionUuid(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${ts}-${rnd}`;
}

// Atomically settle an order after verified cryptographic + server-to-server check
function settleVerifiedOrder(params: {
  order: Order;
  tx: PaymentTransaction;
  gatewayRefId: string;
  verificationTokenMaterial: string;
  signatureVerified: boolean;
  serverVerified: boolean;
}): PaymentVerifyResult {
  const { order, tx, gatewayRefId, verificationTokenMaterial, signatureVerified, serverVerified } =
    params;

  if (tx.status === 'completed' && order.paymentStatus === 'paid') {
    return {
      verified: true,
      alreadySettled: true,
      status: 'completed',
      order,
      transaction: tx,
    };
  }

  // Verify stock before decrementing
  for (const item of order.items) {
    const product = db.products.find((p) => p.id === item.productId && p.shopId === order.shopId);
    if (!product || product.stock < item.quantity) {
      const now = new Date().toISOString();
      tx.status = 'refund_required';
      tx.gatewayRefId = gatewayRefId;
      tx.signatureVerified = signatureVerified;
      tx.serverVerified = serverVerified;
      tx.verificationTokenHash = sha256Hash(verificationTokenMaterial);
      tx.errorCode = 'STOCK_DEPLETED_POST_PAYMENT';
      tx.errorMessage = `Payment received (${gatewayRefId}) but stock depleted for ${item.name}. Manual refund required.`;
      tx.updatedAt = now;
      tx.verifiedAt = now;

      order.paymentStatus = 'refund_required';
      order.gatewayRefId = gatewayRefId;
      order.paymentTransactionId = tx.id;
      order.updatedAt = now;
      order.timeline.push({
        status: 'refund_required',
        note: `Payment verified (${gatewayRefId}), flagged for refund: ${item.name} went out of stock`,
        timestamp: now,
        actor: 'Payment Verifier',
      });

      db.addSecurityLog({
        severity: 'warning',
        event: 'PAYMENT_REFUND_REQUIRED',
        actor: order.customerId,
        detail: `Stock depleted post-payment on order ${order.trackingId} (${gatewayRefId}).`,
      });

      return {
        verified: false,
        status: 'refund_required',
        order,
        transaction: tx,
        errorCode: tx.errorCode,
        errorMessage: tx.errorMessage,
      };
    }
  }

  const now = new Date().toISOString();
  const gatewayLabel = tx.gateway === 'esewa' ? 'eSewa ePay v2' : 'Khalti ePayment v2';

  // Atomically decrement stock and record inventory logs
  for (const item of order.items) {
    const product = db.products.find((p) => p.id === item.productId && p.shopId === order.shopId);
    if (product) {
      const previousStock = product.stock;
      product.stock = Math.max(0, product.stock - item.quantity);
      product.soldCount += item.quantity;
      product.updatedAt = now;
      db.inventoryLogs.unshift({
        id: db.newId('inv'),
        shopId: order.shopId,
        productId: product.id,
        productName: product.name,
        delta: -item.quantity,
        previousStock,
        newStock: product.stock,
        reason: `Order ${order.trackingId} settled via ${gatewayLabel}`,
        actor: 'Payment Verifier',
        timestamp: now,
      });
    }
  }

  tx.status = 'completed';
  tx.gatewayRefId = gatewayRefId;
  tx.signatureVerified = signatureVerified;
  tx.serverVerified = serverVerified;
  tx.verificationTokenHash = sha256Hash(verificationTokenMaterial);
  tx.errorCode = undefined;
  tx.errorMessage = undefined;
  tx.updatedAt = now;
  tx.verifiedAt = now;

  order.paymentStatus = 'paid';
  order.status = 'confirmed';
  order.paymentTransactionId = tx.id;
  order.gatewayRefId = gatewayRefId;
  order.updatedAt = now;
  order.timeline.push({
    status: 'confirmed',
    note: `Payment verified via ${gatewayLabel} (${gatewayRefId}) · NPR ${order.totalNpr.toLocaleString()}`,
    timestamp: now,
    actor: 'Payment Verifier',
  });

  db.usage.paymentVerificationsToday += 1;
  db.addSecurityLog({
    severity: 'info',
    event: 'PAYMENT_VERIFIED',
    actor: order.customerId,
    detail: `${gatewayLabel} verified for ${order.trackingId} (ref ${gatewayRefId}, NPR ${order.totalNpr}, mode: ${tx.mode}).`,
  });

  return {
    verified: true,
    status: 'completed',
    order,
    transaction: tx,
  };
}

function recordFailedTx(params: {
  tx: PaymentTransaction;
  order: Order;
  status: PaymentTransaction['status'];
  errorCode: string;
  errorMessage: string;
  signatureVerified?: boolean;
  serverVerified?: boolean;
  severity?: 'info' | 'warning' | 'critical';
}): PaymentVerifyResult {
  const { tx, order, status, errorCode, errorMessage } = params;
  const now = new Date().toISOString();
  tx.status = status;
  tx.errorCode = errorCode;
  tx.errorMessage = errorMessage;
  tx.signatureVerified = Boolean(params.signatureVerified);
  tx.serverVerified = Boolean(params.serverVerified);
  tx.updatedAt = now;

  if (order.paymentStatus !== 'paid') {
    order.paymentStatus = status === 'cancelled' ? 'cancelled' : 'failed';
    order.updatedAt = now;
    order.timeline.push({
      status: order.paymentStatus,
      note: `${tx.gateway.toUpperCase()} payment ${status.replace('_', ' ')}: ${errorMessage}`,
      timestamp: now,
      actor: 'Payment Verifier',
    });
  }

  db.addSecurityLog({
    severity: params.severity ?? (status === 'tampered' || status === 'amount_mismatch' ? 'critical' : 'warning'),
    event: `PAYMENT_${status.toUpperCase()}`,
    actor: order.customerId,
    detail: `${order.trackingId} [${errorCode}]: ${errorMessage}`,
  });

  return {
    verified: false,
    status,
    order,
    transaction: tx,
    errorCode,
    errorMessage,
  };
}

// Cancel prior unsettled transactions before issuing a retry
export function cancelPendingTransactionsForOrder(orderId: string): void {
  const now = new Date().toISOString();
  for (const tx of db.paymentTransactions) {
    if (tx.orderId === orderId && tx.status === 'initiated') {
      tx.status = 'expired';
      tx.errorCode = 'SUPERSEDED_BY_RETRY';
      tx.errorMessage = 'Replaced by a newer payment attempt.';
      tx.updatedAt = now;
    }
  }
}

export function initiateEsewaPayment(params: {
  order: Order;
  shop: Shop;
  appBaseUrl: string;
}): PaymentInitiateResult {
  const { order, shop, appBaseUrl } = params;
  const cfg = getEsewaConfig();
  cancelPendingTransactionsForOrder(order.id);

  const transactionUuid = generateTransactionUuid('DM-ESW');
  const totalAmountStr = formatEsewaAmount(order.totalNpr);
  const amountStr = formatEsewaAmount(order.subtotalNpr);
  const deliveryStr = formatEsewaAmount(order.deliveryFeeNpr);
  const signedFieldNames = 'total_amount,transaction_uuid,product_code';

  const signature = computeEsewaHmac(cfg.secretKey, signedFieldNames, {
    total_amount: totalAmountStr,
    transaction_uuid: transactionUuid,
    product_code: cfg.productCode,
  });

  const now = new Date().toISOString();
  const priorAttempts = db.paymentTransactions.filter((t) => t.orderId === order.id).length;

  const tx: PaymentTransaction = {
    id: db.newId('tx_esw'),
    orderId: order.id,
    trackingId: order.trackingId,
    shopId: shop.id,
    customerId: order.customerId,
    gateway: 'esewa',
    mode: cfg.mode,
    amountNpr: order.totalNpr,
    amountPaisa: Math.round(order.totalNpr * 100),
    transactionUuid,
    status: 'initiated',
    signatureVerified: false,
    serverVerified: false,
    attempts: priorAttempts + 1,
    createdAt: now,
    updatedAt: now,
  };
  db.paymentTransactions.unshift(tx);

  order.paymentMethod = 'esewa';
  order.paymentStatus = 'pending';
  order.paymentTransactionId = tx.id;
  order.updatedAt = now;

  if (cfg.mode === 'sandbox') {
    sandboxEsewaLedger.set(transactionUuid, {
      status: 'PENDING',
      totalAmount: order.totalNpr,
    });
    return {
      orderId: order.id,
      trackingId: order.trackingId,
      transactionId: tx.id,
      gateway: 'esewa',
      mode: 'sandbox',
      amountNpr: order.totalNpr,
      amountPaisa: tx.amountPaisa,
      transactionUuid,
      sandboxSession: {
        gateway: 'esewa',
        transactionId: tx.id,
        orderId: order.id,
        trackingId: order.trackingId,
        shopName: shop.name,
        amountNpr: order.totalNpr,
        amountPaisa: tx.amountPaisa,
        transactionUuid,
        productCode: cfg.productCode,
        signedFieldNames,
        signature,
      },
    };
  }

  const successUrl = `${appBaseUrl}/?payment=esewa&orderId=${encodeURIComponent(order.id)}`;
  const failureUrl = `${appBaseUrl}/?payment=esewa&status=cancelled&orderId=${encodeURIComponent(order.id)}&tx=${encodeURIComponent(transactionUuid)}`;

  return {
    orderId: order.id,
    trackingId: order.trackingId,
    transactionId: tx.id,
    gateway: 'esewa',
    mode: 'live',
    amountNpr: order.totalNpr,
    amountPaisa: tx.amountPaisa,
    transactionUuid,
    formUrl: cfg.formUrl,
    formFields: {
      amount: amountStr,
      tax_amount: '0',
      total_amount: totalAmountStr,
      transaction_uuid: transactionUuid,
      product_code: cfg.productCode,
      product_service_charge: '0',
      product_delivery_charge: deliveryStr,
      success_url: successUrl,
      failure_url: failureUrl,
      signed_field_names: signedFieldNames,
      signature,
    },
  };
}

export async function verifyEsewaPayment(params: {
  encodedData: string;
  requesterId: string;
  requesterRole: string;
}): Promise<PaymentVerifyResult> {
  const cfg = getEsewaConfig();
  let decoded: Record<string, unknown>;
  try {
    const raw = Buffer.from(params.encodedData, 'base64').toString('utf8');
    decoded = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {
      verified: false,
      status: 'tampered',
      errorCode: 'INVALID_CALLBACK_PAYLOAD',
      errorMessage: 'The eSewa verification payload could not be decoded.',
    };
  }

  const transactionUuid =
    typeof decoded.transaction_uuid === 'string' ? decoded.transaction_uuid : '';
  if (!transactionUuid) {
    return {
      verified: false,
      status: 'tampered',
      errorCode: 'MISSING_TRANSACTION_UUID',
      errorMessage: 'Missing transaction reference in eSewa response.',
    };
  }

  const tx = db.paymentTransactions.find(
    (t) => t.gateway === 'esewa' && t.transactionUuid === transactionUuid,
  );
  if (!tx) {
    return {
      verified: false,
      status: 'failed',
      errorCode: 'TRANSACTION_NOT_FOUND',
      errorMessage: 'No matching eSewa transaction was initiated by this server.',
    };
  }

  const order = db.orders.find((o) => o.id === tx.orderId);
  if (!order) {
    return {
      verified: false,
      status: 'failed',
      errorCode: 'ORDER_NOT_FOUND',
      errorMessage: 'Associated order could not be located.',
    };
  }

  if (
    !order.customerId.startsWith('guest_') &&
    params.requesterRole !== 'super_admin' &&
    order.customerId !== params.requesterId &&
    db.shops.find((s) => s.id === order.shopId)?.ownerId !== params.requesterId
  ) {
    return {
      verified: false,
      status: 'failed',
      errorCode: 'FORBIDDEN',
      errorMessage: 'You are not authorized to verify this order payment.',
    };
  }

  // Idempotent return if already settled
  if (tx.status === 'completed' && order.paymentStatus === 'paid') {
    return {
      verified: true,
      alreadySettled: true,
      status: 'completed',
      order,
      transaction: tx,
    };
  }

  // Step 1: Verify HMAC-SHA256 signature with timing-safe comparison
  const sigValid = verifyEsewaResponseSignature(cfg.secretKey, decoded);
  if (!sigValid) {
    return recordFailedTx({
      tx,
      order,
      status: 'tampered',
      errorCode: 'INVALID_SIGNATURE',
      errorMessage:
        'HMAC-SHA256 signature verification failed. This callback payload may have been modified.',
      signatureVerified: false,
      serverVerified: false,
      severity: 'critical',
    });
  }

  // Step 2: Check reported amount matches authoritative server total
  const reportedAmount = Number(String(decoded.total_amount ?? '').replace(/,/g, ''));
  if (!Number.isFinite(reportedAmount) || Math.abs(reportedAmount - tx.amountNpr) > 0.01) {
    return recordFailedTx({
      tx,
      order,
      status: 'amount_mismatch',
      errorCode: 'AMOUNT_MISMATCH',
      errorMessage: `Reported amount (NPR ${reportedAmount}) does not match authoritative order total (NPR ${tx.amountNpr}).`,
      signatureVerified: true,
      serverVerified: false,
      severity: 'critical',
    });
  }

  const reportedStatus = String(decoded.status ?? '').toUpperCase();
  const refId =
    typeof decoded.transaction_code === 'string' && decoded.transaction_code
      ? decoded.transaction_code
      : `ESW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  if (reportedStatus === 'CANCELED' || reportedStatus === 'CANCELLED') {
    return recordFailedTx({
      tx,
      order,
      status: 'cancelled',
      errorCode: 'PAYMENT_CANCELLED',
      errorMessage: 'Payment was cancelled before completion on eSewa.',
      signatureVerified: true,
      serverVerified: false,
      severity: 'info',
    });
  }

  if (reportedStatus !== 'COMPLETE') {
    return recordFailedTx({
      tx,
      order,
      status: 'failed',
      errorCode: 'INCOMPLETE_STATUS',
      errorMessage: `eSewa returned non-complete status: ${reportedStatus || 'UNKNOWN'}.`,
      signatureVerified: true,
      serverVerified: false,
    });
  }

  // Step 3: Mandatory server-to-server status verification
  let serverStatus = 'NOT_FOUND';
  let serverTotal = 0;
  let serverRefId = refId;

  if (tx.mode === 'sandbox') {
    const record = sandboxEsewaLedger.get(transactionUuid);
    if (!record) {
      return recordFailedTx({
        tx,
        order,
        status: 'failed',
        errorCode: 'SANDBOX_STATUS_MISSING',
        errorMessage: 'Transaction was not found in the eSewa sandbox ledger.',
        signatureVerified: true,
        serverVerified: false,
      });
    }
    serverStatus = record.status;
    serverTotal = record.totalAmount;
    serverRefId = record.refId || refId;
  } else {
    try {
      const url = new URL(cfg.statusUrl);
      url.searchParams.set('product_code', cfg.productCode);
      url.searchParams.set('total_amount', formatEsewaAmount(tx.amountNpr));
      url.searchParams.set('transaction_uuid', transactionUuid);

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        return recordFailedTx({
          tx,
          order,
          status: 'failed',
          errorCode: 'GATEWAY_STATUS_ERROR',
          errorMessage: `eSewa status verification returned HTTP ${response.status}. Please retry verification.`,
          signatureVerified: true,
          serverVerified: false,
        });
      }
      const statusJson = (await response.json()) as Record<string, unknown>;
      serverStatus = String(statusJson.status ?? '').toUpperCase();
      serverTotal = Number(statusJson.total_amount ?? 0);
      if (typeof statusJson.ref_id === 'string' && statusJson.ref_id) {
        serverRefId = statusJson.ref_id;
      }
    } catch {
      return {
        verified: false,
        status: 'initiated',
        order,
        transaction: tx,
        errorCode: 'GATEWAY_UNREACHABLE',
        errorMessage: 'Could not reach eSewa status endpoint right now. Please retry verification.',
      };
    }
  }

  if (serverStatus !== 'COMPLETE') {
    return recordFailedTx({
      tx,
      order,
      status: serverStatus === 'CANCELED' ? 'cancelled' : 'failed',
      errorCode: 'SERVER_STATUS_MISMATCH',
      errorMessage: `Server-to-server eSewa verification returned ${serverStatus}. Order remains unpaid.`,
      signatureVerified: true,
      serverVerified: false,
      severity: 'critical',
    });
  }

  if (Math.abs(serverTotal - tx.amountNpr) > 0.01) {
    return recordFailedTx({
      tx,
      order,
      status: 'amount_mismatch',
      errorCode: 'SERVER_AMOUNT_MISMATCH',
      errorMessage: `Server verification amount (NPR ${serverTotal}) does not match order total (NPR ${tx.amountNpr}).`,
      signatureVerified: true,
      serverVerified: false,
      severity: 'critical',
    });
  }

  return settleVerifiedOrder({
    order,
    tx,
    gatewayRefId: serverRefId,
    verificationTokenMaterial: `esewa:${transactionUuid}:${serverRefId}:${tx.amountNpr}`,
    signatureVerified: true,
    serverVerified: true,
  });
}

export async function initiateKhaltiPayment(params: {
  order: Order;
  shop: Shop;
  appBaseUrl: string;
}): Promise<{ result?: PaymentInitiateResult; error?: string; code?: string }> {
  const { order, shop, appBaseUrl } = params;
  const cfg = getKhaltiConfig();
  cancelPendingTransactionsForOrder(order.id);

  const transactionUuid = generateTransactionUuid('DM-KHL');
  const amountPaisa = Math.round(order.totalNpr * 100);
  const now = new Date().toISOString();
  const priorAttempts = db.paymentTransactions.filter((t) => t.orderId === order.id).length;

  let pidx: string;
  let paymentUrl: string | undefined;

  if (cfg.mode === 'sandbox') {
    pidx = `khl_pidx_${crypto.randomBytes(10).toString('hex')}`;
    sandboxKhaltiLedger.set(pidx, {
      pidx,
      orderId: order.id,
      transactionUuid,
      amountPaisa,
      status: 'Initiated',
      createdAt: Date.now(),
    });
  } else {
    try {
      const returnUrl = `${appBaseUrl}/?payment=khalti&orderId=${encodeURIComponent(order.id)}`;
      const response = await fetch(cfg.initiateUrl, {
        method: 'POST',
        headers: {
          Authorization: `Key ${cfg.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          return_url: returnUrl,
          website_url: appBaseUrl,
          amount: amountPaisa,
          purchase_order_id: order.trackingId,
          purchase_order_name: `${shop.name} Order ${order.trackingId}`,
          customer_info: {
            name: order.customerDetails.name,
            email:
              db.users.find((u) => u.id === order.customerId)?.email || 'customer@dukaanmitra.local',
            phone: order.customerDetails.phone,
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data = (await response.json()) as Record<string, unknown>;
      if (!response.ok || typeof data.pidx !== 'string' || typeof data.payment_url !== 'string') {
        const msg =
          typeof data.detail === 'string'
            ? data.detail
            : 'Khalti could not initiate this payment session. Please verify merchant configuration.';
        return { error: msg, code: 'KHALTI_INITIATE_FAILED' };
      }
      pidx = data.pidx;
      paymentUrl = data.payment_url;
    } catch {
      return {
        error: 'Unable to reach Khalti payment gateway right now. Please try again.',
        code: 'KHALTI_NETWORK_ERROR',
      };
    }
  }

  const tx: PaymentTransaction = {
    id: db.newId('tx_khl'),
    orderId: order.id,
    trackingId: order.trackingId,
    shopId: shop.id,
    customerId: order.customerId,
    gateway: 'khalti',
    mode: cfg.mode,
    amountNpr: order.totalNpr,
    amountPaisa,
    transactionUuid,
    pidx,
    status: 'initiated',
    signatureVerified: false,
    serverVerified: false,
    attempts: priorAttempts + 1,
    createdAt: now,
    updatedAt: now,
  };
  db.paymentTransactions.unshift(tx);

  order.paymentMethod = 'khalti';
  order.paymentStatus = 'pending';
  order.paymentTransactionId = tx.id;
  order.updatedAt = now;

  if (cfg.mode === 'sandbox') {
    return {
      result: {
        orderId: order.id,
        trackingId: order.trackingId,
        transactionId: tx.id,
        gateway: 'khalti',
        mode: 'sandbox',
        amountNpr: order.totalNpr,
        amountPaisa,
        transactionUuid,
        pidx,
        sandboxSession: {
          gateway: 'khalti',
          transactionId: tx.id,
          orderId: order.id,
          trackingId: order.trackingId,
          shopName: shop.name,
          amountNpr: order.totalNpr,
          amountPaisa,
          transactionUuid,
          pidx,
        },
      },
    };
  }

  return {
    result: {
      orderId: order.id,
      trackingId: order.trackingId,
      transactionId: tx.id,
      gateway: 'khalti',
      mode: 'live',
      amountNpr: order.totalNpr,
      amountPaisa,
      transactionUuid,
      pidx,
      paymentUrl,
    },
  };
}

export async function verifyKhaltiPayment(params: {
  pidx: string;
  orderId?: string;
  requesterId: string;
  requesterRole: string;
}): Promise<PaymentVerifyResult> {
  const cfg = getKhaltiConfig();
  const tx = db.paymentTransactions.find(
    (t) =>
      t.gateway === 'khalti' &&
      t.pidx === params.pidx &&
      (!params.orderId || t.orderId === params.orderId),
  );
  if (!tx) {
    return {
      verified: false,
      status: 'tampered',
      errorCode: 'PIDX_NOT_FOUND',
      errorMessage: 'The provided Khalti payment index (pidx) does not match any active transaction.',
    };
  }

  const order = db.orders.find((o) => o.id === tx.orderId);
  if (!order) {
    return {
      verified: false,
      status: 'failed',
      errorCode: 'ORDER_NOT_FOUND',
      errorMessage: 'Associated order could not be located.',
    };
  }

  if (
    !order.customerId.startsWith('guest_') &&
    params.requesterRole !== 'super_admin' &&
    order.customerId !== params.requesterId &&
    db.shops.find((s) => s.id === order.shopId)?.ownerId !== params.requesterId
  ) {
    return {
      verified: false,
      status: 'failed',
      errorCode: 'FORBIDDEN',
      errorMessage: 'You are not authorized to verify this order payment.',
    };
  }

  if (tx.status === 'completed' && order.paymentStatus === 'paid') {
    return {
      verified: true,
      alreadySettled: true,
      status: 'completed',
      order,
      transaction: tx,
    };
  }

  let lookupStatus = '';
  let lookupAmountPaisa = 0;
  let transactionIdRef = '';

  if (tx.mode === 'sandbox') {
    const rec = sandboxKhaltiLedger.get(params.pidx);
    if (!rec) {
      return recordFailedTx({
        tx,
        order,
        status: 'expired',
        errorCode: 'SANDBOX_PIDX_EXPIRED',
        errorMessage: 'Khalti sandbox payment session expired or could not be found.',
      });
    }
    lookupStatus = rec.status;
    lookupAmountPaisa = rec.reportedAmountPaisa ?? rec.amountPaisa;
    transactionIdRef = rec.gatewayRefId || `KHL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  } else {
    try {
      const response = await fetch(cfg.lookupUrl, {
        method: 'POST',
        headers: {
          Authorization: `Key ${cfg.secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pidx: params.pidx }),
        signal: AbortSignal.timeout(10000),
      });
      const lookup = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        return recordFailedTx({
          tx,
          order,
          status: 'failed',
          errorCode: 'KHALTI_LOOKUP_ERROR',
          errorMessage:
            typeof lookup.detail === 'string'
              ? lookup.detail
              : `Khalti lookup returned HTTP ${response.status}.`,
        });
      }
      lookupStatus = String(lookup.status ?? '');
      lookupAmountPaisa = Number(lookup.total_amount ?? 0);
      transactionIdRef =
        typeof lookup.transaction_id === 'string' && lookup.transaction_id
          ? lookup.transaction_id
          : params.pidx;
    } catch {
      return {
        verified: false,
        status: 'initiated',
        order,
        transaction: tx,
        errorCode: 'KHALTI_UNREACHABLE',
        errorMessage: 'Could not reach Khalti lookup endpoint right now. Please retry verification.',
      };
    }
  }

  if (lookupStatus === 'User canceled') {
    return recordFailedTx({
      tx,
      order,
      status: 'cancelled',
      errorCode: 'PAYMENT_CANCELLED',
      errorMessage: 'Payment was cancelled by the customer on Khalti.',
      serverVerified: true,
      severity: 'info',
    });
  }

  if (lookupStatus === 'Expired') {
    return recordFailedTx({
      tx,
      order,
      status: 'expired',
      errorCode: 'PIDX_EXPIRED',
      errorMessage: 'The Khalti payment session expired. Start a fresh payment attempt to continue.',
      serverVerified: true,
      severity: 'info',
    });
  }

  if (lookupStatus === 'Pending' || lookupStatus === 'Initiated') {
    return {
      verified: false,
      status: 'initiated',
      order,
      transaction: tx,
      errorCode: 'PAYMENT_PENDING',
      errorMessage: 'Payment is still pending confirmation at Khalti. Check again in a few seconds.',
    };
  }

  if (lookupStatus !== 'Completed') {
    return recordFailedTx({
      tx,
      order,
      status: 'failed',
      errorCode: 'KHALTI_NOT_COMPLETED',
      errorMessage: `Khalti reported status "${lookupStatus || 'Unknown'}". Order remains unpaid.`,
      serverVerified: true,
    });
  }

  // Exact integer paisa verification
  if (!Number.isFinite(lookupAmountPaisa) || lookupAmountPaisa !== tx.amountPaisa) {
    return recordFailedTx({
      tx,
      order,
      status: 'amount_mismatch',
      errorCode: 'PAISA_AMOUNT_MISMATCH',
      errorMessage: `Khalti verified ${lookupAmountPaisa} paisa, expected ${tx.amountPaisa} paisa.`,
      serverVerified: true,
      severity: 'critical',
    });
  }

  return settleVerifiedOrder({
    order,
    tx,
    gatewayRefId: transactionIdRef,
    verificationTokenMaterial: `khalti:${params.pidx}:${transactionIdRef}:${lookupAmountPaisa}`,
    signatureVerified: true,
    serverVerified: true,
  });
}

// Signed Sandbox Simulator endpoint helper (strictly refused when live mode is active)
export function executeSandboxOutcome(params: {
  transactionId: string;
  outcome: 'success' | 'cancelled' | 'failed' | 'expired' | 'amount_mismatch' | 'tampered_signature';
  requesterId: string;
  requesterRole: string;
}): {
  ok: boolean;
  error?: string;
  status?: number;
  gateway?: 'esewa' | 'khalti';
  encodedData?: string;
  pidx?: string;
} {
  const tx = db.paymentTransactions.find((t) => t.id === params.transactionId);
  if (!tx) return { ok: false, status: 404, error: 'Payment transaction not found.' };
  if (tx.mode !== 'sandbox') {
    return {
      ok: false,
      status: 403,
      error: 'Sandbox simulation is disabled when live merchant credentials are active.',
    };
  }

  const order = db.orders.find((o) => o.id === tx.orderId);
  if (!order) return { ok: false, status: 404, error: 'Order not found.' };
  if (params.requesterRole !== 'super_admin' && order.customerId !== params.requesterId) {
    return { ok: false, status: 403, error: 'Unauthorized sandbox action.' };
  }

  if (tx.gateway === 'esewa') {
    const cfg = getEsewaConfig();
    const refId = `ESW-SBX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const reportedStatus =
      params.outcome === 'cancelled'
        ? 'CANCELED'
        : params.outcome === 'failed' || params.outcome === 'expired'
          ? 'PENDING'
          : 'COMPLETE';

    const reportedTotal =
      params.outcome === 'amount_mismatch'
        ? formatEsewaAmount(Math.max(1, tx.amountNpr - 50))
        : formatEsewaAmount(tx.amountNpr);

    sandboxEsewaLedger.set(tx.transactionUuid, {
      status: params.outcome === 'success' ? 'COMPLETE' : params.outcome === 'cancelled' ? 'CANCELED' : 'PENDING',
      totalAmount: tx.amountNpr,
      refId,
    });

    const signedFieldNames =
      'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names';
    const payload: Record<string, string> = {
      transaction_code: refId,
      status: reportedStatus,
      total_amount: reportedTotal,
      transaction_uuid: tx.transactionUuid,
      product_code: cfg.productCode,
      signed_field_names: signedFieldNames,
    };
    const validSignature = computeEsewaHmac(cfg.secretKey, signedFieldNames, payload);
    payload.signature =
      params.outcome === 'tampered_signature'
        ? `${validSignature.slice(0, -4)}XXXX`
        : validSignature;

    return {
      ok: true,
      gateway: 'esewa',
      encodedData: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64'),
    };
  }

  // Khalti sandbox
  if (!tx.pidx) return { ok: false, status: 400, error: 'Missing Khalti pidx.' };
  const khlRec = sandboxKhaltiLedger.get(tx.pidx);
  if (!khlRec) return { ok: false, status: 404, error: 'Sandbox Khalti session missing.' };

  const refId = `KHL-SBX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  khlRec.gatewayRefId = refId;

  if (params.outcome === 'success') {
    khlRec.status = 'Completed';
    khlRec.reportedAmountPaisa = tx.amountPaisa;
  } else if (params.outcome === 'cancelled') {
    khlRec.status = 'User canceled';
  } else if (params.outcome === 'expired') {
    khlRec.status = 'Expired';
  } else if (params.outcome === 'amount_mismatch') {
    khlRec.status = 'Completed';
    khlRec.reportedAmountPaisa = Math.max(100, tx.amountPaisa - 5000);
  } else if (params.outcome === 'tampered_signature') {
    return {
      ok: true,
      gateway: 'khalti',
      pidx: `${tx.pidx}_tampered`,
    };
  } else {
    khlRec.status = 'Failed';
  }

  return {
    ok: true,
    gateway: 'khalti',
    pidx: tx.pidx,
  };
}

export function sanitizeTransactionForClient(tx: PaymentTransaction) {
  return {
    ...tx,
    verificationTokenHash: tx.verificationTokenHash
      ? `${tx.verificationTokenHash.slice(0, 8)}...${tx.verificationTokenHash.slice(-6)}`
      : undefined,
  };
}
