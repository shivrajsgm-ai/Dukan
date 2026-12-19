import { useState, useEffect, useCallback } from 'react';
import { Shield, RefreshCw, ExternalLink } from 'lucide-react';
import type { SecurityLog, Shop, User } from '../types.ts';
import { api, ApiError, formatNpr } from '../lib/api.ts';

interface AdminDashboardProps {
  user: User | null;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
  onDataChanged: () => void;
}

export function AdminDashboard({ user, onRequireAuth, onToast, onDataChanged }: AdminDashboardProps) {
  const isAdmin = user?.role === 'super_admin';
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof api.adminDashboard>> | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [logs, setLogs] = useState<SecurityLog[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [loading, setLoading] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [dash, sList, uList, logList] = await Promise.all([
        api.adminDashboard(),
        api.adminShops(),
        api.adminUsers(),
        api.adminSecurityLogs(),
      ]);
      setDashboard(dash);
      setShops(sList);
      setUsers(uList);
      setLogs(logList);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="rounded-xl border border-line bg-surface p-8">
          <Shield className="mx-auto h-9 w-9 text-ink" />
          <h2 className="mt-4 font-display text-xl font-semibold text-ink">
            Super Admin access required
          </h2>
          <p className="mt-2 text-sm text-muted">
            Only authorized super administrators can view platform analytics, payment verification audit logs, security events, and shop controls.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-6 rounded-lg bg-ink px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Sign in as Super Admin
          </button>
        </div>
      </div>
    );
  }

  async function toggleShop(shop: Shop) {
    const next = shop.status === 'active' ? 'suspended' : 'active';
    try {
      await api.adminToggleShop(shop.id, next);
      onToast(`${shop.name} is now ${next}.`);
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Update failed.');
    }
  }

  async function toggleSetting(key: string, current: boolean) {
    try {
      await api.adminUpdateSettings({ [key]: !current });
      await loadAll();
      onToast('Platform feature toggle updated.');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Update failed.');
    }
  }

  async function handlePostAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.adminPostAnnouncement({ title: annTitle, body: annBody, audience: 'all' });
      setAnnTitle('');
      setAnnBody('');
      onToast('Announcement published.');
      await loadAll();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not publish announcement.');
    }
  }

  const visibleLogs = logs.filter((l) => logFilter === 'all' || l.severity === logFilter);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">Super Admin Governance</h1>
          <p className="text-sm text-muted">
            Platform accounts, payment verification telemetry, and security audit logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-subtle"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            OpenAPI Spec
          </a>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-subtle"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {dashboard && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-xs text-muted">Registered shops</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                {dashboard.totalShops}
              </p>
              <p className="mt-1 text-xs text-quiet">
                {dashboard.activeShops} active · {dashboard.suspendedShops} suspended
              </p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-xs text-muted">Verified GMV</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                {formatNpr(dashboard.totalRevenueNpr)}
              </p>
              <p className="mt-1 text-xs text-quiet">{dashboard.totalOrders} total orders</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-xs text-muted">Payment checks</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
                {dashboard.paymentSummary.completed} OK
              </p>
              <p className="mt-1 text-xs text-quiet">
                {dashboard.paymentSummary.tampered} tampered · {dashboard.paymentSummary.amountMismatch} mismatch
              </p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-xs text-muted">API / AI / Auth fails</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                {dashboard.usage.apiCallsToday} / {dashboard.usage.aiCallsToday} / {dashboard.usage.failedAuthAttempts24h}
              </p>
              <p className="mt-1 text-xs text-quiet">Measured server counters</p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Shops Management */}
            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <div className="border-b border-line px-4 py-3">
                <h2 className="font-display text-sm font-semibold text-ink">Shops & Subscriptions</h2>
              </div>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-line">
                  {shops.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink">{s.name}</p>
                        <p className="text-muted">{s.city} · {s.subscriptionTier}</p>
                      </td>
                      <td className="px-4 py-3 capitalize">
                        <span className={s.status === 'active' ? 'text-emerald-700' : 'text-red-700'}>
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleShop(s)}
                          className="rounded border border-line px-2.5 py-1 font-medium text-ink hover:bg-subtle"
                        >
                          {s.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Feature & Gateway Controls */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <h2 className="font-display text-sm font-semibold text-ink">
                Platform & Gateway Controls
              </h2>
              <p className="mt-1 text-xs text-muted">
                eSewa: {dashboard.gateways.esewa.mode} · Khalti: {dashboard.gateways.khalti.mode}
              </p>
              <div className="mt-4 space-y-2.5">
                {Object.entries(dashboard.settings).map(([key, val]) => (
                  <label key={key} className="flex items-center justify-between text-sm">
                    <span className="text-ink">{key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</span>
                    <input
                      type="checkbox"
                      checked={val}
                      onChange={() => toggleSetting(key, val)}
                      className="h-4 w-4 accent-brand"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Security & Payment Audit Logs */}
          <div className="rounded-xl border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="font-display text-sm font-semibold text-ink">Security & Payment Logs</h2>
              <div className="flex gap-1 rounded-lg bg-subtle p-1">
                {(['all', 'info', 'warning', 'critical'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLogFilter(lvl)}
                    className={`rounded px-2.5 py-1 text-xs capitalize ${
                      logFilter === lvl ? 'bg-surface font-medium text-ink shadow-xs' : 'text-muted'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
            <div className="max-h-72 divide-y divide-line overflow-y-auto text-xs">
              {visibleLogs.map((log) => (
                <div key={log.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5">
                  <div>
                    <span
                      className={`font-mono font-semibold ${
                        log.severity === 'critical'
                          ? 'text-red-700'
                          : log.severity === 'warning'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      [{log.severity.toUpperCase()}] {log.event}
                    </span>
                    <p className="mt-0.5 text-ink">{log.detail}</p>
                  </div>
                  <span className="font-mono text-[11px] text-quiet">
                    {new Date(log.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Announcements */}
            <form onSubmit={handlePostAnnouncement} className="rounded-xl border border-line bg-surface p-5">
              <h2 className="font-display text-sm font-semibold text-ink">Publish announcement</h2>
              <div className="mt-3 space-y-2.5">
                <input
                  required
                  placeholder="Announcement title"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm"
                />
                <textarea
                  required
                  rows={2}
                  placeholder="Short notice visible across the platform..."
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm"
                />
                <button type="submit" className="rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white hover:bg-brand-hover">
                  Publish
                </button>
              </div>
            </form>

            {/* Users & Abuse Reports */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <h2 className="font-display text-sm font-semibold text-ink">
                Accounts ({users.length}) & Abuse Reports ({dashboard.abuseReports.length})
              </h2>
              <div className="mt-3 divide-y divide-line text-xs">
                {users.map((u) => (
                  <div key={u.id} className="flex items-center justify-between py-2">
                    <span className="font-medium text-ink">{u.name} · {u.email}</span>
                    <span className="capitalize text-muted">{u.role.replace('_', ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
