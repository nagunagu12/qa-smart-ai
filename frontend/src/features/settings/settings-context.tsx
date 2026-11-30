import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { apiFetch, apiBaseUrl, responseError } from '../../lib/api';

export type ThemePreference = 'system' | 'light' | 'dark';
export type WorkspaceSettings = {
  workspace_name: string;
  default_tester_name: string;
  default_project_name: string;
  default_language: 'English' | 'Hindi' | 'Hinglish' | 'Telugu';
  timezone: string;
  date_format: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  default_environment: 'Development' | 'QA' | 'UAT' | 'Production';
  default_testing_type: 'Functional' | 'Positive' | 'Negative' | 'Boundary' | 'UI' | 'API' | 'Regression' | 'UAT';
  default_test_case_priority: 'Critical' | 'High' | 'Medium' | 'Low';
  default_bug_severity: 'Critical' | 'High' | 'Medium' | 'Low';
  default_bug_priority: 'P1' | 'P2' | 'P3' | 'P4';
  ai_provider: 'mock' | 'openai-compatible';
  ai_model: string;
  allow_external_ai_calls: boolean;
  store_original_transcripts: boolean;
  show_evidence_in_reports: boolean;
  redact_sensitive_information: boolean;
  exclude_sensitive_from_csv: boolean;
};

export type SettingsSnapshot = {
  settings: WorkspaceSettings;
  provider_status: {
    selected_provider: string;
    model: string;
    configuration_status: string;
    credentials_configured: boolean;
    external_calls_enabled: boolean;
    message: string;
  };
  system_info: {
    application_name: string;
    version: string;
    api_health: 'healthy' | 'unavailable';
    database_connected: boolean;
  };
};

export type ProviderConnectionResult = { success: boolean; message: string };

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  workspace_name: 'QA Smart AI',
  default_tester_name: '',
  default_project_name: 'QA Smart AI',
  default_language: 'English',
  timezone: 'UTC',
  date_format: 'YYYY-MM-DD',
  default_environment: 'QA',
  default_testing_type: 'Functional',
  default_test_case_priority: 'Medium',
  default_bug_severity: 'Medium',
  default_bug_priority: 'P2',
  ai_provider: 'mock',
  ai_model: '',
  allow_external_ai_calls: false,
  store_original_transcripts: false,
  show_evidence_in_reports: false,
  redact_sensitive_information: true,
  exclude_sensitive_from_csv: true,
};

const EMPTY_SNAPSHOT: SettingsSnapshot = {
  settings: DEFAULT_SETTINGS,
  provider_status: {
    selected_provider: 'mock',
    model: '',
    configuration_status: 'Loading',
    credentials_configured: false,
    external_calls_enabled: false,
    message: 'Loading provider configuration.',
  },
  system_info: {
    application_name: 'QA Smart AI',
    version: 'Unknown',
    api_health: 'unavailable',
    database_connected: false,
  },
};

type SettingsContextValue = {
  snapshot: SettingsSnapshot;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  save: (settings: WorkspaceSettings) => Promise<SettingsSnapshot>;
  reset: () => Promise<SettingsSnapshot>;
  testConnection: () => Promise<ProviderConnectionResult>;
};

const defaultContext: SettingsContextValue = {
  snapshot: EMPTY_SNAPSHOT,
  loading: false,
  error: '',
  reload: async () => {},
  save: async (settings) => ({ ...EMPTY_SNAPSHOT, settings }),
  reset: async () => EMPTY_SNAPSHOT,
  testConnection: async () => ({ success: false, message: 'Settings are unavailable.' }),
};

const SettingsContext = createContext<SettingsContextValue>(defaultContext);

async function readSnapshot(response: Response): Promise<SettingsSnapshot> {
  if (!response.ok) throw new Error(await responseError(response));
  const body: unknown = await response.json();
  if (
    typeof body !== 'object'
    || body === null
    || !('settings' in body)
    || !('provider_status' in body)
    || !('system_info' in body)
  ) {
    throw new Error('The API returned an unexpected Settings response.');
  }
  return body as SettingsSnapshot;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/settings`, {
        headers: { Accept: 'application/json' },
      });
      setSnapshot(await readSnapshot(response));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load Settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(async (settings: WorkspaceSettings) => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/settings`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    const next = await readSnapshot(response);
    setSnapshot(next);
    setError('');
    return next;
  }, []);

  const reset = useCallback(async () => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/settings/reset`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    const next = await readSnapshot(response);
    setSnapshot(next);
    setError('');
    return next;
  }, []);

  const testConnection = useCallback(async () => {
    const response = await apiFetch(`${apiBaseUrl}/api/v1/settings/test-connection`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(await responseError(response));
    const result = await response.json() as ProviderConnectionResult;
    return result;
  }, []);

  const value = useMemo(
    () => ({ snapshot, loading, error, reload, save, reset, testConnection }),
    [snapshot, loading, error, reload, save, reset, testConnection],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  return useContext(SettingsContext);
}
