import { CheckCircle2, XCircle, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import type { PaymentVerifyResult } from '../types.ts';
import { formatNpr } from '../lib/api.ts';

interface PaymentVerificationModalProps {
  open: boolean;
  gateway: 'esewa' | 'khalti' | null;
  verifying: boolean;
  result: PaymentVerifyResult | null;
  onClose: () => void;
  onRetry: (orderId: string, gateway: 'esewa' | 'khalti') => void;
  onTrackOrder: (trackingId: string) => void;
}

export function PaymentVerificationModal({
  open,
  gateway,
  verifying,
  result,
  onClose,
  onRetry,
  onTrackOrder,
}: PaymentVerificationModalProps) {
  if (!open) return null;

  const isSuccess = Boolean(result?.verified);
  const isSecurityFlag =
    result?.status === 'tampered' || result?.status === 'amount_mismatch';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-2xl">
        {verifying ? (
          <div className="py-6 text-center">
            <Loader2 className="mx-auto h-9 w-9 animate-spin text-brand" />
            <h3 className="mt-4 font-display text-lg font-semibold text-ink">
              Verifying {gateway === 'esewa' ? 'eSewa' : 'Khalti'} payment
            </h3>
            <p className="mt-1.5 text-sm text-muted">
              Validating {gateway === 'esewa' ? 'HMAC-SHA256 signature and status endpoint' : 'pidx via server-to-server Khalti lookup'} before confirming your order.
            </p>
            <div className="mt-5 space-y-2 rounded-lg border border-line bg-canvas p-3.5 text-left text-xs text-muted">
              <p>1. Callback token received from gateway</p>
              <p>2. Verifying cryptographic integrity & exact NPR amount</p>
              <p>3. Confirming server-to-server settlement status</p>
            </div>
          </div>
        ) : result ? (
          <div>
            <div className="flex items-start gap-3">
              {isSuccess ? (
                <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-emerald-700" />
              ) : isSecurityFlag ? (
                <ShieldAlert className="mt-0.5 h-7 w-7 shrink-0 text-red-700" />
              ) : (
                <XCircle className="mt-0.5 h-7 w-7 shrink-0 text-amber-700" />
              )}
              <div>
                <h3 className="font-display text-lg font-semibold text-ink">
                  {isSuccess
                    ? result.alreadySettled
                      ? 'Order already verified'
                      : 'Payment verified & order confirmed'
                    : isSecurityFlag
                      ? 'Payment blocked by security check'
                      : result.status === 'cancelled'
                        ? 'Payment cancelled'
                        : 'Payment verification failed'}
                </h3>
                <p className="mt-1 text-sm text-muted">
                  {isSuccess
                    ? 'Your transaction passed server-side cryptographic and amount verification.'
                    : result.errorMessage || 'Order remains unpaid until payment is verified.'}
                </p>
              </div>
            </div>

            {result.order && (
              <div className="mt-5 divide-y divide-line rounded-lg border border-line bg-canvas text-sm">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-muted">Tracking ID</span>
                  <span className="font-mono text-xs font-medium text-ink">
                    {result.order.trackingId}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-muted">Order status</span>
                  <span className="font-medium capitalize text-ink">
                    {result.order.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-muted">Payment status</span>
                  <span
                    className={`font-medium capitalize ${
                      isSuccess ? 'text-emerald-700' : isSecurityFlag ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {result.order.paymentStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-muted">Total</span>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {formatNpr(result.order.totalNpr)}
                  </span>
                </div>
                {result.transaction?.gatewayRefId && (
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Gateway reference</span>
                    <span className="font-mono text-xs text-ink">
                      {result.transaction.gatewayRefId}
                    </span>
                  </div>
                )}
                {result.transaction?.verificationTokenHash && (
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Audit hash</span>
                    <span className="font-mono text-xs text-muted">
                      {result.transaction.verificationTokenHash}
                    </span>
                  </div>
                )}
                {result.errorCode && (
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <span className="text-muted">Diagnostic code</span>
                    <span className="font-mono text-xs text-red-700">{result.errorCode}</span>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 space-y-2.5">
              {isSuccess && result.order ? (
                <button
                  type="button"
                  onClick={() => onTrackOrder(result.order!.trackingId)}
                  className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-hover"
                >
                  Track Order {result.order.trackingId}
                </button>
              ) : (
                result.order &&
                result.order.paymentStatus !== 'paid' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onRetry(result.order!.id, 'esewa')}
                      className="flex items-center justify-center gap-1.5 rounded-lg bg-esewa px-3 py-2.5 text-xs font-semibold text-white hover:bg-esewa-hover"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry eSewa
                    </button>
                    <button
                      type="button"
                      onClick={() => onRetry(result.order!.id, 'khalti')}
                      className="flex items-center justify-center gap-1.5 rounded-lg bg-khalti px-3 py-2.5 text-xs font-semibold text-white hover:bg-khalti-hover"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry Khalti
                    </button>
                  </div>
                )
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-ink hover:bg-subtle"
              >
                {isSuccess ? 'Continue browsing' : 'Close'}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
