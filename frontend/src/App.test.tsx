import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { DEFAULT_SETTINGS } from './features/settings/settings-context';

const reportSummary = {
  generated_at: '2025-01-02T00:00:00Z',
  applied_filters: {},
  summary: {
    total_test_cases: 3,
    passed_tests: 1,
    failed_tests: 1,
    blocked_tests: 0,
    not_executed_tests: 1,
    utr_tests: 0,
    other_test_statuses: {},
    total_executions: 2,
    pass_rate: 50,
    execution_coverage: 66.67,
    total_bugs: 1,
    open_bugs: 1,
    in_progress_bugs: 0,
    closed_bugs: 0,
    total_voice_analyses: 0,
    verified_analyses: 0,
    unverified_analyses: 0,
  },
  test_status_distribution: [],
  daily_execution_trend: [{ date: '2025-01-02', passed: 1, failed: 1, blocked: 0, utr: 0, other: 0 }],
  bug_severity_distribution: [],
  bug_status_distribution: [],
  module_summary: [],
  voice_status_distribution: [],
  voice_verification_distribution: [],
  recent_activity: [{
    id: 'execution-1',
    record_type: 'execution',
    title: 'TC-101 recorded as Pass',
    detail: 'QA · QA',
    occurred_at: '2025-01-02T00:00:00Z',
  }],
  filter_options: {
    projects: [],
    modules: [],
    test_statuses: ['Pass', 'Fail', 'Not Executed'],
    bug_statuses: ['Open'],
    voice_statuses: [],
    severities: [],
    priorities: [],
    testers: [],
    environments: [],
  },
  test_cases: [],
  executions: [],
  bugs: [],
  voice_analyses: [],
};


type TestRole = 'Admin' | 'Manager' | 'QA Tester' | 'Viewer';
const DEFAULT_WS = { id: 1, name: 'Default workspace', description: '', is_archived: false, member_count: 3 };
const SECOND_WS = { id: 2, name: 'Mobile QA', description: '', is_archived: false, member_count: 2 };

function sessionUser(role: TestRole = 'Admin', mustChange = false) {
  return {
    id: 1, email: 'synthetic.lead@example.test', display_name: 'Synthetic Lead', role: role === 'Admin' ? 'Admin' : 'Member',
    is_active: true, must_change_password: mustChange, created_at: '2026-11-27T00:00:00+00:00', last_login_at: null,
  };
}

/** Test "Admin" = account Admin acting as Manager; other roles = Members with that workspace role. */
function sessionResponse(role: TestRole = 'Admin', mustChange = false, options: { second?: boolean; noWorkspace?: boolean; current?: number } = {}) {
  const effective = role === 'Admin' ? 'Manager' : role;
  const workspaces = options.noWorkspace ? [] : [{ ...DEFAULT_WS, role: role === 'Admin' ? null : effective }, ...(options.second ? [{ ...SECOND_WS, role: 'Viewer' }] : [])];
  const current = workspaces.find((w) => w.id === (options.current ?? 1)) ?? null;
  return {
    ok: true, status: 200,
    json: async () => ({ user: sessionUser(role, mustChange), csrf_token: 'synthetic-csrf', workspace: current,
      effective_role: current ? (current.id === 2 ? 'Viewer' : effective) : null, workspaces }),
  };
}

