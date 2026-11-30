import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BugTrackerPage from './BugTrackerPage';
import type { BugDetail, BugPage, BugSummary } from './types';

const sampleBug: BugDetail = {
  bug_id: 'BUG-DEMO-1',
  project_name: 'QA Smart AI',
  module_name: 'Checkout',
  bug_title: 'Checkout total is stale',
  bug_description: 'The displayed total does not change after item removal.',
  preconditions: 'A synthetic cart contains two items.',
  steps_to_reproduce: 'Remove one item.',
  test_data: 'Synthetic two-item cart.',
  expected_result: 'The total updates.',
  actual_result: 'The old total remains.',
  observation: 'Refreshing updates the value.',
  severity: 'High',
  priority: 'P1',
  status: 'Retest',
  reproducibility: 'Not Verified',
  environment: 'QA',
  evidence: 'Synthetic reference: BUG-DEMO-1',
  business_impact: 'A user may see an incorrect total.',
  load_id: '',
  campaign_id: '',
  linked_test_case_id: null,
  linked_execution_id: null,
  reported_by: 'QA Tester',
  assigned_to: 'QA Team',
  resolution_notes: '',
  source_analysis_id: null,
  source_finding_id: null,
  retest_result: null,
  created_at: '2026-11-25T10:00:00+00:00',
  updated_at: '2026-11-25T10:00:00+00:00',
  is_archived: false,
  status_history: [
    { event_id: 1, previous_status: null, to_status: 'Open', changed_at: '2026-11-25T10:00:00+00:00', changed_by: 'QA Tester', notes: 'Created.' },
    { event_id: 2, previous_status: 'Fixed', to_status: 'Retest', changed_at: '2026-11-25T10:00:00+00:00', changed_by: 'QA Tester', notes: 'Ready to retest.' },
  ],
  retests: [],
  execution_links: [],
};

const sampleSummary: BugSummary = {
  total_bugs: 1,
  open_bugs: 0,
  in_progress_bugs: 1,
  closed_bugs: 0,
};

function listResponse(items: BugDetail[], total = items.length): BugPage {
  return { items, total, page: 1, page_size: 10 };
}

function jsonResponse(data: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => data };
}

