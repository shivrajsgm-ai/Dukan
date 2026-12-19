import { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Users,
  Sparkles,
  Megaphone,
  BarChart3,
  MessageSquare,
  QrCode,
  Settings,
  Plus,
  Trash2,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Eye,
  Lock,
} from 'lucide-react';
import type {
  Campaign,
  CompetitorObservation,
  Feedback,
  InventoryLog,
  Order,
  PaymentTransaction,
  Product,
  Shop,
  User,
} from '../types.ts';
import { api, ApiError, formatNpr } from '../lib/api.ts';

type Tab =
  | 'overview'
  | 'products'
  | 'orders'
  | 'customers'
  | 'ai'
  | 'marketing'
  | 'insights'
  | 'competitors'
  | 'feedback'
  | 'qr'
  | 'settings';

interface ShopkeeperDashboardProps {
  user: User | null;
  shops: Shop[];
  onRequireAuth: () => void;
  onDataChanged: () => void;
  onOpenStoreQr: (qrToken: string) => void;
  onToast: (msg: string) => void;
}

const DEMO_STEPS = [
  'Register or open Koshi Bazaar Grocery in Biratnagar',
  'Add products & manage low-stock inventory',
  'Run Business Insights to compare measured sales vs estimates',
  'Generate a Monsoon or Dashain campaign in Marketing',
  'Generate & open the shop’s non-guessable QR storefront',
  'Ask AI Assistant in Roman Nepali for headphones under 2000',
  'Verify AI recommends only real in-stock products',
  'Place an order and pay with eSewa ePay v2 or Khalti v2',
  'Confirm order appears in Shopkeeper Orders & Payment Ledger',
  'Track order publicly using its unique tracking ID',
  'Submit customer feedback with star rating',
  'Review AI-categorized feedback & improvement suggestions',
];

