import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WorkspacesPage from './WorkspacesPage';
import { setCsrfToken } from '../../lib/api';
import { AuthProvider } from './auth-context';
import type { WorkspaceAccess } from './auth-context';

const defaultWs: WorkspaceAccess = { id: 1, name: 'Default workspace', description: '', is_archived: false, role: 'Manager', member_count: 2 };
const otherWs: WorkspaceAccess = { id: 2, name: 'Mobile QA', description: '', is_archived: false, role: 'QA Tester', member_count: 3 };
const members = [
  { user_id: 1, email: 'lead@example.test', display_name: 'Lead', account_role: 'Member', is_active: true, role: 'Manager', added_at: '' },
  { user_id: 2, email: 'tester@example.test', display_name: 'Tester', account_role: 'Member', is_active: true, role: 'QA Tester', added_at: '' },
];

function json(data: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => data } as Response;
}

let session: { isAdmin: boolean; workspaces: WorkspaceAccess[] };

function sessionBody() {
  return {
    user: { id: 1, email: 'lead@example.test', display_name: 'Lead', role: session.isAdmin ? 'Admin' : 'Member', is_active: true,
      must_change_password: false, created_at: '', last_login_at: null },
    csrf_token: 'synthetic-csrf', workspace: session.workspaces[0], effective_role: 'Manager', workspaces: session.workspaces,
  };
}

/** Renders the page inside the real AuthProvider, which loads the session from /auth/me. */
async function renderAs(isAdmin: boolean, workspaces: WorkspaceAccess[]) {
  session = { isAdmin, workspaces };
  render(<AuthProvider><WorkspacesPage /></AuthProvider>);
  await screen.findByRole('heading', { name: 'Workspaces' });
}

describe('Workspaces administration', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setCsrfToken('synthetic-csrf');
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) return json(sessionBody());
      if (url.endsWith('/api/v1/workspaces') && init?.method === 'POST') return json({ id: 3, name: JSON.parse(String(init.body)).name, description: '', is_archived: false, role: null, member_count: 0 }, 201);
      if (url.includes('/members') && init?.method === 'POST') return json(members, 201);
      if (url.includes('/members/') && init?.method === 'DELETE') return json({}, 204);
      if (url.includes('/members')) return json(members);
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('confirm', vi.fn(() => true));
  });

  afterEach(() => {
    cleanup();
    setCsrfToken('');
    vi.unstubAllGlobals();
  });

  it('lets an Admin create a workspace with the CSRF token', async () => {
    const user = userEvent.setup();
    await renderAs(true, [defaultWs, otherWs]);
    await user.type(screen.getByLabelText('Workspace name'), 'Web QA');
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('Workspace "Web QA" was created. Add its members below.')).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/api/v1/workspaces') && init?.method === 'POST');
    expect(new Headers(post?.[1]?.headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
    expect(post?.[1]?.credentials).toBe('include');
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/v1/auth/me')).length).toBeGreaterThanOrEqual(2); // session refreshed
  });

  it('keeps a name typed while the page refreshes after creating a workspace', async () => {
    const user = userEvent.setup();
    await renderAs(true, [defaultWs, otherWs]);
    let releaseRefresh: () => void = () => {};
    const original = fetchMock.getMockImplementation() as (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/api/v1/auth/me')) {
        await new Promise<void>((resolve) => { releaseRefresh = resolve; }); // the refresh is slow
      }
      return original(input, init);
    });
    await user.type(screen.getByLabelText('Workspace name'), 'Web QA');
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    await screen.findByText('Workspace "Web QA" was created. Add its members below.');
    await user.type(screen.getByLabelText('Workspace name'), 'Next one'); // typed during the refresh
    releaseRefresh();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create workspace' })).toBeEnabled());
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Next one');
  });

  it('shows member management only for workspaces the Manager runs and no creation form', async () => {
    await renderAs(false, [defaultWs, otherWs]);
    expect(screen.queryByRole('form', { name: 'Create workspace' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage members of Default workspace' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage members of Mobile QA' })).not.toBeInTheDocument();
    const table = await screen.findByRole('region', { name: 'Members table' });
    expect(await within(table).findByText('tester@example.test')).toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('/workspaces/2/'))).toBe(true);
  });

  it('adds and removes members (removal asks for confirmation)', async () => {
    const user = userEvent.setup();
    await renderAs(false, [defaultWs]);
    await screen.findByText('tester@example.test');
    await user.type(screen.getByLabelText('Member email'), 'new@example.test');
    await user.selectOptions(screen.getByLabelText('Workspace role'), 'Viewer');
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    expect(await screen.findByText('new@example.test was added to Default workspace as Viewer.')).toBeInTheDocument();
    const add = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(add?.[1]?.body))).toEqual({ email: 'new@example.test', role: 'Viewer' });
    await user.click(screen.getByRole('button', { name: 'Remove tester@example.test from Default workspace' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true));
    expect(window.confirm).toHaveBeenCalled();
  });
});
