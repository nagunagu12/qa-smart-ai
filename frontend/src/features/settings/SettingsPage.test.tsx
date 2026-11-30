import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsPage from './SettingsPage';
import {
  DEFAULT_SETTINGS,
  SettingsProvider,
} from './settings-context';
import type { SettingsSnapshot } from './settings-context';

function snapshot(settings = DEFAULT_SETTINGS): SettingsSnapshot {
  return {
    settings,
    provider_status: {
      selected_provider: settings.ai_provider,
      model: settings.ai_model,
      configuration_status: 'Ready',
      credentials_configured: false,
      external_calls_enabled: settings.allow_external_ai_calls,
      message: 'Mock AI is active. It does not make external requests.',
    },
    system_info: {
      application_name: 'QA Smart AI',
      version: '0.1.0',
      api_health: 'healthy',
      database_connected: true,
    },
  };
}

function jsonResponse(data: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => data };
}

describe('Settings', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let currentSnapshot: SettingsSnapshot;

  beforeEach(() => {
    currentSnapshot = snapshot();
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/settings/reset')) {
        currentSnapshot = snapshot();
        return jsonResponse(currentSnapshot);
      }
      if (url.endsWith('/api/v1/settings/test-connection')) {
        return jsonResponse({ success: true, message: 'Mock AI is ready. No external connection was made.' });
      }
      if (url.endsWith('/api/v1/settings') && init?.method === 'PUT') {
        const settings = JSON.parse(String(init.body)) as SettingsSnapshot['settings'];
        currentSnapshot = snapshot(settings);
        return jsonResponse(currentSnapshot);
      }
      if (url.endsWith('/api/v1/settings')) return jsonResponse(currentSnapshot);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('saves workspace preferences, marks pending changes, and keeps theme browser-local', async () => {
    const user = userEvent.setup();
    const themeChange = vi.fn();
    render(
      <SettingsProvider>
        <SettingsPage themePreference="system" onThemePreferenceChange={themeChange} />
      </SettingsProvider>,
    );

    await screen.findByText('Workspace settings saved');
    await user.clear(screen.getByLabelText('Workspace name'));
    await user.type(screen.getByLabelText('Workspace name'), 'Synthetic QA Space');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Theme preference'), 'dark');
    expect(themeChange).toHaveBeenCalledWith('dark');
    await user.click(screen.getByRole('button', { name: 'Save Settings' }));

    await screen.findByText('Workspace settings saved');
    expect(await screen.findByText('Workspace settings saved.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => (
      init?.method === 'PUT'
      && String(init.body).includes('Synthetic QA Space')
    ))).toBe(true);
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('api/v1/ai/'))).toBe(false);
  });

  it('shows saved preferences when they finish loading after the page has mounted', async () => {
    currentSnapshot = snapshot({
      ...DEFAULT_SETTINGS,
      workspace_name: 'Persisted Synthetic Space',
      default_environment: 'UAT',
    });
    render(
      <SettingsProvider>
        <SettingsPage themePreference="system" onThemePreferenceChange={vi.fn()} />
      </SettingsProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText('Workspace name')).toHaveValue('Persisted Synthetic Space'));
    expect(screen.getByLabelText('Default testing environment')).toHaveValue('UAT');
    expect(screen.getByText('Workspace settings saved')).toBeInTheDocument();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('returns to a saved state when the API normalizes submitted values', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/settings') && init?.method === 'PUT') {
        const settings = JSON.parse(String(init.body)) as SettingsSnapshot['settings'];
        currentSnapshot = snapshot({ ...settings, workspace_name: settings.workspace_name.trim() });
        return jsonResponse(currentSnapshot);
      }
      return jsonResponse(currentSnapshot);
    });
    render(
      <SettingsProvider>
        <SettingsPage themePreference="system" onThemePreferenceChange={vi.fn()} />
      </SettingsProvider>,
    );

    await screen.findByText('Workspace settings saved');
    await user.clear(screen.getByLabelText('Workspace name'));
    await user.type(screen.getByLabelText('Workspace name'), 'Trimmed Space  ');
    await user.click(screen.getByRole('button', { name: 'Save Settings' }));

    expect(await screen.findByText('Workspace settings saved.')).toBeInTheDocument();
    expect(screen.getByLabelText('Workspace name')).toHaveValue('Trimmed Space');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('tests Mock AI without an external call and confirms resets without changing records', async () => {
    const user = userEvent.setup();
    const confirmMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('confirm', confirmMock);
    render(
      <SettingsProvider>
        <SettingsPage themePreference="dark" onThemePreferenceChange={vi.fn()} />
      </SettingsProvider>,
    );

    await screen.findByText('Workspace settings saved');
    await user.click(screen.getByRole('button', { name: 'Test Connection' }));
    expect(await screen.findByText('Mock AI is ready. No external connection was made.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset to Defaults' }));
    expect(confirmMock).toHaveBeenCalledOnce();
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/api/v1/settings/reset'))).toBe(true));
    expect(screen.getByText('Settings were reset. Your QA records were not changed.')).toBeInTheDocument();
  });
});
