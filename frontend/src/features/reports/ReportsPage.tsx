import { Children, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Filter, Printer, RefreshCw } from 'lucide-react';
import { apiFetch, apiBaseUrl, responseError } from '../../lib/api';
import { formatWorkspaceDate } from '../../lib/date-format';
import { useSettings } from '../settings/settings-context';
import type {
  BugReportRow,
  DashboardActivity,
  ExecutionReport,
  ReportFilters,
  ReportOverview,
  TestCaseReport,
  VoiceAnalysisReport,
} from './types';

type Props = { initialFilters?: ReportFilters };
type ReportType =
  | 'summary'
  | 'test-executions'
  | 'failed-test-cases'
  | 'bug-summary'
  | 'voice-analyses';

const cardClass =
  'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/10';
const chartColors = ['#6574e8', '#e87983', '#f4b740', '#34a37a', '#8b5cf6', '#38a3c4'];
const reportTypes: { value: ReportType; label: string }[] = [
  { value: 'summary', label: 'Consolidated QA summary' },
  { value: 'test-executions', label: 'Test execution history' },
  { value: 'failed-test-cases', label: 'Failed test case report' },
  { value: 'bug-summary', label: 'Bug summary report' },
  { value: 'voice-analyses', label: 'Voice analysis report' },
];

const emptyReport: ReportOverview = {
  generated_at: '',
  applied_filters: {},
  summary: {
    total_test_cases: 0,
    passed_tests: 0,
    failed_tests: 0,
    blocked_tests: 0,
    not_executed_tests: 0,
    utr_tests: 0,
    other_test_statuses: {},
    total_executions: 0,
    pass_rate: 0,
    execution_coverage: 0,
    total_bugs: 0,
    open_bugs: 0,
    in_progress_bugs: 0,
    closed_bugs: 0,
    total_voice_analyses: 0,
    verified_analyses: 0,
    unverified_analyses: 0,
  },
  test_status_distribution: [],
  daily_execution_trend: [],
  bug_severity_distribution: [],
  bug_status_distribution: [],
  module_summary: [],
  voice_status_distribution: [],
  voice_verification_distribution: [],
  recent_activity: [],
  filter_options: {
    projects: [],
    modules: [],
    test_statuses: [],
    bug_statuses: [],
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

/** Downloads a CSV from the API (session cookie included) and saves it under the server's filename. */
async function downloadCsv(url: string, fallbackName: string): Promise<void> {
  const response = await apiFetch(url, { headers: { Accept: 'text/csv' } });
  if (!response.ok) throw new Error(await responseError(response));
  const disposition = response.headers.get('content-disposition') ?? '';
  const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? fallbackName;
  const objectUrl = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function cleanFilters(filters: ReportFilters): ReportFilters {
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== undefined && value !== ''),
  ) as ReportFilters;
}

function toQueryString(values: Record<string, string | boolean | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

function MetricCard({
  title,
  value,
  detail,
  onClick,
  tone = 'indigo',
}: {
  title: string;
  value: string;
  detail?: string;
  onClick?: () => void;
  tone?: 'indigo' | 'emerald' | 'rose' | 'amber' | 'violet';
}) {
  const toneClass = {
    indigo: 'text-indigo-600 dark:text-indigo-300',
    emerald: 'text-emerald-600 dark:text-emerald-300',
    rose: 'text-rose-600 dark:text-rose-300',
    amber: 'text-amber-600 dark:text-amber-300',
    violet: 'text-violet-600 dark:text-violet-300',
  }[tone];
  const content = (
    <>
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{title}</span>
      <span className={`mt-2 block text-2xl font-bold tracking-tight ${toneClass}`}>{value}</span>
      {detail && <span className="mt-1 block text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{detail}</span>}
    </>
  );
  const className = `${cardClass} min-h-24 p-4 text-left transition ${
    onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md' : ''
  }`;

  return onClick ? (
    <button className={className} type="button" onClick={onClick}>
      {content}
    </button>
  ) : (
    <article className={className}>{content}</article>
  );
}

function SectionTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
      {description && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{description}</p>}
    </div>
  );
}

function ChartPanel({
  title,
  description,
  empty,
  children,
}: {
  title: string;
  description?: string;
  empty: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`${cardClass} min-w-0 p-5 sm:p-6`}>
      <SectionTitle title={title} description={description} />
      {empty ? (
        <p className="flex h-56 items-center justify-center rounded-xl bg-slate-50 px-4 text-center text-sm text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
          No records match these filters.
        </p>
      ) : (
        // Charts are summarised for assistive technology; the same values are listed in the report tables.
        <div aria-label={`${title} chart. ${description ?? ''} The same values are listed in the report tables.`} className="h-56 w-full" role="img">
          <div aria-hidden="true" className="h-full w-full">{children}</div>
        </div>
      )}
    </section>
  );
}