describe('QA Smart AI dashboard', () => {
  const settingsSnapshot = {
    settings: DEFAULT_SETTINGS,
    provider_status: {
      selected_provider: 'mock',
      model: '',
      configuration_status: 'Ready',
      credentials_configured: false,
      external_calls_enabled: false,
      message: 'Mock AI is active.',
    },
    system_info: {
      application_name: 'QA Smart AI',
      version: '0.1.0',
      api_health: 'healthy',
      database_connected: true,
    },
  };

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) return sessionResponse() as Response;
      return {
        ok: true,
        json: async () => url.includes('/api/v1/settings')
          ? settingsSnapshot
          : url.includes('/api/v1/reports/summary')
          ? reportSummary
          : { status: 'healthy', service: 'qa-smart-ai-api' },
      } as Response;
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows database-backed metrics and execution reporting', async () => {
    render(<App />);
    await screen.findByRole('navigation', { name: 'Primary navigation' });

    expect(screen.getByText('Total test cases')).toBeInTheDocument();
    expect(screen.getByText('Passed tests')).toBeInTheDocument();
    expect(screen.getByText('Failed tests')).toBeInTheDocument();
    expect(screen.getByText('Open bugs')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Total test cases 3/ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /test executions over time/i })).toBeInTheDocument();
    expect(screen.getByText('TC-101 recorded as Pass')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('API connected')).toBeInTheDocument();
    });
  });

  it('opens the failed-test report from the dashboard summary card', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('navigation', { name: 'Primary navigation' });

    await user.click(await screen.findByRole('button', { name: /Failed tests 1/ }));

    expect(await screen.findByRole('heading', { name: 'Reports and analytics' })).toBeInTheDocument();
    await waitFor(() => {
      expect(vi.mocked(fetch).mock.calls.some(([input]) => (
        String(input).includes('/api/v1/reports/summary?')
        && String(input).includes('test_status=Fail')
      ))).toBe(true);
    });
  });
  it('provides a collapsible sidebar and opens both AI generators and test case management', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) return sessionResponse() as Response;
      return {
        ok: true,
        json: async () => url.includes('/test-cases/manage')
          ? { items: [], total: 0, page: 1, page_size: 10 }
          : url.includes('/executions/manage')
            ? { items: [], total: 0, page: 1, page_size: 10 }
            : { status: 'healthy', service: 'qa-smart-ai-api' },
      } as Response;
    });
    render(<App />);
    await screen.findByRole('navigation', { name: 'Primary navigation' });

    await user.click(screen.getAllByRole('button', { name: 'Collapse sidebar' })[0]);
    expect(screen.getAllByRole('button', { name: 'Expand sidebar' }).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'AI Test Case Generator' }));
    expect(screen.getByRole('heading', { name: 'Generate AI test cases' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'AI Bug Report Generator' }));
    expect(screen.getByRole('heading', { name: 'Generate AI bug reports' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test Cases' }));
    expect(screen.getByText('No saved test cases yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test Execution' }));
    expect(screen.getAllByRole('heading', { name: 'Test Execution' })).toHaveLength(2);
    expect(screen.getByText('No saved test cases match these filters.')).toBeInTheDocument();
  });

  it('switches between light and dark themes', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('navigation', { name: 'Primary navigation' });

    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }));

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });
  });

  it('opens the Voice Agent Analyzer from the workspace navigation', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) return sessionResponse() as Response;
      return {
        ok: true,
        json: async () => url.includes('/voice-analyses/manage')
          ? { items: [], total: 0, page: 1, page_size: 10 }
          : url.includes('/test-cases/manage')
            ? { items: [], total: 0, page: 1, page_size: 100 }
            : { status: 'healthy', service: 'qa-smart-ai-api' },
      } as Response;
    });
    render(<App />);
    await screen.findByRole('navigation', { name: 'Primary navigation' });

    await user.click(screen.getByRole('button', { name: 'Voice Agent Analyzer' }));

    expect(screen.getAllByRole('heading', { name: 'Voice Agent Analyzer' })).toHaveLength(2);
    expect(screen.getByText('Mock AI by default')).toBeInTheDocument();
    expect(await screen.findByText('No saved analyses match these filters.')).toBeInTheDocument();
  });

  it('shows the sign-in page when there is no session and loads no QA data', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) return { ok: false, status: 401, json: async () => ({ detail: 'Sign in to continue.' }) } as Response;
      return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) } as Response;
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Accounts are created by your QA Smart AI administrator.')).toBeInTheDocument();
    const requested = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(requested.some((url) => url.includes('/api/v1/settings') || url.includes('/api/v1/reports'))).toBe(false);
  });

  it('signs in, sends credentials with requests, and reaches the dashboard', async () => {
    const user = userEvent.setup();
    let signedIn = false;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) {
        return (signedIn ? sessionResponse() : { ok: false, status: 401, json: async () => ({ detail: 'Sign in to continue.' }) }) as Response;
      }
      if (url.includes('/api/v1/auth/login')) {
        signedIn = true;
        expect(init?.credentials).toBe('include');
        return sessionResponse() as Response;
      }
      return {
        ok: true, status: 200,
        json: async () => url.includes('/api/v1/settings') ? settingsSnapshot : url.includes('/api/v1/reports/summary') ? reportSummary : { status: 'healthy' },
      } as Response;
    });
    render(<App />);
    await user.type(await screen.findByLabelText('Email'), 'synthetic.lead@example.test');
    await user.type(screen.getByLabelText('Password'), 'Synthetic-Passphrase-42');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Quality overview' })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.every(([, init]) => init?.credentials === 'include')).toBe(true);
  });

  it('requires a new password when the account has a temporary password', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) return sessionResponse('QA Tester', true) as Response;
      return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) } as Response;
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Quality overview' })).not.toBeInTheDocument();
  });

  it('hides draft generators and user management from Viewers and shows Users to Admins', async () => {
    for (const [role, sees] of [['Viewer', false], ['Admin', true]] as const) {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/api/v1/auth/me')) return sessionResponse(role) as Response;
        return {
          ok: true, status: 200,
          json: async () => url.includes('/api/v1/settings') ? settingsSnapshot : url.includes('/api/v1/reports/summary') ? reportSummary : { status: 'healthy' },
        } as Response;
      });
      render(<App />);
      const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
      await screen.findByRole('heading', { name: 'Quality overview' });
      expect(within(nav).queryByRole('button', { name: 'AI Test Case Generator' }) !== null).toBe(sees);
      expect(within(nav).queryByRole('button', { name: 'Users' }) !== null).toBe(sees);
      expect(within(nav).getByRole('button', { name: 'Reports' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /New test case/ }) !== null).toBe(sees);
      cleanup();
    }
  });

  it('signs out from the account menu', async () => {
    const user = userEvent.setup();
    let signedIn = true;
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/logout')) { signedIn = false; return { ok: true, status: 204, json: async () => ({}) } as Response; }
      if (url.includes('/api/v1/auth/me')) return (signedIn ? sessionResponse() : { ok: false, status: 401, json: async () => ({}) }) as Response;
      return {
        ok: true, status: 200,
        json: async () => url.includes('/api/v1/settings') ? settingsSnapshot : url.includes('/api/v1/reports/summary') ? reportSummary : { status: 'healthy' },
      } as Response;
    });
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /Account: Synthetic Lead \(Admin\)/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('You have signed out.')).toBeInTheDocument();
  });

  it('shows Workspaces to Admins and Managers but not to QA Testers', async () => {
    for (const [role, seesWorkspaces, seesUsers] of [['Admin', true, true], ['Manager', true, false], ['QA Tester', false, false]] as const) {
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/api/v1/auth/me')) return sessionResponse(role) as Response;
        return { ok: true, status: 200, json: async () => url.includes('/api/v1/settings') ? settingsSnapshot : url.includes('/api/v1/reports/summary') ? reportSummary : { status: 'healthy' } } as Response;
      });
      render(<App />);
      const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
      expect(within(nav).queryByRole('button', { name: 'Workspaces' }) !== null).toBe(seesWorkspaces);
      expect(within(nav).queryByRole('button', { name: 'Users' }) !== null).toBe(seesUsers);
      cleanup();
    }
  });

  it('switches workspace from the header and reloads with the new workspace role', async () => {
    const user = userEvent.setup();
    let current = 1;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/v1/workspaces/2/select')) {
        expect(init?.method).toBe('POST');
        current = 2;
        return sessionResponse('QA Tester', false, { second: true, current: 2 }) as Response;
      }
      if (url.includes('/api/v1/auth/me')) return sessionResponse('QA Tester', false, { second: true, current }) as Response;
      return { ok: true, status: 200, json: async () => url.includes('/api/v1/settings') ? settingsSnapshot : url.includes('/api/v1/reports/summary') ? reportSummary : { status: 'healthy' } } as Response;
    });
    render(<App />);
    await screen.findByRole('navigation', { name: 'Primary navigation' });
    expect(screen.getByRole('button', { name: /New test case/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Workspace'), 'Mobile QA');
    await waitFor(() => expect(screen.queryByRole('button', { name: /New test case/ })).not.toBeInTheDocument());
    expect(screen.getByLabelText('Workspace')).toHaveValue('2');
  });

  it('explains when an account has no workspace yet and loads no QA data', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/me')) return sessionResponse('QA Tester', false, { noWorkspace: true }) as Response;
      return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) } as Response;
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'No workspace access yet' })).toBeInTheDocument();
    const requested = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
    expect(requested.some((url) => url.includes('/api/v1/settings') || url.includes('/api/v1/reports'))).toBe(false);
  });
});
