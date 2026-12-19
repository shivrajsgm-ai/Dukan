import { useState, useEffect, useCallback } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import type {
  Order,
  PaymentGatewayConfig,
  PaymentInitiateResult,
  PaymentVerifyResult,
  Product,
  Shop,
  User,
} from './types.ts';
import { api, ApiError, setAuthToken } from './lib/api.ts';
import { AuthModal } from './components/AuthModal.tsx';
import { CheckoutModal, type CartItem } from './components/CheckoutModal.tsx';
import { SandboxGatewayModal } from './components/SandboxGatewayModal.tsx';
import { PaymentVerificationModal } from './components/PaymentVerificationModal.tsx';
import { CustomerView } from './components/CustomerView.tsx';
import { ShopkeeperDashboard } from './components/ShopkeeperDashboard.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';

type ViewMode = 'customer' | 'shopkeeper' | 'admin';

export default function App() {
  const [view, setView] = useState<ViewMode>('customer');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  const [shops, setShops] = useState<Shop[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [gatewayConfig, setGatewayConfig] = useState<PaymentGatewayConfig | null>(null);
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [qrBannerShop, setQrBannerShop] = useState<Shop | null>(null);
  const [customerSubTab, setCustomerSubTab] = useState<
    'store' | 'assistant' | 'track' | 'feedback' | 'orders'
  >('store');
  const [initialTrackId, setInitialTrackId] = useState('');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Payment flow state
  const [sandboxSession, setSandboxSession] = useState<PaymentInitiateResult | null>(null);
  const [verifyModal, setVerifyModal] = useState<{
    open: boolean;
    gateway: 'esewa' | 'khalti' | null;
    verifying: boolean;
    result: PaymentVerifyResult | null;
  }>({ open: false, gateway: null, verifying: false, result: null });

  const [toast, setToast] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<{ title: string; body: string } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const [shopList, prodRes, cfg, anns] = await Promise.all([
        api.shops(),
        api.products(),
        api.paymentConfig(),
        api.announcements(),
      ]);
      setShops(shopList);
      setProducts(prodRes.items);
      setGatewayConfig(cfg);
      if (anns.length > 0) setAnnouncement({ title: anns[0].title, body: anns[0].body });
    } catch {
      showToast('Unable to load storefront catalog. Please refresh.');
    }
  }, [showToast]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const runVerification = useCallback(
    async (payload: {
      gateway: 'esewa' | 'khalti';
      orderId?: string;
      encodedData?: string;
      pidx?: string;
    }) => {
      setSandboxSession(null);
      setVerifyModal({
        open: true,
        gateway: payload.gateway,
        verifying: true,
        result: null,
      });

      try {
        const res =
          payload.gateway === 'esewa'
            ? await api.verifyEsewa(payload.encodedData || '')
            : await api.verifyKhalti(payload.pidx || '', payload.orderId);

        setVerifyModal({
          open: true,
          gateway: payload.gateway,
          verifying: false,
          result: res,
        });
        if (res.verified) {
          setCart([]);
          await loadCatalog();
        }
      } catch (err) {
        const apiErr = err instanceof ApiError ? err : null;
        const partial = (apiErr?.data ?? null) as PaymentVerifyResult | null;
        setVerifyModal({
          open: true,
          gateway: payload.gateway,
          verifying: false,
          result: partial ?? {
            verified: false,
            status: 'failed',
            errorCode: apiErr?.code || 'VERIFICATION_FAILED',
            errorMessage:
              apiErr?.message || 'Could not verify payment callback with the server.',
          },
        });
      } finally {
        // Remove sensitive payment tokens from browser URL bar
        const url = new URL(window.location.href);
        if (
          url.searchParams.has('payment') ||
          url.searchParams.has('data') ||
          url.searchParams.has('pidx')
        ) {
          url.searchParams.delete('payment');
          url.searchParams.delete('data');
          url.searchParams.delete('pidx');
          url.searchParams.delete('orderId');
          url.searchParams.delete('status');
          url.searchParams.delete('tx');
          window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
        }
      }
    },
    [loadCatalog],
  );

  // Inspect incoming URL parameters (QR storefront, Feedback QR, or Payment gateway callback)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shopQr = params.get('shopQr');
    const feedbackQr = params.get('feedbackQr');
    const payment = params.get('payment');
    const data = params.get('data');
    const pidx = params.get('pidx');
    const orderId = params.get('orderId') || undefined;
    const statusParam = params.get('status');

    if (shopQr) {
      api
        .getShop(shopQr)
        .then((shop) => {
          setSelectedShopId(shop.id);
          setQrBannerShop(shop);
          setView('customer');
          setCustomerSubTab('store');
        })
        .catch(() => showToast('QR code storefront not found or inactive.'));
    } else if (feedbackQr) {
      api
        .getShop(feedbackQr)
        .then((shop) => {
          setSelectedShopId(shop.id);
          setQrBannerShop(shop);
          setView('customer');
          setCustomerSubTab('feedback');
        })
        .catch(() => showToast('Feedback QR code not found.'));
    }

    if (payment === 'esewa' && data) {
      void runVerification({ gateway: 'esewa', orderId, encodedData: data });
    } else if (payment === 'khalti' && pidx) {
      void runVerification({ gateway: 'khalti', orderId, pidx });
    } else if (payment === 'esewa' && statusParam === 'cancelled') {
      setVerifyModal({
        open: true,
        gateway: 'esewa',
        verifying: false,
        result: {
          verified: false,
          status: 'cancelled',
          errorCode: 'PAYMENT_CANCELLED',
          errorMessage: 'The eSewa checkout was cancelled before completing payment.',
        },
      });
    }
  }, [runVerification, showToast]);

  const cartShop =
    cart.length > 0
      ? shops.find((s) => s.id === cart[0].product.shopId) || null
      : selectedShopId
        ? shops.find((s) => s.id === selectedShopId) || null
        : null;

  function handleAddToCart(product: Product) {
    setCart((prev) => {
      // Keep cart scoped to a single shop so payment & delivery calculations stay accurate
      if (prev.length > 0 && prev[0].product.shopId !== product.shopId) {
        showToast('Cart reset to the new shop so checkout totals stay exact.');
        return [{ product, quantity: 1 }];
      }
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        if (existing.quantity >= product.stock) {
          showToast(`Only ${product.stock} in stock for ${product.name}.`);
          return prev;
        }
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, quantity: i.quantity + 1 } : i,
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    showToast(`Added "${product.name}" to cart.`);
  }

  function handleUpdateQty(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((i) =>
          i.product.id === productId
            ? { ...i, quantity: Math.min(i.product.stock, Math.max(0, i.quantity + delta)) }
            : i,
        )
        .filter((i) => i.quantity > 0),
    );
  }

  function handleRemoveFromCart(productId: string) {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  }

  async function handleRetryPayment(orderId: string, gateway: 'esewa' | 'khalti') {
    setVerifyModal({ open: false, gateway: null, verifying: false, result: null });
    try {
      const init = await api.retryPayment(orderId, gateway);
      if (init.mode === 'sandbox' && init.sandboxSession) {
        setSandboxSession(init);
        return;
      }
      if (gateway === 'esewa' && init.formUrl && init.formFields) {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = init.formUrl;
        for (const [k, v] of Object.entries(init.formFields)) {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = k;
          input.value = v;
          form.appendChild(input);
        }
        document.body.appendChild(form);
        form.submit();
        return;
      }
      if (gateway === 'khalti' && init.paymentUrl) {
        window.location.href = init.paymentUrl;
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Unable to retry payment.');
    }
  }

  function handleCodSuccess(order: Order) {
    showToast(`COD order ${order.trackingId} placed successfully.`);
    setInitialTrackId(order.trackingId);
    setView('customer');
    setCustomerSubTab('track');
    void loadCatalog();
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // clear local state regardless
    }
    setAuthToken(null);
    setUser(null);
    setView('customer');
    showToast('Signed out cleanly.');
  }

  function handleAuthSuccess(loggedInUser: User) {
    setUser(loggedInUser);
    showToast(`Signed in as ${loggedInUser.name} (${loggedInUser.role.replace('_', ' ')}).`);
    if (loggedInUser.role === 'super_admin') setView('admin');
    else if (loggedInUser.role === 'shopkeeper') setView('shopkeeper');
  }

  function openQrPreview(qrToken: string) {
    api
      .getShop(qrToken)
      .then((shop) => {
        setSelectedShopId(shop.id);
        setQrBannerShop(shop);
        setView('customer');
        setCustomerSubTab('store');
      })
      .catch(() => showToast('Unable to open QR preview.'));
  }

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Slim announcement strip (single row, dismissible) */}
      {announcement && (
        <div className="flex items-center justify-center gap-3 border-b border-line bg-brand-soft/60 px-4 py-1.5 text-xs text-ink">
          <p className="truncate">
            <span className="font-semibold text-brand">{announcement.title}</span>
            <span className="hidden sm:inline text-muted"> — {announcement.body}</span>
          </p>
          <button
            type="button"
            onClick={() => setAnnouncement(null)}
            aria-label="Dismiss announcement"
            className="shrink-0 text-muted hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Bar Contract: [Brand wordmark] — [4 concise single-line links] — [1 primary action] */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              setView('customer');
              setCustomerSubTab('store');
            }}
            className="shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-ink"
          >
            DukaanMitra AI
          </button>

          <nav className="hidden items-center gap-6 text-sm font-medium text-muted md:flex">
            <button
              type="button"
              onClick={() => setView('customer')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-ink ${
                view === 'customer' ? 'text-brand underline underline-offset-8' : ''
              }`}
            >
              Marketplace
            </button>
            <button
              type="button"
              onClick={() => setView('shopkeeper')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-ink ${
                view === 'shopkeeper' ? 'text-brand underline underline-offset-8' : ''
              }`}
            >
              Shopkeeper
            </button>
            <button
              type="button"
              onClick={() => setView('admin')}
              className={`shrink-0 whitespace-nowrap transition-colors hover:text-ink ${
                view === 'admin' ? 'text-brand underline underline-offset-8' : ''
              }`}
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-ink"
            >
              Cart ({cartCount})
            </button>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-subtle md:flex"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="hidden shrink-0 whitespace-nowrap rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white hover:bg-brand-hover md:block"
              >
                Sign in
              </button>
            )}

            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg border border-line p-2 text-ink md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <div className="border-t border-line bg-surface px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {(
                [
                  { id: 'customer', label: 'Marketplace' },
                  { id: 'shopkeeper', label: 'Shopkeeper Dashboard' },
                  { id: 'admin', label: 'Super Admin Panel' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                    view === item.id ? 'bg-brand-soft text-brand' : 'text-ink'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCartOpen(true);
                  setMobileMenuOpen(false);
                }}
                className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-ink"
              >
                Cart ({cartCount})
              </button>
              <div className="mt-2 border-t border-line pt-2">
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleLogout();
                      setMobileMenuOpen(false);
                    }}
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink"
                  >
                    Sign out ({user.name})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthOpen(true);
                      setMobileMenuOpen(false);
                    }}
                    className="w-full rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white"
                  >
                    Sign in
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="min-h-[calc(100vh-140px)]">
        {view === 'customer' && (
          <CustomerView
            shops={shops}
            products={products}
            selectedShopId={selectedShopId}
            qrBannerShop={qrBannerShop}
            initialSubTab={customerSubTab}
            initialTrackId={initialTrackId}
            user={user}
            cart={cart}
            onSelectShop={(id) => {
              setSelectedShopId(id);
              if (!id) setQrBannerShop(null);
            }}
            onAddToCart={handleAddToCart}
            onOpenCart={() => setCartOpen(true)}
            onRequireAuth={() => setAuthOpen(true)}
            onUserUpdated={setUser}
            onToast={showToast}
            onRetryOrderPayment={handleRetryPayment}
          />
        )}

        {view === 'shopkeeper' && (
          <ShopkeeperDashboard
            user={user}
            shops={shops}
            onRequireAuth={() => setAuthOpen(true)}
            onDataChanged={() => void loadCatalog()}
            onOpenStoreQr={openQrPreview}
            onToast={showToast}
          />
        )}

        {view === 'admin' && (
          <AdminDashboard
            user={user}
            onRequireAuth={() => setAuthOpen(true)}
            onToast={showToast}
            onDataChanged={() => void loadCatalog()}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="mt-16 border-t border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-muted sm:px-6 lg:px-8">
          <p>
            DukaanMitra AI — Built for Nepal&apos;s local shops. Payment gateways:{' '}
            eSewa ({gatewayConfig?.esewa.mode || 'sandbox'}) · Khalti ({gatewayConfig?.khalti.mode || 'sandbox'}).
          </p>
          <a href="/api/docs" target="_blank" rel="noreferrer" className="hover:text-ink hover:underline">
            API Documentation (OpenAPI)
          </a>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      <CheckoutModal
        open={cartOpen}
        shop={cartShop}
        cart={cart}
        user={user}
        gatewayConfig={gatewayConfig}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemove={handleRemoveFromCart}
        onClearCart={() => setCart([])}
        onCodSuccess={handleCodSuccess}
        onSandboxStart={(session) => setSandboxSession(session)}
      />

      <SandboxGatewayModal
        session={sandboxSession}
        onCancel={() => {
          setSandboxSession(null);
          showToast('Sandbox payment dismissed. Your cart is still saved.');
        }}
        onCallbackReady={(payload) => void runVerification(payload)}
      />

      <PaymentVerificationModal
        open={verifyModal.open}
        gateway={verifyModal.gateway}
        verifying={verifyModal.verifying}
        result={verifyModal.result}
        onClose={() =>
          setVerifyModal({ open: false, gateway: null, verifying: false, result: null })
        }
        onRetry={handleRetryPayment}
        onTrackOrder={(trackingId) => {
          setVerifyModal({ open: false, gateway: null, verifying: false, result: null });
          setInitialTrackId(trackingId);
          setView('customer');
          setCustomerSubTab('track');
        }}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-lg bg-ink px-4 py-3 text-sm text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
