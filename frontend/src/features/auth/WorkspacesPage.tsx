import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, ArchiveRestore, LoaderCircle, Pencil, Plus, UserPlus, Users } from 'lucide-react';
import { apiBaseUrl, apiFetch, responseError } from '../../lib/api';
import type { WorkspaceAccess, WorkspaceRole } from './auth-context';
import { useAuth } from './auth-context';

type Member = {
  user_id: number;
  email: string;
  display_name: string;
  account_role: 'Admin' | 'Member';
  is_active: boolean;
  role: WorkspaceRole;
  added_at: string;
};

const WORKSPACE_ROLES: WorkspaceRole[] = ['Manager', 'QA Tester', 'Viewer'];
const ROLE_HELP: Record<WorkspaceRole, string> = {
  Manager: 'Runs this workspace: members, settings, and all QA work.',
  'QA Tester': 'Creates, edits, executes, and runs AI drafts in this workspace.',
  Viewer: 'Read-only in this workspace: view, filter, report, and export.',
};
const cardClass = 'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-400/10';
const buttonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200';
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

export default function WorkspacesPage() {
  const { isAdmin, workspace: current, workspaces, selectWorkspace, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newWorkspace, setNewWorkspace] = useState({ name: '', description: '' });
  const manageable = workspaces.filter((w) => isAdmin || w.role === 'Manager');
  // The user's explicit choice if still manageable; otherwise the current workspace, otherwise the first.
  const [chosenId, setManagedId] = useState<number | null>(null);
  const managedId = chosenId !== null && manageable.some((w) => w.id === chosenId)
    ? chosenId
    : current && manageable.some((w) => w.id === current.id) ? current.id : manageable[0]?.id ?? null;
  const [members, setMembers] = useState<Member[]>([]);
  const [newMember, setNewMember] = useState({ email: '', role: 'QA Tester' as WorkspaceRole });
  const managed = workspaces.find((w) => w.id === managedId) ?? null;

  const loadMembers = useCallback(async (workspaceId: number | null) => {
    if (workspaceId === null) { setMembers([]); return; }
    const response = await apiFetch(`${apiBaseUrl}/api/v1/workspaces/${workspaceId}/members`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(await responseError(response));
    setMembers(await response.json() as Member[]);
  }, []);

  useEffect(() => {
    loadMembers(managedId).catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Could not load members.'));
  }, [loadMembers, managedId]);

  // onSaved runs as soon as the server confirms, before the slower refresh, so anything typed
  // into a cleared form during the refresh is not wiped afterwards.
  async function run(action: () => Promise<Response | void>, success: string, onSaved?: () => void) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await action();
      if (response && !response.ok) throw new Error(await responseError(response));
      setNotice(success);
      onSaved?.();
      await refresh();
      await loadMembers(managedId);
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'The change could not be saved.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(() => apiFetch(`${apiBaseUrl}/api/v1/workspaces`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(newWorkspace) }),
      `Workspace "${newWorkspace.name}" was created. Add its members below.`,
      () => setNewWorkspace({ name: '', description: '' }));
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!managed) return;
    await run(() => apiFetch(`${apiBaseUrl}/api/v1/workspaces/${managed.id}/members`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(newMember) }),
      `${newMember.email} was added to ${managed.name} as ${newMember.role}.`,
      () => setNewMember({ email: '', role: 'QA Tester' }));
  }

  const patchWorkspace = (target: WorkspaceAccess, changes: Record<string, unknown>, message: string) => run(
    () => apiFetch(`${apiBaseUrl}/api/v1/workspaces/${target.id}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(changes) }), message,
  );

  function rename(target: WorkspaceAccess) {
    const name = window.prompt('New workspace name', target.name)?.trim();
    if (name && name !== target.name) void patchWorkspace(target, { name }, `Workspace renamed to "${name}".`);
  }

  function toggleArchive(target: WorkspaceAccess) {
    const archiving = !target.is_archived;
    if (archiving && !window.confirm(`Archive "${target.name}"? Its records are kept, but nobody can open it until it is restored.`)) return;
    void patchWorkspace(target, { is_archived: archiving }, `"${target.name}" was ${archiving ? 'archived' : 'restored'}.`);
  }

  return (
    <section className="px-4 py-6 sm:px-7 lg:px-9">
      <div className="mx-auto max-w-[1180px] space-y-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">Administration</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Workspaces</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">Each workspace keeps its own test cases, executions, bugs, voice analyses, reports, and settings. Members only see workspaces they belong to.</p>
        </div>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200" role="alert">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200" role="status">{notice}</div>}

        {isAdmin && (
          <form aria-label="Create workspace" className={`${cardClass} grid gap-4 p-5 sm:grid-cols-[1fr_2fr_auto] sm:items-end sm:p-6`} onSubmit={(event) => void createWorkspace(event)}>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white sm:col-span-3">Create a workspace</h3>
            <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Workspace name</span>
              <input className={inputClass} maxLength={80} onChange={(event) => setNewWorkspace({ ...newWorkspace, name: event.target.value })} required value={newWorkspace.name} /></label>
            <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Description (optional)</span>
              <input className={inputClass} maxLength={500} onChange={(event) => setNewWorkspace({ ...newWorkspace, description: event.target.value })} value={newWorkspace.description} /></label>
            <button className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy} type="submit">
              {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Plus size={15} />} Create workspace
            </button>
          </form>
        )}

        <div className={`${cardClass} overflow-hidden`}>
          <h3 className="px-5 py-4 text-sm font-bold text-slate-900 dark:text-white">Your workspaces</h3>
          <div aria-label="Workspaces table" className="overflow-x-auto" role="region" tabIndex={0}>
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600 dark:bg-slate-800/70 dark:text-slate-400">
                <tr>{['Workspace', 'Your role', 'Members', 'Status', 'Actions'].map((h) => <th className="whitespace-nowrap px-4 py-3 font-semibold" key={h}>{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {workspaces.map((target) => (
                  <tr key={target.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-white">{target.name}{target.id === current?.id ? ' (current)' : ''}</p>
                      {target.description && <p className="text-xs text-slate-600 dark:text-slate-400">{target.description}</p>}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{target.role ?? 'Admin (all workspaces)'}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{target.member_count}</td>
                    <td className="px-4 py-3 text-xs"><span className={`rounded-full px-2 py-1 font-semibold ${target.is_archived ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300'}`}>{target.is_archived ? 'Archived' : 'Active'}</span></td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        {!target.is_archived && target.id !== current?.id && (
                          <button className={buttonClass} disabled={busy} onClick={() => void run(() => selectWorkspace(target.id), `Switched to ${target.name}.`)} type="button">Switch to</button>
                        )}
                        {(isAdmin || target.role === 'Manager') && (
                          <button aria-label={`Manage members of ${target.name}`} className={buttonClass} disabled={busy} onClick={() => setManagedId(target.id)} type="button"><Users size={13} /> Members</button>
                        )}
                        {isAdmin && <button aria-label={`Rename ${target.name}`} className={buttonClass} disabled={busy} onClick={() => rename(target)} type="button"><Pencil size={13} /> Rename</button>}
                        {isAdmin && target.id !== 1 && (
                          <button aria-label={`${target.is_archived ? 'Restore' : 'Archive'} ${target.name}`} className={buttonClass} disabled={busy} onClick={() => toggleArchive(target)} type="button">
                            {target.is_archived ? <ArchiveRestore size={13} /> : <Archive size={13} />} {target.is_archived ? 'Restore' : 'Archive'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {managed && (
          <div className={`${cardClass} overflow-hidden`}>
            <div className="px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Members of {managed.name}</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Add people who already have an account. {isAdmin ? 'Create new accounts on the Users page.' : 'An Admin creates new accounts.'}</p>
            </div>
            <form aria-label="Add member" className="grid gap-3 border-y border-slate-100 px-5 py-4 dark:border-slate-800 sm:grid-cols-[2fr_1fr_auto] sm:items-end" onSubmit={(event) => void addMember(event)}>
              <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Member email</span>
                <input className={inputClass} maxLength={254} onChange={(event) => setNewMember({ ...newMember, email: event.target.value })} required type="email" value={newMember.email} /></label>
              <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Workspace role</span>
                <select className={inputClass} onChange={(event) => setNewMember({ ...newMember, role: event.target.value as WorkspaceRole })} value={newMember.role}>
                  {WORKSPACE_ROLES.map((role) => <option key={role}>{role}</option>)}
                </select></label>
              <button className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy} type="submit"><UserPlus size={15} /> Add member</button>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 sm:col-span-3">{ROLE_HELP[newMember.role]}</p>
            </form>
            <div aria-label="Members table" className="overflow-x-auto" role="region" tabIndex={0}>
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600 dark:bg-slate-800/70 dark:text-slate-400">
                  <tr>{['Name', 'Email', 'Workspace role', 'Actions'].map((h) => <th className="whitespace-nowrap px-4 py-3 font-semibold" key={h}>{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {members.length === 0 ? (
                    <tr><td className="px-4 py-6 text-slate-600 dark:text-slate-400" colSpan={4}>No members yet.</td></tr>
                  ) : members.map((member) => (
                    <tr key={member.user_id}>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{member.display_name}{member.account_role === 'Admin' ? ' (Admin)' : ''}{member.is_active ? '' : ' (deactivated)'}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{member.email}</td>
                      <td className="px-4 py-3">
                        <select aria-label={`Workspace role for ${member.email}`} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900" disabled={busy}
                          onChange={(event) => void run(() => apiFetch(`${apiBaseUrl}/api/v1/workspaces/${managed.id}/members/${member.user_id}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ role: event.target.value }) }), `${member.email} is now ${event.target.value} in ${managed.name}.`)}
                          value={member.role}>
                          {WORKSPACE_ROLES.map((role) => <option key={role}>{role}</option>)}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <button aria-label={`Remove ${member.email} from ${managed.name}`} className={buttonClass} disabled={busy}
                          onClick={() => { if (window.confirm(`Remove ${member.email} from ${managed.name}? Their records stay in the workspace.`)) void run(() => apiFetch(`${apiBaseUrl}/api/v1/workspaces/${managed.id}/members/${member.user_id}`, { method: 'DELETE' }), `${member.email} was removed from ${managed.name}.`); }}
                          type="button">Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
