import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TestCasesPage from './TestCasesPage';
import type { ManagedTestCase } from './types';

const sampleCase: ManagedTestCase = {
  test_case_id: 'TC-LOGIN-01',
  module_name: 'Authentication',
  test_scenario: 'Valid login',
  test_case_title: 'A valid user can log in',
  test_case_description: 'Verify the valid login workflow.',
  preconditions: 'A registered account exists.',
  test_steps: '1. Enter credentials.\n2. Submit.',
  test_data: 'user@example.test',
  expected_result: 'The dashboard is displayed.',
  actual_result: '',
  testing_type: 'Positive',
  priority: 'High',
  status: 'Not Executed',
  created_at: '2026-11-25T10:00:00+00:00',
  updated_at: '2026-11-25T10:00:00+00:00',
  is_archived: false,
};

function listResponse(
  items: ManagedTestCase[],
  overrides: Partial<{ total: number; page: number; page_size: number }> = {},
) {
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

describe('Test Cases Management', () => {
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

  it('lists saved AI cases and supports search, filters, and pagination', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleCase], { total: 11 })))
      .mockResolvedValueOnce(jsonResponse(listResponse([], { total: 0 })))
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleCase], { total: 11 })))
      .mockResolvedValueOnce(
        jsonResponse(listResponse([sampleCase], { total: 11, page: 2 })),
      );
    render(<TestCasesPage />);

    expect(await screen.findByText('A valid user can log in')).toBeInTheDocument();
    expect(screen.getByText('TC-LOGIN-01')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /TC-LOGIN-01/ })).getByText('Positive')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /TC-LOGIN-01/ })).getByText('Not Executed')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Search test cases'), 'no-such-case');
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(fetchMock.mock.calls[1][0]).toContain('q=no-such-case');
    expect(await screen.findByText('No test cases match your search.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Search test cases'));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
    expect(await screen.findByText('A valid user can log in')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });
    expect(fetchMock.mock.calls[3][0]).toContain('page=2');
  });

  it('creates and edits test cases while keeping execution fields protected', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([])))
      .mockResolvedValueOnce(jsonResponse(sampleCase, true, 201))
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleCase])))
      .mockResolvedValueOnce(
        jsonResponse({ ...sampleCase, test_case_title: 'Reviewed login case' }),
      )
      .mockResolvedValueOnce(
        jsonResponse(listResponse([{ ...sampleCase, test_case_title: 'Reviewed login case' }])),
      );
    render(<TestCasesPage />);

    await user.click(await screen.findByRole('button', { name: 'Create test case' }));
    await user.type(screen.getByLabelText('Test Case ID'), 'TC-LOGIN-01');
    await user.type(screen.getByLabelText('Module Name'), 'Authentication');
    await user.type(screen.getByLabelText('Test Scenario'), 'Valid login');
    await user.type(screen.getByLabelText('Test Case Title'), 'A valid user can log in');
    await user.type(screen.getByLabelText('Test Case Description'), 'Verify the valid login workflow.');
    await user.type(screen.getByLabelText('Preconditions'), 'A registered account exists.');
    await user.type(screen.getByLabelText('Test Steps'), '1. Enter credentials.\n2. Submit.');
    await user.type(screen.getByLabelText('Test Data'), 'user@example.test');
    await user.type(screen.getByLabelText('Expected Result'), 'The dashboard is displayed.');
    await user.selectOptions(screen.getByLabelText('Testing Type'), 'Positive');
    await user.selectOptions(screen.getByLabelText('Priority'), 'High');
    await user.click(screen.getByRole('button', { name: 'Save test case' }));

    expect(await screen.findByText('Test case created.')).toBeInTheDocument();
    const createPayload = JSON.parse(fetchMock.mock.calls[1][1].body as string) as ManagedTestCase;
    expect(createPayload.actual_result).toBe('');
    expect(createPayload.status).toBe('Not Executed');
    expect(createPayload.test_case_id).toBe('TC-LOGIN-01');

    await user.click(await screen.findByRole('button', { name: 'Edit TC-LOGIN-01' }));
    const editTitle = screen.getByLabelText('Test Case Title');
    await user.clear(editTitle);
    await user.type(editTitle, 'Reviewed login case');
    expect(screen.getByLabelText('Actual Result')).toBeDisabled();
    expect(screen.getByLabelText('Status')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save test case' }));

    expect(await screen.findByText('Test case updated.')).toBeInTheDocument();
    const updatePayload = JSON.parse(fetchMock.mock.calls[3][1].body as string) as ManagedTestCase;
    expect(updatePayload.test_case_title).toBe('Reviewed login case');
    expect(updatePayload.actual_result).toBe('');
    expect(updatePayload.status).toBe('Not Executed');
  }, 10000);

  it('shows details, archives with confirmation, and restores archived cases', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleCase])))
      .mockResolvedValueOnce(jsonResponse(sampleCase))
      .mockResolvedValueOnce(jsonResponse(null, true, 204))
      .mockResolvedValueOnce(jsonResponse(listResponse([])))
      .mockResolvedValueOnce(jsonResponse(listResponse([{ ...sampleCase, is_archived: true }])))
      .mockResolvedValueOnce(jsonResponse(null, true, 204))
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleCase])));
    render(<TestCasesPage />);

    await user.click(await screen.findByRole('button', { name: 'View TC-LOGIN-01' }));
    expect(await screen.findByRole('heading', { name: 'A valid user can log in' })).toBeInTheDocument();
    expect(screen.getByText('Verify the valid login workflow.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close details' }));

    await user.click(screen.getByRole('button', { name: 'Archive TC-LOGIN-01' }));
    expect(confirmMock).toHaveBeenCalledOnce();
    expect(await screen.findByText('Test case archived.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show archived test cases' }));
    expect(await screen.findByRole('button', { name: 'Restore TC-LOGIN-01' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore TC-LOGIN-01' }));
    expect(await screen.findByText('Test case restored.')).toBeInTheDocument();
  });

  it('does not archive when the user cancels and exports the filtered list', async () => {
    const user = userEvent.setup();
    confirmMock.mockReturnValue(false);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(listResponse([sampleCase])))
      .mockResolvedValueOnce(jsonResponse([sampleCase]));
    const createObjectUrl = vi.fn(() => 'blob:test-cases');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectUrl,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<TestCasesPage />);

    await screen.findByText('A valid user can log in');
    await user.click(screen.getByRole('button', { name: 'Archive TC-LOGIN-01' }));
    expect(confirmMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  it('closes the create form and details dialog with the Escape key', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(jsonResponse(listResponse([sampleCase])));
    render(<TestCasesPage />);

    expect(await screen.findByText('A valid user can log in')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create test case' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'View TC-LOGIN-01' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows a clear error if loading saved cases fails', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: 'Storage unavailable' }, false, 500),
    );
    render(<TestCasesPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Storage unavailable');
  });
});
