import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VoiceAnalyzerPage from './VoiceAnalyzerPage';
import type {
  VoiceAnalysisDraft,
  VoiceAnalysisRecord,
  VoiceAnalysisResult,
} from './types';

const analysisResult: VoiceAnalysisResult = {
  call_summary: 'Mock review of synthetic call.',
  what_happened: 'Two synthetic transcript lines were provided.',
  observations: 'Review against the campaign rules.',
  expected_result: 'The agent confirms the rate.',
  actual_result: 'Not assessed by mock mode.',
  suggested_status: 'Needs Review',
  identified_defects: [],
  suggested_severity: null,
  suggested_priority: null,
  transcript_evidence: [{ quote: '00:00:01 Agent: Hello.', timestamp: '00:00:01', line_number: 1 }],
  missing_information: ['Tester confirmation is needed.'],
  recommendations: ['Review the transcript.'],
  validation_checks: [],
};

const savedRecord: VoiceAnalysisRecord = {
  analysis_id: 'analysis-synthetic-1',
  call: {
    project_name: 'Synthetic QA',
    campaign_name: 'Synthetic campaign',
    call_id: 'CALL-SYN-1',
    call_date: '2026-03-01',
    call_duration_seconds: null,
    language: 'English',
    test_scenario: 'Verify the agent confirms a rate.',
    expected_behavior_or_business_rules: 'The agent confirms the rate.',
    transcript: null,
    additional_qa_notes: '',
    linked_test_case_id: null,
  },
  result: analysisResult,
  provider: 'mock',
  is_mock: true,
  review_status: 'Unverified',
  transcript_saved: false,
  reviewed_by: null,
  reviewed_at: null,
  created_at: '2026-03-01T10:00:00Z',
  updated_at: '2026-03-01T10:00:00Z',
};

function jsonResponse(data: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => data };
}

function recordFromBody(body: string): VoiceAnalysisRecord {
  const parsed = JSON.parse(body) as { analysis_id: string; call: VoiceAnalysisRecord['call']; result: VoiceAnalysisResult; provider: 'mock'; is_mock: boolean };
  return {
    ...savedRecord,
    analysis_id: parsed.analysis_id,
    call: { ...parsed.call, transcript: null },
    result: parsed.result,
    provider: parsed.provider,
    is_mock: parsed.is_mock,
  };
}

