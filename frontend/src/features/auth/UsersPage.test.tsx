import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UsersPage, { generateTemporaryPassword } from './UsersPage';
import { setCsrfToken } from '../../lib/api';
import type { User } from './auth-context';

const admin: User = {
  id: 1, email: 'admin@example.test', display_name: 'Synthetic Admin', role: 'Admin', is_active: true,
  must_change_password: false, created_at: '2026-11-27T00:00:00+00:00', last_login_at: '2026-11-27T08:00:00+00:00',
};
const viewer: User = { ...admin, id: 2, email: 'viewer@example.test', display_name: 'Synthetic Viewer', role: 'Member', last_login_at: null };

function json(data: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => data } as Response;
}

describe('Users administration', () => {
  let users: User[];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    users = [admin, viewer];
    setCsrfToken('synthetic-csrf');
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/users') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const created: User = { ...viewer, id: 3, email: body.email.toLowerCase(), display_name: body.display_name, role: body.role, must_change_password: true };
        users = [...users, created];
        return json(created, 201);
      }
      const patch = url.match(/\/api\/v1\/users\/(\d+)$/);
      if (patch && init?.method === 'PATCH') {
        const changes = JSON.parse(String(init.body));
        users = users.map((u) => (u.id === Number(patch[1]) ? { ...u, ...changes } : u));
        return json(users.find((u) => u.id === Number(patch[1])));
      }
      if (url.endsWith('/api/v1/users')) return json(users);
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

  it('lists team members without exposing password material', async () => {
    render(<UsersPage />);
    const table = await screen.findByRole('region', { name: 'Users table' });
    expect(await within(table).findByText('Synthetic Viewer')).toBeInTheDocument();
    expect(within(table).getByText('Never')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/argon2|password_hash/);
  });

  it('adds a user with a generated temporary password shown once and sends the CSRF token', async () => {
    const user = userEvent.setup();
    render(<UsersPage />);
    await screen.findByText('Synthetic Viewer');
    await user.type(screen.getByLabelText('Email'), 'New.Tester@Example.test');
    await user.type(screen.getByLabelText('Display name'), 'New Tester');
    await user.selectOptions(screen.getByLabelText('Account role'), 'Member');
    await user.selectOptions(screen.getByLabelText('Workspace role'), 'QA Tester');
    await user.click(screen.getByRole('button', { name: 'Generate temporary password' }));
    const generated = (screen.getByLabelText('Temporary password') as HTMLInputElement).value;
    expect(generated).toHaveLength(16);
    await user.click(screen.getByRole('button', { name: 'Add user' }));

    expect(await screen.findByTestId('temporary-password')).toHaveTextContent(generated);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ role: 'Member', workspace_id: 1, workspace_role: 'QA Tester' });
    expect(new Headers(post?.[1]?.headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
    expect(post?.[1]?.credentials).toBe('include');
    expect(await screen.findByText('New Tester')).toBeInTheDocument();
    expect((screen.getByLabelText('Temporary password') as HTMLInputElement).value).toBe('');
  });

  it('changes account roles and deactivates accounts', async () => {
    const user = userEvent.setup();
    render(<UsersPage />);
    await screen.findByText('Synthetic Viewer');
    await user.selectOptions(screen.getByLabelText('Account role for viewer@example.test'), 'Admin');
    expect(await screen.findByText('viewer@example.test is now an Admin.')).toBeInTheDocument();
    const row = screen.getByText('viewer@example.test').closest('tr') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(within(row).getByText('Deactivated')).toBeInTheDocument());
  });

  it('generates strong random temporary passwords', () => {
    const samples = new Set(Array.from({ length: 50 }, () => generateTemporaryPassword()));
    expect(samples.size).toBe(50);
    for (const sample of samples) expect(new Set(sample).size).toBeGreaterThanOrEqual(5);
  });
});
