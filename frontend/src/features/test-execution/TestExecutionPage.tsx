import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  LoaderCircle,
  Play,
  Search,
  X,
} from 'lucide-react';
import { apiFetch, apiBaseUrl, responseError } from '../../lib/api';
import { serializeCsv } from '../../lib/csv';
import { formatWorkspaceDate } from '../../lib/date-format';
import { useSettings } from '../settings/settings-context';
import type { TestCaseListResponse } from '../test-cases/types';
import { useAuth } from '../auth/auth-context';
import type {
  ExecutionEnvironment,
  ExecutionPage,
  ExecutionRecord,
  ExecutionStatus,
  ExecutionTestCase,
} from './types';

const pageSize = 10;
const environments: ExecutionEnvironment[] = ['Development', 'QA', 'UAT', 'Production'];
const outcomes: ExecutionStatus[] = ['Pass', 'Fail', 'Blocked', 'UTR'];
const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/10';
const cardClass =
  'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';

function queryString(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

function exportCsv(records: ExecutionRecord[], excludeSensitiveFields: boolean) {
  return serializeCsv(
    [
      'Execution ID',
      'Test Case ID',
      'Test Case Title',
      'Status',
      'Actual Result',
      'Observation',
      'Execution Notes',
      'Tester',
      'Environment',
      'Evidence',
      'Executed At',
    ],
    records.map((record) => [
      record.execution_id,
      record.test_case_id,
      record.test_case_snapshot.test_case_title,
      record.status,
      record.actual_result,
      record.observation,
      record.execution_notes,
      record.tester_name,
      record.environment,
      record.evidence,
      record.executed_at,
    ].map((value) => String(value ?? ''))),
    excludeSensitiveFields,
  );
}

function CaseInstructions({ testCase }: { testCase: ExecutionTestCase }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {[
        ['Preconditions', testCase.preconditions],
        ['Test Data', testCase.test_data],
        ['Test Steps', testCase.test_steps],
        ['Expected Result', testCase.expected_result],
      ].map(([label, value]) => (
        <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60" key={label}>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {label}
          </dt>
          {label === 'Test Steps' ? (
            <ol className="mt-2 list-inside list-decimal space-y-1 text-sm text-slate-700 dark:text-slate-200">
              {value.split(/\r?\n/).filter(Boolean).map((step, index) => (
                <li key={`${index}-${step}`}>{step}</li>
              ))}
            </ol>
          ) : (
            <dd className="mt-2 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-200">
              {value || 'Not provided'}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function ExecutionForm({
  testCase,
  defaultTesterName,
  defaultEnvironment,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  testCase: ExecutionTestCase;
  defaultTesterName: string;
  defaultEnvironment: ExecutionEnvironment;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (data: Record<string, string>) => void;
}) {
  const [values, setValues] = useState({
    status: '',
    actual_result: '',
    observation: '',
    execution_notes: '',
    tester_name: defaultTesterName,
    environment: defaultEnvironment,
    evidence: '',
  });
  const update = (key: keyof typeof values, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  return (
    <section className={`${cardClass} space-y-5 p-5 sm:p-6`} aria-labelledby="execution-form-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-indigo-600 dark:text-indigo-300">New execution</p>
          <h2 id="execution-form-title" className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
            {testCase.test_case_id}: {testCase.test_case_title}
          </h2>
        </div>
        <button aria-label="Close execution form" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      <CaseInstructions testCase={testCase} />

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{error}</div>}
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(values);
        }}
      >
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Execution status</span>
          <select aria-label="Execution status" className={inputClass} onChange={(event) => update('status', event.target.value)} required value={values.status}>
            <option value="">Select an outcome</option>
            {outcomes.map((outcome) => <option key={outcome}>{outcome}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Tester name</span>
          <input aria-label="Tester name" autoComplete="name" className={inputClass} maxLength={120} onChange={(event) => update('tester_name', event.target.value)} required value={values.tester_name} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Environment</span>
          <select aria-label="Environment" className={inputClass} onChange={(event) => update('environment', event.target.value)} required value={values.environment}>
            <option value="">Select environment</option>
            {environments.map((environment) => <option key={environment}>{environment}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 sm:col-span-2">
          <span>Actual result</span>
          <textarea aria-label="Actual result" className={`${inputClass} min-h-24 resize-y`} maxLength={6000} onChange={(event) => update('actual_result', event.target.value)} required value={values.actual_result} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Observation</span>
          <textarea aria-label="Observation" className={`${inputClass} min-h-20 resize-y`} maxLength={4000} onChange={(event) => update('observation', event.target.value)} value={values.observation} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
          <span>Execution notes</span>
          <textarea aria-label="Execution notes" className={`${inputClass} min-h-20 resize-y`} maxLength={4000} onChange={(event) => update('execution_notes', event.target.value)} value={values.execution_notes} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 sm:col-span-2">
          <span>Evidence</span>
          <textarea aria-label="Evidence" className={`${inputClass} min-h-20 resize-y`} maxLength={4000} onChange={(event) => update('evidence', event.target.value)} placeholder="Enter a safe reference or brief evidence description. File uploads are not supported." required value={values.evidence} />
          <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">Required for every outcome. Avoid confidential data.</span>
        </label>
        <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
          <button className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300" disabled={saving} onClick={onClose} type="button">Cancel</button>
          <button className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={saving} type="submit">
            {saving && <LoaderCircle className="animate-spin" size={16} />}
            Record execution
          </button>
        </div>
      </form>
    </section>
  );
}

export default function TestExecutionPage({
  onCreateBug,
}: {
  onCreateBug?: (execution: ExecutionRecord) => void;
}) {
  const { snapshot } = useSettings();
  const { canWrite } = useAuth();
  const settings = snapshot.settings;
  const [cases, setCases] = useState<ExecutionTestCase[]>([]);
  const [caseTotal, setCaseTotal] = useState(0);
  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [executionTotal, setExecutionTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [environmentFilter, setEnvironmentFilter] = useState('');
  const [casePage, setCasePage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [selectedCase, setSelectedCase] = useState<ExecutionTestCase | null>(null);
  const [loadingCases, setLoadingCases] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [saving, setSaving] = useState(false);
  const [caseError, setCaseError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filterValues = useMemo(
    () => ({
      q: debouncedSearch.trim(),
      status: statusFilter,
      environment: environmentFilter,
    }),
    [debouncedSearch, statusFilter, environmentFilter],
  );

  useEffect(() => {
    let active = true;
    const query = queryString({
      q: filterValues.q,
      status: filterValues.status,
      page: casePage,
      page_size: pageSize,
    });
    const timer = window.setTimeout(async () => {
      setLoadingCases(true);
      setCaseError('');
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/v1/test-cases/manage?${query}`);
        if (!response.ok) throw new Error(await responseError(response));
        const result = (await response.json()) as TestCaseListResponse;
        if (active) {
          setCases(result.items.filter((testCase) => !testCase.is_archived));
          setCaseTotal(result.total);
        }
      } catch (requestError) {
        if (active) setCaseError(requestError instanceof Error ? requestError.message : 'Unable to load saved test cases.');
      } finally {
        if (active) setLoadingCases(false);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filterValues.q, filterValues.status, casePage, refresh]);

  useEffect(() => {
    let active = true;
    const query = queryString({
      q: filterValues.q,
      status: filterValues.status,
      environment: filterValues.environment,
      page: historyPage,
      page_size: pageSize,
    });
    const timer = window.setTimeout(async () => {
      setLoadingHistory(true);
      setHistoryError('');
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/v1/executions/manage?${query}`);
        if (!response.ok) throw new Error(await responseError(response));
        const result = (await response.json()) as ExecutionPage;
        if (active) {
          setExecutions(result.items);
          setExecutionTotal(result.total);
        }
      } catch (requestError) {
        if (active) setHistoryError(requestError instanceof Error ? requestError.message : 'Unable to load execution history.');
      } finally {
        if (active) setLoadingHistory(false);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filterValues, historyPage, refresh]);

  const recordExecution = async (values: Record<string, string>) => {
    if (!selectedCase) return;
    setSaving(true);
    setSubmitError('');
    setNotice('');
    try {
      const response = await apiFetch(
        `${apiBaseUrl}/api/v1/test-cases/${encodeURIComponent(selectedCase.test_case_id)}/executions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        },
      );
      if (!response.ok) throw new Error(await responseError(response));
      setSelectedCase(null);
      setNotice('Execution recorded.');
      setRefresh((current) => current + 1);
    } catch (requestError) {
      setSubmitError(requestError instanceof Error ? requestError.message : 'Unable to record execution.');
    } finally {
      setSaving(false);
    }
  };

  const exportHistory = async () => {
    setHistoryError('');
    try {
      const query = queryString({
        q: filterValues.q,
        status: filterValues.status,
        environment: filterValues.environment,
      });
      const response = await apiFetch(`${apiBaseUrl}/api/v1/executions/export?${query}`);
      if (!response.ok) throw new Error(await responseError(response));
      const records = (await response.json()) as ExecutionRecord[];
      const url = URL.createObjectURL(new Blob([exportCsv(records, settings.exclude_sensitive_from_csv)], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'test-execution-history.csv';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setHistoryError(requestError instanceof Error ? requestError.message : 'Unable to export execution history.');
    }
  };

  const maxCasePage = Math.max(1, Math.ceil(caseTotal / pageSize));
  const maxHistoryPage = Math.max(1, Math.ceil(executionTotal / pageSize));

  return (
    <div className="space-y-6 px-4 py-6 sm:px-7 lg:px-9">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-indigo-600 dark:text-indigo-300">Test management</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Test Execution</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Record tester-observed results. Each retest is saved as a new historical record.
          </p>
        </div>
        <button
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          disabled={loadingHistory}
          onClick={() => void exportHistory()}
        >
          <Download size={16} /> Export execution CSV
        </button>
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</div>}
      {caseError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{caseError}</div>}
      {historyError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">{historyError}</div>}

      <section className={`${cardClass} space-y-4 p-4 sm:p-5`}>
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="relative block flex-1">
            <span className="sr-only">Search test cases</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input aria-label="Search test cases" className={`${inputClass} pl-9`} onChange={(event) => { setSearch(event.target.value); setCasePage(1); setHistoryPage(1); }} placeholder="Search ID, module, title, or tester" value={search} />
          </label>
          <label className="sm:w-44">
            <span className="sr-only">Filter executions by status</span>
            <select aria-label="Filter executions by status" className={inputClass} onChange={(event) => { setStatusFilter(event.target.value); setCasePage(1); setHistoryPage(1); }} value={statusFilter}>
              <option value="">All statuses</option>
              <option>Not Executed</option>
              {outcomes.map((outcome) => <option key={outcome}>{outcome}</option>)}
            </select>
          </label>
          <label className="sm:w-44">
            <span className="sr-only">Filter by environment</span>
            <select aria-label="Filter by environment" className={inputClass} onChange={(event) => { setEnvironmentFilter(event.target.value); setHistoryPage(1); }} value={environmentFilter}>
              <option value="">All environments</option>
              {environments.map((environment) => <option key={environment}>{environment}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h2 className="font-semibold text-slate-900 dark:text-white">Saved test cases</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Archived cases are excluded; their execution history remains available.</p>
        </div>
        {loadingCases ? (
          <div className="flex min-h-40 items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400"><LoaderCircle className="animate-spin text-indigo-500" size={19} />Loading saved test cases...</div>
        ) : cases.length === 0 ? (
          <div className="flex min-h-36 items-center justify-center px-5 text-center text-sm text-slate-500 dark:text-slate-400">{caseError ? 'Saved test cases could not be loaded.' : 'No saved test cases match these filters.'}</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] border-collapse text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70"><tr>{['Test Case ID', 'Module', 'Scenario / Title', 'Priority', 'Latest Status', 'Action'].map((heading) => <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400" key={heading}>{heading}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cases.map((testCase) => (
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40" key={testCase.test_case_id}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-indigo-700 dark:text-indigo-300">{testCase.test_case_id}</td>
                      <td className="px-4 py-3 text-sm text-slate-700 dark:text-slate-300">{testCase.module_name}</td>
                      <td className="max-w-sm px-4 py-3"><p className="font-medium text-slate-800 dark:text-slate-200">{testCase.test_case_title}</p><p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{testCase.test_scenario}</p></td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{testCase.priority}</td>
                      <td className="px-4 py-3"><span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{testCase.status}</span></td>
                      <td className="px-4 py-3">{canWrite && <button aria-label={`Start execution`} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700" onClick={() => { setSelectedCase(testCase); setSubmitError(''); }}><Play size={14} />Start execution</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Showing {Math.min((casePage - 1) * pageSize + 1, caseTotal)}–{Math.min(casePage * pageSize, caseTotal)} of {caseTotal} test cases</span>
              <div className="flex items-center gap-2">
                <button aria-label="Previous test case page" className="rounded-lg border border-slate-200 p-2 disabled:opacity-40 dark:border-slate-700" disabled={casePage <= 1} onClick={() => setCasePage((value) => value - 1)}><ChevronLeft size={15} /></button>
                <span>Page {casePage} of {maxCasePage}</span>
                <button aria-label="Next test case page" className="rounded-lg border border-slate-200 p-2 disabled:opacity-40 dark:border-slate-700" disabled={casePage >= maxCasePage} onClick={() => setCasePage((value) => value + 1)}><ChevronRight size={15} /></button>
              </div>
            </div>
          </>
        )}
      </section>

      {selectedCase && <ExecutionForm testCase={selectedCase} defaultTesterName={settings.default_tester_name} defaultEnvironment={settings.default_environment} saving={saving} error={submitError} onClose={() => setSelectedCase(null)} onSubmit={(values) => void recordExecution(values)} />}

      <section className={`${cardClass} overflow-hidden`}>
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center">
          <div><h2 className="font-semibold text-slate-900 dark:text-white">Execution history</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Each row is an immutable record of a tester-entered run.</p></div>
          <span className="text-xs text-slate-500 dark:text-slate-400">{executionTotal} executions</span>
        </div>
        {loadingHistory ? (
          <div className="flex min-h-40 items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400"><LoaderCircle className="animate-spin text-indigo-500" size={19} />Loading execution history...</div>
        ) : executions.length === 0 ? (
          <div className="flex min-h-36 items-center justify-center px-5 text-center text-sm text-slate-500 dark:text-slate-400">{historyError ? 'Execution history could not be loaded.' : 'No executions match these filters yet.'}</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70"><tr>{['Status', 'Test Case', 'Actual Result', 'Tester', 'Environment', 'Executed At', 'Action'].map((heading) => <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400" key={heading}>{heading}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {executions.map((execution) => (
                    <tr key={execution.execution_id}>
                      <td className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200">{execution.status}</td>
                      <td className="px-4 py-3"><p className="text-xs font-bold text-indigo-700 dark:text-indigo-300">{execution.test_case_id}</p><p className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">{execution.test_case_snapshot.test_case_title}</p></td>
                      <td className="max-w-xs px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{execution.actual_result}</td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{execution.tester_name}</td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">{execution.environment}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">{formatWorkspaceDate(execution.executed_at, settings, true)}</td>
                      <td className="px-4 py-3">
                        {execution.status === 'Fail' && onCreateBug && canWrite && (
                          <button
                            aria-label={`Create bug from execution ${execution.execution_id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-400/20 dark:text-rose-300 dark:hover:bg-rose-500/10"
                            onClick={() => onCreateBug(execution)}
                          >
                            <FilePlus2 size={14} /> Create bug
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Page {historyPage} of {maxHistoryPage}</span>
              <div className="flex items-center gap-2">
                <button aria-label="Previous execution history page" className="rounded-lg border border-slate-200 p-2 disabled:opacity-40 dark:border-slate-700" disabled={historyPage <= 1} onClick={() => setHistoryPage((value) => value - 1)}><ChevronLeft size={15} /></button>
                <button aria-label="Next execution history page" className="rounded-lg border border-slate-200 p-2 disabled:opacity-40 dark:border-slate-700" disabled={historyPage >= maxHistoryPage} onClick={() => setHistoryPage((value) => value + 1)}><ChevronRight size={15} /></button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