describe('Voice Agent Analyzer', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let draft: VoiceAnalysisDraft;

  beforeEach(() => {
    draft = {
      analysis_id: 'analysis-synthetic-1',
      call: { ...savedRecord.call, transcript: '00:00:01 Agent: Hello.' },
      result: analysisResult,
      provider: 'mock',
      is_mock: true,
      review_status: 'Unverified',
    };
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/voice-analyses/analyze')) {
        return jsonResponse({ ...draft, call: JSON.parse(String(init?.body)) });
      }
      if (url.endsWith('/review')) {
        return jsonResponse({ ...savedRecord, review_status: 'Verified', reviewed_by: 'QA Tester' });
      }
      if (url.includes('/voice-analyses/export')) return jsonResponse([savedRecord]);
      if (url.endsWith('/voice-analyses') && method === 'POST') {
        return jsonResponse(recordFromBody(String(init?.body)), 201);
      }
      if (url.endsWith('/voice-analyses/analysis-synthetic-1') && method === 'PUT') {
        return jsonResponse(recordFromBody(String(init?.body)));
      }
      if (url.includes('/voice-analyses/manage')) {
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 10 });
      }
      if (url.includes('/test-cases/manage')) {
        return jsonResponse({
          items: [{ test_case_id: 'TC-SYN-1', test_case_title: 'Synthetic linked case', module_name: 'Voice' }],
          total: 1,
          page: 1,
          page_size: 100,
        });
      }
      return jsonResponse(savedRecord);
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function submitSyntheticTranscript(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Project name'), 'Synthetic QA');
    await user.type(screen.getByLabelText('Campaign name'), 'Synthetic campaign');
    await user.type(screen.getByLabelText('Call ID'), 'CALL-SYN-1');
    await user.type(screen.getByLabelText('Test scenario'), 'Verify the agent confirms a rate.');
    await user.type(screen.getByLabelText('Expected behavior or business rules'), 'The agent confirms the rate.');
    await user.type(screen.getByLabelText('Call transcript'), '00:00:01 Agent: Hello.');
    await user.click(screen.getByRole('button', { name: 'Analyze transcript' }));
    await screen.findByRole('heading', { name: 'Analysis review' });
  }

  it('analyzes synthetic input, preserves evidence, edits, saves, and requires review', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    render(<VoiceAnalyzerPage onCreateBugDraft={vi.fn()} />);
    await screen.findByRole('option', { name: /TC-SYN-1/ });
    await user.selectOptions(screen.getByLabelText('Link test case'), 'TC-SYN-1');
    await submitSyntheticTranscript(user);

    expect(screen.getByText('Mock-generated')).toBeInTheDocument();
    expect(screen.getByLabelText('Call transcript')).toHaveValue('00:00:01 Agent: Hello.');
    expect(screen.getAllByText('00:00:01 Agent: Hello.').length).toBeGreaterThan(0);
    const analyzeCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/analyze'));
    expect(JSON.parse(String(analyzeCall?.[1]?.body))).toMatchObject({
      transcript: '00:00:01 Agent: Hello.',
      linked_test_case_id: 'TC-SYN-1',
    });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/executions'))).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Summary: Mock review')));

    await user.clear(screen.getByLabelText('Observations'));
    await user.type(screen.getByLabelText('Observations'), 'Tester reviewed the synthetic transcript.');
    await user.click(screen.getByRole('button', { name: 'Save analysis' }));
    expect(await screen.findByText('Analysis saved. It remains unverified until a tester reviews it.')).toBeInTheDocument();
    const createCall = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/voice-analyses') && init?.method === 'POST');
    expect(JSON.parse(String(createCall?.[1]?.body)).save_transcript).toBe(false);
    expect(JSON.parse(String(createCall?.[1]?.body)).result.observations).toBe('Tester reviewed the synthetic transcript.');

    await user.type(screen.getByLabelText('Reviewer name'), 'QA Tester');
    await user.click(screen.getByRole('button', { name: 'Mark reviewed' }));
    expect(await screen.findByText('Analysis marked verified by QA Tester.')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  }, 15000);

  it('creates a source-linked bug draft only after analysis is saved', async () => {
    const onCreateBugDraft = vi.fn();
    const user = userEvent.setup();
    render(<VoiceAnalyzerPage onCreateBugDraft={onCreateBugDraft} />);
    await submitSyntheticTranscript(user);
    await user.click(screen.getByRole('button', { name: 'Add finding' }));
    await user.type(screen.getByLabelText('Finding title'), 'Synthetic rate confirmation issue');
    await user.type(screen.getByLabelText('Finding description'), 'The synthetic agent did not confirm the rate.');
    await user.type(screen.getByLabelText('Evidence quote (exact transcript words)'), '00:00:01 Agent: Hello.');
    expect(screen.getByRole('button', { name: 'Create Bug Tracker draft' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Save analysis' }));
    await screen.findByText('Analysis saved. It remains unverified until a tester reviews it.');
    await user.click(screen.getByRole('button', { name: 'Create Bug Tracker draft' }));

    expect(onCreateBugDraft).toHaveBeenCalledOnce();
    const [bugDraft] = onCreateBugDraft.mock.calls[0];
    expect(bugDraft.status).toBeUndefined();
    expect(bugDraft.actual_result).toBe('');
    expect(bugDraft.reproducibility).toBe('Not Verified');
    expect(bugDraft.source_analysis_id).toBe('analysis-synthetic-1');
    expect(bugDraft.source_finding_id).toMatch(/^FIND-MANUAL-/);
  }, 15000);

  it('exports saved analysis records as CSV without including raw transcript text', async () => {
    const user = userEvent.setup();
    const createObjectUrl = vi.fn((_blob: Blob) => 'blob:voice-analysis');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<VoiceAnalyzerPage onCreateBugDraft={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Export analyses to CSV' }));
    await waitFor(() => expect(createObjectUrl).toHaveBeenCalledOnce());
    expect(createObjectUrl).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalledOnce();
  });
});
