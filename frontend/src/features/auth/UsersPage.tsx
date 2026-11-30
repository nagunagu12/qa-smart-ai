import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, LoaderCircle, RefreshCw, UserPlus, Wand2 } from 'lucide-react';
import { apiBaseUrl, apiFetch, responseError } from '../../lib/api';
import { formatWorkspaceDate } from '../../lib/date-format';
import { useSettings } from '../settings/settings-context';
import type { AccountRole, User, WorkspaceRole } from './auth-context';
import { useAuth } from './auth-context';
import { PASSWORD_HINT } from './AuthPages';

const ROLES: AccountRole[] = ['Member', 'Admin'];
const WORKSPACE_ROLES: WorkspaceRole[] = ['Manager', 'QA Tester', 'Viewer'];
const ROLE_HELP: Record<AccountRole, string> = {
  Admin: 'Platform administrator: all workspaces, users, and workspace creation.',
  Member: 'Access only to the workspaces they are added to, with the role chosen for each.',
};
const cardClass = 'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-400/10';
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/** A random temporary password generated in the browser; never stored by the page. */
export function generateTemporaryPassword(length = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_!@#';
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
}

export default function UsersPage() {
  const { user: me, workspaces, refresh } = useAuth();
  const activeWorkspaces = workspaces.filter((w) => !w.is_archived);
  const { snapshot } = useSettings();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [shownPassword, setShownPassword] = useState<{ email: string; password: string } | null>(null);
  const emptyForm = { email: '', display_name: '', role: 'Member' as AccountRole, temporary_password: '', workspace_id: 1, workspace_role: 'QA Tester' as WorkspaceRole };
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/users`, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(await responseError(response));
      setUsers(await response.json() as User[]);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<Response>, success: string, reveal?: { email: string; password: string }) {
    setBusy(true);
    setError('');
    setNotice('');
    setShownPassword(null);
    try {
      const response = await action();
      if (!response.ok) throw new Error(await responseError(response));
      setNotice(success);
      if (reveal) setShownPassword(reveal);
      await load();
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'The change could not be saved.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await run(
      () => apiFetch(`${apiBaseUrl}/api/v1/users`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(form) }),
      `${form.email} was added as ${form.role === 'Admin' ? 'an Admin' : `${form.workspace_role} in ${activeWorkspaces.find((w) => w.id === form.workspace_id)?.name ?? 'the workspace'}`}. They must choose a new password at first sign-in.`,
      { email: form.email.trim().toLowerCase(), password: form.temporary_password },
    );
    if (created) {
      setForm(emptyForm);
      await refresh();
    }
  }

  const update = (target: User, changes: Partial<Pick<User, 'role' | 'is_active'>>, message: string) => run(
    () => apiFetch(`${apiBaseUrl}/api/v1/users/${target.id}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(changes) }),
    message,
  );

  function resetPassword(target: User) {
    if (!window.confirm(`Reset the password for ${target.email}? They will be signed out and must choose a new password.`)) return;
    const temporary = generateTemporaryPassword();
    void run(
      () => apiFetch(`${apiBaseUrl}/api/v1/users/${target.id}/reset-password`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ temporary_password: temporary }) }),
      `Password reset for ${target.email}.`,
      { email: target.email, password: temporary },
    );
  }

  return (
    <section className="px-4 py-6 sm:px-7 lg:px-9">
      <div className="mx-auto max-w-[1180px] space-y-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">Administration</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Users</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">Registration is admin-controlled. Add teammates with a temporary password and their first workspace; they choose their own password at first sign-in. Manage workspace access on the Workspaces page.</p>
        </div>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200" role="alert">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200" role="status">{notice}</div>}
        {shownPassword && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100" role="status">
            <p className="font-semibold">Temporary password for {shownPassword.email} (shown once):</p>
            <p className="mt-1 select-all break-all font-mono text-base" data-testid="temporary-password">{shownPassword.password}</p>
            <p className="mt-1 text-xs">Share it through a secure channel. It is not stored in readable form and cannot be shown again.</p>
          </div>
        )}

        <form className={`${cardClass} grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4 sm:p-6`} onSubmit={(event) => void createUser(event)}>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white sm:col-span-2 lg:col-span-4">Add a user</h3>
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Email</span>
            <input className={inputClass} maxLength={254} onChange={(event) => setForm({ ...form, email: event.target.value })} required type="email" value={form.email} /></label>
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Display name</span>
            <input className={inputClass} maxLength={120} onChange={(event) => setForm({ ...form, display_name: event.target.value })} required value={form.display_name} /></label>
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Account role</span>
            <select className={inputClass} onChange={(event) => setForm({ ...form, role: event.target.value as AccountRole })} value={form.role}>
              {ROLES.map((role) => <option key={role}>{role}</option>)}
            </select></label>
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>First workspace</span>
            <select className={inputClass} onChange={(event) => setForm({ ...form, workspace_id: Number(event.target.value) })} value={form.workspace_id}>
              {activeWorkspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select></label>
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Workspace role</span>
            <select className={inputClass} onChange={(event) => setForm({ ...form, workspace_role: event.target.value as WorkspaceRole })} value={form.workspace_role}>
              {WORKSPACE_ROLES.map((role) => <option key={role}>{role}</option>)}
            </select></label>
          <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Temporary password</span>
            <span className="flex gap-2">
              <input autoComplete="new-password" className={inputClass} maxLength={128} onChange={(event) => setForm({ ...form, temporary_password: event.target.value })} required type="text" value={form.temporary_password} />
              <button aria-label="Generate temporary password" className="rounded-xl border border-slate-200 px-3 text-slate-600 hover:border-indigo-300 dark:border-slate-700 dark:text-slate-300" onClick={() => setForm({ ...form, temporary_password: generateTemporaryPassword() })} title="Generate" type="button"><Wand2 size={15} /></button>
            </span></label>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 sm:col-span-2 lg:col-span-3">{ROLE_HELP[form.role]} {PASSWORD_HINT}</p>
          <button className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy} type="submit">
            {busy ? <LoaderCircle className="animate-spin" size={15} /> : <UserPlus size={15} />} Add user
          </button>
        </form>

        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex items-center justify-between px-5 py-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Team members</h3>
            <button aria-label="Refresh users" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => void load()} type="button"><RefreshCw size={15} /></button>
          </div>
          <div aria-label="Users table" className="overflow-x-auto" role="region" tabIndex={0}>
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>{['Name', 'Email', 'Account role', 'Status', 'Last sign-in', 'Actions'].map((h) => <th className="whitespace-nowrap px-4 py-3 font-semibold" key={h}>{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr><td className="px-4 py-6 text-slate-600 dark:text-slate-400" colSpan={6}>Loading users…</td></tr>
                ) : users.map((target) => (
                  <tr key={target.id}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{target.display_name}{target.id === me?.id ? ' (you)' : ''}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{target.email}</td>
                    <td className="px-4 py-3">
                      <select aria-label={`Account role for ${target.email}`} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900" disabled={busy} onChange={(event) => void update(target, { role: event.target.value as AccountRole }, `${target.email} is now ${event.target.value === 'Admin' ? 'an Admin' : 'a Member'}.`)} value={target.role}>
                        {ROLES.map((role) => <option key={role}>{role}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={`rounded-full px-2 py-1 font-semibold ${target.is_active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
                        {target.is_active ? (target.must_change_password ? 'Active · temporary password' : 'Active') : 'Deactivated'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-400">{target.last_login_at ? formatWorkspaceDate(target.last_login_at, snapshot.settings, true) : 'Never'}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex gap-2">
                        <button className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200" disabled={busy} onClick={() => void update(target, { is_active: !target.is_active }, `${target.email} was ${target.is_active ? 'deactivated' : 'reactivated'}.`)} type="button">
                          {target.is_active ? 'Deactivate' : 'Reactivate'}
                        </button>
                        <button aria-label={`Reset password for ${target.email}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200" disabled={busy} onClick={() => resetPassword(target)} type="button">
                          <KeyRound size={13} /> Reset password
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
