import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useEscapeKey } from '../../lib/use-escape-key';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  LoaderCircle,
  Pencil,
  RotateCcw,
  Save,
  Search,
  X,
} from 'lucide-react';
import { apiFetch, apiBaseUrl, responseError } from '../../lib/api';
import { serializeCsv } from '../../lib/csv';
import { formatWorkspaceDate } from '../../lib/date-format';
import { useSettings } from '../settings/settings-context';
import type { WorkspaceSettings } from '../settings/settings-context';
import {
  BUG_ENVIRONMENTS,
  BUG_PRIORITIES,
  BUG_REPRODUCIBILITY,
  BUG_SEVERITIES,
} from '../ai-bug-report-generator/types';
import type {
  BugDetail,
  BugDraft,
  BugLifecycleStatus,
  BugPage,
  BugRecord,
  BugReadStatus,
  BugRetestResult,
  BugSummary,
  FailedExecutionPrefill,
} from './types';
import type { BugEnvironment, BugPriority, BugReproducibility, BugSeverity } from '../ai-bug-report-generator/types';
import { useAuth } from '../auth/auth-context';

const pageSize = 10;
const cardClass =
  'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/10';

const statuses: BugLifecycleStatus[] = [
  'Draft',
  'Open',
  'In Progress',
  'Fixed',
  'Retest',
  'Closed',
  'Reopened',
];
const outcomes: BugRetestResult[] = ['Pass', 'Fail', 'Blocked', 'UTR'];

const initialDraft: BugDraft = {
  project_name: 'QA Smart AI',
  module_name: '',
  bug_title: '',
  bug_description: '',
  preconditions: '',
  steps_to_reproduce: '',
  test_data: '',
  expected_result: '',
  actual_result: '',
  observation: '',
  severity: 'Medium',
  priority: 'P2',
  reproducibility: 'Not Verified',
  environment: 'QA',
  evidence: '',
  business_impact: '',
  load_id: '',
  campaign_id: '',
  linked_test_case_id: null,
  linked_execution_id: null,
  reported_by: '',
  assigned_to: '',
  resolution_notes: '',
  source_analysis_id: null,
  source_finding_id: null,
};

const editFields: Array<{
  key: keyof BugDraft;
  label: string;
  multiline?: boolean;
  required?: boolean;
}> = [
  { key: 'project_name', label: 'Project name', required: true },
  { key: 'module_name', label: 'Module name', required: true },
  { key: 'bug_title', label: 'Bug title', required: true },
  { key: 'bug_description', label: 'Bug description', multiline: true, required: true },
  { key: 'preconditions', label: 'Preconditions', multiline: true },
  { key: 'steps_to_reproduce', label: 'Steps to reproduce', multiline: true },
  { key: 'test_data', label: 'Test data', multiline: true },
  { key: 'expected_result', label: 'Expected result', multiline: true },
  { key: 'actual_result', label: 'Actual result', multiline: true },
  { key: 'observation', label: 'Observation', multiline: true },
  { key: 'evidence', label: 'Evidence reference', multiline: true },
  { key: 'business_impact', label: 'Business impact', multiline: true },
  { key: 'load_id', label: 'Load ID' },
  { key: 'campaign_id', label: 'Campaign ID' },
  { key: 'reported_by', label: 'Reported by' },
  { key: 'assigned_to', label: 'Assigned to' },
  { key: 'resolution_notes', label: 'Resolution notes', multiline: true },
];

