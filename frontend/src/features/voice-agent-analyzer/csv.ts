import { serializeCsv } from '../../lib/csv';
import { formatTranscriptEvidence } from './types';
import type { VoiceAnalysisRecord } from './types';

export function serializeVoiceAnalysesCsv(
  records: VoiceAnalysisRecord[],
  excludeSensitiveFields = false,
): string {
  const headers = [
    'Analysis ID',
    'Project',
    'Campaign',
    'Call ID',
    'Call Date',
    'Language',
    'Summary',
    'Observations',
    'Expected Result',
    'Actual Result',
    'Suggested Status',
    'Review Status',
    'Identified Defects',
    'Transcript Evidence',
    'Missing Information',
    'Recommendations',
  ];
  return serializeCsv(
    headers,
    records.map(({ analysis_id, call, result, review_status }) => [
      analysis_id,
      call.project_name,
      call.campaign_name,
      call.call_id,
      call.call_date,
      call.language,
      result.call_summary,
      result.observations,
      result.expected_result,
      result.actual_result,
      result.suggested_status,
      review_status,
      result.identified_defects.map((finding) => `${finding.finding_id}: ${finding.title}`).join('; '),
      result.transcript_evidence.map((evidence) => formatTranscriptEvidence(evidence.quote, evidence.timestamp)).join('; '),
      result.missing_information.join('; '),
      result.recommendations.join('; '),
    ]),
    excludeSensitiveFields,
  );
}
