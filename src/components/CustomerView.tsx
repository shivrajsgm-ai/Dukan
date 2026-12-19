import { useState, useRef, useEffect } from 'react';
import {
  Search,
  ShoppingBag,
  Send,
  Mic,
  ImagePlus,
  QrCode,
  Star,
  MapPin,
  ArrowRight,
  CheckCircle2,
  Package,
  MessageSquare,
} from 'lucide-react';
import type { Order, Product, Shop, User } from '../types.ts';
import { api, ApiError, effectivePrice, formatNpr } from '../lib/api.ts';
import type { CartItem } from './CheckoutModal.tsx';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  language?: string;
  mode?: string;
  products?: Product[];
}

interface CustomerViewProps {
  shops: Shop[];
  products: Product[];
  selectedShopId: string | null;
  qrBannerShop: Shop | null;
  initialSubTab?: 'store' | 'assistant' | 'track' | 'feedback' | 'orders';
  initialTrackId?: string;
  user: User | null;
  cart: CartItem[];
  onSelectShop: (shopId: string | null) => void;
  onAddToCart: (product: Product) => void;
  onOpenCart: () => void;
  onRequireAuth: () => void;
  onUserUpdated: (user: User) => void;
  onToast: (msg: string) => void;
  onRetryOrderPayment: (orderId: string, gateway: 'esewa' | 'khalti') => void;
}