function DataTable({
  headers,
  empty,
  children,
  label = 'Report table',
}: {
  headers: string[];
  empty: string;
  children: ReactNode;
  label?: string;
}) {
  return (
    // Focusable so keyboard users can scroll wide tables horizontally (WCAG 2.1.1).
    <div aria-label={label} className="overflow-x-auto print:overflow-visible" role="region" tabIndex={0}>
      <table className="min-w-full text-left text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
          <tr>{headers.map((header) => <th className="whitespace-nowrap px-3 py-3 font-semibold" key={header}>{header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {children}
          {Children.count(children) === 0 && (
            <tr><td className="px-3 py-8 text-center text-slate-500" colSpan={headers.length}>{empty}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function StatusTag({ value }: { value: string }) {
  const style = value === 'Pass' || value === 'Verified' || value === 'Closed'
    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300'
    : value === 'Fail' || value === 'Reopened'
      ? 'bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300'
      : value === 'Not Executed' || value === 'Unverified' || value === 'Needs Review'
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300'
        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200';
  return <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${style}`}>{value}</span>;
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All</option>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function TestCaseRows({ rows }: { rows: TestCaseReport[] }) {
  const { snapshot } = useSettings();
  return (
    <DataTable
      label="Test case execution report table"
      headers={['Test Case ID', 'Module', 'Test Case Title', 'Expected Result', 'Actual Result', 'Latest Status', 'Tester', 'Environment', 'Execution Date', 'Evidence Reference']}
      empty="No test cases match these filters."
    >
      {rows.map((row) => (
        <tr key={row.test_case_id} className="align-top text-slate-700 dark:text-slate-200">
          <td className="whitespace-nowrap px-3 py-3 font-semibold">{row.test_case_id}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.module_name}</td>
          <td className="min-w-48 px-3 py-3">{row.test_case_title}</td>
          <td className="min-w-48 max-w-72 px-3 py-3">{row.expected_result}</td>
          <td className="min-w-48 max-w-72 px-3 py-3">{row.actual_result || '—'}</td>
          <td className="whitespace-nowrap px-3 py-3"><StatusTag value={row.status} /></td>
          <td className="whitespace-nowrap px-3 py-3">{row.tester_name || '—'}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.environment || '—'}</td>
          <td className="whitespace-nowrap px-3 py-3">{formatWorkspaceDate(row.executed_at, snapshot.settings, true)}</td>
          <td className="min-w-40 px-3 py-3">{row.evidence || '—'}</td>
        </tr>
      ))}
    </DataTable>
  );
}

function ExecutionRows({ rows }: { rows: ExecutionReport[] }) {
  const { snapshot } = useSettings();
  return (
    <DataTable
      label="Historical execution records table"
      headers={['Execution ID', 'Test Case ID', 'Module', 'Title', 'Status', 'Actual Result', 'Tester', 'Environment', 'Execution Date', 'Evidence Reference', 'Case Archive']}
      empty="No historical executions match these filters."
    >
      {rows.map((row) => (
        <tr key={row.execution_id} className="align-top text-slate-700 dark:text-slate-200">
          <td className="whitespace-nowrap px-3 py-3">{row.execution_id}</td>
          <td className="whitespace-nowrap px-3 py-3 font-semibold">{row.test_case_id}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.module_name}</td>
          <td className="min-w-48 px-3 py-3">{row.test_case_title}</td>
          <td className="whitespace-nowrap px-3 py-3"><StatusTag value={row.status} /></td>
          <td className="min-w-48 px-3 py-3">{row.actual_result}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.tester_name}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.environment}</td>
          <td className="whitespace-nowrap px-3 py-3">{formatWorkspaceDate(row.executed_at, snapshot.settings, true)}</td>
          <td className="min-w-40 px-3 py-3">{row.evidence}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.is_archived ? 'Archived' : 'Active'}</td>
        </tr>
      ))}
    </DataTable>
  );
}

function BugRows({ rows }: { rows: BugReportRow[] }) {
  const { snapshot } = useSettings();
  return (
    <DataTable
      label="Bug reports table"
      headers={['Bug ID', 'Bug Title', 'Module', 'Severity', 'Priority', 'Status', 'Assigned To', 'Linked Test Case', 'Linked Execution', 'Evidence Reference', 'Retest History']}
      empty="No bugs match these filters."
    >
      {rows.map((row) => (
        <tr key={row.bug_id} className="align-top text-slate-700 dark:text-slate-200">
          <td className="whitespace-nowrap px-3 py-3 font-semibold">{row.bug_id}</td>
          <td className="min-w-48 px-3 py-3">{row.bug_title}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.module}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.severity}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.priority}</td>
          <td className="whitespace-nowrap px-3 py-3"><StatusTag value={row.status} /></td>
          <td className="whitespace-nowrap px-3 py-3">{row.assigned_to || '—'}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.linked_test_case_id || '—'}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.linked_execution_id ?? '—'}</td>
          <td className="min-w-40 px-3 py-3">{row.evidence || '—'}</td>
          <td className="min-w-52 px-3 py-3">
            {row.retests.length
              ? row.retests.map((retest, index) => (
                <p className="mb-1 last:mb-0" key={`${row.bug_id}-${index}`}>
                  <StatusTag value={retest.result} /> {formatWorkspaceDate(retest.created_at, snapshot.settings, true)} · {retest.tester_name}
                  {retest.linked_test_case_id && <span> · {retest.linked_test_case_id}</span>}
                  {retest.linked_execution_id && <span> · run {retest.linked_execution_id}</span>}
                  {retest.evidence && <span className="block text-slate-500">Evidence: {retest.evidence}</span>}
                </p>
              ))
              : 'No retests recorded'}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}

function VoiceRows({ rows }: { rows: VoiceAnalysisReport[] }) {
  const { snapshot } = useSettings();
  return (
    <DataTable
      label="Voice agent analysis reports table"
      headers={['Project', 'Campaign', 'Call ID', 'Call Date', 'Suggested Status', 'Tester-confirmed Status', 'Observations', 'Identified Defects', 'Severity', 'Verification']}
      empty="No voice analyses match these filters."
    >
      {rows.map((row) => (
        <tr key={row.analysis_id} className="align-top text-slate-700 dark:text-slate-200">
          <td className="whitespace-nowrap px-3 py-3">{row.project_name}</td>
          <td className="whitespace-nowrap px-3 py-3">{row.campaign_name}</td>
          <td className="whitespace-nowrap px-3 py-3 font-semibold">{row.call_id}</td>
          <td className="whitespace-nowrap px-3 py-3">{formatWorkspaceDate(row.call_date, snapshot.settings)}</td>
          <td className="whitespace-nowrap px-3 py-3"><StatusTag value={row.suggested_status} /></td>
          <td className="whitespace-nowrap px-3 py-3">
            {row.tester_confirmed_status
              ? <StatusTag value={row.tester_confirmed_status} />
              : <span className="text-slate-500 dark:text-slate-400">Not confirmed</span>}
          </td>
          <td className="min-w-56 max-w-96 whitespace-pre-wrap px-3 py-3">{row.observations}</td>
          <td className="min-w-56 px-3 py-3">
            {row.identified_defects.length
              ? row.identified_defects.map((finding, index) => (
                <p className="mb-2 last:mb-0" key={`${row.analysis_id}-${index}`}>
                  <span className="font-semibold">{finding.title}</span>
                  {finding.severity && <span> · {finding.severity}</span>}
                  <span className="block text-slate-500">{finding.description}</span>
                </p>
              ))
              : 'No defects identified'}
          </td>
          <td className="whitespace-nowrap px-3 py-3">{row.severity || 'Not suggested'}</td>
          <td className="whitespace-nowrap px-3 py-3">
            <StatusTag value={row.review_status} />
            {row.reviewed_by && <span className="mt-1 block text-[10px] text-slate-500">By {row.reviewed_by}</span>}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}

function ActivityList({ items }: { items: DashboardActivity[] }) {
  const { snapshot } = useSettings();
  if (items.length === 0) {
    return <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">No QA activity has been recorded yet.</p>;
  }
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((item) => (
        <li className="flex flex-wrap items-start justify-between gap-2 py-3" key={item.id}>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">{item.title}</p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{item.detail}</p>
          </div>
          <time className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400" dateTime={item.occurred_at}>{formatWorkspaceDate(item.occurred_at, snapshot.settings, true)}</time>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage({ initialFilters = {} }: Props) {
  const { snapshot } = useSettings();
  const [draftFilters, setDraftFilters] = useState<ReportFilters>(() => cleanFilters(initialFilters));
  const [appliedFilters, setAppliedFilters] = useState<ReportFilters>(() => cleanFilters(initialFilters));
  const [report, setReport] = useState<ReportOverview>(emptyReport);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reportType, setReportType] = useState<ReportType>('summary');
  const [retry, setRetry] = useState(0);
  const query = useMemo(
    () => toQueryString({ ...appliedFilters, include_details: true }),
    [appliedFilters],
  );

  useEffect(() => {
    const controller = new AbortController();
    async function loadReport() {
      setLoading(true);
      setError('');
      try {
        const response = await apiFetch(
          `${apiBaseUrl}/api/v1/reports/summary?${query}`,
          { headers: { Accept: 'application/json' }, signal: controller.signal },
        );
        if (!response.ok) throw new Error(await responseError(response));
        const result: ReportOverview = await response.json();
        setReport(result);
      } catch (requestError) {
        if (controller.signal.aborted) return;
        setError(requestError instanceof Error ? requestError.message : 'Unable to load reports.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadReport();
    return () => controller.abort();
  }, [query, retry]);

  const updateDraft = (key: keyof ReportFilters, value: string) => {
    setDraftFilters((current) => ({ ...current, [key]: value }));
  };
  const applyFilters = () => {
    if (
      draftFilters.date_from
      && draftFilters.date_to
      && draftFilters.date_from > draftFilters.date_to
    ) {
      setError('Start date must be on or before end date.');
      return;
    }
    const clean = cleanFilters(draftFilters);
    setDraftFilters(clean);
    setAppliedFilters(clean);
  };
  const clearFilters = () => {
    setDraftFilters({});
    setAppliedFilters({});
    setError('');
  };
  const setStatusFilter = (status: string) => {
    const next = cleanFilters({ ...appliedFilters, test_status: status });
    setDraftFilters(next);
    setAppliedFilters(next);
  };

  const exportQuery = toQueryString({ ...appliedFilters, report_type: reportType });
  const exportHref = `${apiBaseUrl}/api/v1/reports/export.csv?${exportQuery}`;
  const summary = report.summary;
  const testCards = [
    { title: 'Total test cases', value: summary.total_test_cases, status: '' },
    { title: 'Passed test cases', value: summary.passed_tests, status: 'Pass', tone: 'emerald' as const },
    { title: 'Failed test cases', value: summary.failed_tests, status: 'Fail', tone: 'rose' as const },
    { title: 'Blocked test cases', value: summary.blocked_tests, status: 'Blocked', tone: 'amber' as const },
    { title: 'Not Executed', value: summary.not_executed_tests, status: 'Not Executed' },
    { title: 'UTR', value: summary.utr_tests, status: 'UTR' },
    ...Object.entries(summary.other_test_statuses).map(([status, value]) => ({
      title: status,
      value,
      status,
    })),
    { title: 'Test execution count', value: summary.total_executions },
    { title: 'Pass rate', value: `${summary.pass_rate.toFixed(2)}%`, detail: 'Latest Pass / completed latest outcomes' },
    { title: 'Execution coverage', value: `${summary.execution_coverage.toFixed(2)}%`, detail: 'Active cases with a matching run / active cases' },
  ];
  const bugCards = [
    { title: 'Total bugs', value: summary.total_bugs },
    { title: 'Open bugs', value: summary.open_bugs, status: 'open', tone: 'rose' as const },
    { title: 'In Progress bugs', value: summary.in_progress_bugs, status: 'In Progress', tone: 'amber' as const },
    { title: 'Closed bugs', value: summary.closed_bugs, status: 'Closed', tone: 'emerald' as const },
  ];
  const voiceCards = [
    { title: 'Total voice analyses', value: summary.total_voice_analyses, tone: 'violet' as const },
    { title: 'Verified analyses', value: summary.verified_analyses, verification: 'Verified', tone: 'emerald' as const },
    { title: 'Unverified analyses', value: summary.unverified_analyses, verification: 'Unverified', tone: 'amber' as const },
  ];
  const exportReport = reportTypes.find((item) => item.value === reportType)?.label ?? 'report';

  return (
    <div className="mx-auto max-w-[1500px] px-4 pb-10 pt-7 sm:px-7 lg:px-9 lg:pt-9 print:max-w-none print:p-0">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="mb-2 inline-flex rounded-full border border-indigo-100 bg-indigo-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-300">
            QA analytics
          </span>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Reports and analytics</h2>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Current test results, execution history, bugs, and voice-analysis review state from saved records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            type="button"
            onClick={() => window.print()}
          >
            <Printer size={15} /> Print / Save PDF
          </button>
          <label className="sr-only" htmlFor="report-type">Report type</label>
          <select
            className={`${inputClass} w-auto`}
            id="report-type"
            value={reportType}
            onChange={(event) => setReportType(event.target.value as ReportType)}
          >
            {reportTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <a
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
            href={exportHref}
            download
            aria-label={`Export CSV: ${exportReport}`}
            onClick={(event) => {
              // Fetch and save through a blob like the other exports: a plain download link fails
              // silently in some browsers on HTTPS (seen in WebKit), and errors can be shown here.
              event.preventDefault();
              void downloadCsv(exportHref, `qa-${reportType}.csv`).catch((exportError: unknown) =>
                setError(exportError instanceof Error ? exportError.message : 'The CSV export failed.'));
            }}
          >
            <Download size={15} /> Export CSV
          </a>
        </div>
      </div>

      <section className={`${cardClass} mb-6 p-4 sm:p-5 print:hidden`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="text-indigo-600 dark:text-indigo-300" size={16} />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Report filters</h2>
          </div>
          <button className="text-xs font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-300" type="button" onClick={clearFilters}>
            Clear Filters
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect label="Project" value={draftFilters.project ?? ''} options={report.filter_options.projects.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('project', value)} />
          <FilterSelect label="Module" value={draftFilters.module ?? ''} options={report.filter_options.modules.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('module', value)} />
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Start date</span>
            <input aria-label="Start date" className={inputClass} type="date" value={draftFilters.date_from ?? ''} onChange={(event) => updateDraft('date_from', event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">End date</span>
            <input aria-label="End date" className={inputClass} type="date" value={draftFilters.date_to ?? ''} onChange={(event) => updateDraft('date_to', event.target.value)} />
          </label>
          <FilterSelect label="Test status" value={draftFilters.test_status ?? ''} options={report.filter_options.test_statuses.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('test_status', value)} />
          <FilterSelect
            label="Bug status"
            value={draftFilters.bug_status ?? ''}
            options={[
              { value: 'open', label: 'Open / Reopened' },
              ...report.filter_options.bug_statuses
                .filter((value) => value !== 'Open' && value !== 'Reopened')
                .map((value) => ({ value, label: value })),
            ]}
            onChange={(value) => updateDraft('bug_status', value)}
          />
          <FilterSelect label="Voice suggested status" value={draftFilters.voice_status ?? ''} options={report.filter_options.voice_statuses.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('voice_status', value)} />
          <FilterSelect label="Analysis verification" value={draftFilters.verification_status ?? ''} options={[{ value: 'Verified', label: 'Verified' }, { value: 'Unverified', label: 'Unverified' }]} onChange={(value) => updateDraft('verification_status', value)} />
          <FilterSelect label="Severity" value={draftFilters.severity ?? ''} options={report.filter_options.severities.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('severity', value)} />
          <FilterSelect label="Priority" value={draftFilters.priority ?? ''} options={report.filter_options.priorities.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('priority', value)} />
          <FilterSelect label="Tester / reviewer" value={draftFilters.tester ?? ''} options={report.filter_options.testers.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('tester', value)} />
          <FilterSelect label="Environment" value={draftFilters.environment ?? ''} options={report.filter_options.environments.map((value) => ({ value, label: value }))} onChange={(value) => updateDraft('environment', value)} />
        </div>
        <div className="mt-4 flex justify-end">
          <button className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700" type="button" onClick={applyFilters}>
            Apply Filters
          </button>
        </div>
      </section>

      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
          <span>{error}</span>
          <button className="inline-flex items-center gap-1 font-semibold" onClick={() => setRetry((current) => current + 1)} type="button">
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400" aria-live="polite">
        <p>Generated: {report.generated_at ? formatWorkspaceDate(report.generated_at, snapshot.settings, true) : '—'}</p>
        <p>
          Filters: {Object.entries(report.applied_filters).filter(([, value]) => value).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value}`).join(' · ') || 'None'}
        </p>
      </div>

      {loading ? (
        <div className={`${cardClass} flex min-h-56 items-center justify-center p-8 text-sm text-slate-500`} role="status">
          Loading report data…
        </div>
      ) : !error && (
        <>
          <section aria-label="Test metrics">
            <SectionTitle title="Test cases and execution" description="Current test status uses the latest recorded run. Historical run totals remain separate." />
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {testCards.map((card) => (
                <MetricCard
                  key={card.title}
                  title={card.title}
                  value={typeof card.value === 'number' ? card.value.toLocaleString() : card.value}
                  detail={'detail' in card ? card.detail : undefined}
                  tone={'tone' in card ? card.tone : 'indigo'}
                  onClick={'status' in card ? () => setStatusFilter(card.status ?? '') : undefined}
                />
              ))}
            </div>
          </section>

          <section aria-label="Bug metrics">
            <SectionTitle title="Bug tracking" />
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
              {bugCards.map((card) => (
                <MetricCard
                  key={card.title}
                  title={card.title}
                  value={card.value.toLocaleString()}
                  tone={card.tone ?? 'indigo'}
                  onClick={card.status ? () => {
                    const next = cleanFilters({ ...appliedFilters, bug_status: card.status });
                    setDraftFilters(next);
                    setAppliedFilters(next);
                  } : undefined}
                />
              ))}
            </div>
          </section>

          <section aria-label="Voice analysis metrics">
            <SectionTitle title="Voice agent analyses" description="Unverified AI suggestions are not reported as tester-confirmed results." />
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
              {voiceCards.map((card) => (
                <MetricCard
                  key={card.title}
                  title={card.title}
                  value={card.value.toLocaleString()}
                  tone={card.tone}
                  onClick={card.verification ? () => {
                    const next = cleanFilters({ ...appliedFilters, verification_status: card.verification });
                    setDraftFilters(next);
                    setAppliedFilters(next);
                  } : undefined}
                />
              ))}
            </div>
          </section>

          {summary.total_test_cases === 0 && summary.total_bugs === 0 && summary.total_voice_analyses === 0 && (
            <div className={`${cardClass} mb-6 px-5 py-8 text-center`} role="status">
              <p className="font-semibold text-slate-800 dark:text-slate-100">No QA records match these filters</p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Create or save test cases, executions, bugs, or voice analyses to build these reports.</p>
            </div>
          )}

          <section className="mb-8 grid gap-4 xl:grid-cols-2">
            <ChartPanel title="Test case status distribution" description="Latest status for each active test case." empty={report.test_status_distribution.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie rootTabIndex={-1} data={report.test_status_distribution} dataKey="count" nameKey="label" innerRadius={45} outerRadius={78} paddingAngle={2}>
                    {report.test_status_distribution.map((item, index) => <Cell key={item.label} fill={chartColors[index % chartColors.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Daily test execution trend" description="Historical executions in the selected date and execution filters." empty={report.daily_execution_trend.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.daily_execution_trend}>
                  <CartesianGrid vertical={false} stroke="#e8eaf0" strokeDasharray="4 5" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(value: unknown) => formatWorkspaceDate(String(value), snapshot.settings)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip labelFormatter={(value: unknown) => formatWorkspaceDate(String(value), snapshot.settings)} />
                  <Legend />
                  <Bar dataKey="passed" name="Pass" stackId="runs" fill="#6574e8" />
                  <Bar dataKey="failed" name="Fail" stackId="runs" fill="#e87983" />
                  <Bar dataKey="blocked" name="Blocked" stackId="runs" fill="#f4b740" />
                  <Bar dataKey="utr" name="UTR" stackId="runs" fill="#8b5cf6" />
                  <Bar dataKey="other" name="Other" stackId="runs" fill="#38a3c4" />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Bug severity distribution" empty={report.bug_severity_distribution.every((item) => item.count === 0)}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.bug_severity_distribution}>
                  <CartesianGrid vertical={false} stroke="#e8eaf0" strokeDasharray="4 5" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Bugs" fill="#e87983" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Bug status distribution" empty={report.bug_status_distribution.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.bug_status_distribution}>
                  <CartesianGrid vertical={false} stroke="#e8eaf0" strokeDasharray="4 5" />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Bugs" fill="#6574e8" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Module-wise testing summary" description="Latest result per active test case." empty={report.module_summary.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.module_summary}>
                  <CartesianGrid vertical={false} stroke="#e8eaf0" strokeDasharray="4 5" />
                  <XAxis dataKey="module_name" tick={{ fontSize: 9 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="passed" name="Pass" stackId="module" fill="#6574e8" />
                  <Bar dataKey="failed" name="Fail" stackId="module" fill="#e87983" />
                  <Bar dataKey="blocked" name="Blocked" stackId="module" fill="#f4b740" />
                  <Bar dataKey="not_executed" name="Not Executed" stackId="module" fill="#94a3b8" />
                  <Bar dataKey="utr" name="UTR" stackId="module" fill="#8b5cf6" />
                  <Bar dataKey="other" name="Other" stackId="module" fill="#38a3c4" />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Voice suggested outcomes" description="AI-suggested outcomes are not tester-confirmed results." empty={report.voice_status_distribution.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.voice_status_distribution}>
                  <CartesianGrid vertical={false} stroke="#e8eaf0" strokeDasharray="4 5" />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="AI-suggested analyses" fill="#8b5cf6" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Voice analysis verification" description="Only verified analyses have tester-confirmed outcomes." empty={report.voice_verification_distribution.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.voice_verification_distribution}>
                  <CartesianGrid vertical={false} stroke="#e8eaf0" strokeDasharray="4 5" />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Analyses" fill="#6574e8" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
          </section>

          <section className={`${cardClass} mb-6 overflow-hidden`}>
            <div className="p-5 pb-2 sm:p-6 sm:pb-2">
              <SectionTitle title="Test case execution report" description="Latest execution fields are shown for active cases. Click the Failed test cases card to see only current failures." />
            </div>
            <TestCaseRows rows={report.test_cases} />
          </section>

          <section className={`${cardClass} mb-6 overflow-hidden`}>
            <div className="p-5 pb-2 sm:p-6 sm:pb-2">
              <SectionTitle title="Historical execution records" description="Every run is preserved, including runs for archived cases; this count is separate from latest test-case status." />
            </div>
            <ExecutionRows rows={report.executions} />
          </section>

          <section className={`${cardClass} mb-6 overflow-hidden`}>
            <div className="p-5 pb-2 sm:p-6 sm:pb-2">
              <SectionTitle title="Bug reports" description="Retest history is append-only. Evidence is visible in the local report but excluded from CSV by default." />
            </div>
            <BugRows rows={report.bugs} />
          </section>

          <section className={`${cardClass} mb-6 overflow-hidden`}>
            <div className="p-5 pb-2 sm:p-6 sm:pb-2">
              <SectionTitle title="Voice agent analysis reports" description="The transcript and verbatim evidence excerpts are not included in report data or exports. A suggested status is tester-confirmed only after review." />
            </div>
            <VoiceRows rows={report.voice_analyses} />
          </section>

          <section className={`${cardClass} mb-6 p-5 sm:p-6`}>
            <SectionTitle title="Recent QA activity" />
            <ActivityList items={report.recent_activity} />
          </section>

          <p className="text-center text-[10px] text-slate-600 dark:text-slate-400 print:hidden">
            {exportReport} · Evidence references, raw transcripts, and transcript excerpts are excluded from CSV exports by default.
          </p>
        </>
      )}
    </div>
  );
}
