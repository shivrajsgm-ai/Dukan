import { useState } from 'react';
import { X, Plus, Minus, Trash2, AlertCircle, Lock, Banknote } from 'lucide-react';
import type { Order, PaymentGatewayConfig, PaymentInitiateResult, Product, Shop, User } from '../types.ts';
import { api, ApiError, effectivePrice, formatNpr } from '../lib/api.ts';

export interface CartItem {
  product: Product;
  quantity: number;
}

interface CheckoutModalProps {
  open: boolean;
  shop: Shop | null;
  cart: CartItem[];
  user: User | null;
  gatewayConfig: PaymentGatewayConfig | null;
  onClose: () => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemove: (productId: string) => void;
  onClearCart: () => void;
  onCodSuccess: (order: Order) => void;
  onSandboxStart: (session: PaymentInitiateResult) => void;
}

function submitEsewaHiddenForm(formUrl: string, fields: Record<string, string>) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = formUrl;
  for (const [k, v] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = k;
    input.value = v;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export function CheckoutModal({
  open,
  shop,
  cart,
  user,
  gatewayConfig,
  onClose,
  onUpdateQty,
  onRemove,
  onClearCart,
  onCodSuccess,
  onSandboxStart,
}: CheckoutModalProps) {
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || shop?.city || 'Biratnagar');
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<'esewa' | 'khalti' | 'cod'>('esewa');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const subtotal = cart.reduce((sum, i) => sum + effectivePrice(i.product) * i.quantity, 0);
  const deliveryFee =
    shop && subtotal > 0 ? (subtotal >= shop.freeDeliveryThresholdNpr ? 0 : shop.deliveryFeeNpr) : 0;
  const total = subtotal + deliveryFee;

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!shop || cart.length === 0) return;
    setError('');
    setLoading(true);

    const payload = {
      shopId: shop.id,
      items: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
      customerDetails: {
        name: name.trim(),
        phone: phone.trim(),
        city: city.trim(),
        address: address.trim(),
      },
    };

    try {
      if (method === 'cod') {
        const order = await api.createOrder({ ...payload, paymentMethod: 'cod' });
        onClearCart();
        onCodSuccess(order);
        onClose();
        return;
      }

      if (method === 'esewa') {
        const init = await api.initiateEsewa(payload);
        if (init.mode === 'sandbox' && init.sandboxSession) {
          onSandboxStart(init);
          onClose();
          return;
        }
        if (init.formUrl && init.formFields) {
          submitEsewaHiddenForm(init.formUrl, init.formFields);
          return;
        }
        throw new Error('Incomplete eSewa gateway response.');
      }

      // Khalti ePayment v2
      const init = await api.initiateKhalti(payload);
      if (init.mode === 'sandbox' && init.sandboxSession) {
        onSandboxStart(init);
        onClose();
        return;
      }
      if (init.paymentUrl) {
        window.location.href = init.paymentUrl;
        return;
      }
      throw new Error('Incomplete Khalti gateway response.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not start checkout.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">Cart & Checkout</h2>
            <p className="text-xs text-muted">
              {shop ? `${shop.name} · ${shop.city}` : 'Select items from a local shop'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {cart.length === 0 ? (
            <div className="py-16 text-center">
              <p className="font-display text-base font-semibold text-ink">Your cart is empty</p>
              <p className="mt-1 text-sm text-muted">
                Add items from a shop or ask the AI assistant to find products under your budget.
              </p>
            </div>
          ) : (
            <form id="checkout-form" onSubmit={handleCheckout} className="space-y-6">
              {/* Items */}
              <div className="divide-y divide-line border-y border-line">
                {cart.map((item) => {
                  const unit = effectivePrice(item.product);
                  return (
                    <div key={item.product.id} className="flex items-center gap-3 py-3">
                      <img
                        src={item.product.imageUrl}
                        alt={item.product.name}
                        referrerPolicy="no-referrer"
                        className="h-14 w-14 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{item.product.name}</p>
                        <p className="font-mono text-xs tabular-nums text-muted">
                          {formatNpr(unit)} each
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.product.id, -1)}
                            aria-label="Decrease quantity"
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-ink hover:bg-subtle"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-6 text-center font-mono text-xs font-medium tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={item.quantity >= item.product.stock}
                            onClick={() => onUpdateQty(item.product.id, 1)}
                            aria-label="Increase quantity"
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-ink hover:bg-subtle disabled:opacity-40"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemove(item.product.id)}
                            aria-label="Remove item"
                            className="ml-auto p-1 text-muted hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Totals */}
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between text-muted">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums text-ink">{formatNpr(subtotal)}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>
                    Delivery
                    {shop && subtotal < shop.freeDeliveryThresholdNpr && (
                      <span className="ml-1 text-xs">
                        (Free over {formatNpr(shop.freeDeliveryThresholdNpr)})
                      </span>
                    )}
                  </span>
                  <span className="font-mono tabular-nums text-ink">
                    {deliveryFee === 0 ? 'Free' : formatNpr(deliveryFee)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-line pt-2 font-semibold text-ink">
                  <span>Total payable</span>
                  <span className="font-mono text-base tabular-nums">{formatNpr(total)}</span>
                </div>
              </div>

              {/* Delivery Details */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-ink">Delivery details</h3>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Full name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Sita Sharma"
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Nepal mobile
                    </label>
                    <input
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9841234567"
                      className="w-full rounded-lg border border-line px-3 py-2 font-mono text-sm text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">City</label>
                    <input
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Biratnagar"
                      className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Street / Ward / Landmark
                  </label>
                  <input
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Tinpaini Chowk, Ward 4"
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              {/* Payment Method */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-ink">Payment method</h3>

                <label
                  className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-colors ${
                    method === 'esewa' ? 'border-esewa bg-emerald-50/40' : 'border-line hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="paymentMethod"
                      checked={method === 'esewa'}
                      onChange={() => setMethod('esewa')}
                      className="accent-esewa"
                    />
                    <div>
                      <p className="text-sm font-semibold text-ink">eSewa ePay v2</p>
                      <p className="text-xs text-muted">
                        HMAC-SHA256 verified ·{' '}
                        {gatewayConfig?.esewa.mode === 'live' ? 'Live gateway' : 'Sandbox mode'}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-md bg-esewa px-2 py-0.5 text-xs font-semibold text-white">
                    eSewa
                  </span>
                </label>

                <label
                  className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-colors ${
                    method === 'khalti' ? 'border-khalti bg-purple-50/40' : 'border-line hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="paymentMethod"
                      checked={method === 'khalti'}
                      onChange={() => setMethod('khalti')}
                      className="accent-khalti"
                    />
                    <div>
                      <p className="text-sm font-semibold text-ink">Khalti ePayment v2</p>
                      <p className="text-xs text-muted">
                        Server pidx lookup ·{' '}
                        {gatewayConfig?.khalti.mode === 'live' ? 'Live gateway' : 'Sandbox mode'}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-md bg-khalti px-2 py-0.5 text-xs font-semibold text-white">
                    Khalti
                  </span>
                </label>

                <label
                  className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-colors ${
                    method === 'cod' ? 'border-brand bg-brand-soft/40' : 'border-line hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="paymentMethod"
                      checked={method === 'cod'}
                      onChange={() => setMethod('cod')}
                      className="accent-brand"
                    />
                    <div>
                      <p className="text-sm font-semibold text-ink">Cash on Delivery</p>
                      <p className="text-xs text-muted">Pay cash when order arrives</p>
                    </div>
                  </div>
                  <Banknote className="h-4 w-4 text-muted" />
                </label>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </form>
          )}
        </div>

        {cart.length > 0 && (
          <div className="border-t border-line bg-canvas px-5 py-4">
            <button
              type="submit"
              form="checkout-form"
              disabled={loading}
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-60 ${
                method === 'esewa'
                  ? 'bg-esewa hover:bg-esewa-hover'
                  : method === 'khalti'
                    ? 'bg-khalti hover:bg-khalti-hover'
                    : 'bg-brand hover:bg-brand-hover'
              }`}
            >
              <Lock className="h-4 w-4" />
              {loading
                ? 'Initiating secure checkout...'
                : method === 'esewa'
                  ? `Pay ${formatNpr(total)} with eSewa`
                  : method === 'khalti'
                    ? `Pay ${formatNpr(total)} with Khalti`
                    : `Place COD Order · ${formatNpr(total)}`}
            </button>
            <p className="mt-2 text-center text-xs text-muted">
              Totals are recomputed on the server from live catalog prices.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
