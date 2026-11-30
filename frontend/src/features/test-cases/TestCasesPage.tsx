import { useEffect, useMemo, useState } from 'react';
import { useEscapeKey } from '../../lib/use-escape-key';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Archive,
  RotateCcw,
  X,
} from 'lucide-react';
import { apiFetch, apiBaseUrl, responseError } from '../../lib/api';
import { serializeCsv } from '../../lib/csv';
import { formatWorkspaceDate } from '../../lib/date-format';
import { useSettings } from '../settings/settings-context';
import type { WorkspaceSettings } from '../settings/settings-context';
import { TESTING_TYPES, TEST_PRIORITIES } from './types';
import { useAuth } from '../auth/auth-context';
import type {
  ManagedTestCase,
  TestCaseInput,
  TestCaseListResponse,
} from './types';

const pageSize = 10;

const emptyForm = (settings: WorkspaceSettings): TestCaseInput => ({
  test_case_id: '',
  module_name: '',
  test_scenario: '',
  test_case_title: '',
  test_case_description: '',
  preconditions: '',
  test_steps: '',
  test_data: '',
  expected_result: '',
  actual_result: '',
  testing_type: settings.default_testing_type,
  priority: settings.default_test_case_priority,
  status: 'Not Executed',
});

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/10 dark:disabled:bg-slate-800';
const cardClass =
  'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';

const csvColumns: Array<{ key: keyof ManagedTestCase; label: string }> = [
  { key: 'test_case_id', label: 'Test Case ID' },
  { key: 'module_name', label: 'Module Name' },
  { key: 'test_scenario', label: 'Test Scenario' },
  { key: 'test_case_title', label: 'Test Case Title' },
  { key: 'test_case_description', label: 'Test Case Description' },
  { key: 'preconditions', label: 'Preconditions' },
  { key: 'test_steps', label: 'Test Steps' },
  { key: 'test_data', label: 'Test Data' },
  { key: 'expected_result', label: 'Expected Result' },
  { key: 'actual_result', label: 'Actual Result' },
  { key: 'testing_type', label: 'Testing Type' },
  { key: 'priority', label: 'Priority' },
  { key: 'status', label: 'Status' },
  { key: 'created_at', label: 'Created Date' },
  { key: 'updated_at', label: 'Updated Date' },
];

function queryString(filters: {
  q: string;
  module: string;
  testingType: string;
  priority: string;
  status: string;
  archived?: boolean;
  page?: number;
}) {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.module) params.set('module', filters.module);
  if (filters.testingType) params.set('testing_type', filters.testingType);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.status) params.set('status', filters.status);
  if (filters.archived) params.set('archived', 'true');
  if (filters.page) {
    params.set('page', String(filters.page));
    params.set('page_size', String(pageSize));
  }
  return params.toString();
}

function csvText(cases: ManagedTestCase[], excludeSensitiveFields: boolean) {
  return serializeCsv(
    csvColumns.map(({ label }) => label),
    cases.map((testCase) => csvColumns.map(({ key }) => String(testCase[key] ?? ''))),
    excludeSensitiveFields,
  );
}