export function CustomerView({
  shops,
  products,
  selectedShopId,
  qrBannerShop,
  initialSubTab = 'store',
  initialTrackId = '',
  user,
  cart,
  onSelectShop,
  onAddToCart,
  onOpenCart,
  onRequireAuth,
  onUserUpdated,
  onToast,
  onRetryOrderPayment,
}: CustomerViewProps) {
  const [subTab, setSubTab] = useState<'store' | 'assistant' | 'track' | 'feedback' | 'orders'>(initialSubTab);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All');

  // AI Assistant state
  const [chatInput, setChatInput] = useState('');
  const [consentMemory, setConsentMemory] = useState(user?.consentAiMemory ?? false);
  const [chatLoading, setChatLoading] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{ base64: string; mime: string; name: string } | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text: 'Namaste! Ma DukaanMitra AI hu. Tapai Nepali, Roman Nepali, wa English ma sodhna saknu hunchha — for example: "Malai 2000 samma ko ramro headphones dekhauna."',
      language: 'roman_ne',
    },
  ]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Order Tracker state
  const [trackInput, setTrackInput] = useState(initialTrackId || 'DM-BRT-1001');
  const [trackResult, setTrackResult] = useState<Awaited<ReturnType<typeof api.trackOrder>> | null>(null);
  const [trackError, setTrackError] = useState('');
  const [trackLoading, setTrackLoading] = useState(false);

  // Feedback state
  const [fbShopId, setFbShopId] = useState(selectedShopId || shops[0]?.id || 'shop_biratnagar');
  const [fbName, setFbName] = useState(user?.name || '');
  const [fbRating, setFbRating] = useState(5);
  const [fbType, setFbType] = useState<'feedback' | 'product_complaint' | 'service_complaint' | 'suggestion'>('feedback');
  const [fbMessage, setFbMessage] = useState('');
  const [fbSubmitting, setFbSubmitting] = useState(false);

  // Customer order history
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialTrackId) {
      setTrackInput(initialTrackId);
      setSubTab('track');
      void handleTrackOrder(initialTrackId);
    }
  }, [initialTrackId]);

  useEffect(() => {
    if (selectedShopId) setFbShopId(selectedShopId);
  }, [selectedShopId]);

  useEffect(() => {
    if (subTab === 'orders' && user) {
      setOrdersLoading(true);
      api
        .orders()
        .then(setMyOrders)
        .catch(() => {})
        .finally(() => setOrdersLoading(false));
    }
  }, [subTab, user]);

  const activeShop = selectedShopId ? shops.find((s) => s.id === selectedShopId) || null : null;

  const filteredProducts = products.filter((p) => {
    if (selectedShopId && p.shopId !== selectedShopId) return false;
    if (catFilter !== 'All' && p.category !== catFilter) return false;
    if (search.trim()) {
      const hay = `${p.name} ${p.category} ${p.description} ${p.tags.join(' ')}`.toLowerCase();
      return hay.includes(search.trim().toLowerCase());
    }
    return true;
  });

  const categories = ['All', ...Array.from(new Set(products.filter((p) => !selectedShopId || p.shopId === selectedShopId).map((p) => p.category)))];

  async function sendChat(textOverride?: string) {
    const query = (textOverride ?? chatInput).trim();
    if (!query || chatLoading) return;
    setChatInput('');
    const nextHistory = [...messages, { role: 'user' as const, text: query }];
    setMessages(nextHistory);
    setChatLoading(true);
    try {
      const res = await api.aiChat({
        message: query,
        shopId: selectedShopId || undefined,
        consentMemory,
        history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        imageBase64: attachedImage?.base64,
        imageMimeType: attachedImage?.mime,
      });
      setAttachedImage(null);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply,
          language: res.detectedLanguage,
          mode: res.mode,
          products: res.recommendedProducts,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err instanceof ApiError ? err.message : 'Unable to reach shopping assistant right now.',
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  function handleVoicePrompt() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!SpeechRec) {
      onToast('Voice search is not supported in this browser. Please type your query.');
      return;
    }
    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setChatInput(transcript);
        onToast(`Captured voice query: "${transcript}"`);
      }
    };
    recognition.start();
  }

  function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.2 * 1024 * 1024) {
      onToast('Please choose an image smaller than 1.2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx !== -1) {
        setAttachedImage({
          base64: result.slice(commaIdx + 1),
          mime: file.type || 'image/jpeg',
          name: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleTrackOrder(overrideId?: string) {
    const id = (overrideId ?? trackInput).trim().toUpperCase();
    if (!id) return;
    setTrackError('');
    setTrackLoading(true);
    try {
      const res = await api.trackOrder(id);
      setTrackResult(res);
    } catch (err) {
      setTrackResult(null);
      setTrackError(err instanceof ApiError ? err.message : 'Order could not be found.');
    } finally {
      setTrackLoading(false);
    }
  }

  async function handleFeedbackSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fbMessage.trim()) return;
    setFbSubmitting(true);
    try {
      const created = await api.submitFeedback({
        shopId: fbShopId,
        customerName: fbName.trim() || user?.name || 'Local Customer',
        rating: fbRating,
        type: fbType,
        message: fbMessage.trim(),
      });
      setFbMessage('');
      onToast(`Thank you! Feedback categorized under "${created.aiCategory}" (${created.aiSentiment}).`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Failed to submit feedback.');
    } finally {
      setFbSubmitting(false);
    }
  }

  async function toggleConsent(next: boolean) {
    setConsentMemory(next);
    if (user) {
      try {
        const updated = await api.updatePreferences({ consentAiMemory: next });
        onUserUpdated(updated);
        onToast(next ? 'AI shopping preference memory enabled.' : 'AI preference memory turned off.');
      } catch {
        // revert gracefully
      }
    }
  }

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6 lg:px-8">
      {/* QR Storefront Context Strip */}
      {qrBannerShop && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand-soft/60 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <QrCode className="h-5 w-5 text-brand" />
            <div className="text-sm">
              <p className="font-semibold text-ink">Opened via {qrBannerShop.name} QR Code</p>
              <p className="text-xs text-muted">
                {qrBannerShop.city} · Accepting eSewa, Khalti & Cash on Delivery
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSelectShop(null)}
            className="text-xs font-medium text-brand hover:underline"
          >
            View all shops
          </button>
        </div>
      )}

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-subtle p-1">
          {(
            [
              { id: 'store', label: 'Shops & Products' },
              { id: 'assistant', label: 'AI Assistant' },
              { id: 'track', label: 'Track Order' },
              { id: 'feedback', label: 'Feedback' },
              { id: 'orders', label: 'My Orders' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors sm:text-sm ${
                subTab === t.id ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenCart}
          className="flex shrink-0 items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-brand"
        >
          <ShoppingBag className="h-4 w-4 text-brand" />
          <span className="whitespace-nowrap">Cart</span>
          <span className="font-mono text-xs font-semibold tabular-nums text-brand">{cartCount}</span>
        </button>
      </div>

      {/* =================================================== */}
      {/* TAB 1: MARKETPLACE & STOREFRONT */}
      {/* =================================================== */}
      {subTab === 'store' && (
        <div className="space-y-12">
          {/* Split Hero */}
          {!activeShop && (
            <section className="grid items-stretch gap-8 lg:grid-cols-12">
              <div className="flex flex-col justify-center lg:col-span-6">
                <p className="text-xs font-medium text-brand">
                  Biratnagar · Kathmandu · Pokhara · Lalitpur
                </p>
                <h1 className="text-balance mt-3 font-display text-3xl font-bold tracking-tight text-ink sm:text-5xl sm:leading-[1.1]">
                  Discover Nepal&apos;s local shops with instant digital checkout.
                </h1>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">
                  Browse verified inventory across neighborhood stores, ask DukaanMitra AI in Roman Nepali or English, and pay safely with server-verified eSewa ePay v2 or Khalti ePayment v2.
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSubTab('assistant')}
                    className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover"
                  >
                    Ask AI Assistant
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('track')}
                    className="rounded-lg border border-line bg-surface px-5 py-2.5 text-sm font-medium text-ink hover:bg-subtle"
                  >
                    Track an Order
                  </button>
                </div>
              </div>
              <div className="lg:col-span-6">
                <div className="aspect-[16/10] w-full overflow-hidden rounded-xl border border-line bg-subtle lg:h-full">
                  <img
                    src="/src/assets/images/hero_nepal_store_1797678947488.jpg"
                    alt="Modern neighborhood local store in Nepal with wooden shelves and QR checkout stand"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Shop Directory */}
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">
                  {activeShop ? activeShop.name : 'Verified Local Shops'}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {activeShop
                    ? `${activeShop.address} · Free delivery over ${formatNpr(activeShop.freeDeliveryThresholdNpr)}`
                    : 'Choose a storefront to browse its QR-ready catalog.'}
                </p>
              </div>
              {activeShop && (
                <button
                  type="button"
                  onClick={() => { onSelectShop(null); setCatFilter('All'); }}
                  className="text-sm font-medium text-brand hover:underline"
                >
                  Show all 4 shops
                </button>
              )}
            </div>

            {!activeShop && (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {shops.map((shop) => (
                  <button
                    key={shop.id}
                    type="button"
                    onClick={() => { onSelectShop(shop.id); setCatFilter('All'); }}
                    className="group overflow-hidden rounded-xl border border-line bg-surface text-left transition-colors hover:border-brand"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden bg-subtle">
                      <img
                        src={shop.heroImage}
                        alt={shop.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-4">
                      <p className="text-xs text-muted">
                        {shop.category} · {shop.city}
                      </p>
                      <h3 className="mt-1 font-display text-base font-semibold text-ink">
                        {shop.name}
                      </h3>
                      <p className="mt-1 flex items-center gap-1 text-xs text-quiet">
                        <MapPin className="h-3 w-3" />
                        <span className="truncate">{shop.address}</span>
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Product Search + Grid */}
          <section className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-quiet" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search rice, umbrella, headphones, Dhaka..."
                  className="w-full rounded-lg border border-line bg-surface py-2.5 pl-9 pr-3 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatFilter(cat)}
                    className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      catFilter === cat
                        ? 'bg-ink text-white'
                        : 'border border-line bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-xl border border-line bg-surface py-14 text-center">
                <p className="font-medium text-ink">No matching products found</p>
                <p className="mt-1 text-sm text-muted">
                  Clear your search filter or ask our AI assistant to check alternatives.
                </p>
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.map((product) => {
                  const shop = shops.find((s) => s.id === product.shopId);
                  const price = effectivePrice(product);
                  const hasDiscount = price < product.priceNpr;
                  return (
                    <article
                      key={product.id}
                      className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition-transform duration-150 hover:-translate-y-0.5"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-subtle">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <p className="text-xs text-muted">
                          {shop?.name || 'Local Shop'} · {product.category}
                        </p>
                        <h3 className="mt-1 font-display text-base font-semibold text-ink">
                          {product.name}
                        </h3>
                        <p className="mt-1.5 line-clamp-2 text-sm text-muted">
                          {product.description}
                        </p>

                        <div className="mt-auto flex items-end justify-between gap-3 border-t border-line pt-4">
                          <div>
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-base font-semibold tabular-nums text-ink">
                                {formatNpr(price)}
                              </span>
                              {hasDiscount && (
                                <span className="font-mono text-xs tabular-nums text-quiet line-through">
                                  {formatNpr(product.priceNpr)}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-quiet">
                              {product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={!product.available || product.stock <= 0}
                            onClick={() => onAddToCart(product)}
                            className="whitespace-nowrap rounded-lg bg-brand px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-40"
                          >
                            Add to cart
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================== */}
      {/* TAB 2: MULTILINGUAL AI SHOPPING ASSISTANT */}
      {/* =================================================== */}
      {subTab === 'assistant' && (
        <div className="mx-auto max-w-3xl rounded-xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                Multilingual AI Shopping Assistant
              </h2>
              <p className="text-xs text-muted">
                Nepali (Devanagari) · Roman Nepali · English · Grounded strictly in live stock
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={consentMemory}
                onChange={(e) => toggleConsent(e.target.checked)}
                className="accent-brand"
              />
              Remember preferences (consent)
            </label>
          </div>

          <div className="max-h-[460px] space-y-5 overflow-y-auto px-5 py-5">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-ink text-white'
                      : 'border border-line bg-canvas text-ink'
                  }`}
                >
                  <p>{msg.text}</p>
                  {msg.role === 'assistant' && (msg.language || msg.mode) && (
                    <p className="mt-1.5 text-[11px] text-quiet">
                      Detected: {msg.language || 'auto'}
                      {msg.mode && ` · Source: ${msg.mode === 'gemini' ? 'Gemini AI' : 'Grounded catalog matcher'}`}
                    </p>
                  )}

                  {msg.products && msg.products.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-line pt-3">
                      {msg.products.map((p) => {
                        const unit = effectivePrice(p);
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-3 rounded-lg bg-surface p-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-ink">{p.name}</p>
                              <p className="font-mono text-xs tabular-nums text-muted">
                                {formatNpr(unit)} · {p.stock} left
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onAddToCart(p)}
                              className="shrink-0 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-hover"
                            >
                              Add
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {chatLoading && (
              <div className="text-xs text-muted">Searching verified shop inventory...</div>
            )}
          </div>

          <div className="border-t border-line px-5 py-4">
            <div className="mb-3 flex flex-wrap gap-2">
              {[
                'Malai 2000 samma ko ramro headphones dekhauna',
                'Biratnagar ma umbrella price kati?',
                'Order DM-BRT-1001 status',
                'तपाईंसँग Ilam tea छ?',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendChat(prompt)}
                  className="rounded-md border border-line bg-canvas px-2.5 py-1 text-xs text-muted hover:border-brand hover:text-ink"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {attachedImage && (
              <div className="mb-2 flex items-center justify-between rounded-md bg-subtle px-3 py-1.5 text-xs text-ink">
                <span>Attached image: {attachedImage.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="text-red-700 hover:underline"
                >
                  Remove
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendChat();
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleVoicePrompt}
                aria-label="Voice search"
                className="rounded-lg border border-line p-2.5 text-muted hover:bg-subtle hover:text-ink"
              >
                <Mic className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach product image"
                className="rounded-lg border border-line p-2.5 text-muted hover:bg-subtle hover:text-ink"
              >
                <ImagePlus className="h-4 w-4" />
              </button>
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type in Nepali, Roman Nepali, or English..."
                className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatLoading}
                className="flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </form>
          </div>
        </div>
      )}

      {/* =================================================== */}
      {/* TAB 3: ORDER TRACKING */}
      {/* =================================================== */}
      {subTab === 'track' && (
        <div className="mx-auto max-w-2xl space-y-6">
          <div className="rounded-xl border border-line bg-surface p-6">
            <h2 className="font-display text-lg font-semibold text-ink">Track your order</h2>
            <p className="mt-1 text-sm text-muted">
              Enter your unique tracking ID to check fulfillment progress and payment verification.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleTrackOrder();
              }}
              className="mt-4 flex gap-2"
            >
              <input
                value={trackInput}
                onChange={(e) => setTrackInput(e.target.value)}
                placeholder="DM-BRT-1001"
                className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2.5 font-mono text-sm uppercase text-ink focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={trackLoading}
                className="rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {trackLoading ? 'Checking...' : 'Track'}
              </button>
            </form>
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted">
              <span>Try demo IDs:</span>
              {['DM-BRT-1001', 'DM-PKR-1002', 'DM-BRT-1003'].map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => { setTrackInput(id); void handleTrackOrder(id); }}
                  className="font-mono text-brand hover:underline"
                >
                  {id}
                </button>
              ))}
            </div>
            {trackError && <p className="mt-4 text-sm text-red-700">{trackError}</p>}
          </div>

          {trackResult && (
            <div className="rounded-xl border border-line bg-surface p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
                <div>
                  <p className="font-mono text-xs text-muted">{trackResult.trackingId}</p>
                  <h3 className="mt-1 font-display text-lg font-semibold text-ink">
                    {trackResult.shopName}
                  </h3>
                  <p className="text-sm text-muted">
                    {trackResult.customerName} · {trackResult.maskedPhone} · {trackResult.city}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-lg font-semibold tabular-nums text-ink">
                    {formatNpr(trackResult.totalNpr)}
                  </p>
                  <p className="text-xs font-medium capitalize text-brand">
                    {trackResult.status.replace(/_/g, ' ')} · {trackResult.paymentMethod.toUpperCase()} ({trackResult.paymentStatus})
                  </p>
                  {trackResult.gatewayRefId && (
                    <p className="mt-0.5 font-mono text-[11px] text-quiet">
                      Ref: {trackResult.gatewayRefId}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Order timeline
                </h4>
                {trackResult.timeline.map((ev, i) => (
                  <div key={i} className="flex items-start gap-3 text-sm">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                    <div>
                      <p className="font-medium capitalize text-ink">
                        {ev.status.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-muted">
                        {ev.note} · {new Date(ev.timestamp).toLocaleString()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================== */}
      {/* TAB 4: FEEDBACK SUBMISSION */}
      {/* =================================================== */}
      {subTab === 'feedback' && (
        <div className="mx-auto max-w-xl rounded-xl border border-line bg-surface p-6">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-brand" />
            <h2 className="font-display text-lg font-semibold text-ink">
              Share customer feedback
            </h2>
          </div>
          <p className="mt-1 text-sm text-muted">
            Submissions are automatically categorized (Product quality, Pricing, Delivery, Availability, or Service) for the shopkeeper.
          </p>

          <form onSubmit={handleFeedbackSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Shop</label>
                <select
                  value={fbShopId}
                  onChange={(e) => setFbShopId(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Type</label>
                <select
                  value={fbType}
                  onChange={(e) =>
                    setFbType(e.target.value as typeof fbType)
                  }
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                >
                  <option value="feedback">General feedback</option>
                  <option value="suggestion">Suggestion</option>
                  <option value="product_complaint">Product complaint</option>
                  <option value="service_complaint">Service complaint</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Your name</label>
              <input
                required
                value={fbName}
                onChange={(e) => setFbName(e.target.value)}
                placeholder="Sita Sharma"
                className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Rating</label>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setFbRating(n)}
                    aria-label={`Rate ${n} stars`}
                    className={`rounded-lg border p-2 ${
                      fbRating >= n ? 'border-amber-300 bg-amber-50 text-amber-600' : 'border-line text-slate-300'
                    }`}
                  >
                    <Star className="h-4 w-4 fill-current" />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Message</label>
              <textarea
                required
                rows={4}
                value={fbMessage}
                onChange={(e) => setFbMessage(e.target.value)}
                placeholder="Share what worked well or what the shop should improve..."
                className="w-full rounded-lg border border-line px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={fbSubmitting}
              className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {fbSubmitting ? 'Submitting...' : 'Submit Feedback'}
            </button>
          </form>
        </div>
      )}

      {/* =================================================== */}
      {/* TAB 5: CUSTOMER ORDER HISTORY */}
      {/* =================================================== */}
      {subTab === 'orders' && (
        <div className="mx-auto max-w-3xl space-y-4">
          {!user ? (
            <div className="rounded-xl border border-line bg-surface p-10 text-center">
              <Package className="mx-auto h-8 w-8 text-quiet" />
              <h2 className="mt-3 font-display text-lg font-semibold text-ink">
                Sign in to view your order history
              </h2>
              <p className="mt-1 text-sm text-muted">
                Or use Track Order above with any order tracking ID.
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="mt-5 rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover"
              >
                Sign in
              </button>
            </div>
          ) : ordersLoading ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">
              Loading your orders...
            </div>
          ) : myOrders.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-10 text-center text-sm text-muted">
              No orders placed under {user.email} yet.
            </div>
          ) : (
            myOrders.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-5"
              >
                <div>
                  <p className="font-mono text-xs text-muted">
                    {ord.trackingId} · {new Date(ord.createdAt).toLocaleDateString()}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    {ord.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Status: {ord.status.replace(/_/g, ' ')} · Payment: {ord.paymentMethod.toUpperCase()} ({ord.paymentStatus})
                    {ord.gatewayRefId ? ` · Ref ${ord.gatewayRefId}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                    {formatNpr(ord.totalNpr)}
                  </span>
                  {ord.paymentMethod !== 'cod' && ord.paymentStatus !== 'paid' && (
                    <button
                      type="button"
                      onClick={() => onRetryOrderPayment(ord.id, ord.paymentMethod === 'khalti' ? 'khalti' : 'esewa')}
                      className="rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-hover"
                    >
                      Pay now
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTrackInput(ord.trackingId);
                      setSubTab('track');
                      void handleTrackOrder(ord.trackingId);
                    }}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                  >
                    Track
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
