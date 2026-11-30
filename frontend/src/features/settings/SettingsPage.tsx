import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { LoaderCircle, RotateCcw, Save, ShieldCheck, Wifi } from 'lucide-react';
import type { ThemePreference, WorkspaceSettings } from './settings-context';
import { useSettings } from './settings-context';
import { useAuth } from '../auth/auth-context';

const cardClass = 'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-400/10';
const zones = ['UTC', 'America/Los_Angeles', 'America/New_York', 'Europe/London', 'Europe/Paris', 'Asia/Kolkata', 'Asia/Tel_Aviv', 'Asia/Tokyo', 'Australia/Sydney'];

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <div className="mb-5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  required = false,
  maxLength = 120,
  children,
}: {
  label: string;
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  maxLength?: number;
  children?: ReactNode;
}) {
  return (
    <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
      <span>{label}</span>
      {children ?? (
        <input className={inputClass} maxLength={maxLength} onChange={(event) => onChange?.(event.target.value)} required={required} value={value ?? ''} />
      )}
    </label>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <input checked={checked} className="mt-0.5 size-4 accent-indigo-600" onChange={(event) => onChange(event.target.checked)} type="checkbox" />
      <span>
        <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">{label}</span>
        <span className="mt-1 block text-[11px] leading-5 text-slate-500 dark:text-slate-400">{description}</span>
      </span>
    </label>
  );
}

