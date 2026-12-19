import { useState } from 'react';
import { X, Lock, AlertCircle } from 'lucide-react';
import { api, setAuthToken, ApiError } from '../lib/api.ts';
import type { User } from '../types.ts';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onSuccess: (user: User) => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Customer',
    email: 'customer@dukaanmitra.demo',
    pass: 'CustomerDemo2026!',
    note: 'Sita Sharma · Browse, AI chat & eSewa/Khalti checkout',
  },
  {
    label: 'Shopkeeper',
    email: 'shopkeeper@dukaanmitra.demo',
    pass: 'ShopkeeperDemo2026!',
    note: 'Ramesh Adhikari · Koshi Bazaar Grocery, Biratnagar',
  },
  {
    label: 'Super Admin',
    email: 'admin@dukaanmitra.demo',
    pass: 'AdminDemo2026!',
    note: 'Aarav Gurung · Platform governance & audit logs',
  },
];

export function AuthModal({ open, initialMode = 'login', onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Biratnagar');
  const [role, setRole] = useState<'customer' | 'shopkeeper'>('customer');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register({ name, email, password, role, phone, city });
      setAuthToken(res.token);
      onSuccess(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function quickLogin(accEmail: string, accPass: string) {
    setError('');
    setEmail(accEmail);
    setPassword(accPass);
    setLoading(true);
    try {
      const res = await api.login(accEmail, accPass);
      setAuthToken(res.token);
      onSuccess(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">
              {mode === 'login' ? 'Sign in to DukaanMitra' : 'Create account'}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Role-verified sessions stored securely in memory.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-subtle p-1">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); }}
            className={`rounded-md py-1.5 text-sm font-medium transition-colors ${mode === 'login' ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'}`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); }}
            className={`rounded-md py-1.5 text-sm font-medium transition-colors ${mode === 'register' ? 'bg-surface text-ink shadow-xs' : 'text-muted hover:text-ink'}`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Full name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ramesh Adhikari"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'customer' | 'shopkeeper')}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="customer">Customer</option>
                    <option value="shopkeeper">Shopkeeper</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">City</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Biratnagar"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Phone (Nepal)</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9841234567"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Email address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Verifying...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {mode === 'login' && (
          <div className="mt-5 border-t border-line pt-4">
            <p className="text-xs font-medium text-muted">Demo accounts (one-click sign in)</p>
            <div className="mt-2.5 space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => quickLogin(acc.email, acc.pass)}
                  className="flex w-full items-center justify-between rounded-lg border border-line px-3 py-2 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
                >
                  <div>
                    <p className="text-sm font-medium text-ink">{acc.label}</p>
                    <p className="text-xs text-muted">{acc.note}</p>
                  </div>
                  <span className="text-xs font-medium text-brand">Use</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
