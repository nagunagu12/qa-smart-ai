export const VOICE_LANGUAGES = ['English', 'Hindi', 'Hinglish', 'Telugu'] as const;
export const VOICE_STATUSES = ['Pass', 'Fail', 'Partial Pass', 'UTR', 'Needs Review'] as const;
export const VOICE_SEVERITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export const VOICE_PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;

export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];
export type VoiceSuggestedStatus = (typeof VOICE_STATUSES)[number];
export type VoiceSeverity = (typeof VOICE_SEVERITIES)[number];
export type VoicePriority = (typeof VOICE_PRIORITIES)[number];
export type VoiceReviewStatus = 'Unverified' | 'Verified';

export type VoiceAnalysisCall = {
  project_name: string;
  campaign_name: string;
  call_id: string;
  call_date: string;
  call_duration_seconds: number | null;
  language: VoiceLanguage;
  test_scenario: string;
  expected_behavior_or_business_rules: string;
  transcript: string | null;
  additional_qa_notes: string;
  linked_test_case_id: string | null;
};

export type TranscriptEvidence = {
  quote: string;
  timestamp: string | null;
  line_number: number;
};

export type VoiceFinding = {
  finding_id: string;
  title: string;
  description: string;
  evidence_quote: string;
  timestamp: string | null;
  severity: VoiceSeverity | null;
  priority: VoicePriority | null;
  linked_bug_id: string | null;
};

export type VoiceValidationCheck = {
  check_key: string;
  label: string;
  scope: 'In Scope' | 'Not Required' | 'Not Specified';
  outcome: 'Pass' | 'Fail' | 'Partial Pass' | 'UTR' | 'Needs Review' | 'Not Applicable';
  rule_reference: string;
  evidence_quote: string;
};

export type VoiceAnalysisResult = {
  call_summary: string;
  what_happened: string;
  observations: string;
  expected_result: string;
  actual_result: string;
  suggested_status: VoiceSuggestedStatus;
  identified_defects: VoiceFinding[];
  suggested_severity: VoiceSeverity | null;
  suggested_priority: VoicePriority | null;
  transcript_evidence: TranscriptEvidence[];
  missing_information: string[];
  recommendations: string[];
  validation_checks: VoiceValidationCheck[];
};

export type VoiceAnalysisDraft = {
  analysis_id: string;
  call: VoiceAnalysisCall;
  result: VoiceAnalysisResult;
  provider: 'mock' | 'openai-compatible';
  is_mock: boolean;
  review_status: 'Unverified';
};

export type VoiceAnalysisRecord = Omit<VoiceAnalysisDraft, 'review_status'> & {
  review_status: VoiceReviewStatus;
  transcript_saved: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type VoiceAnalysisPage = {
  items: VoiceAnalysisRecord[];
  total: number;
  page: number;
  page_size: number;
};

export type VoiceAnalysisWork = VoiceAnalysisRecord & {
  is_saved: boolean;
};

export type TestCaseOption = {
  test_case_id: string;
  test_case_title: string;
  module_name: string;
};

export function formatTranscriptEvidence(quote: string, timestamp: string | null): string {
  return timestamp && !quote.includes(timestamp) ? `[${timestamp}] ${quote}` : quote;
}