export function ShopkeeperDashboard({
  user,
  shops,
  onRequireAuth,
  onDataChanged,
  onOpenStoreQr,
  onToast,
}: ShopkeeperDashboardProps) {
  const isAuthorized = Boolean(user && (user.role === 'shopkeeper' || user.role === 'super_admin'));
  const managedShops =
    user?.role === 'super_admin'
      ? shops
      : shops.filter((s) => s.ownerId === user?.id || s.id === user?.shopId);

  const [shopId, setShopId] = useState(managedShops[0]?.id || user?.shopId || shops[0]?.id || 'shop_biratnagar');
  const [tab, setTab] = useState<Tab>('overview');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<InventoryLog[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [competitors, setCompetitors] = useState<CompetitorObservation[]>([]);
  const [feedbackList, setFeedbackList] = useState<Feedback[]>([]);
  const [feedbackAnalytics, setFeedbackAnalytics] = useState<Awaited<ReturnType<typeof api.aiFeedbackAnalysis>> | null>(null);
  const [insights, setInsights] = useState<Awaited<ReturnType<typeof api.aiBusinessInsights>> | null>(null);
  const [recommendations, setRecommendations] = useState<Awaited<ReturnType<typeof api.aiRecommendations>> | null>(null);
  const [qrData, setQrData] = useState<Awaited<ReturnType<typeof api.getShopQr>> | null>(null);
  const [loading, setLoading] = useState(false);

  // Add product form
  const [newProd, setNewProd] = useState({ name: '', sku: '', category: 'Monsoon Essentials', priceNpr: '', discountPriceNpr: '', stock: '10', description: '', tags: '' });
  // Marketing generator state
  const [mktOccasion, setMktOccasion] = useState('Monsoon Season');
  const [mktChannel, setMktChannel] = useState('Facebook');
  const [mktLang, setMktLang] = useState('mixed');
  const [mktTone, setMktTone] = useState('Warm Local');
  const [mktDraft, setMktDraft] = useState<Awaited<ReturnType<typeof api.aiMarketing>> | null>(null);
  const [mktLoading, setMktLoading] = useState(false);
  // Competitor form
  const [compForm, setCompForm] = useState({ competitorName: '', productName: '', advertisedPriceNpr: '', publicPromotion: '', positioningNote: '' });
  // Settings form
  const activeShop = shops.find((s) => s.id === shopId) || managedShops[0];
  const [settingsForm, setSettingsForm] = useState({
    name: activeShop?.name || '',
    city: activeShop?.city || '',
    address: activeShop?.address || '',
    phone: activeShop?.phone || '',
    deliveryFeeNpr: activeShop?.deliveryFeeNpr ?? 60,
    freeDeliveryThresholdNpr: activeShop?.freeDeliveryThresholdNpr ?? 1500,
    esewaEnabled: activeShop?.paymentSettings.esewaEnabled ?? true,
    khaltiEnabled: activeShop?.paymentSettings.khaltiEnabled ?? true,
    codEnabled: activeShop?.paymentSettings.codEnabled ?? true,
  });

  useEffect(() => {
    if (activeShop) {
      setSettingsForm({
        name: activeShop.name,
        city: activeShop.city,
        address: activeShop.address,
        phone: activeShop.phone,
        deliveryFeeNpr: activeShop.deliveryFeeNpr,
        freeDeliveryThresholdNpr: activeShop.freeDeliveryThresholdNpr,
        esewaEnabled: activeShop.paymentSettings.esewaEnabled,
        khaltiEnabled: activeShop.paymentSettings.khaltiEnabled,
        codEnabled: activeShop.paymentSettings.codEnabled,
      });
    }
  }, [activeShop]);

  const loadShopData = useCallback(async () => {
    if (!isAuthorized || !shopId) return;
    setLoading(true);
    try {
      const [prodRes, ordRes, txRes, invRes, campRes, compRes, fbRes, fbAna, insRes] =
        await Promise.all([
          api.products({ shopId }),
          api.orders(shopId),
          api.paymentTransactions(shopId),
          api.inventoryLogs(shopId),
          api.campaigns(shopId),
          api.competitors(shopId),
          api.feedback(shopId),
          api.aiFeedbackAnalysis(shopId),
          api.aiBusinessInsights(shopId),
        ]);
      setProducts(prodRes.items);
      setOrders(ordRes);
      setTransactions(txRes);
      setInventoryLogs(invRes);
      setCampaigns(campRes);
      setCompetitors(compRes);
      setFeedbackList(fbRes);
      setFeedbackAnalytics(fbAna);
      setInsights(insRes);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Unable to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [isAuthorized, shopId, onToast]);

  useEffect(() => {
    void loadShopData();
  }, [loadShopData]);

  useEffect(() => {
    if (isAuthorized && tab === 'qr' && shopId) {
      api.getShopQr(shopId).then(setQrData).catch(() => {});
    }
    if (isAuthorized && tab === 'ai' && shopId && !recommendations) {
      api.aiRecommendations(shopId).then(setRecommendations).catch(() => {});
    }
  }, [isAuthorized, tab, shopId, recommendations]);

  if (!isAuthorized) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="rounded-xl border border-line bg-surface p-8">
          <Lock className="mx-auto h-9 w-9 text-brand" />
          <h2 className="mt-4 font-display text-xl font-semibold text-ink">
            Shopkeeper sign-in required
          </h2>
          <p className="mt-2 text-sm text-muted">
            Sign in with a shopkeeper account (such as <span className="font-mono text-xs">shopkeeper@dukaanmitra.demo</span>) to manage inventory, verified eSewa/Khalti orders, marketing campaigns, and QR codes.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-6 rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover"
          >
            Sign in as Shopkeeper
          </button>
        </div>
      </div>
    );
  }

  async function handleAddProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createProduct({
        shopId,
        name: newProd.name,
        sku: newProd.sku,
        category: newProd.category,
        priceNpr: Number(newProd.priceNpr),
        discountPriceNpr: newProd.discountPriceNpr ? Number(newProd.discountPriceNpr) : undefined,
        stock: Number(newProd.stock),
        description: newProd.description,
        tags: newProd.tags,
      });
      setNewProd({ name: '', sku: '', category: 'Monsoon Essentials', priceNpr: '', discountPriceNpr: '', stock: '10', description: '', tags: '' });
      onToast('Product added to catalog and inventory log.');
      await loadShopData();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Failed to create product.');
    }
  }

  async function handleAdjustStock(product: Product, delta: number) {
    const next = Math.max(0, product.stock + delta);
    try {
      await api.updateProduct(product.id, { stock: next, stockReason: delta > 0 ? 'Quick restock' : 'Manual correction' });
      await loadShopData();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Stock update failed.');
    }
  }

  async function handleDeleteProduct(id: string) {
    try {
      await api.deleteProduct(id);
      onToast('Product removed.');
      await loadShopData();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Delete failed.');
    }
  }

  async function handleOrderStatus(orderId: string, status: Order['status']) {
    try {
      await api.updateOrderStatus(orderId, status);
      onToast(`Order updated to ${status.replace(/_/g, ' ')}.`);
      await loadShopData();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Status update blocked.');
    }
  }

  async function handleGenerateMarketing() {
    setMktLoading(true);
    try {
      const res = await api.aiMarketing({
        shopId,
        occasion: mktOccasion,
        channel: mktChannel,
        language: mktLang,
        tone: mktTone,
      });
      setMktDraft(res);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Marketing generation failed.');
    } finally {
      setMktLoading(false);
    }
  }

  async function handleSaveCampaign() {
    if (!mktDraft) return;
    try {
      await api.saveCampaign({
        shopId,
        title: mktDraft.title,
        occasion: mktOccasion,
        channel: mktChannel as Campaign['channel'],
        language: mktLang as Campaign['language'],
        tone: mktTone as Campaign['tone'],
        headline: mktDraft.headline,
        bodyCopy: mktDraft.bodyCopy,
        offerSummary: mktDraft.offerSummary,
      });
      onToast('Campaign saved to active campaigns.');
      await loadShopData();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save campaign.');
    }
  }

  async function handleSaveCompetitor(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.addCompetitor({
        shopId,
        ...compForm,
        advertisedPriceNpr: Number(compForm.advertisedPriceNpr),
      });
      setCompForm({ competitorName: '', productName: '', advertisedPriceNpr: '', publicPromotion: '', positioningNote: '' });
      onToast('Public competitor observation recorded.');
      await loadShopData();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save observation.');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.updateShop(shopId, {
        name: settingsForm.name,
        city: settingsForm.city,
        address: settingsForm.address,
        phone: settingsForm.phone,
        deliveryFeeNpr: Number(settingsForm.deliveryFeeNpr),
        freeDeliveryThresholdNpr: Number(settingsForm.freeDeliveryThresholdNpr),
        paymentSettings: {
          esewaEnabled: settingsForm.esewaEnabled,
          khaltiEnabled: settingsForm.khaltiEnabled,
          codEnabled: settingsForm.codEnabled,
        },
      });
      onToast('Shop settings saved.');
      onDataChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Settings update failed.');
    }
  }

  const navItems: Array<{ id: Tab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'products', label: 'Products', icon: Package },
    { id: 'orders', label: 'Orders & Pay', icon: ShoppingCart },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'ai', label: 'Cultural AI', icon: Sparkles },
    { id: 'marketing', label: 'Marketing', icon: Megaphone },
    { id: 'insights', label: 'Insights', icon: BarChart3 },
    { id: 'competitors', label: 'Competitors', icon: Eye },
    { id: 'feedback', label: 'Feedback', icon: MessageSquare },
    { id: 'qr', label: 'QR Codes', icon: QrCode },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  // Build customer rollup from orders
  const customerMap = new Map<string, { name: string; phone: string; city: string; orderCount: number; spend: number }>();
  for (const ord of orders) {
    const key = ord.customerDetails.phone;
    const prev = customerMap.get(key) || {
      name: ord.customerDetails.name,
      phone: key,
      city: ord.customerDetails.city,
      orderCount: 0,
      spend: 0,
    };
    prev.orderCount += 1;
    if (ord.paymentStatus === 'paid') prev.spend += ord.totalNpr;
    customerMap.set(key, prev);
  }
  const customerRows = Array.from(customerMap.values());

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Sidebar Navigation */}
        <aside className="lg:w-60 lg:shrink-0">
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-3 border-b border-line px-2 pb-3">
              <label className="mb-1 block text-[11px] font-medium text-quiet">Active shop</label>
              <select
                value={shopId}
                onChange={(e) => { setShopId(e.target.value); setRecommendations(null); }}
                className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink focus:border-brand focus:outline-none"
              >
                {managedShops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>
            <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors sm:text-sm ${
                      tab === item.id
                        ? 'bg-brand-soft text-brand'
                        : 'text-muted hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="whitespace-nowrap">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Main Panel */}
        <div className="min-w-0 flex-1 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold text-ink">
                {activeShop?.name || 'Shopkeeper Dashboard'}
              </h1>
              <p className="text-sm text-muted">
                {activeShop?.category} · {activeShop?.city} · {activeShop?.subscriptionTier} plan
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadShopData()}
              className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-subtle"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {/* OVERVIEW */}
          {tab === 'overview' && insights && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">Verified revenue</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                    {formatNpr(insights.measured.measuredRevenueNpr)}
                  </p>
                  <p className="mt-1 text-xs text-quiet">Paid orders only</p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">Total orders</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                    {insights.measured.totalOrders}
                  </p>
                  <p className="mt-1 text-xs text-quiet">
                    {insights.measured.paidOrders} settled · {insights.measured.pendingDigitalOrders} awaiting pay
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">eSewa / Khalti paid</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                    {insights.measured.paymentBreakdown.esewaPaid} / {insights.measured.paymentBreakdown.khaltiPaid}
                  </p>
                  <p className="mt-1 text-xs text-quiet">
                    {insights.measured.paymentBreakdown.codOrders} COD orders
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">Low-stock alerts</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
                    {insights.measured.lowStockAlerts.length}
                  </p>
                  <p className="mt-1 text-xs text-quiet">At or below threshold</p>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="font-display text-base font-semibold text-ink">
                  12-Step Hackathon Demo Walkthrough
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Every step runs end-to-end without paid external credentials.
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {DEMO_STEPS.map((step, i) => (
                    <div key={i} className="flex items-start gap-2.5 text-sm">
                      <span className="font-mono text-xs font-semibold text-brand">
                        {String(i + 1).padStart(2, '0')}.
                      </span>
                      <span className="text-ink">{step}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* PRODUCTS & INVENTORY */}
          {tab === 'products' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddProduct}
                className="rounded-xl border border-line bg-surface p-5"
              >
                <h2 className="font-display text-base font-semibold text-ink">Add new product</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input required placeholder="Product name" value={newProd.name} onChange={(e) => setNewProd({ ...newProd, name: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <input placeholder="SKU (optional)" value={newProd.sku} onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })} className="rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                  <input required placeholder="Category" value={newProd.category} onChange={(e) => setNewProd({ ...newProd, category: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <input required type="number" min="1" placeholder="Price (NPR)" value={newProd.priceNpr} onChange={(e) => setNewProd({ ...newProd, priceNpr: e.target.value })} className="rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                  <input type="number" min="1" placeholder="Discount NPR (opt)" value={newProd.discountPriceNpr} onChange={(e) => setNewProd({ ...newProd, discountPriceNpr: e.target.value })} className="rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                  <input required type="number" min="0" placeholder="Stock qty" value={newProd.stock} onChange={(e) => setNewProd({ ...newProd, stock: e.target.value })} className="rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                  <input placeholder="Tags (comma separated)" value={newProd.tags} onChange={(e) => setNewProd({ ...newProd, tags: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <button type="submit" className="flex items-center justify-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover">
                    <Plus className="h-4 w-4" />
                    Add product
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line bg-canvas text-xs text-muted">
                    <tr>
                      <th className="px-4 py-3 font-medium">Product</th>
                      <th className="px-4 py-3 font-medium">SKU</th>
                      <th className="px-4 py-3 text-right font-medium">Price</th>
                      <th className="px-4 py-3 text-right font-medium">Stock</th>
                      <th className="px-4 py-3 text-right font-medium">Sold</th>
                      <th className="px-4 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-canvas/60">
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink">{p.name}</p>
                          <p className="text-xs text-muted">{p.category}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted">{p.sku}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                          {formatNpr(p.discountPriceNpr || p.priceNpr)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <span className={p.stock <= p.lowStockThreshold ? 'font-semibold text-amber-700' : 'text-ink'}>
                            {p.stock}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                          {p.soldCount}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => handleAdjustStock(p, -1)} className="rounded border border-line px-2 py-0.5 text-xs hover:bg-subtle">-1</button>
                            <button type="button" onClick={() => handleAdjustStock(p, 5)} className="rounded border border-line px-2 py-0.5 text-xs hover:bg-subtle">+5</button>
                            <button type="button" onClick={() => handleDeleteProduct(p.id)} aria-label="Delete product" className="rounded p-1.5 text-muted hover:text-red-700">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="font-display text-sm font-semibold text-ink">Inventory history</h3>
                <div className="mt-3 divide-y divide-line text-xs">
                  {inventoryLogs.slice(0, 8).map((log) => (
                    <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-medium text-ink">{log.productName}</span>
                        <span className="text-muted"> · {log.reason}</span>
                      </div>
                      <span className="font-mono tabular-nums text-muted">
                        {log.delta > 0 ? `+${log.delta}` : log.delta} ({log.previousStock} → {log.newStock})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ORDERS & PAYMENT VERIFICATION LEDGER */}
          {tab === 'orders' && (
            <div className="space-y-6">
              <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                <div className="border-b border-line px-4 py-3">
                  <h2 className="font-display text-base font-semibold text-ink">Orders</h2>
                  <p className="text-xs text-muted">
                    Digital orders (eSewa / Khalti) cannot move to Shipped or Delivered until server payment verification succeeds.
                  </p>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line bg-canvas text-xs text-muted">
                    <tr>
                      <th className="px-4 py-3 font-medium">Order</th>
                      <th className="px-4 py-3 font-medium">Customer</th>
                      <th className="px-4 py-3 font-medium">Payment</th>
                      <th className="px-4 py-3 text-right font-medium">Total</th>
                      <th className="px-4 py-3 font-medium">Fulfillment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {orders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-semibold text-ink">{ord.trackingId}</p>
                          <p className="text-xs text-muted">{ord.items.length} item(s)</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink">{ord.customerDetails.name}</p>
                          <p className="text-xs text-muted">{ord.customerDetails.city}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-medium uppercase text-ink">
                            {ord.paymentMethod} ·{' '}
                            <span
                              className={
                                ord.paymentStatus === 'paid'
                                  ? 'text-emerald-700'
                                  : ord.paymentStatus === 'failed' || ord.paymentStatus === 'cancelled'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }
                            >
                              {ord.paymentStatus}
                            </span>
                          </p>
                          {ord.gatewayRefId && (
                            <p className="font-mono text-[11px] text-quiet">{ord.gatewayRefId}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-ink">
                          {formatNpr(ord.totalNpr)}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            value={ord.status}
                            onChange={(e) => handleOrderStatus(ord.id, e.target.value as Order['status'])}
                            className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink"
                          >
                            <option value="pending">Pending</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="processing">Processing</option>
                            <option value="ready_for_delivery">Ready for delivery</option>
                            <option value="shipped">Shipped</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                  <ShieldCheck className="h-4 w-4 text-brand" />
                  <h2 className="font-display text-base font-semibold text-ink">
                    Payment Verification Audit Ledger
                  </h2>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-canvas text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Gateway / Mode</th>
                      <th className="px-4 py-2.5 font-medium">Order / UUID / pidx</th>
                      <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                      <th className="px-4 py-2.5 font-medium">Checks</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-2.5 uppercase text-ink">
                          {tx.gateway} · <span className="lowercase text-quiet">{tx.mode}</span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-muted">
                          <div>{tx.trackingId}</div>
                          <div className="text-[11px]">{tx.pidx || tx.transactionUuid}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-ink">
                          {formatNpr(tx.amountNpr)}
                        </td>
                        <td className="px-4 py-2.5 text-muted">
                          Sig: {tx.signatureVerified ? 'OK' : 'No'} · Server: {tx.serverVerified ? 'OK' : 'No'}
                        </td>
                        <td className="px-4 py-2.5 font-medium capitalize">
                          <span
                            className={
                              tx.status === 'completed'
                                ? 'text-emerald-700'
                                : tx.status === 'tampered' || tx.status === 'amount_mismatch'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }
                          >
                            {tx.status.replace('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CUSTOMERS */}
          {tab === 'customers' && (
            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-canvas text-xs text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">City</th>
                    <th className="px-4 py-3 text-right font-medium">Orders</th>
                    <th className="px-4 py-3 text-right font-medium">Verified spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {customerRows.map((c) => (
                    <tr key={c.phone}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink">{c.name}</p>
                        <p className="font-mono text-xs text-muted">{c.phone}</p>
                      </td>
                      <td className="px-4 py-3 text-muted">{c.city}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{c.orderCount}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                        {formatNpr(c.spend)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* CULTURAL AI */}
          {tab === 'ai' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-line bg-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold text-ink">
                      Local Cultural & Seasonal Intelligence
                    </h2>
                    <p className="mt-1 text-xs text-muted">
                      {recommendations?.note || 'Tailored to Nepal festivals, school reopening, monsoon, and your actual stock.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => api.aiRecommendations(shopId).then(setRecommendations)}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                  >
                    Refresh recommendations
                  </button>
                </div>

                <div className="mt-5 space-y-3">
                  {recommendations?.recommendations.map((rec, i) => (
                    <div key={i} className="rounded-lg border border-line bg-canvas p-4">
                      <p className="text-xs font-medium text-brand">{rec.occasion}</p>
                      <h3 className="mt-1 font-display text-sm font-semibold text-ink">
                        {rec.title}
                      </h3>
                      <p className="mt-1 text-xs text-muted">{rec.rationale}</p>
                      <p className="mt-2 text-xs font-medium text-ink">
                        Action: {rec.suggestedAction}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* MARKETING ASSISTANT */}
          {tab === 'marketing' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="font-display text-base font-semibold text-ink">
                  AI Marketing Assistant
                </h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <select value={mktOccasion} onChange={(e) => setMktOccasion(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                    <option>Monsoon Season</option>
                    <option>Dashain</option>
                    <option>Tihar</option>
                    <option>Holi</option>
                    <option>Chhath</option>
                    <option>Teej</option>
                    <option>Nepali New Year</option>
                    <option>School Reopening</option>
                    <option>Winter</option>
                  </select>
                  <select value={mktChannel} onChange={(e) => setMktChannel(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                    <option>Facebook</option>
                    <option>Instagram</option>
                    <option>TikTok</option>
                    <option>WhatsApp / SMS</option>
                    <option>In-Store Banner</option>
                  </select>
                  <select value={mktLang} onChange={(e) => setMktLang(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                    <option value="mixed">Nepali-English Mixed</option>
                    <option value="roman_ne">Roman Nepali</option>
                    <option value="ne">Nepali (Devanagari)</option>
                    <option value="en">English</option>
                  </select>
                  <select value={mktTone} onChange={(e) => setMktTone(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                    <option>Warm Local</option>
                    <option>Festive</option>
                    <option>Direct Offer</option>
                    <option>Minimal Editorial</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={mktLoading}
                  onClick={handleGenerateMarketing}
                  className="mt-4 rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
                >
                  {mktLoading ? 'Generating...' : mktDraft ? 'Regenerate Campaign' : 'Generate Campaign'}
                </button>

                {mktDraft && (
                  <div className="mt-5 rounded-lg border border-line bg-canvas p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-muted">
                          {mktChannel} · {mktOccasion} · Source: {mktDraft.mode === 'gemini' ? 'Gemini AI' : 'Grounded template'}
                        </p>
                        <h3 className="mt-1 font-display text-base font-semibold text-ink">
                          {mktDraft.headline}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${mktDraft.headline}\n\n${mktDraft.bodyCopy}`);
                          onToast('Campaign copy copied to clipboard.');
                        }}
                        className="flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-subtle"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </button>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                      {mktDraft.bodyCopy}
                    </p>
                    <p className="mt-3 text-xs font-medium text-brand">{mktDraft.offerSummary}</p>
                    <button
                      type="button"
                      onClick={handleSaveCampaign}
                      className="mt-4 rounded-lg bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Save Campaign
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="font-display text-sm font-semibold text-ink">Saved campaigns</h3>
                <div className="mt-3 space-y-3">
                  {campaigns.map((c) => (
                    <div key={c.id} className="rounded-lg border border-line p-4">
                      <p className="text-xs text-muted">
                        {c.occasion} · {c.channel} · {c.status}
                      </p>
                      <p className="mt-1 font-semibold text-ink">{c.title}</p>
                      <p className="mt-1 text-xs text-muted">{c.bodyCopy}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* INSIGHTS (MEASURED VS AI PREDICTIONS) */}
          {tab === 'insights' && insights && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="font-display text-base font-semibold text-ink">
                  Measured Business Statistics
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Directly computed from recorded orders and inventory rows.
                </p>
                <div className="mt-4 space-y-3">
                  {insights.measured.bestSellers.map((p) => {
                    const max = Math.max(1, insights.measured.bestSellers[0]?.soldCount || 1);
                    const pct = Math.round((p.soldCount / max) * 100);
                    return (
                      <div key={p.id}>
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-ink">{p.name}</span>
                          <span className="font-mono tabular-nums text-muted">{p.soldCount} sold</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-subtle">
                          <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="font-display text-base font-semibold text-ink">
                  AI-Generated Predictions & Observations
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Estimates separated cleanly from measured revenue and order counts.
                </p>
                <div className="mt-4 space-y-3">
                  {insights.predictions.map((pred, i) => (
                    <div key={i} className="rounded-lg border border-line bg-canvas p-3.5">
                      <p className="text-xs font-semibold text-brand">{pred.label}</p>
                      <p className="mt-1 text-xs leading-relaxed text-ink">{pred.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* COMPETITORS */}
          {tab === 'competitors' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="font-display text-base font-semibold text-ink">
                  Public Competitor Intelligence
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Logs publicly advertised storefront prices and promotions only. Never scrapes private accounts or confidential data.
                </p>
                <form onSubmit={handleSaveCompetitor} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <input required placeholder="Competitor name (public)" value={compForm.competitorName} onChange={(e) => setCompForm({ ...compForm, competitorName: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <input required placeholder="Product listed" value={compForm.productName} onChange={(e) => setCompForm({ ...compForm, productName: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <input required type="number" min="1" placeholder="Advertised NPR" value={compForm.advertisedPriceNpr} onChange={(e) => setCompForm({ ...compForm, advertisedPriceNpr: e.target.value })} className="rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                  <input placeholder="Public promotion" value={compForm.publicPromotion} onChange={(e) => setCompForm({ ...compForm, publicPromotion: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <input placeholder="Positioning note" value={compForm.positioningNote} onChange={(e) => setCompForm({ ...compForm, positioningNote: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
                  <button type="submit" className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover">
                    Add Observation
                  </button>
                </form>
              </div>

              <div className="space-y-3">
                {competitors.map((c) => (
                  <div key={c.id} className="rounded-xl border border-line bg-surface p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="text-xs text-muted">{c.sourceLabel}</p>
                        <p className="font-semibold text-ink">{c.competitorName} — {c.productName}</p>
                      </div>
                      <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                        {formatNpr(c.advertisedPriceNpr)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">Promo: {c.publicPromotion}</p>
                    <p className="mt-1 text-xs text-ink">{c.positioningNote}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* FEEDBACK INTELLIGENCE */}
          {tab === 'feedback' && feedbackAnalytics && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">Average rating</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                    {feedbackAnalytics.averageRating} / 5
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">Top category</p>
                  <p className="mt-1 font-display text-lg font-semibold text-ink">
                    {feedbackAnalytics.topCategory}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-xs text-muted">Sentiment split</p>
                  <p className="mt-1 text-sm font-medium text-ink">
                    {feedbackAnalytics.sentiment.positive} pos · {feedbackAnalytics.sentiment.neutral} neu · {feedbackAnalytics.sentiment.negative} neg
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="font-display text-sm font-semibold text-ink">
                  Actionable improvement suggestions
                </h3>
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink">
                  {feedbackAnalytics.suggestions.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3">
                {feedbackList.map((f) => (
                  <div key={f.id} className="rounded-xl border border-line bg-surface p-4">
                    <div className="flex flex-wrap justify-between gap-2 text-xs text-muted">
                      <span>{f.customerName} · {f.rating}/5 stars</span>
                      <span className="font-medium text-brand">{f.aiCategory} · {f.aiSentiment}</span>
                    </div>
                    <p className="mt-2 text-sm text-ink">{f.message}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* QR CODES */}
          {tab === 'qr' && qrData && (
            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-6 text-center">
                <h3 className="font-display text-base font-semibold text-ink">Storefront QR Code</h3>
                <p className="mt-1 text-xs text-muted">
                  Customers scan to browse live stock, chat in Nepali/English, and pay with eSewa or Khalti.
                </p>
                <img
                  src={qrData.storefrontQrDataUrl}
                  alt={`Storefront QR for ${qrData.shopName}`}
                  className="mx-auto my-5 h-52 w-52 rounded-lg border border-line p-2"
                />
                <p className="font-mono text-[11px] text-quiet">Token: {qrData.publicQrToken}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => onOpenStoreQr(qrData.publicQrToken)} className="flex items-center gap-1 rounded-lg bg-brand px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-hover">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Preview Storefront
                  </button>
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(qrData.storefrontUrl); onToast('Storefront link copied.'); }} className="flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-subtle">
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </button>
                  <a href={qrData.storefrontQrDataUrl} download={`${qrData.shopId}-storefront-qr.png`} className="flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-subtle">
                    <Download className="h-3.5 w-3.5" />
                    PNG
                  </a>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-6 text-center">
                <h3 className="font-display text-base font-semibold text-ink">Feedback QR Code</h3>
                <p className="mt-1 text-xs text-muted">
                  Print on receipts or checkout counters to collect ratings and AI-categorized suggestions.
                </p>
                <img
                  src={qrData.feedbackQrDataUrl}
                  alt={`Feedback QR for ${qrData.shopName}`}
                  className="mx-auto my-5 h-52 w-52 rounded-lg border border-line p-2"
                />
                <p className="font-mono text-[11px] text-quiet">Token: {qrData.feedbackQrToken}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(qrData.feedbackUrl); onToast('Feedback link copied.'); }} className="flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-subtle">
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </button>
                  <a href={qrData.feedbackQrDataUrl} download={`${qrData.shopId}-feedback-qr.png`} className="flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-subtle">
                    <Download className="h-3.5 w-3.5" />
                    PNG
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* SETTINGS */}
          {tab === 'settings' && (
            <form onSubmit={handleSaveSettings} className="max-w-2xl space-y-4 rounded-xl border border-line bg-surface p-6">
              <h2 className="font-display text-base font-semibold text-ink">Business & Payment Settings</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-muted">Shop name</label>
                  <input value={settingsForm.name} onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">City</label>
                  <input value={settingsForm.city} onChange={(e) => setSettingsForm({ ...settingsForm, city: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Address</label>
                  <input value={settingsForm.address} onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Phone</label>
                  <input value={settingsForm.phone} onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Delivery fee (NPR)</label>
                  <input type="number" value={settingsForm.deliveryFeeNpr} onChange={(e) => setSettingsForm({ ...settingsForm, deliveryFeeNpr: Number(e.target.value) })} className="w-full rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted">Free delivery above (NPR)</label>
                  <input type="number" value={settingsForm.freeDeliveryThresholdNpr} onChange={(e) => setSettingsForm({ ...settingsForm, freeDeliveryThresholdNpr: Number(e.target.value) })} className="w-full rounded-lg border border-line px-3 py-2 font-mono text-sm" />
                </div>
              </div>

              <div className="space-y-2 border-t border-line pt-4">
                <p className="text-xs font-semibold text-ink">Accepted checkout methods</p>
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={settingsForm.esewaEnabled} onChange={(e) => setSettingsForm({ ...settingsForm, esewaEnabled: e.target.checked })} className="accent-brand" />
                  eSewa ePay v2
                </label>
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={settingsForm.khaltiEnabled} onChange={(e) => setSettingsForm({ ...settingsForm, khaltiEnabled: e.target.checked })} className="accent-brand" />
                  Khalti ePayment v2
                </label>
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={settingsForm.codEnabled} onChange={(e) => setSettingsForm({ ...settingsForm, codEnabled: e.target.checked })} className="accent-brand" />
                  Cash on Delivery
                </label>
              </div>

              <button type="submit" className="rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover">
                Save Settings
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
