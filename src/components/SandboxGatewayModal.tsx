import { useState } from 'react';
import { ShieldCheck, X, AlertTriangle } from 'lucide-react';
import type { PaymentInitiateResult } from '../types.ts';
import { api, ApiError, formatNpr } from '../lib/api.ts';

interface SandboxGatewayModalProps {
  session: PaymentInitiateResult | null;
  onCancel: () => void;
  onCallbackReady: (payload: { gateway: 'esewa' | 'khalti'; orderId: string; encodedData?: string; pidx?: string }) => void;
}

export function SandboxGatewayModal({ session, onCancel, onCallbackReady }: SandboxGatewayModalProps) {
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [error, setError] = useState('');

  if (!session || !session.sandboxSession) return null;
  const s = session.sandboxSession;
  const isEsewa = s.gateway === 'esewa';

  async function trigger(
    outcome: 'success' | 'cancelled' | 'failed' | 'expired' | 'amount_mismatch' | 'tampered_signature',
  ) {
    setError('');
    setSubmitting(outcome);
    try {
      const res = await api.sandboxComplete(s.transactionId, outcome);
      onCallbackReady({
        gateway: s.gateway,
        orderId: s.orderId,
        encodedData: res.encodedData,
        pidx: res.pidx,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete sandbox action.');
      setSubmitting(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        {/* Gateway header */}
        <div
          className={`flex items-center justify-between px-6 py-4 text-white ${
            isEsewa ? 'bg-esewa' : 'bg-khalti'
          }`}
        >
          <div>
            <p className="font-display text-lg font-semibold">
              {isEsewa ? 'eSewa ePay v2' : 'Khalti ePayment v2'}
            </p>
            <p className="text-xs text-white/90">
              Sandbox Test Mode · Real server verification runs after selection
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={Boolean(submitting)}
            aria-label="Close sandbox payment screen"
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              No live merchant secret key is configured on this server. This screen simulates the
              gateway redirect and emits a signed callback payload straight into the real{' '}
              <span className="font-mono">{isEsewa ? '/api/payments/esewa/verify' : '/api/payments/khalti/verify'}</span>{' '}
              verifier.
            </p>
          </div>

          <div className="divide-y divide-line rounded-lg border border-line bg-canvas text-sm">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-muted">Merchant</span>
              <span className="font-medium text-ink">{s.shopName}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-muted">Order tracking ID</span>
              <span className="font-mono text-xs text-ink">{s.trackingId}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-muted">
                {isEsewa ? 'transaction_uuid' : 'pidx (payment index)'}
              </span>
              <span className="font-mono text-xs text-ink">{isEsewa ? s.transactionUuid : s.pidx}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-muted">Authoritative amount</span>
              <span className="font-mono font-semibold tabular-nums text-ink">
                {formatNpr(s.amountNpr)}
                {!isEsewa && (
                  <span className="ml-2 text-xs font-normal text-muted">
                    ({s.amountPaisa} paisa)
                  </span>
                )}
              </span>
            </div>
            {isEsewa && s.signature && (
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-muted">HMAC-SHA256 signature</span>
                <span className="font-mono text-xs text-muted">
                  {s.signature.slice(0, 14)}...{s.signature.slice(-6)}
                </span>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={Boolean(submitting)}
              onClick={() => trigger('success')}
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-60 ${
                isEsewa ? 'bg-esewa hover:bg-esewa-hover' : 'bg-khalti hover:bg-khalti-hover'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting === 'success' ? 'Signing & redirecting...' : `Approve & Pay ${formatNpr(s.amountNpr)}`}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => trigger('cancelled')}
                className="rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-60"
              >
                {submitting === 'cancelled' ? 'Processing...' : 'Cancel Payment'}
              </button>
              <button
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => trigger('failed')}
                className="rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-60"
              >
                {submitting === 'failed' ? 'Processing...' : 'Simulate Failure'}
              </button>
              <button
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => trigger('amount_mismatch')}
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
              >
                Test Amount Mismatch
              </button>
              <button
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => trigger('tampered_signature')}
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900 hover:bg-red-100 disabled:opacity-60"
              >
                {isEsewa ? 'Test Tampered Signature' : 'Test Invalid pidx'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