function TestCaseForm({
  initialValue,
  isEditing,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  initialValue: TestCaseInput;
  isEditing: boolean;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (value: TestCaseInput) => void;
}) {
  const [value, setValue] = useState(initialValue);
  useEscapeKey(onClose);
  const update = <K extends keyof TestCaseInput>(key: K, next: TestCaseInput[K]) =>
    setValue((previous) => ({ ...previous, [key]: next }));
  const textField = (
    label: string,
    key: keyof TestCaseInput,
    multiline = false,
    required = false,
    disabled = false,
  ) => (
    <label className="block space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
      <span>{label}</span>
      {multiline ? (
        <textarea
          aria-label={label}
          className={`${inputClass} min-h-24 resize-y`}
          disabled={disabled || saving}
          onChange={(event) => update(key, event.target.value as never)}
          required={required}
          value={String(value[key])}
        />
      ) : (
        <input
          aria-label={label}
          className={inputClass}
          disabled={disabled || saving}
          onChange={(event) => update(key, event.target.value as never)}
          required={required}
          value={String(value[key])}
        />
      )}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6">
      <section
        aria-labelledby="test-case-form-title"
        aria-modal="true"
        className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:p-7"
        role="dialog"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="test-case-form-title" className="text-lg font-bold text-slate-900 dark:text-white">
              {isEditing ? 'Edit test case' : 'Create test case'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              New cases remain Not Executed until execution evidence is recorded.
            </p>
          </div>
          <button
            aria-label="Close form"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>
        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit({ ...value, actual_result: '', status: 'Not Executed' });
          }}
        >
          {textField('Test Case ID', 'test_case_id', false, true, isEditing)}
          {textField('Module Name', 'module_name', false, true)}
          {textField('Test Scenario', 'test_scenario', false, true)}
          {textField('Test Case Title', 'test_case_title', false, true)}
          <div className="sm:col-span-2">
            {textField('Test Case Description', 'test_case_description', true, true)}
          </div>
          <div className="sm:col-span-2">{textField('Preconditions', 'preconditions', true)}</div>
          <div className="sm:col-span-2">{textField('Test Steps', 'test_steps', true, true)}</div>
          <div className="sm:col-span-2">{textField('Test Data', 'test_data', true)}</div>
          <div className="sm:col-span-2">
            {textField('Expected Result', 'expected_result', true, true)}
          </div>
          <label className="block space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
            <span>Testing Type</span>
            <select
              aria-label="Testing Type"
              className={inputClass}
              disabled={saving}
              onChange={(event) =>
                update('testing_type', event.target.value as TestCaseInput['testing_type'])
              }
              value={value.testing_type}
            >
              {TESTING_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
            <span>Priority</span>
            <select
              aria-label="Priority"
              className={inputClass}
              disabled={saving}
              onChange={(event) =>
                update('priority', event.target.value as TestCaseInput['priority'])
              }
              value={value.priority}
            >
              {TEST_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </label>
          {textField('Actual Result', 'actual_result', false, false, true)}
          <label className="block space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
            <span>Status</span>
            <input aria-label="Status" className={inputClass} disabled value="Not Executed" />
          </label>
          <div className="flex justify-end gap-3 pt-2 sm:col-span-2">
            <button
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              disabled={saving}
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              disabled={saving}
              type="submit"
            >
              {saving && <LoaderCircle className="animate-spin" size={16} />}
              Save test case
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function TestCaseDetails({
  testCase,
  settings,
  onClose,
}: {
  testCase: ManagedTestCase;
  settings: WorkspaceSettings;
  onClose: () => void;
}) {
  const details: Array<[string, string]> = [
    ['Test Case ID', testCase.test_case_id],
    ['Module Name', testCase.module_name],
    ['Test Scenario', testCase.test_scenario],
    ['Test Case Description', testCase.test_case_description],
    ['Preconditions', testCase.preconditions],
    ['Test Steps', testCase.test_steps],
    ['Test Data', testCase.test_data],
    ['Expected Result', testCase.expected_result],
    ['Actual Result', testCase.actual_result || 'Not recorded'],
    ['Testing Type', testCase.testing_type],
    ['Priority', testCase.priority],
    ['Status', testCase.status],
    ['Created Date', formatWorkspaceDate(testCase.created_at, settings, true)],
    ['Updated Date', formatWorkspaceDate(testCase.updated_at, settings, true)],
  ];
  useEscapeKey(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6">
      <section
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:p-7"
        role="dialog"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
              {testCase.test_case_id}
            </p>
            <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{testCase.test_case_title}</h2>
          </div>
          <button
            aria-label="Close details"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2">
          {details.map(([label, detail]) => (
            <div className="min-w-0" key={label}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-200">
                {detail || '—'}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export default function TestCasesPage() {
  const { snapshot } = useSettings();
  const { canWrite } = useAuth();
  const settings = snapshot.settings;
  const [cases, setCases] = useState<ManagedTestCase[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [module, setModule] = useState('');
  const [testingType, setTestingType] = useState('');
  const [priority, setPriority] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [formValue, setFormValue] = useState<TestCaseInput | null>(null);
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState<ManagedTestCase | null>(null);

  const filterValues = useMemo(
    () => ({
      q: debouncedSearch.trim(),
      module: module.trim(),
      testingType,
      priority,
      status: statusFilter,
    }),
    [debouncedSearch, module, testingType, priority, statusFilter],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    const query = queryString({ ...filterValues, archived: showArchived, page });
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const response = await apiFetch(
          `${apiBaseUrl}/api/v1/test-cases/manage?${query}`,
        );
        if (!response.ok) throw new Error(await responseError(response));
        const result = (await response.json()) as TestCaseListResponse;
        if (active) {
          setCases(result.items);
          setTotal(result.total);
        }
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Unable to load saved test cases.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filterValues, page, refresh, showArchived]);

  const currentFilters = {
    q: debouncedSearch.trim(),
    module: module.trim(),
    testingType,
    priority,
    status: statusFilter,
  };

  const startCreate = () => {
    setError('');
    setNotice('');
    setEditing(false);
    setFormValue(emptyForm(settings));
  };

  const startEdit = (testCase: ManagedTestCase) => {
    setError('');
    setNotice('');
    setEditing(true);
    setFormValue({
      test_case_id: testCase.test_case_id,
      module_name: testCase.module_name,
      test_scenario: testCase.test_scenario,
      test_case_title: testCase.test_case_title,
      test_case_description: testCase.test_case_description,
      preconditions: testCase.preconditions,
      test_steps: testCase.test_steps,
      test_data: testCase.test_data,
      expected_result: testCase.expected_result,
      actual_result: '',
      testing_type: testCase.testing_type,
      priority: testCase.priority,
      status: 'Not Executed',
    });
  };

  const save = async (value: TestCaseInput) => {
    setSaving(true);
    setError('');
    try {
      const path = editing
        ? `/api/v1/test-cases/${encodeURIComponent(value.test_case_id)}`
        : '/api/v1/test-cases';
      const response = await apiFetch(`${apiBaseUrl}${path}`, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setFormValue(null);
      setNotice(editing ? 'Test case updated.' : 'Test case created.');
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Unable to save test case.',
      );
    } finally {
      setSaving(false);
    }
  };

  const view = async (testCase: ManagedTestCase) => {
    setError('');
    try {
      const response = await apiFetch(
        `${apiBaseUrl}/api/v1/test-cases/${encodeURIComponent(testCase.test_case_id)}`,
      );
      if (!response.ok) throw new Error(await responseError(response));
      setDetails((await response.json()) as ManagedTestCase);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Unable to load test case details.',
      );
    }
  };

  const archiveCase = async (testCase: ManagedTestCase) => {
    if (!window.confirm(`Archive test case ${testCase.test_case_id}? Its execution history will be retained.`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      const response = await apiFetch(
        `${apiBaseUrl}/api/v1/test-cases/${encodeURIComponent(testCase.test_case_id)}/archive`,
        { method: 'POST' },
      );
      if (!response.ok) throw new Error(await responseError(response));
      setNotice('Test case archived.');
      if (cases.length === 1 && page > 1) setPage((current) => current - 1);
      else setRefresh((current) => current + 1);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Unable to archive test case.',
      );
    }
  };

  const restoreCase = async (testCase: ManagedTestCase) => {
    setError('');
    setNotice('');
    try {
      const response = await apiFetch(
        `${apiBaseUrl}/api/v1/test-cases/${encodeURIComponent(testCase.test_case_id)}/restore`,
        { method: 'POST' },
      );
      if (!response.ok) throw new Error(await responseError(response));
      setNotice('Test case restored.');
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Unable to restore test case.',
      );
    }
  };

  const exportCases = async () => {
    setError('');
    try {
      const query = queryString({ ...currentFilters, archived: showArchived });
      const response = await apiFetch(`${apiBaseUrl}/api/v1/test-cases/export?${query}`);
      if (!response.ok) throw new Error(await responseError(response));
      const exported = (await response.json()) as ManagedTestCase[];
      const blob = new Blob([csvText(exported, settings.exclude_sensitive_from_csv)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'test-cases.csv';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Unable to export test cases.',
      );
    }
  };

  const changeFilter = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };

  const maxPage = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6 px-4 py-6 sm:px-7 lg:px-9">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-indigo-600 dark:text-indigo-300">Test management</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Test Cases
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Review AI-saved cases and manage your reusable testing library.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            disabled={loading}
            onClick={() => void exportCases()}
          >
            <Download size={16} />
            Export CSV
          </button>
          <button
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            onClick={() => {
              setShowArchived((value) => !value);
              setPage(1);
            }}
          >
            {showArchived ? 'Show active test cases' : 'Show archived test cases'}
          </button>
          {!showArchived && canWrite && <button
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            onClick={startCreate}
          >
            <Plus size={17} />
            Create test case
          </button>}
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</div>}

      <section className={`${cardClass} p-4 sm:p-5`}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="relative block sm:col-span-2 lg:col-span-2">
            <span className="sr-only">Search test cases</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              aria-label="Search test cases"
              className={`${inputClass} pl-9`}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search ID, module, title, or steps"
              value={search}
            />
          </label>
          <label>
            <span className="sr-only">Filter by module</span>
            <input
              aria-label="Filter by module"
              className={inputClass}
              onChange={(event) => changeFilter(setModule)(event.target.value)}
              placeholder="Module"
              value={module}
            />
          </label>
          <label>
            <span className="sr-only">Filter by testing type</span>
            <select
              aria-label="Filter by testing type"
              className={inputClass}
              onChange={(event) => changeFilter(setTestingType)(event.target.value)}
              value={testingType}
            >
              <option value="">All testing types</option>
              {TESTING_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by priority</span>
            <select
              aria-label="Filter by priority"
              className={inputClass}
              onChange={(event) => changeFilter(setPriority)(event.target.value)}
              value={priority}
            >
              <option value="">All priorities</option>
              {TEST_PRIORITIES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className="sm:col-span-2 lg:col-span-1">
            <span className="sr-only">Filter by status</span>
            <select
              aria-label="Filter by status"
              className={inputClass}
              onChange={(event) => changeFilter(setStatusFilter)(event.target.value)}
              value={statusFilter}
            >
              <option value="">All statuses</option>
              <option>Not Executed</option>
              <option>Pass</option>
              <option>Fail</option>
              <option>Blocked</option>
              <option>UTR</option>
            </select>
          </label>
        </div>
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        {loading ? (
          <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
            <LoaderCircle className="animate-spin text-indigo-500" size={19} />
            Loading test cases...
          </div>
        ) : error ? (
          <div className="flex min-h-56 items-center justify-center px-5 text-center text-sm text-slate-500 dark:text-slate-400">
            Saved test cases could not be loaded. Please try again.
          </div>
        ) : cases.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center">
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300">
              <Search size={22} />
            </div>
            <h2 className="mt-4 font-semibold text-slate-900 dark:text-white">
              {total === 0 && !debouncedSearch && !module && !testingType && !priority && !statusFilter
                ? (showArchived ? 'No archived test cases.' : 'No saved test cases yet.')
                : 'No test cases match your search.'}
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
              Create a test case here or save generated cases from the AI Test Case Generator.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] border-collapse text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70">
                  <tr>
                    {['Test Case ID', 'Module', 'Scenario / Title', 'Type', 'Priority', 'Status', 'Updated', 'Actions'].map((heading) => (
                      <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400" key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cases.map((testCase) => (
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40" key={testCase.test_case_id}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                        {testCase.test_case_id}
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-700 dark:text-slate-300">{testCase.module_name}</td>
                      <td className="max-w-sm px-4 py-3">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{testCase.test_case_title}</p>
                        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{testCase.test_scenario}</p>
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{testCase.testing_type}</td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{testCase.priority}</td>
                      <td className="px-4 py-3">
                        <span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{testCase.status}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                        {formatWorkspaceDate(testCase.updated_at, settings)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <button aria-label={`View ${testCase.test_case_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300" onClick={() => void view(testCase)} title="View details"><Eye size={16} /></button>
                          {!showArchived && canWrite && <button aria-label={`Edit ${testCase.test_case_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300" onClick={() => startEdit(testCase)} title="Edit"><Pencil size={16} /></button>}
                          {!canWrite ? null : showArchived
                            ? <button aria-label={`Restore ${testCase.test_case_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300" onClick={() => void restoreCase(testCase)} title="Restore"><RotateCcw size={16} /></button>
                            : <button aria-label={`Archive ${testCase.test_case_id}`} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-300" onClick={() => void archiveCase(testCase)} title="Archive"><Archive size={16} /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400 sm:flex-row sm:items-center sm:justify-between">
              <p>
                Showing {Math.min((page - 1) * pageSize + 1, total)}–{Math.min(page * pageSize, total)} of {total} test cases
              </p>
              <div className="flex items-center gap-2">
                <button aria-label="Previous page" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                  <ChevronLeft size={15} /> Previous
                </button>
                <span className="px-2 text-xs">Page {page} of {maxPage}</span>
                <button aria-label="Next page" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700" disabled={page >= maxPage} onClick={() => setPage((current) => current + 1)}>
                  Next <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {formValue && (
        <TestCaseForm
          initialValue={formValue}
          isEditing={editing}
          error={error}
          onClose={() => setFormValue(null)}
          onSubmit={(value) => void save(value)}
          saving={saving}
        />
      )}
      {details && <TestCaseDetails testCase={details} settings={settings} onClose={() => setDetails(null)} />}
    </div>
  );
}