describe('Bug Tracker', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let confirmMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    confirmMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('confirm', confirmMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads real summary and bug records, supports editing and filtering', async () => {
    const user = userEvent.setup();
    const updatedBug = { ...sampleBug, bug_title: 'Updated checkout total title' };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleBug])))
      .mockResolvedValueOnce(jsonResponse(sampleSummary))
      .mockResolvedValueOnce(jsonResponse(sampleBug))
      .mockResolvedValueOnce(jsonResponse(updatedBug))
      .mockResolvedValueOnce(jsonResponse(listResponse([updatedBug])))
      .mockResolvedValueOnce(jsonResponse(sampleSummary))
      .mockResolvedValueOnce(jsonResponse(listResponse([], 0)))
      .mockResolvedValueOnce(jsonResponse(sampleSummary));
    render(<BugTrackerPage />);

    const row = await screen.findByRole('row', { name: /BUG-DEMO-1/ });
    expect(within(row).getByText('Checkout total is stale')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Bug summary' })).getByText('Total Bugs')).toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Edit BUG-DEMO-1' }));
    const titleField = await screen.findByRole('textbox', { name: 'Bug title' });
    await user.clear(titleField);
    await user.type(titleField, 'Updated checkout total title');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('BUG-DEMO-1 updated.')).toBeInTheDocument();
    const updateCall = fetchMock.mock.calls.find((call) => call[1]?.method === 'PUT');
    expect(updateCall?.[0]).toContain('/api/v1/bugs/BUG-DEMO-1');
    expect(JSON.parse(updateCall?.[1].body as string).bug_title).toBe('Updated checkout total title');

    await user.type(screen.getByLabelText('Search bugs'), 'missing');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(8));
    expect(fetchMock.mock.calls[6][0]).toContain('q=missing');
    expect(await screen.findByText('No bugs match these filters. Create one or save a report from the AI Bug Report Generator.')).toBeInTheDocument();
  });

  it('creates a manual bug and preserves passing retest evidence before closure', async () => {
    const user = userEvent.setup();
    const openBug = { ...sampleBug, status: 'Open' as const };
    const retestedBug = {
      ...sampleBug,
      retest_result: 'Pass' as const,
      retests: [{
        retest_id: 1,
        bug_id: sampleBug.bug_id,
        result: 'Pass' as const,
        actual_result: 'Synthetic retest passed.',
        observation: '',
        tester_name: 'QA Tester',
        environment: 'QA' as const,
        evidence: 'Synthetic evidence: RETEST-PASS',
        linked_test_case_id: null,
        linked_execution_id: null,
        created_at: '2026-11-26T10:00:00+00:00',
      }],
    };
    const closedBug = { ...retestedBug, status: 'Closed' as const };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([])))
      .mockResolvedValueOnce(jsonResponse({ ...sampleSummary, total_bugs: 0 }))
      .mockResolvedValueOnce(jsonResponse({ ...openBug, bug_id: 'BUG-NEW-1' }, true, 201))
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleBug])))
      .mockResolvedValueOnce(jsonResponse({ ...sampleSummary, total_bugs: 1, open_bugs: 1 }))
      .mockResolvedValueOnce(jsonResponse(sampleBug))
      .mockResolvedValueOnce(jsonResponse(retestedBug, true, 201))
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleBug])))
      .mockResolvedValueOnce(jsonResponse(sampleSummary))
      .mockResolvedValueOnce(jsonResponse(closedBug))
      .mockResolvedValueOnce(jsonResponse(listResponse([{ ...closedBug }])))
      .mockResolvedValueOnce(jsonResponse({ ...sampleSummary, closed_bugs: 1, in_progress_bugs: 0 }));
    render(<BugTrackerPage />);

    await user.click(await screen.findByRole('button', { name: 'New Bug' }));
    await user.type(screen.getByLabelText('Module name'), 'Checkout');
    await user.type(screen.getByLabelText('Bug title'), 'Synthetic defect');
    await user.type(screen.getByLabelText('Bug description'), 'A synthetic defect was found.');
    await user.click(screen.getByRole('button', { name: 'Save Bug Report' }));
    expect(await screen.findByText('BUG-NEW-1 saved.')).toBeInTheDocument();
    const createCall = fetchMock.mock.calls.find((call) => call[1]?.method === 'POST' && String(call[0]).endsWith('/manual'));
    expect(JSON.parse(createCall?.[1].body as string).status).toBe('Open');

    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await user.click(screen.getByRole('button', { name: 'View BUG-DEMO-1' }));
    await screen.findByRole('dialog', { name: /BUG-DEMO-1/ });
    await user.click(screen.getByRole('button', { name: 'Record retest' }));
    await user.type(screen.getByLabelText('Retest actual result'), 'Synthetic retest passed.');
    await user.type(screen.getByLabelText('Retest tester name'), 'QA Tester');
    await user.type(screen.getByLabelText('Retest evidence'), 'Synthetic evidence: RETEST-PASS');
    await user.click(screen.getByRole('button', { name: 'Save retest' }));
    expect(await screen.findByText('Retest recorded.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Next bug status'), 'Closed');
    await user.click(screen.getByRole('button', { name: 'Update status' }));
    expect(await screen.findByText('BUG-DEMO-1 moved to Closed.')).toBeInTheDocument();
    const retestCall = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/retests'));
    expect(JSON.parse(retestCall?.[1].body as string).evidence).toContain('RETEST-PASS');
  });

  it('prefills a bug from a failed execution with its real evidence and linked IDs', async () => {
    const user = userEvent.setup();
    const execution = {
      execution_id: 22,
      test_case_id: 'TC-CHECKOUT-03',
      test_case_snapshot: {
        module_name: 'Checkout',
        test_scenario: 'Remove item',
        test_case_title: 'Cart total recalculates',
        test_case_description: 'Verify the total.',
        preconditions: 'Two items are in the cart.',
        test_steps: 'Remove an item.',
        test_data: 'Synthetic two-item cart.',
        expected_result: 'The total changes.',
        testing_type: 'Functional',
        priority: 'High',
      },
      status: 'Fail',
      actual_result: 'The previous total remains.',
      observation: 'The value changes only after refresh.',
      execution_notes: '',
      tester_name: 'QA Tester',
      environment: 'QA',
      evidence: 'Synthetic execution reference: EXEC-22',
      executed_at: '2026-11-25T10:00:00+00:00',
    } as const;
    const prefilled = {
      ...sampleBug,
      bug_id: 'BUG-PREFILL',
      module_name: 'Checkout',
      bug_title: 'Failed execution 22: Cart total recalculates',
      linked_test_case_id: 'TC-CHECKOUT-03',
      linked_execution_id: 22,
      actual_result: 'The previous total remains.',
      evidence: 'Synthetic execution reference: EXEC-22',
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([])))
      .mockResolvedValueOnce(jsonResponse({ ...sampleSummary, total_bugs: 0 }))
      .mockResolvedValueOnce(jsonResponse(prefilled, true, 201))
      .mockResolvedValueOnce(jsonResponse(listResponse([prefilled])))
      .mockResolvedValueOnce(jsonResponse(sampleSummary));
    render(<BugTrackerPage prefillExecution={execution} />);

    expect(await screen.findByDisplayValue('Failed execution 22: Cart total recalculates')).toBeInTheDocument();
    expect(screen.getByDisplayValue('22')).toBeInTheDocument();
    expect(screen.getByDisplayValue('TC-CHECKOUT-03')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Synthetic execution reference: EXEC-22')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save Bug Report' }));
    expect(await screen.findByText('BUG-PREFILL saved.')).toBeInTheDocument();
    const createCall = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/manual'));
    expect(JSON.parse(createCall?.[1].body as string).linked_execution_id).toBe(22);
  });

  it('exports the selected filtered bug records to CSV', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleBug])))
      .mockResolvedValueOnce(jsonResponse(sampleSummary))
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleBug])))
      .mockResolvedValueOnce(jsonResponse(sampleSummary))
      .mockResolvedValueOnce(jsonResponse([sampleBug]));
    const createObjectUrl = vi.fn(() => 'blob:bug-report');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectUrl,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<BugTrackerPage />);

    await screen.findByRole('row', { name: /BUG-DEMO-1/ });
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'Retest');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() => expect(createObjectUrl).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[4][0]).toContain('/api/v1/bugs/export');
    expect(fetchMock.mock.calls[4][0]).toContain('status=Retest');
    expect(clickSpy).toHaveBeenCalledOnce();
  });
});
