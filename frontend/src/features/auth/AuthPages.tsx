import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { FlaskConical, KeyRound, LoaderCircle, LogIn } from 'lucide-react';
import { useAuth } from './auth-context';

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-400/10';
export const PASSWORD_HINT = 'At least 12 characters. Avoid your email name and repeated characters.';

function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-lg shadow-indigo-200 dark:shadow-none">
            <FlaskConical size={21} strokeWidth={2.2} />
          </span>
          <span className="text-[15px] font-bold tracking-tight">
            QA Smart <span className="text-indigo-600 dark:text-indigo-400">AI</span>
          </span>
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}

function Message({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  const styles = tone === 'error'
    ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
    : 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200';
  return <div className={`mb-4 rounded-xl border px-4 py-3 text-sm ${styles}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function LoginPage() {
  const { signIn, notice } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(email, password);
    } catch (signInError) {
      setError(signInError instanceof Error ? signInError.message : 'Sign-in failed.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Sign in" subtitle="Accounts are created by your QA Smart AI administrator.">
      {notice && !error && <Message tone="info">{notice}</Message>}
      {error && <Message tone="error">{error}</Message>}
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <span>Email</span>
          <input autoComplete="username" className={inputClass} maxLength={254} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
        </label>
        <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <span>Password</span>
          <input autoComplete="current-password" className={inputClass} maxLength={128} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
        </label>
        <button className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy} type="submit">
          {busy ? <LoaderCircle className="animate-spin" size={16} /> : <LogIn size={16} />} Sign in
        </button>
      </form>
    </AuthCard>
  );
}

export function ChangePasswordPage({ onCancel }: { onCancel?: () => void }) {
  const { user, changePassword, signOut } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const forced = Boolean(user?.must_change_password);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (next !== confirm) {
      setError('The new passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await changePassword(current, next);
      onCancel?.();
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title={forced ? 'Choose a new password' : 'Change password'}
      subtitle={forced ? `Welcome, ${user?.display_name ?? ''}. Replace your temporary password to continue.` : 'Other signed-in devices will be signed out.'}
    >
      {error && <Message tone="error">{error}</Message>}
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        {[
          ['Current password', current, setCurrent, 'current-password'],
          ['New password', next, setNext, 'new-password'],
          ['Confirm new password', confirm, setConfirm, 'new-password'],
        ].map(([label, value, setter, autoComplete]) => (
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300" key={label as string}>
            <span>{label as string}</span>
            <input autoComplete={autoComplete as string} className={inputClass} maxLength={128} onChange={(event) => (setter as (v: string) => void)(event.target.value)} required type="password" value={value as string} />
          </label>
        ))}
        <p className="text-[11px] text-slate-600 dark:text-slate-400">{PASSWORD_HINT}</p>
        <div className="flex flex-wrap gap-2">
          <button className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy} type="submit">
            {busy ? <LoaderCircle className="animate-spin" size={16} /> : <KeyRound size={16} />} Save new password
          </button>
          <button className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" onClick={() => (forced ? void signOut() : onCancel?.())} type="button">
            {forced ? 'Sign out' : 'Cancel'}
          </button>
        </div>
      </form>
    </AuthCard>
  );
}

export function SessionLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400" role="status">
      <LoaderCircle className="mr-2 animate-spin" size={16} /> Checking your session…
    </main>
  );
}
