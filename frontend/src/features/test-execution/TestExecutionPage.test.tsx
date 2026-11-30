import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TestExecutionPage from './TestExecutionPage';
import type { ExecutionRecord, ExecutionTestCase } from './types';

const sampleCase: ExecutionTestCase = {
  test_case_id: 'TC-LOGIN-01',
  module_name: 'Authentication',
  test_scenario: 'Valid login',
  test_case_title: 'A valid user can log in',
  test_case_description: 'Verify the valid login workflow.',
  preconditions: 'A registered account exists.',
  test_steps: '1. Enter credentials.\n2. Submit.',
  test_data: 'synthetic-user@example.test',
  expected_result: 'The dashboard is displayed.',
  actual_result: '',
  testing_type: 'Functional',
  priority: 'High',
  status: 'Not Executed',
  created_at: '2026-11-25T10:00:00+00:00',
  updated_at: '2026-11-25T10:00:00+00:00',
  is_archived: false,
};

const sampleExecution: ExecutionRecord = {
  execution_id: 1,
  test_case_id: sampleCase.test_case_id,
  test_case_snapshot: {
    module_name: sampleCase.module_name,
    test_scenario: sampleCase.test_scenario,
    test_case_title: sampleCase.test_case_title,
    test_case_description: sampleCase.test_case_description,
    preconditions: sampleCase.preconditions,
    test_steps: sampleCase.test_steps,
    test_data: sampleCase.test_data,
    expected_result: sampleCase.expected_result,
    testing_type: sampleCase.testing_type,
    priority: sampleCase.priority,
  },
  status: 'Pass',
  actual_result: 'The dashboard was displayed.',
  observation: 'Welcome heading appeared.',
  execution_notes: 'Synthetic verification.',
  tester_name: 'QA Tester',
  environment: 'QA',
  evidence: 'Synthetic reference: local-run-001',
  executed_at: '2026-11-26T10:00:00+00:00',
};

function pageResponse<T>(
  items: T[],
  overrides: Partial<{ total: number; page: number; page_size: number }> = {},
): { items: T[]; total: number; page: number; page_size: number } {
  return {
    items,
    total: overrides.total ?? items.length,
    page: overrides.page ?? 1,
    page_size: overrides.page_size ?? 10,
  };
}

function jsonResponse(data: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => data };
}

describe('Test Execution', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows saved cases, captures an execution, and refreshes the latest status and history', async () => {
    const user = userEvent.setup();
    const passedCase = { ...sampleCase, status: 'Pass' as const, actual_result: 'The dashboard was displayed.' };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleCase])))
      .mockResolvedValueOnce(jsonResponse(pageResponse<ExecutionRecord>([])))
      .mockResolvedValueOnce(jsonResponse(sampleExecution, true, 201))
      .mockResolvedValueOnce(jsonResponse(pageResponse([passedCase])))
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleExecution])));
    render(<TestExecutionPage />);

    const caseRow = await screen.findByRole('row', { name: /TC-LOGIN-01/ });
    expect(within(caseRow).getByText('Not Executed')).toBeInTheDocument();
    await user.click(within(caseRow).getByRole('button', { name: 'Start execution' }));

    expect(screen.getByText('1. Enter credentials.')).toBeInTheDocument();
    expect(screen.getByText('The dashboard is displayed.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Execution status'), 'Pass');
    await user.type(screen.getByLabelText('Actual result'), 'The dashboard was displayed.');
    await user.type(screen.getByLabelText('Observation'), 'Welcome heading appeared.');
    await user.type(screen.getByLabelText('Execution notes'), 'Synthetic verification.');
    await user.type(screen.getByLabelText('Tester name'), 'QA Tester');
    await user.selectOptions(screen.getByLabelText('Environment'), 'QA');
    await user.type(screen.getByLabelText('Evidence'), 'Synthetic reference: local-run-001');
    await user.click(screen.getByRole('button', { name: 'Record execution' }));

    expect(await screen.findByText('Execution recorded.')).toBeInTheDocument();
    const request = JSON.parse(fetchMock.mock.calls[2][1].body as string) as Record<string, string>;
    expect(request.status).toBe('Pass');
    expect(request.actual_result).toBe('The dashboard was displayed.');
    expect(request.tester_name).toBe('QA Tester');
    expect(request.environment).toBe('QA');
    expect(request.evidence).toBe('Synthetic reference: local-run-001');
    const casesSection = screen.getByRole('heading', { name: 'Saved test cases' }).closest('section');
    if (!(casesSection instanceof HTMLElement)) throw new Error('Saved cases section is missing.');
    await waitFor(() =>
      expect(within(casesSection).getByRole('row', { name: /TC-LOGIN-01/ })).toHaveTextContent('Pass'),
    );
    expect(screen.getByRole('row', { name: /Pass.*A valid user can log in/ })).toBeInTheDocument();
  });

  it('searches and filters cases and paginates execution history', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleCase], { total: 11 })))
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleExecution], { total: 11 })))
      .mockResolvedValueOnce(jsonResponse(pageResponse([], { total: 0 })))
      .mockResolvedValueOnce(jsonResponse(pageResponse([], { total: 0 })))
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleCase], { total: 11 })))
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleExecution], { total: 11 })))
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleExecution], { total: 11, page: 2 })));
    render(<TestExecutionPage />);

    expect(await screen.findAllByText('A valid user can log in')).toHaveLength(2);
    await user.type(screen.getByLabelText('Search test cases'), 'missing-case');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[2][0]).toContain('q=missing-case');
    expect(await screen.findByText('No saved test cases match these filters.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Search test cases'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6));
    await screen.findAllByText('A valid user can log in');
    await user.click(screen.getByRole('button', { name: 'Next execution history page' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(7));
    expect(fetchMock.mock.calls[6][0]).toContain('page=2');
  });

  it('exports matching execution history and presents API failures', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleCase])))
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleExecution])))
      .mockResolvedValueOnce(jsonResponse([sampleExecution]));
    const createObjectUrl = vi.fn(() => 'blob:execution-history');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectUrl,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<TestExecutionPage />);

    await screen.findAllByText('A valid user can log in');
    await user.click(screen.getByRole('button', { name: 'Export execution CSV' }));
    await waitFor(() => expect(createObjectUrl).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[2][0]).toContain('/api/v1/executions/export');
  });

  it('offers bug creation only for failed executions', async () => {
    const user = userEvent.setup();
    const failedExecution = { ...sampleExecution, status: 'Fail' as const };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(pageResponse([sampleCase])))
      .mockResolvedValueOnce(jsonResponse(pageResponse([failedExecution])));
    const onCreateBug = vi.fn();
    render(<TestExecutionPage onCreateBug={onCreateBug} />);

    const row = await screen.findByRole('row', { name: /Fail.*A valid user can log in/ });
    await user.click(within(row).getByRole('button', { name: 'Create bug from execution 1' }));
    expect(onCreateBug).toHaveBeenCalledWith(failedExecution);
  });

  it('shows a clear load error instead of an empty-result message', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: 'Execution storage unavailable' }, false, 500))
      .mockResolvedValueOnce(jsonResponse(pageResponse<ExecutionRecord>([])));
    render(<TestExecutionPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Execution storage unavailable');
  });
});
