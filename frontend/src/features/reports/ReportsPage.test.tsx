import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReportsPage from './ReportsPage';

const baseReport = {
  generated_at: '2025-01-02T00:00:00Z',
  applied_filters: {},
  summary: {
    total_test_cases: 2,
    passed_tests: 1,
    failed_tests: 1,
    blocked_tests: 0,
    not_executed_tests: 0,
    utr_tests: 0,
    other_test_statuses: {},
    total_executions: 3,
    pass_rate: 50,
    execution_coverage: 100,
    total_bugs: 0,
    open_bugs: 0,
    in_progress_bugs: 0,
    closed_bugs: 0,
    total_voice_analyses: 0,
    verified_analyses: 0,
    unverified_analyses: 0,
  },
  test_status_distribution: [{ label: 'Pass', count: 1 }, { label: 'Fail', count: 1 }],
  daily_execution_trend: [],
  bug_severity_distribution: [],
  bug_status_distribution: [],
  module_summary: [],
  voice_status_distribution: [],
  voice_verification_distribution: [],
  recent_activity: [],
  filter_options: {
    projects: [],
    modules: ['Checkout'],
    test_statuses: ['Pass', 'Fail'],
    bug_statuses: [],
    voice_statuses: [],
    severities: [],
    priorities: [],
    testers: [],
    environments: [],
  },
  test_cases: [
    {
      test_case_id: 'TC-101',
      module_name: 'Checkout',
      test_case_title: 'Successful payment',
      expected_result: 'Order is placed',
      actual_result: 'Order is placed',
      status: 'Pass',
      tester_name: 'QA',
      environment: 'QA',
      executed_at: '2025-01-02T00:00:00Z',
      evidence: '',
      execution_count: 2,
    },
    {
      test_case_id: 'TC-102',
      module_name: 'Checkout',
      test_case_title: 'Declined payment',
      expected_result: 'Error is displayed',
      actual_result: 'No error is displayed',
      status: 'Fail',
      tester_name: 'QA',
      environment: 'QA',
      executed_at: '2025-01-02T00:00:00Z',
      evidence: '',
      execution_count: 1,
    },
  ],
  executions: [],
  bugs: [],
  voice_analyses: [],
};

function jsonResponse(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

describe('ReportsPage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('loads a failed-test drilldown and keeps the selected filter in the CSV export', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const isFailedDrilldown = url.searchParams.get('test_status') === 'Fail';
      const result = {
        ...baseReport,
        applied_filters: { test_status: isFailedDrilldown ? 'Fail' : null },
        test_cases: isFailedDrilldown
          ? baseReport.test_cases.filter((row) => row.status === 'Fail')
          : baseReport.test_cases,
        summary: {
          ...baseReport.summary,
          total_test_cases: isFailedDrilldown ? 1 : 2,
          passed_tests: isFailedDrilldown ? 0 : 1,
          failed_tests: isFailedDrilldown ? 1 : 1,
        },
      };
      return jsonResponse(result);
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(<ReportsPage initialFilters={{ test_status: 'Fail' }} />);

    expect(await screen.findByText('TC-102')).toBeInTheDocument();
    expect(screen.queryByText('TC-101')).not.toBeInTheDocument();
    expect(screen.getByText('Failed test cases')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /export csv: consolidated qa summary/i }))
      .toHaveAttribute('href', expect.stringContaining('test_status=Fail'));

    await user.click(screen.getByRole('button', { name: /passed test cases/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('test_status=Pass'),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
  });

  it('exports CSV through the API with the session and saves it under the server filename', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).includes('/export.csv')) {
        return new Response('metric,value\nTotal,2\n', {
          status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="qa-summary.csv"' } });
      }
      return jsonResponse(baseReport);
    });
    vi.stubGlobal('fetch', fetchMock);
    const createObjectURL = vi.fn(() => 'blob:synthetic');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download);
    });
    const user = userEvent.setup();
    render(<ReportsPage />);
    await screen.findByText('TC-101');
    await user.click(screen.getByRole('link', { name: /export csv: consolidated qa summary/i }));
    await waitFor(() => expect(clicked).toEqual(['qa-summary.csv']));
    const exportCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/export.csv'));
    expect(exportCall?.[1]).toEqual(expect.objectContaining({ credentials: 'include' }));
    expect(createObjectURL).toHaveBeenCalled();
    click.mockRestore();
  });

  it('shows an explicit loading error instead of presenting empty metrics', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ detail: 'Reports temporarily unavailable.' }),
      } as Response)
      .mockResolvedValueOnce(jsonResponse(baseReport));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    render(<ReportsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/reports temporarily unavailable/i);
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('TC-101')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('distinguishes unverified voice suggestions from tester-confirmed results', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      ...baseReport,
      summary: {
        ...baseReport.summary,
        total_test_cases: 0,
        total_voice_analyses: 2,
        unverified_analyses: 1,
        verified_analyses: 1,
      },
      test_status_distribution: [],
      test_cases: [],
      voice_analyses: [
        {
          analysis_id: 'analysis-unverified',
          project_name: 'Synthetic Project',
          campaign_name: 'Synthetic Campaign',
          call_id: 'CALL-UNVERIFIED',
          call_date: '2025-01-02',
          suggested_status: 'Fail',
          tester_confirmed_status: null,
          observations: 'Synthetic observation.',
          identified_defects: [],
          severity: 'Medium',
          priority: 'P2',
          review_status: 'Unverified',
          reviewed_by: null,
        },
        {
          analysis_id: 'analysis-verified',
          project_name: 'Synthetic Project',
          campaign_name: 'Synthetic Campaign',
          call_id: 'CALL-VERIFIED',
          call_date: '2025-01-02',
          suggested_status: 'Pass',
          tester_confirmed_status: 'Pass',
          observations: 'Reviewed synthetic observation.',
          identified_defects: [],
          severity: null,
          priority: null,
          review_status: 'Verified',
          reviewed_by: 'Synthetic Tester',
        },
      ],
    })));

    render(<ReportsPage />);

    expect(await screen.findByText('CALL-UNVERIFIED')).toBeInTheDocument();
    expect(screen.getByText('CALL-VERIFIED')).toBeInTheDocument();
    expect(screen.getByText('Not confirmed')).toBeInTheDocument();
    expect(screen.getByText('Reviewed synthetic observation.')).toBeInTheDocument();
  });

  it('shows a meaningful empty-database state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      ...baseReport,
      summary: {
        ...baseReport.summary,
        total_test_cases: 0,
        passed_tests: 0,
        failed_tests: 0,
        total_executions: 0,
        total_bugs: 0,
        total_voice_analyses: 0,
      },
      test_status_distribution: [],
      daily_execution_trend: [],
      bug_severity_distribution: [],
      bug_status_distribution: [],
      module_summary: [],
      voice_status_distribution: [],
      voice_verification_distribution: [],
      test_cases: [],
      executions: [],
      bugs: [],
      voice_analyses: [],
    })));

    render(<ReportsPage />);

    expect(await screen.findByText('No QA records match these filters')).toBeInTheDocument();
    expect(screen.getAllByText('No records match these filters.').length).toBeGreaterThan(0);
  });
});