export default function SettingsPage({
  themePreference,
  onThemePreferenceChange,
}: {
  themePreference: ThemePreference;
  onThemePreferenceChange: (preference: ThemePreference) => void;
}) {
  const { snapshot, loading, error: loadError, save, reset, testConnection } = useSettings();
  // Workspace settings belong to the workspace: its Managers (and Admins) may change them.
  const { canManageWorkspace } = useAuth();
  const [draft, setDraft] = useState<WorkspaceSettings>(snapshot.settings);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [connectionMessage, setConnectionMessage] = useState('');
  const syncedSettings = useRef(snapshot.settings);
  const dirty = JSON.stringify(draft) !== JSON.stringify(snapshot.settings);

  useEffect(() => {
    // Adopt newly loaded server settings unless the user has edited the form since the last sync.
    const previous = JSON.stringify(syncedSettings.current);
    setDraft((current) => (JSON.stringify(current) === previous ? snapshot.settings : current));
    syncedSettings.current = snapshot.settings;
  }, [snapshot.settings]);

  function update<K extends keyof WorkspaceSettings>(key: K, value: WorkspaceSettings[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice('');
    setError('');
  }

  async function saveAll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await save(draft);
      setDraft(result.settings);
      setNotice('Workspace settings saved.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function resetAll() {
    if (!window.confirm('Reset workspace and QA preferences? This will not delete test cases, executions, bugs, analyses, or reports.')) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await reset();
      setDraft(result.settings);
      onThemePreferenceChange('system');
      setNotice('Settings were reset. Your QA records were not changed.');
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Could not reset settings.');
    } finally {
      setSaving(false);
    }
  }

  async function checkConnection() {
    setTesting(true);
    setConnectionMessage('');
    setError('');
    try {
      const result = await testConnection();
      setConnectionMessage(result.message);
    } catch (testError) {
      setError(testError instanceof Error ? testError.message : 'Could not test the provider connection.');
    } finally {
      setTesting(false);
    }
  }

  const providerStatus = snapshot.provider_status;
  const systemInfo = snapshot.system_info;

  return (
    <section className="px-4 py-6 sm:px-7 lg:px-9">
      <div className="mx-auto max-w-[1180px]">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">Workspace preferences</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Settings</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">Configure local workspace defaults. Theme is stored in this browser; other preferences are saved by the backend.</p>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${dirty ? 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300'}`} role="status">
            {dirty ? 'Unsaved changes' : 'Workspace settings saved'}
          </span>
        </div>

        {(loadError || error) && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200" role="alert">{error || loadError}</div>}
        {notice && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200" role="status">{notice}</div>}

        {!canManageWorkspace && <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200" role="status">Only this workspace's Managers can change its settings. Your theme preference still applies in this browser.</div>}
        <form className="space-y-5" onSubmit={(event) => void saveAll(event)}>
          <Section title="General settings" description="These workspace preferences persist in the local SQLite database and populate relevant QA forms.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Workspace name" value={draft.workspace_name} onChange={(value) => update('workspace_name', value)} required />
              <Field label="Default tester name" value={draft.default_tester_name} onChange={(value) => update('default_tester_name', value)} />
              <Field label="Default project name" value={draft.default_project_name} onChange={(value) => update('default_project_name', value)} required />
              <Field label="Default language">
                <select className={inputClass} onChange={(event) => update('default_language', event.target.value as WorkspaceSettings['default_language'])} value={draft.default_language}>
                  {['English', 'Hindi', 'Hinglish', 'Telugu'].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Field label="Time zone" value={draft.timezone} onChange={(value) => update('timezone', value)}>
                <input className={inputClass} list="supported-time-zones" maxLength={100} onChange={(event) => update('timezone', event.target.value)} required value={draft.timezone} />
              </Field>
              <datalist id="supported-time-zones">{zones.map((zone) => <option key={zone} value={zone} />)}</datalist>
              <Field label="Date format">
                <select className={inputClass} onChange={(event) => update('date_format', event.target.value as WorkspaceSettings['date_format'])} value={draft.date_format}>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                </select>
              </Field>
            </div>
          </Section>

          <Section title="AI configuration" description="Mock AI is free and local. Choosing a real provider or saving settings never makes a provider request; Test Connection is a separate action.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="AI provider">
                <select className={inputClass} onChange={(event) => {
                  update('ai_provider', event.target.value as WorkspaceSettings['ai_provider']);
                  if (event.target.value === 'mock') update('allow_external_ai_calls', false);
                }} value={draft.ai_provider}>
                  <option value="mock">Mock AI (recommended)</option>
                  <option value="openai-compatible">OpenAI-compatible</option>
                </select>
              </Field>
              <Field label="Model name" value={draft.ai_model} onChange={(value) => update('ai_model', value)} />
            </div>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Provider status: {providerStatus.configuration_status}</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{providerStatus.message}</p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Backend credential: {providerStatus.credentials_configured ? 'Configured (value hidden)' : 'Not configured'}
                  </p>
                </div>
                <button className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-300 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" disabled={!canManageWorkspace || testing || saving || loading || dirty} onClick={() => void checkConnection()} type="button">
                  {testing ? <LoaderCircle className="animate-spin" size={14} /> : <Wifi size={14} />}
                  Test Connection
                </button>
              </div>
              {connectionMessage && <p className="mt-3 text-xs font-medium text-indigo-700 dark:text-indigo-300" role="status">{connectionMessage}</p>}
              {dirty && <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Save workspace changes before testing this provider configuration.</p>}
            </div>
            {draft.ai_provider === 'openai-compatible' && (
              <div className="mt-4">
                <Toggle
                  label="Allow external AI requests"
                  description="Explicit consent is required before generators send data to the configured provider. Keep this off to avoid external or potentially paid calls."
                  checked={draft.allow_external_ai_calls}
                  onChange={(value) => update('allow_external_ai_calls', value)}
                />
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">API credentials are read only from backend environment variables and are never shown or saved here.</p>
              </div>
            )}
          </Section>

          <Section title="QA preferences" description="These values prefill applicable creation and execution forms. New test cases remain Not Executed.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Default testing environment">
                <select className={inputClass} onChange={(event) => update('default_environment', event.target.value as WorkspaceSettings['default_environment'])} value={draft.default_environment}>
                  {['Development', 'QA', 'UAT', 'Production'].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Field label="Default testing type">
                <select className={inputClass} onChange={(event) => update('default_testing_type', event.target.value as WorkspaceSettings['default_testing_type'])} value={draft.default_testing_type}>
                  {['Functional', 'Positive', 'Negative', 'Boundary', 'UI', 'API', 'Regression', 'UAT'].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Field label="Default test case priority">
                <select className={inputClass} onChange={(event) => update('default_test_case_priority', event.target.value as WorkspaceSettings['default_test_case_priority'])} value={draft.default_test_case_priority}>
                  {['Critical', 'High', 'Medium', 'Low'].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Field label="Default bug severity suggestion">
                <select className={inputClass} onChange={(event) => update('default_bug_severity', event.target.value as WorkspaceSettings['default_bug_severity'])} value={draft.default_bug_severity}>
                  {['Critical', 'High', 'Medium', 'Low'].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
              <Field label="Default bug priority suggestion">
                <select className={inputClass} onChange={(event) => update('default_bug_priority', event.target.value as WorkspaceSettings['default_bug_priority'])} value={draft.default_bug_priority}>
                  {['P1', 'P2', 'P3', 'P4'].map((value) => <option key={value}>{value}</option>)}
                </select>
              </Field>
            </div>
          </Section>

          <Section title="Appearance" description="Appearance is a browser-local preference, separate from workspace settings stored by the backend.">
            <Field label="Theme preference">
              <select className={inputClass} onChange={(event) => onThemePreferenceChange(event.target.value as ThemePreference)} value={themePreference}>
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Field>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Theme changes are saved in this browser immediately.</p>
          </Section>

          <Section title="Data and privacy" description="Safe defaults protect call transcripts, evidence references, and identifying details.">
            <div className="space-y-3">
              <Toggle
                label="Allow original transcript storage"
                description="Off by default. When enabled here, a separate per-analysis confirmation is still required before saving an original transcript."
                checked={draft.store_original_transcripts}
                onChange={(value) => update('store_original_transcripts', value)}
              />
              <Toggle
                label="Show evidence references in reports"
                description="When enabled, safe evidence references may appear in local reports. Raw evidence files and original transcripts are not stored by this setting."
                checked={draft.show_evidence_in_reports}
                onChange={(value) => update('show_evidence_in_reports', value)}
              />
              <Toggle
                label="Redact tester and assignee names in reports"
                description="Recommended for shared screens and printed report previews."
                checked={draft.redact_sensitive_information}
                onChange={(value) => update('redact_sensitive_information', value)}
              />
              <Toggle
                label="Exclude evidence, transcript excerpts, and names from CSV exports"
                description="Recommended and enabled by default. Turn off only when you have reviewed the selected records and destination."
                checked={draft.exclude_sensitive_from_csv}
                onChange={(value) => update('exclude_sensitive_from_csv', value)}
              />
            </div>
            <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              <p className="font-semibold"><ShieldCheck className="mr-1 inline" size={14} /> Data retention</p>
              <p className="mt-1">QA records remain in the configured local database until archived or managed in their module. Settings reset never deletes project records. Raw transcripts are not saved unless both privacy controls are enabled.</p>
            </div>
          </Section>

          <Section title="System information" description="Live values reported by the running API. Provider credentials are never displayed.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['Application', systemInfo.application_name],
                ['Version', systemInfo.version],
                ['Backend API', systemInfo.api_health],
                ['Database', systemInfo.database_connected ? 'Connected' : 'Unavailable'],
                ['Selected AI provider', providerStatus.selected_provider],
                ['Provider configuration', providerStatus.configuration_status],
              ].map(([label, value]) => (
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60" key={label}>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{loading ? 'Loading…' : value}</p>
                </div>
              ))}
            </div>
          </Section>

          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <button className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" disabled={!canManageWorkspace || saving || loading} onClick={() => void resetAll()} type="button">
              <RotateCcw size={15} /> Reset to Defaults
            </button>
            <button className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={!canManageWorkspace || !dirty || saving || loading} type="submit">
              {saving ? <LoaderCircle className="animate-spin" size={16} /> : <Save size={16} />}
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