function queryString(values: Record<string, string | number | boolean | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

function toDraft(bug: BugDetail): BugDraft {
  return {
    project_name: bug.project_name,
    module_name: bug.module_name,
    bug_title: bug.bug_title,
    bug_description: bug.bug_description,
    preconditions: bug.preconditions,
    steps_to_reproduce: bug.steps_to_reproduce,
    test_data: bug.test_data,
    expected_result: bug.expected_result,
    actual_result: bug.actual_result,
    observation: bug.observation,
    severity: bug.severity,
    priority: bug.priority,
    reproducibility: bug.reproducibility,
    environment: bug.environment,
    evidence: bug.evidence,
    business_impact: bug.business_impact,
    load_id: bug.load_id,
    campaign_id: bug.campaign_id,
    linked_test_case_id: bug.linked_test_case_id,
    linked_execution_id: bug.linked_execution_id,
    reported_by: bug.reported_by,
    assigned_to: bug.assigned_to,
    resolution_notes: bug.resolution_notes,
    source_analysis_id: bug.source_analysis_id,
    source_finding_id: bug.source_finding_id,
  };
}

function createDraft(settings: WorkspaceSettings): BugDraft {
  return {
    ...initialDraft,
    project_name: settings.default_project_name,
    severity: settings.default_bug_severity,
    priority: settings.default_bug_priority,
    environment: settings.default_environment,
    reported_by: settings.default_tester_name,
  };
}

function executionDraft(execution: FailedExecutionPrefill, settings: WorkspaceSettings): BugDraft {
  const snapshot = execution.test_case_snapshot;
  return {
    ...createDraft(settings),
    module_name: snapshot.module_name,
    bug_title: `Failed execution ${execution.execution_id}: ${snapshot.test_case_title}`,
    bug_description: `Test execution ${execution.execution_id} failed. ${execution.observation || execution.actual_result}`,
    preconditions: snapshot.preconditions,
    steps_to_reproduce: snapshot.test_steps,
    test_data: snapshot.test_data,
    expected_result: snapshot.expected_result,
    actual_result: execution.actual_result,
    observation: execution.observation,
    environment: execution.environment,
    evidence: execution.evidence,
    linked_test_case_id: execution.test_case_id,
    linked_execution_id: execution.execution_id,
    reported_by: execution.tester_name,
  };
}

function exportBugs(bugs: BugDetail[], excludeSensitiveFields: boolean) {
  return serializeCsv(
    [
      'Bug ID',
      'Project name',
      'Module name',
      'Bug title',
      'Bug description',
      'Preconditions',
      'Steps to reproduce',
      'Test data',
      'Expected result',
      'Actual result',
      'Observation',
      'Severity',
      'Priority',
      'Status',
      'Reproducibility',
      'Environment',
      'Evidence reference',
      'Business impact',
      'Linked test case ID',
      'Linked execution ID',
      'Reported by',
      'Assigned to',
      'Created date',
      'Updated date',
      'Resolution notes',
      'Retest result',
      'Archived',
    ],
    bugs.map((bug) => [
      bug.bug_id,
      bug.project_name,
      bug.module_name,
      bug.bug_title,
      bug.bug_description,
      bug.preconditions,
      bug.steps_to_reproduce,
      bug.test_data,
      bug.expected_result,
      bug.actual_result,
      bug.observation,
      bug.severity,
      bug.priority,
      bug.status,
      bug.reproducibility,
      bug.environment,
      bug.evidence,
      bug.business_impact,
      bug.linked_test_case_id ?? '',
      bug.linked_execution_id ?? '',
      bug.reported_by,
      bug.assigned_to,
      bug.created_at,
      bug.updated_at,
      bug.resolution_notes,
      bug.retest_result ?? '',
      String(bug.is_archived),
    ].map((value) => String(value ?? ''))),
    excludeSensitiveFields,
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEscapeKey(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-3 pt-8 sm:p-8">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`${cardClass} my-auto w-full max-w-5xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">Bug Tracker</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
          </div>
          <button aria-label="Close dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function BugEditor({
  initial,
  initialStatus,
  busy,
  error,
  isEditing,
  onCancel,
  onSave,
}: {
  initial: BugDraft;
  initialStatus: 'Draft' | 'Open';
  busy: boolean;
  error: string;
  isEditing: boolean;
  onCancel: () => void;
  onSave: (draft: BugDraft, status: 'Draft' | 'Open') => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [status, setStatus] = useState<'Draft' | 'Open'>(initialStatus);
  const update = <K extends keyof BugDraft>(key: K, value: BugDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="space-y-5 p-5 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft, status);
      }}
    >
      {!isEditing && (
        <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-200">
          A unique Bug ID will be assigned when you save. New bugs start as Draft or Open.
        </p>
      )}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{error}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        {editFields.map(({ key, label, multiline, required }) => (
          <label className={`space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 ${multiline ? 'sm:col-span-2' : ''}`} key={key}>
            <span>{label}{required ? ' *' : ''}</span>
            {multiline ? (
              <textarea
                aria-label={label}
                className={`${inputClass} min-h-20 resize-y`}
                maxLength={key === 'bug_description' ? 6000 : 4000}
                onChange={(event) => {
                  const value = event.target.value;
                  if (key === 'load_id' || key === 'campaign_id') update(key, value || null);
                  else update(key, value);
                }}
                required={required}
                value={String(draft[key] ?? '')}
              />
            ) : (
              <input
                aria-label={label}
                className={inputClass}
                maxLength={key === 'bug_title' ? 240 : 120}
                onChange={(event) => update(key, event.target.value)}
                required={required}
                value={String(draft[key] ?? '')}
              />
            )}
          </label>
        ))}
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Severity</span>
          <select aria-label="Severity" className={inputClass} onChange={(event) => update('severity', event.target.value as BugSeverity)} value={draft.severity}>
            {BUG_SEVERITIES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Priority</span>
          <select aria-label="Priority" className={inputClass} onChange={(event) => update('priority', event.target.value as BugPriority)} value={draft.priority}>
            {BUG_PRIORITIES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Reproducibility</span>
          <select aria-label="Reproducibility" className={inputClass} onChange={(event) => update('reproducibility', event.target.value as BugReproducibility)} value={draft.reproducibility}>
            {BUG_REPRODUCIBILITY.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Environment</span>
          <select aria-label="Environment" className={inputClass} onChange={(event) => update('environment', event.target.value as BugEnvironment)} value={draft.environment}>
            {BUG_ENVIRONMENTS.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        {isEditing ? (
          <>
            <div className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300"><span>Linked Test Case ID</span><input aria-label="Linked Test Case ID" className={`${inputClass} opacity-70`} readOnly value={draft.linked_test_case_id ?? ''} /></div>
            <div className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300"><span>Linked Execution ID</span><input aria-label="Linked Execution ID" className={`${inputClass} opacity-70`} readOnly value={draft.linked_execution_id ?? ''} /></div>
          </>
        ) : (
          <>
            <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
              <span>Linked Test Case ID (optional)</span>
              <input aria-label="Linked Test Case ID" className={inputClass} onChange={(event) => update('linked_test_case_id', event.target.value || null)} value={draft.linked_test_case_id ?? ''} />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
              <span>Linked Execution ID (optional)</span>
              <input aria-label="Linked Execution ID" className={inputClass} min={1} onChange={(event) => update('linked_execution_id', event.target.value ? Number(event.target.value) : null)} type="number" value={draft.linked_execution_id ?? ''} />
            </label>
          </>
        )}
        {!isEditing && (
          <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
            <span>Initial status</span>
            <select aria-label="Initial status" className={inputClass} onChange={(event) => setStatus(event.target.value as 'Draft' | 'Open')} value={status}>
              <option>Draft</option><option>Open</option>
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <button className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300" disabled={busy} onClick={onCancel} type="button">Cancel</button>
        <button className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={busy} type="submit">
          {busy ? <LoaderCircle className="animate-spin" size={16} /> : <Save size={16} />}
          {busy ? 'Saving...' : isEditing ? 'Save changes' : 'Save Bug Report'}
        </button>
      </div>
    </form>
  );
}

function BugRetestForm({
  bug,
  defaultTesterName,
  defaultEnvironment,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  bug: BugDetail;
  defaultTesterName: string;
  defaultEnvironment: BugEnvironment;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSubmit: (data: Record<string, string | number | null>) => void;
}) {
  const [values, setValues] = useState({
    result: 'Pass' as BugRetestResult,
    actual_result: '',
    observation: '',
    tester_name: defaultTesterName,
    environment: defaultEnvironment,
    evidence: '',
    linked_test_case_id: bug.linked_test_case_id ?? '',
    linked_execution_id: '',
  });
  const update = (key: keyof typeof values, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="mt-5 space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 dark:border-indigo-400/20 dark:bg-indigo-500/5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          ...values,
          linked_test_case_id: values.linked_test_case_id || null,
          linked_execution_id: values.linked_execution_id ? Number(values.linked_execution_id) : null,
        });
      }}
    >
      <h3 className="font-semibold text-slate-900 dark:text-white">Record retest</h3>
      {error && <div role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm"><span>Retest result</span><select aria-label="Retest result" className={inputClass} onChange={(event) => update('result', event.target.value)} value={values.result}>{outcomes.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span>Tester name</span><input aria-label="Retest tester name" className={inputClass} maxLength={120} onChange={(event) => update('tester_name', event.target.value)} required value={values.tester_name} /></label>
        <label className="space-y-1 text-sm"><span>Environment</span><select aria-label="Retest environment" className={inputClass} onChange={(event) => update('environment', event.target.value)} value={values.environment}>{BUG_ENVIRONMENTS.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span>Actual result</span><textarea aria-label="Retest actual result" className={`${inputClass} min-h-20`} maxLength={4000} onChange={(event) => update('actual_result', event.target.value)} required value={values.actual_result} /></label>
        <label className="space-y-1 text-sm"><span>Observation</span><textarea aria-label="Retest observation" className={`${inputClass} min-h-20`} maxLength={4000} onChange={(event) => update('observation', event.target.value)} value={values.observation} /></label>
        <label className="space-y-1 text-sm sm:col-span-2"><span>Evidence reference</span><textarea aria-label="Retest evidence" className={`${inputClass} min-h-20`} maxLength={12000} onChange={(event) => update('evidence', event.target.value)} required value={values.evidence} /></label>
        <label className="space-y-1 text-sm"><span>Linked Test Case ID (optional)</span><input aria-label="Retest linked Test Case ID" className={inputClass} onChange={(event) => update('linked_test_case_id', event.target.value)} value={values.linked_test_case_id} /></label>
        <label className="space-y-1 text-sm"><span>Linked Execution ID (optional)</span><input aria-label="Retest linked Execution ID" className={inputClass} min={1} onChange={(event) => update('linked_execution_id', event.target.value)} type="number" value={values.linked_execution_id} /></label>
      </div>
      <div className="flex justify-end gap-2">
        <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700" disabled={busy} onClick={onCancel} type="button">Cancel</button>
        <button className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={busy} type="submit">{busy ? 'Saving...' : 'Save retest'}</button>
      </div>
    </form>
  );
}

export default function BugTrackerPage({
  prefillExecution,
  prefillDraft,
  onPrefillConsumed,
  onDraftPrefillConsumed,
}: {
  prefillExecution?: FailedExecutionPrefill | null;
  prefillDraft?: BugDraft | null;
  onPrefillConsumed?: () => void;
  onDraftPrefillConsumed?: () => void;
}) {
  const { snapshot } = useSettings();
  const { canWrite } = useAuth();
  const settings = snapshot.settings;
  const [bugs, setBugs] = useState<BugPage>({ items: [], total: 0, page: 1, page_size: pageSize });
  const [summary, setSummary] = useState<BugSummary>({ total_bugs: 0, open_bugs: 0, in_progress_bugs: 0, closed_bugs: 0 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState('');
  const [summaryError, setSummaryError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState<BugDetail | null>(null);
  const [dialogMode, setDialogMode] = useState<'view' | 'edit' | 'create' | null>(null);
  const [newDraft, setNewDraft] = useState<BugDraft>(() => createDraft(settings));
  const [newStatus, setNewStatus] = useState<'Draft' | 'Open'>('Open');
  const [showRetestForm, setShowRetestForm] = useState(false);
  const [transitionStatus, setTransitionStatus] = useState('');
  const [transitionBy, setTransitionBy] = useState('');
  const [transitionNotes, setTransitionNotes] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filters = useMemo(
    () => ({
      q: debouncedSearch.trim(),
      module: moduleFilter.trim(),
      severity: severityFilter,
      priority: priorityFilter,
      status: statusFilter,
      assignee: assigneeFilter.trim(),
      archived: showArchived,
    }),
    [debouncedSearch, moduleFilter, severityFilter, priorityFilter, statusFilter, assigneeFilter, showArchived],
  );

  useEffect(() => {
    let active = true;
    const listQuery = queryString({ ...filters, page, page_size: pageSize });
    const summaryQuery = queryString({ ...filters, page: undefined, page_size: undefined });
    setLoading(true);
    setListError('');
    setSummaryError('');
    void (async () => {
      try {
        const [listResponse, summaryResponse] = await Promise.all([
          apiFetch(`${apiBaseUrl}/api/v1/bugs/manage?${listQuery}`),
          apiFetch(`${apiBaseUrl}/api/v1/bugs/summary?${summaryQuery}`),
        ]);
        if (!listResponse.ok) {
          if (active) setListError(await responseError(listResponse));
        } else if (active) {
          setBugs(await listResponse.json() as BugPage);
        }
        if (!summaryResponse.ok) {
          if (active) setSummaryError(await responseError(summaryResponse));
        } else if (active) {
          setSummary(await summaryResponse.json() as BugSummary);
        }
      } catch (requestError) {
        if (active) {
          const message = requestError instanceof Error ? requestError.message : 'Unable to load bug tracker data.';
          setListError(message);
          setSummaryError(message);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [filters, page, refresh]);

  useEffect(() => {
    if (!prefillExecution || prefillExecution.status !== 'Fail') return;
    setNewDraft(executionDraft(prefillExecution, settings));
    setNewStatus('Open');
    setDialogError('');
    setDialogMode('create');
    onPrefillConsumed?.();
  }, [prefillExecution, onPrefillConsumed, settings]);

  useEffect(() => {
    if (!prefillDraft) return;
    setNewDraft(prefillDraft);
    setNewStatus('Draft');
    setDialogError('');
    setDialogMode('create');
    onDraftPrefillConsumed?.();
  }, [prefillDraft, onDraftPrefillConsumed]);

  const loadDetail = async (bugId: string, mode: 'view' | 'edit' = 'view') => {
    setDialogError('');
    setBusy(true);
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/bugs/${encodeURIComponent(bugId)}`);
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as BugDetail;
      setDetail(result);
      setDialogMode(mode);
      setTransitionStatus('');
      setShowRetestForm(false);
    } catch (requestError) {
      setListError(requestError instanceof Error ? requestError.message : 'Unable to load bug details.');
    } finally {
      setBusy(false);
    }
  };

  const openNewBug = () => {
    setNewDraft(createDraft(settings));
    setNewStatus('Open');
    setDialogError('');
    setDialogMode('create');
  };

  const saveBug = async (draft: BugDraft, status?: 'Draft' | 'Open') => {
    setBusy(true);
    setDialogError('');
    setNotice('');
    try {
      const editing = dialogMode === 'edit' && detail;
      const url = editing
        ? `${apiBaseUrl}/api/v1/bugs/${encodeURIComponent(detail.bug_id)}`
        : `${apiBaseUrl}/api/v1/bugs/manual`;
      const response = await apiFetch(url, {
        method: editing ? 'PUT' : 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(editing ? draft : { ...draft, status: status ?? newStatus }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as BugDetail;
      setDetail(result);
      setDialogMode('view');
      setNotice(editing ? `${result.bug_id} updated.` : `${result.bug_id} saved.`);
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setDialogError(requestError instanceof Error ? requestError.message : 'Unable to save this bug.');
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = async () => {
    if (!detail || !transitionStatus) return;
    setBusy(true);
    setDialogError('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/bugs/${encodeURIComponent(detail.bug_id)}/transition`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: transitionStatus, changed_by: transitionBy, notes: transitionNotes }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setDetail(await response.json() as BugDetail);
      setTransitionStatus('');
      setTransitionNotes('');
      setNotice(`${detail.bug_id} moved to ${transitionStatus}.`);
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setDialogError(requestError instanceof Error ? requestError.message : 'Unable to update bug status.');
    } finally {
      setBusy(false);
    }
  };

  const recordRetest = async (data: Record<string, string | number | null>) => {
    if (!detail) return;
    setBusy(true);
    setDialogError('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/bugs/${encodeURIComponent(detail.bug_id)}/retests`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as BugDetail;
      setDetail(result);
      setShowRetestForm(false);
      setNotice(result.status === 'Reopened' ? `${result.bug_id} reopened after a failed retest.` : 'Retest recorded.');
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setDialogError(requestError instanceof Error ? requestError.message : 'Unable to record retest.');
    } finally {
      setBusy(false);
    }
  };

  const changeArchive = async (bug: BugRecord) => {
    if (!bug.is_archived && !window.confirm(`Archive ${bug.bug_id}? Its status and retest history will be preserved.`)) return;
    setListError('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/bugs/${encodeURIComponent(bug.bug_id)}/${bug.is_archived ? 'restore' : 'archive'}`, { method: 'POST' });
      if (!response.ok) throw new Error(await responseError(response));
      setNotice(bug.is_archived ? `${bug.bug_id} restored.` : `${bug.bug_id} archived.`);
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setListError(requestError instanceof Error ? requestError.message : 'Unable to update archive state.');
    }
  };

  const exportCsv = async () => {
    setListError('');
    try {
      const query = queryString({ ...filters, page: undefined, page_size: undefined });
      const response = await apiFetch(`${apiBaseUrl}/api/v1/bugs/export?${query}`);
      if (!response.ok) throw new Error(await responseError(response));
      const records = await response.json() as BugDetail[];
      const url = URL.createObjectURL(new Blob([exportBugs(records, settings.exclude_sensitive_from_csv)], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = showArchived ? 'qa-smart-ai-archived-bugs.csv' : 'qa-smart-ai-bugs.csv';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setListError(requestError instanceof Error ? requestError.message : 'Unable to export bug reports.');
    }
  };

  const closeDialog = () => {
    setDialogMode(null);
    setDetail(null);
    setDialogError('');
    setShowRetestForm(false);
  };

  const maxPage = Math.max(1, Math.ceil(bugs.total / pageSize));
  const nextStatuses: Record<BugReadStatus, BugLifecycleStatus[]> = {
    Draft: ['Open'],
    Open: ['In Progress'],
    'In Progress': ['Fixed'],
    Fixed: ['Retest'],
    Retest: ['Closed'],
    Closed: ['Reopened'],
    Reopened: ['In Progress'],
    Resolved: ['Retest', 'Reopened'],
  };
  const transitions = detail ? nextStatuses[detail.status] : [];

  return (
    <div className="space-y-6 px-4 py-6 sm:px-7 lg:px-9">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-indigo-600 dark:text-indigo-300">Defect management</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Bug Tracker</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Track defects, status changes, linked test runs, and evidence-backed retests.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" disabled={loading} onClick={() => void exportCsv()}>
            <Download size={16} /> Export CSV
          </button>
          {canWrite && (
            <button className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700" onClick={openNewBug}>
              <FilePlus2 size={16} /> New Bug
            </button>
          )}
        </div>
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</div>}
      {(listError || summaryError) && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{listError || summaryError}</div>}

      <section aria-label="Bug summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Total Bugs', value: summary.total_bugs, icon: '∑', color: 'indigo' },
          { label: 'Open Bugs', value: summary.open_bugs, icon: '!', color: 'amber' },
          { label: 'In Progress Bugs', value: summary.in_progress_bugs, icon: '↻', color: 'blue' },
          { label: 'Closed Bugs', value: summary.closed_bugs, icon: '✓', color: 'emerald' },
        ].map((card) => (
          <div className={`${cardClass} flex items-center justify-between p-5`} key={card.label}>
            <div><p className="text-sm font-medium text-slate-500 dark:text-slate-400">{card.label}</p><p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{card.value}</p></div>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-lg font-bold text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300" aria-hidden="true">{card.icon}</span>
          </div>
        ))}
      </section>

      <section className={`${cardClass} space-y-3 p-4 sm:p-5`} aria-label="Bug filters">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="relative block xl:col-span-2">
            <span className="sr-only">Search bugs</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input aria-label="Search bugs" className={`${inputClass} pl-9`} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search ID, title, description, module, or test case" value={search} />
          </label>
          <input aria-label="Filter by module" className={inputClass} onChange={(event) => { setModuleFilter(event.target.value); setPage(1); }} placeholder="Filter by module" value={moduleFilter} />
          <input aria-label="Filter by assignee" className={inputClass} onChange={(event) => { setAssigneeFilter(event.target.value); setPage(1); }} placeholder="Filter by assignee" value={assigneeFilter} />
          <label><span className="sr-only">Filter by severity</span><select aria-label="Filter by severity" className={inputClass} onChange={(event) => { setSeverityFilter(event.target.value); setPage(1); }} value={severityFilter}><option value="">All severities</option>{BUG_SEVERITIES.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span className="sr-only">Filter by priority</span><select aria-label="Filter by priority" className={inputClass} onChange={(event) => { setPriorityFilter(event.target.value); setPage(1); }} value={priorityFilter}><option value="">All priorities</option>{BUG_PRIORITIES.map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span className="sr-only">Filter by status</span><select aria-label="Filter by status" className={inputClass} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} value={statusFilter}><option value="">All statuses</option>{statuses.map((value) => <option key={value}>{value}</option>)}<option>Resolved</option></select></label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
            <input checked={showArchived} onChange={(event) => { setShowArchived(event.target.checked); setPage(1); }} type="checkbox" />
            Show archived bugs
          </label>
        </div>
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div><h2 className="font-semibold text-slate-900 dark:text-white">{showArchived ? 'Archived bugs' : 'Bug reports'}</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{bugs.total} records · status and retest history are preserved</p></div>
        </div>
        {loading ? (
          <div className="flex min-h-40 items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400"><LoaderCircle className="animate-spin text-indigo-500" size={19} />Loading bug reports...</div>
        ) : bugs.items.length === 0 ? (
          <div className="flex min-h-36 items-center justify-center px-5 text-center text-sm text-slate-500 dark:text-slate-400">{listError ? 'Bug reports could not be loaded.' : showArchived ? 'No archived bugs match these filters.' : 'No bugs match these filters. Create one or save a report from the AI Bug Report Generator.'}</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] border-collapse text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70"><tr>{['Bug ID', 'Title / Module', 'Severity', 'Priority', 'Status', 'Assigned to', 'Updated', 'Actions'].map((heading) => <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400" key={heading}>{heading}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {bugs.items.map((bug) => (
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40" key={bug.bug_id}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-indigo-700 dark:text-indigo-300">{bug.bug_id}</td>
                      <td className="max-w-sm px-4 py-3"><p className="font-medium text-slate-800 dark:text-slate-200">{bug.bug_title}</p><p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{bug.module_name}</p></td>
                      <td className="px-4 py-3 text-sm text-slate-700 dark:text-slate-300">{bug.severity}</td>
                      <td className="px-4 py-3 text-sm text-slate-700 dark:text-slate-300">{bug.priority}</td>
                      <td className="px-4 py-3"><span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{bug.status}</span></td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{bug.assigned_to || 'Unassigned'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">{formatWorkspaceDate(bug.updated_at, settings)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <button aria-label={`View ${bug.bug_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => void loadDetail(bug.bug_id)} title="View details"><Eye size={16} /></button>
                          {!bug.is_archived && canWrite && <button aria-label={`Edit ${bug.bug_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => void loadDetail(bug.bug_id, 'edit')} title="Edit bug"><Pencil size={16} /></button>}
                          {canWrite && <button aria-label={`${bug.is_archived ? 'Restore' : 'Archive'} ${bug.bug_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => void changeArchive(bug)} title={bug.is_archived ? 'Restore bug' : 'Archive bug'}>{bug.is_archived ? <RotateCcw size={16} /> : <Archive size={16} />}</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Showing {Math.min((page - 1) * pageSize + 1, bugs.total)}–{Math.min(page * pageSize, bugs.total)} of {bugs.total} bugs</span>
              <div className="flex items-center gap-2">
                <button aria-label="Previous bug page" className="rounded-lg border border-slate-200 p-2 disabled:opacity-40 dark:border-slate-700" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft size={15} /></button>
                <span>Page {page} of {maxPage}</span>
                <button aria-label="Next bug page" className="rounded-lg border border-slate-200 p-2 disabled:opacity-40 dark:border-slate-700" disabled={page >= maxPage} onClick={() => setPage((value) => value + 1)}><ChevronRight size={15} /></button>
              </div>
            </div>
          </>
        )}
      </section>

      {dialogMode === 'create' && (
        <Modal title="Create bug report" onClose={closeDialog}>
          <BugEditor initial={newDraft} initialStatus={newStatus} busy={busy} error={dialogError} isEditing={false} onCancel={closeDialog} onSave={(draft, status) => { setNewDraft(draft); setNewStatus(status); void saveBug(draft, status); }} />
        </Modal>
      )}

      {dialogMode === 'edit' && detail && (
        <Modal title={`Edit ${detail.bug_id}`} onClose={closeDialog}>
          <BugEditor initial={toDraft(detail)} initialStatus={detail.status === 'Draft' ? 'Draft' : 'Open'} busy={busy} error={dialogError} isEditing onCancel={() => setDialogMode('view')} onSave={(draft) => void saveBug(draft)} />
        </Modal>
      )}

      {dialogMode === 'view' && detail && (
        <Modal title={`${detail.bug_id}: ${detail.bug_title}`} onClose={closeDialog}>
          <div className="max-h-[78vh] overflow-y-auto p-5 sm:p-6">
            {dialogError && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{dialogError}</div>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">{detail.status}</span>
                <span className="rounded-full bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{detail.severity}</span>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{detail.priority}</span>
              </div>
              {!detail.is_archived && canWrite && <button className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300" onClick={() => setDialogMode('edit')}>Edit bug</button>}
            </div>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              {[
                ['Module', detail.module_name],
                ['Environment', detail.environment],
                ['Reproducibility', detail.reproducibility],
                ['Reported by', detail.reported_by || 'Not provided'],
                ['Assigned to', detail.assigned_to || 'Unassigned'],
                ['Linked Test Case ID', detail.linked_test_case_id || 'Not linked'],
                ['Linked Execution ID', detail.linked_execution_id ? String(detail.linked_execution_id) : 'Not linked'],
                ['Created', formatWorkspaceDate(detail.created_at, settings, true)],
                ['Updated', formatWorkspaceDate(detail.updated_at, settings, true)],
                ['Latest retest result', detail.retest_result || 'None'],
              ].map(([label, value]) => <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60" key={label}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{value}</dd></div>)}
              {[
                ['Bug description', detail.bug_description],
                ['Preconditions', detail.preconditions],
                ['Steps to reproduce', detail.steps_to_reproduce],
                ['Test data', detail.test_data],
                ['Expected result', detail.expected_result],
                ['Actual result', detail.actual_result],
                ['Observation', detail.observation],
                ['Evidence reference', detail.evidence],
                ['Business impact', detail.business_impact],
                ['Resolution notes', detail.resolution_notes],
              ].map(([label, value]) => <div className="rounded-xl bg-slate-50 p-3 sm:col-span-2 dark:bg-slate-800/60" key={label}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200">{value || 'Not provided'}</dd></div>)}
            </dl>

            {!detail.is_archived && canWrite && transitions.length > 0 && (
              <section className="mt-6 rounded-xl border border-slate-200 p-4 dark:border-slate-700" aria-label="Bug status transition">
                <h3 className="font-semibold text-slate-900 dark:text-white">Move bug status</h3>
                {detail.status === 'Retest' && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Closing requires a passing retest with evidence. A failed retest reopens the bug automatically.</p>}
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="space-y-1 text-sm"><span>Next status</span><select aria-label="Next bug status" className={inputClass} onChange={(event) => setTransitionStatus(event.target.value)} value={transitionStatus}><option value="">Choose status</option>{transitions.map((value) => <option key={value}>{value}</option>)}</select></label>
                  <label className="space-y-1 text-sm"><span>Changed by</span><input aria-label="Status changed by" className={inputClass} maxLength={120} onChange={(event) => setTransitionBy(event.target.value)} value={transitionBy} /></label>
                  <label className="space-y-1 text-sm"><span>Transition note</span><input aria-label="Transition note" className={inputClass} maxLength={2000} onChange={(event) => setTransitionNotes(event.target.value)} value={transitionNotes} /></label>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || !transitionStatus} onClick={() => void updateStatus()} type="button">Update status</button>
                  {detail.status === 'Retest' && <button className="rounded-lg border border-indigo-200 px-3 py-2 text-sm font-semibold text-indigo-700 dark:border-indigo-400/30 dark:text-indigo-300" onClick={() => setShowRetestForm((value) => !value)} type="button">Record retest</button>}
                </div>
              </section>
            )}

            {showRetestForm && detail.status === 'Retest' && <BugRetestForm bug={detail} defaultTesterName={settings.default_tester_name} defaultEnvironment={settings.default_environment} busy={busy} error={dialogError} onCancel={() => setShowRetestForm(false)} onSubmit={(data) => void recordRetest(data)} />}

            <div className="mt-6 grid gap-5 lg:grid-cols-2">
              <section>
                <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">Status history</h3>
                {detail.status_history.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">No status history was recorded for this legacy bug.</p> : <ol className="space-y-2">{detail.status_history.map((event) => <li className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60" key={event.event_id}><p className="font-semibold text-slate-800 dark:text-slate-200">{event.previous_status ? `${event.previous_status} → ` : ''}{event.to_status}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{formatWorkspaceDate(event.changed_at, settings, true)}{event.changed_by ? ` · ${event.changed_by}` : ''}{event.notes ? ` · ${event.notes}` : ''}</p></li>)}</ol>}
              </section>
              <section>
                <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">Retest history</h3>
                {detail.retests.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">No retests recorded.</p> : <ol className="space-y-2">{detail.retests.map((retest) => <li className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60" key={retest.retest_id}><p className="font-semibold text-slate-800 dark:text-slate-200">{retest.result} · {retest.tester_name}</p><p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{retest.actual_result}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{formatWorkspaceDate(retest.created_at, settings, true)} · Evidence: {retest.evidence}{retest.linked_execution_id ? ` · Execution ${retest.linked_execution_id}` : ''}</p></li>)}</ol>}
              </section>
            </div>
            {detail.execution_links.length > 0 && <section className="mt-5"><h3 className="mb-2 font-semibold text-slate-900 dark:text-white">Linked execution history</h3><ul className="flex flex-wrap gap-2">{detail.execution_links.map((link) => <li className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300" key={link.link_id}>{link.relation_type === 'initial' ? 'Reported from' : 'Retest'} execution #{link.execution_id} · {link.test_case_id}</li>)}</ul></section>}
          </div>
        </Modal>
      )}
    </div>
  );
}
