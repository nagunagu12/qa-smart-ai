import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { apiBaseUrl, apiFetch, responseError, setCsrfToken, setUnauthorizedHandler } from '../../lib/api';

/** Account level: Admin = platform administrator; everyone else is a Member. */
export type AccountRole = 'Admin' | 'Member';
/** Role inside a workspace. */
export type WorkspaceRole = 'Manager' | 'QA Tester' | 'Viewer';
export type User = {
  id: number;
  email: string;
  display_name: string;
  role: AccountRole;
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  last_login_at: string | null;
};
export type WorkspaceAccess = {
  id: number;
  name: string;
  description: string;
  is_archived: boolean;
  role: WorkspaceRole | null;
  member_count: number;
};
type SessionInfo = {
  user: User;
  csrf_token: string;
  workspace: WorkspaceAccess | null;
  effective_role: WorkspaceRole | null;
  workspaces: WorkspaceAccess[];
};
type Status = 'loading' | 'signed-out' | 'signed-in';

type AuthContextValue = {
  status: Status;
  user: User | null;
  notice: string;
  /** The selected workspace and the user's role in it (Admins act as Manager everywhere). */
  workspace: WorkspaceAccess | null;
  workspaceRole: WorkspaceRole | null;
  workspaces: WorkspaceAccess[];
  /** Manager and QA Tester can change QA data and run AI drafts; Viewer is read-only. */
  canWrite: boolean;
  /** Managers (and Admins) run the workspace: settings and members. */
  canManageWorkspace: boolean;
  /** Account Admin: users and workspaces. */
  isAdmin: boolean;
  selectWorkspace: (workspaceId: number) => Promise<void>;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
};

// Default for components rendered without a provider (for example in unit tests): an Admin.
const testUser: User = {
  id: 0, email: 'admin@example.test', display_name: 'Admin', role: 'Admin', is_active: true,
  must_change_password: false, created_at: '', last_login_at: null,
};
const testWorkspace: WorkspaceAccess = { id: 1, name: 'Default workspace', description: '', is_archived: false, role: 'Manager', member_count: 1 };
const AuthContext = createContext<AuthContextValue>({
  status: 'signed-in', user: testUser, notice: '', workspace: testWorkspace, workspaceRole: 'Manager',
  workspaces: [testWorkspace], canWrite: true, canManageWorkspace: true, isAdmin: true,
  selectWorkspace: async () => {}, refresh: async () => {},
  signIn: async () => {}, signOut: async () => {}, changePassword: async () => {},
});

async function readSession(response: Response): Promise<SessionInfo> {
  if (!response.ok) throw new Error(await responseError(response));
  return response.json() as Promise<SessionInfo>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [notice, setNotice] = useState('');

  const adopt = useCallback((next: SessionInfo) => {
    setCsrfToken(next.csrf_token);
    setUser(next.user);
    setSession(next);
    setStatus('signed-in');
    setNotice('');
  }, []);

  const clear = useCallback((message = '') => {
    setCsrfToken('');
    setUser(null);
    setSession(null);
    setStatus('signed-out');
    setNotice(message);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => clear('Your session has ended. Sign in again.'));
    let active = true;
    (async () => {
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/v1/auth/me`, { headers: { Accept: 'application/json' } });
        if (!active) return;
        if (response.ok) adopt(await response.json() as SessionInfo);
        else clear();
      } catch {
        if (active) clear('The API is unavailable. Try again shortly.');
      }
    })();
    return () => {
      active = false;
      setUnauthorizedHandler(null);
    };
  }, [adopt, clear]);

  const signIn = useCallback(async (email: string, password: string) => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    adopt(await readSession(response));
  }, [adopt]);

  const signOut = useCallback(async () => {
    try {
      await apiFetch(`${apiBaseUrl}/api/v1/auth/logout`, { method: 'POST' });
    } finally {
      clear('You have signed out.');
    }
  }, [clear]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/auth/change-password`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
    adopt(await readSession(response));
  }, [adopt]);

  const selectWorkspace = useCallback(async (workspaceId: number) => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/workspaces/${workspaceId}/select`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    adopt(await readSession(response));
  }, [adopt]);

  const refresh = useCallback(async () => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/auth/me`, { headers: { Accept: 'application/json' } });
    if (response.ok) adopt(await response.json() as SessionInfo);
  }, [adopt]);

  const workspaceRole = session?.effective_role ?? null;
  const value = useMemo<AuthContextValue>(() => ({
    status,
    user,
    notice,
    workspace: session?.workspace ?? null,
    workspaceRole,
    workspaces: session?.workspaces ?? [],
    canWrite: workspaceRole === 'Manager' || workspaceRole === 'QA Tester',
    canManageWorkspace: workspaceRole === 'Manager',
    isAdmin: user?.role === 'Admin',
    selectWorkspace,
    refresh,
    signIn,
    signOut,
    changePassword,
  }), [status, user, notice, session, workspaceRole, selectWorkspace, refresh, signIn, signOut, changePassword]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
