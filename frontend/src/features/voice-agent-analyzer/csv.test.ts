import { describe, expect, it } from 'vitest';
import { serializeVoiceAnalysesCsv } from './csv';
import type { VoiceAnalysisRecord } from './types';

describe('voice analysis CSV', () => {
  it('exports analysis fields and evidence without the retained raw transcript', () => {
    const record: VoiceAnalysisRecord = {
      analysis_id: 'analysis-synthetic-1',
      call: {
        project_name: 'Synthetic QA',
        campaign_name: 'Synthetic campaign',
        call_id: 'CALL-SYN-1',
        call_date: '2026-03-01',
        call_duration_seconds: null,
        language: 'Hinglish',
        test_scenario: 'Synthetic scenario',
        expected_behavior_or_business_rules: 'Synthetic rule',
        transcript: 'RAW ORIGINAL TRANSCRIPT SHOULD NOT EXPORT',
        additional_qa_notes: '',
        linked_test_case_id: null,
      },
      result: {
        call_summary: 'Synthetic summary',
        what_happened: 'Synthetic event',
        observations: 'Review required',
        expected_result: 'Synthetic expected result',
        actual_result: 'Not assessed',
        suggested_status: 'Needs Review',
        identified_defects: [],
        suggested_severity: null,
        suggested_priority: null,
        transcript_evidence: [{ quote: 'Quoted evidence', timestamp: '00:01', line_number: 1 }],
        missing_information: [],
        recommendations: [],
        validation_checks: [],
      },
      provider: 'mock',
      is_mock: true,
      review_status: 'Unverified',
      transcript_saved: true,
      reviewed_by: null,
      reviewed_at: null,
      created_at: '2026-03-01T10:00:00Z',
      updated_at: '2026-03-01T10:00:00Z',
    };

    const csv = serializeVoiceAnalysesCsv([record]);
    expect(csv).toContain('Synthetic campaign');
    expect(csv).toContain('[00:01] Quoted evidence');
    expect(csv).not.toContain('RAW ORIGINAL TRANSCRIPT SHOULD NOT EXPORT');
  });
});
