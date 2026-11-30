import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Download,
  LoaderCircle,
  Plus,
  Save,
  Search,
  Sparkles,
} from 'lucide-react';
import { apiFetch, apiBaseUrl, responseError } from '../../lib/api';
import { serializeVoiceAnalysesCsv } from './csv';
import { useSettings } from '../settings/settings-context';
import type { WorkspaceSettings } from '../settings/settings-context';
import type { BugDraft } from '../bug-tracker/types';
import { formatTranscriptEvidence } from './types';
import { useAuth } from '../auth/auth-context';
import {
  VOICE_LANGUAGES,
  VOICE_PRIORITIES,
  VOICE_SEVERITIES,
  VOICE_STATUSES,
} from './types';
import type {
  TestCaseOption,
  VoiceAnalysisCall,
  VoiceAnalysisDraft,
  VoiceAnalysisPage as VoiceAnalysisPageResponse,
  VoiceAnalysisRecord,
  VoiceAnalysisResult,
  VoiceAnalysisWork,
  VoiceFinding,
} from './types';

const pageSize = 10;
const cardClass = 'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/10';

const initialCall: VoiceAnalysisCall = {
  project_name: '',
  campaign_name: '',
  call_id: '',
  call_date: new Date().toISOString().slice(0, 10),
  call_duration_seconds: null,
  language: 'English',
  test_scenario: '',
  expected_behavior_or_business_rules: '',
  transcript: '',
  additional_qa_notes: '',
  linked_test_case_id: null,
};

const resultFields: Array<{
  key: 'observations' | 'expected_result' | 'actual_result';
  label: string;
}> = [
  { key: 'observations', label: 'Observations' },
  { key: 'expected_result', label: 'Expected result' },
  { key: 'actual_result', label: 'Actual result' },
];

function queryString(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

function workFromRecord(record: VoiceAnalysisRecord): VoiceAnalysisWork {
  return { ...record, is_saved: true };
}

function workFromDraft(draft: VoiceAnalysisDraft): VoiceAnalysisWork {
  return {
    ...draft,
    transcript_saved: false,
    reviewed_by: null,
    reviewed_at: null,
    created_at: '',
    updated_at: '',
    is_saved: false,
  };
}

function copyableText(work: VoiceAnalysisWork): string {
  return [
    `Call ${work.call.call_id} — ${work.call.project_name} / ${work.call.campaign_name}`,
    `Review: ${work.review_status}${work.is_mock ? ' (Mock AI)' : ''}`,
    `Summary: ${work.result.call_summary}`,
    `What happened: ${work.result.what_happened}`,
    `Observations: ${work.result.observations}`,
    `Expected: ${work.result.expected_result}`,
    `Actual: ${work.result.actual_result}`,
    `Suggested status: ${work.result.suggested_status}`,
    `Defects: ${work.result.identified_defects.map((item) => `${item.title}: ${item.description}`).join('; ') || 'None identified'}`,
    `Transcript evidence: ${work.result.transcript_evidence.map((item) => formatTranscriptEvidence(item.quote, item.timestamp)).join('; ')}`,
    `Missing information: ${work.result.missing_information.join('; ')}`,
    `Recommendations: ${work.result.recommendations.join('; ')}`,
  ].join('\n');
}

function bugDraftFromFinding(
  work: VoiceAnalysisWork,
  finding: VoiceFinding,
  settings: WorkspaceSettings,
): BugDraft {
  const evidence = finding.evidence_quote
    ? formatTranscriptEvidence(finding.evidence_quote, finding.timestamp)
    : '';
  return {
    project_name: work.call.project_name,
    module_name: 'Voice Agent Analyzer',
    bug_title: finding.title,
    bug_description: finding.description,
    preconditions: `Campaign: ${work.call.campaign_name}; call ID: ${work.call.call_id}.`,
    steps_to_reproduce: work.call.test_scenario,
    test_data: '',
    expected_result: work.call.expected_behavior_or_business_rules,
    actual_result: '',
    observation: finding.description,
    severity: finding.severity ?? settings.default_bug_severity,
    priority: finding.priority ?? settings.default_bug_priority,
    reproducibility: 'Not Verified',
    environment: settings.default_environment,
    evidence,
    business_impact: '',
    load_id: '',
    campaign_id: work.call.campaign_name,
    linked_test_case_id: work.call.linked_test_case_id,
    linked_execution_id: null,
    reported_by: settings.default_tester_name,
    assigned_to: '',
    resolution_notes: '',
    source_analysis_id: work.analysis_id,
    source_finding_id: finding.finding_id,
  };
}

function downloadCsv(csv: string, filename: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function Field({
  label,
  value,
  onChange,
  multiline = false,
  required = false,
  type = 'text',
  maxLength,
  min,
  max,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  required?: boolean;
  type?: string;
  maxLength?: number;
  min?: number;
  max?: number;
}) {
  return (
    <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
      <span>{label}</span>
      {multiline ? (
        <textarea
          aria-label={label}
          className={`${inputClass} min-h-24 resize-y`}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          value={value}
        />
      ) : (
        <input
          aria-label={label}
          className={inputClass}
          max={max}
          maxLength={maxLength}
          min={min}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          type={type}
          value={value}
        />
      )}
    </label>
  );
}

export default function VoiceAnalyzerPage({
  onCreateBugDraft,
}: {
  onCreateBugDraft: (draft: BugDraft) => void;
}) {
  const { snapshot, loading: settingsLoading } = useSettings();
  const { canWrite } = useAuth();
  const settings = snapshot.settings;
  const [call, setCall] = useState<VoiceAnalysisCall>(() => ({
    ...initialCall,
    project_name: settings.default_project_name,
    language: settings.default_language,
  }));
  const [callTouched, setCallTouched] = useState(false);
  const [retainTranscript, setRetainTranscript] = useState(false);
  const [work, setWork] = useState<VoiceAnalysisWork | null>(null);
  const [dirty, setDirty] = useState(false);
  const [records, setRecords] = useState<VoiceAnalysisPageResponse>({
    items: [],
    total: 0,
    page: 1,
    page_size: pageSize,
  });
  const [testCases, setTestCases] = useState<TestCaseOption[]>([]);
  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [campaignFilter, setCampaignFilter] = useState('');
  const [callIdFilter, setCallIdFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewer, setReviewer] = useState(settings.default_tester_name);
  const [reviewerTouched, setReviewerTouched] = useState(false);

  useEffect(() => {
    if (!settingsLoading && !callTouched && !work) {
      setCall((current) => ({
        ...current,
        project_name: settings.default_project_name,
        language: settings.default_language,
      }));
    }
  }, [callTouched, settings.default_language, settings.default_project_name, settingsLoading, work]);

  useEffect(() => {
    if (!reviewerTouched) setReviewer(settings.default_tester_name);
  }, [reviewerTouched, settings.default_tester_name]);

  const filters = useMemo(() => ({
    q: query.trim(),
    project: projectFilter.trim(),
    campaign: campaignFilter.trim(),
    call_id: callIdFilter.trim(),
    status: statusFilter,
  }), [query, projectFilter, campaignFilter, callIdFilter, statusFilter]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setListError('');
    void (async () => {
      try {
        const [analysisResponse, testCaseResponse] = await Promise.all([
          apiFetch(`${apiBaseUrl}/api/v1/voice-analyses/manage?${queryString({ ...filters, page, page_size: pageSize })}`),
          apiFetch(`${apiBaseUrl}/api/v1/test-cases/manage?page=1&page_size=100`),
        ]);
        if (!analysisResponse.ok) throw new Error(await responseError(analysisResponse));
        const analysisPage = await analysisResponse.json() as VoiceAnalysisPageResponse;
        if (!testCaseResponse.ok) throw new Error(await responseError(testCaseResponse));
        const casePage = await testCaseResponse.json() as { items: TestCaseOption[] };
        if (active) {
          setRecords(analysisPage);
          setTestCases(casePage.items);
        }
      } catch (requestError) {
        if (active) {
          setListError(requestError instanceof Error ? requestError.message : 'Unable to load saved analyses and test cases.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [filters, page, refresh]);

  function updateCall<K extends keyof VoiceAnalysisCall>(key: K, value: VoiceAnalysisCall[K]) {
    setCallTouched(true);
    setCall((current) => ({ ...current, [key]: value }));
    setWork((current) => current ? {
      ...current,
      call: { ...current.call, [key]: value },
      review_status: 'Unverified',
      reviewed_by: null,
      reviewed_at: null,
    } : current);
    if (work) setDirty(true);
    setNotice('');
  }

  function updateResult<K extends keyof VoiceAnalysisResult>(key: K, value: VoiceAnalysisResult[K]) {
    setWork((current) => current ? {
      ...current,
      result: { ...current.result, [key]: value },
      review_status: 'Unverified',
      reviewed_by: null,
      reviewed_at: null,
    } : current);
    setDirty(true);
    setNotice('');
  }

  function updateFinding<K extends keyof VoiceFinding>(findingId: string, key: K, value: VoiceFinding[K]) {
    setWork((current) => current ? {
      ...current,
      result: {
        ...current.result,
        identified_defects: current.result.identified_defects.map((finding) =>
          finding.finding_id === findingId ? { ...finding, [key]: value } : finding,
        ),
      },
      review_status: 'Unverified',
      reviewed_by: null,
      reviewed_at: null,
    } : current);
    setDirty(true);
    setNotice('');
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAnalyzing(true);
    setError('');
    setNotice('');
    try {
      const requestCall = { ...call, transcript: call.transcript ?? '' };
      const response = await apiFetch(`${apiBaseUrl}/api/v1/voice-analyses/analyze`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(requestCall),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const draft = await response.json() as VoiceAnalysisDraft;
      const next = workFromDraft(draft);
      next.call.transcript = requestCall.transcript;
      setWork(next);
      setCall(next.call);
      setDirty(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not analyze this transcript.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function openRecord(record: VoiceAnalysisRecord) {
    setError('');
    setNotice('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/voice-analyses/${encodeURIComponent(record.analysis_id)}`);
      if (!response.ok) throw new Error(await responseError(response));
      const loaded = await response.json() as VoiceAnalysisRecord;
      setWork(workFromRecord(loaded));
      setCall(loaded.call);
      setRetainTranscript(loaded.transcript_saved);
      setDirty(false);
    } catch (requestError) {
      setListError(requestError instanceof Error ? requestError.message : 'Could not open this saved analysis.');
    }
  }

  async function saveAnalysis() {
    if (!work) return;
    if (work.result.identified_defects.some((finding) => !finding.title.trim() || !finding.description.trim())) {
      setError('Every finding needs a title and description before the analysis can be saved.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const body = {
        call: work.call,
        result: work.result,
        save_transcript: retainTranscript,
      };
      const response = await apiFetch(
        work.is_saved
          ? `${apiBaseUrl}/api/v1/voice-analyses/${encodeURIComponent(work.analysis_id)}`
          : `${apiBaseUrl}/api/v1/voice-analyses`,
        {
          method: work.is_saved ? 'PUT' : 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(work.is_saved ? body : {
            ...body,
            analysis_id: work.analysis_id,
            provider: work.provider,
            is_mock: work.is_mock,
          }),
        },
      );
      if (!response.ok) throw new Error(await responseError(response));
      const saved = await response.json() as VoiceAnalysisRecord;
      setWork({ ...saved, call: { ...saved.call, transcript: work.call.transcript }, is_saved: true });
      setDirty(false);
      setCall({ ...saved.call, transcript: work.call.transcript });
      setNotice('Analysis saved. It remains unverified until a tester reviews it.');
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save this analysis.');
    } finally {
      setSaving(false);
    }
  }

  async function markReviewed() {
    if (!work?.is_saved) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/voice-analyses/${encodeURIComponent(work.analysis_id)}/review`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewed_by: reviewer }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const reviewed = await response.json() as VoiceAnalysisRecord;
      setWork({ ...reviewed, call: { ...reviewed.call, transcript: work.call.transcript }, is_saved: true });
      setDirty(false);
      setNotice(`Analysis marked verified by ${reviewed.reviewed_by}.`);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not verify this analysis.');
    } finally {
      setSaving(false);
    }
  }

  function addFinding() {
    if (!work) return;
    const findingId = `FIND-MANUAL-${Date.now()}`;
    updateResult('identified_defects', [
      ...work.result.identified_defects,
      {
        finding_id: findingId,
        title: '',
        description: '',
        evidence_quote: '',
        timestamp: null,
        severity: null,
        priority: null,
        linked_bug_id: null,
      },
    ]);
  }

  async function copyResults() {
    if (!work) return;
    setError('');
    try {
      await navigator.clipboard.writeText(copyableText(work));
      setNotice('Analysis copied to the clipboard.');
    } catch {
      setError('Could not access the clipboard. Check your browser permissions and try again.');
    }
  }

  async function exportRecords() {
    setListError('');
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/v1/voice-analyses/export?${queryString(filters)}`);
      if (!response.ok) throw new Error(await responseError(response));
      const exported = await response.json() as VoiceAnalysisRecord[];
      downloadCsv(serializeVoiceAnalysesCsv(exported, settings.exclude_sensitive_from_csv), 'qa-smart-ai-voice-analyses.csv');
    } catch (requestError) {
      setListError(requestError instanceof Error ? requestError.message : 'Could not export analyses.');
    }
  }

  function markWorkReviewed() {
    if (!work?.is_saved || !reviewer.trim()) return;
    void markReviewed();
  }

  const maxPage = Math.max(1, Math.ceil(records.total / pageSize));

  return (
    <section className="px-4 py-6 sm:px-7 lg:px-9">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">Voice quality assurance</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Voice Agent Analyzer</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">Review transcripts against campaign rules. AI output is a draft and must be confirmed by a tester.</p>
          </div>
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300">
            <Sparkles size={14} /> Mock AI by default
          </span>
        </div>

        <div role="note" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/5 dark:text-amber-200">
          Use synthetic transcripts for development. Transcript text is treated as untrusted data. Original transcripts are not saved unless you explicitly opt in; evidence excerpts in the analysis are saved.
        </div>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,420px)_minmax(0,1fr)]">
          <div className="space-y-5">
            <form className={`${cardClass} p-5`} onSubmit={(event) => void analyze(event)}>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Call details</h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                <Field label="Project name" maxLength={120} onChange={(value) => updateCall('project_name', value)} required value={call.project_name} />
                <Field label="Campaign name" maxLength={160} onChange={(value) => updateCall('campaign_name', value)} required value={call.campaign_name} />
                <Field label="Call ID" maxLength={160} onChange={(value) => updateCall('call_id', value)} required value={call.call_id} />
                <Field label="Call date" onChange={(value) => updateCall('call_date', value)} required type="date" value={call.call_date} />
                <Field label="Call duration (seconds, optional)" max={604800} min={0} onChange={(value) => updateCall('call_duration_seconds', value ? Number(value) : null)} type="number" value={call.call_duration_seconds === null ? '' : String(call.call_duration_seconds)} />
                <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <span>Language</span>
                  <select aria-label="Language" className={inputClass} onChange={(event) => updateCall('language', event.target.value as VoiceAnalysisCall['language'])} value={call.language}>
                    {VOICE_LANGUAGES.map((language) => <option key={language}>{language}</option>)}
                  </select>
                </label>
                <label className="block space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 sm:col-span-2 xl:col-span-1">
                  <span>Link test case (optional)</span>
                  <select aria-label="Link test case" className={inputClass} onChange={(event) => updateCall('linked_test_case_id', event.target.value || null)} value={call.linked_test_case_id ?? ''}>
                    <option value="">No linked test case</option>
                    {testCases.filter((item) => !('is_archived' in item && item.is_archived)).map((item) => (
                      <option key={item.test_case_id} value={item.test_case_id}>{item.test_case_id} — {item.test_case_title}</option>
                    ))}
                  </select>
                </label>
                <div className="sm:col-span-2 xl:col-span-1">
                  <Field label="Test scenario" maxLength={2000} multiline onChange={(value) => updateCall('test_scenario', value)} required value={call.test_scenario} />
                </div>
                <div className="sm:col-span-2 xl:col-span-1">
                  <Field label="Expected behavior or business rules" maxLength={8000} multiline onChange={(value) => updateCall('expected_behavior_or_business_rules', value)} required value={call.expected_behavior_or_business_rules} />
                </div>
                <div className="sm:col-span-2 xl:col-span-1">
                  <Field label="Call transcript" maxLength={50000} multiline onChange={(value) => updateCall('transcript', value)} required value={call.transcript ?? ''} />
                  <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400">Supported transcripts: English, Hindi, Hinglish, and Telugu. Audio upload is not supported.</p>
                </div>
                <div className="sm:col-span-2 xl:col-span-1">
                  <Field label="Additional QA notes" maxLength={4000} multiline onChange={(value) => updateCall('additional_qa_notes', value)} value={call.additional_qa_notes} />
                </div>
                <label className="flex items-start gap-2 text-xs leading-5 text-slate-600 dark:text-slate-300 sm:col-span-2 xl:col-span-1">
                  <input checked={retainTranscript} className="mt-1 accent-indigo-600" disabled={!settings.store_original_transcripts && !retainTranscript} onChange={(event) => { setRetainTranscript(event.target.checked); if (work) setDirty(true); }} type="checkbox" />
                  Save the original transcript with this analysis (optional; sensitive content should not be stored).
                </label>
                {!settings.store_original_transcripts && !retainTranscript && <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:col-span-2 xl:col-span-1">Enable transcript storage in Settings before opting in for an analysis.</p>}
              </div>
              <button className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60" disabled={analyzing || !canWrite} type="submit">
                {analyzing ? <><LoaderCircle className="animate-spin" size={16} /> Analyzing transcript...</> : <><Sparkles size={16} /> Analyze transcript</>}
              </button>
              {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-300" role="alert">{error}</p>}
              {notice && <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300" role="status">{notice}</p>}
            </form>

            <section aria-label="Saved analyses" className={`${cardClass} p-5`}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Saved analyses</h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{records.total} saved record{records.total === 1 ? '' : 's'}</p>
                </div>
                <button aria-label="Export analyses to CSV" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300" onClick={() => void exportRecords()} type="button"><Download size={16} /></button>
              </div>
              <div className="mt-4 space-y-2">
                <label className="relative block">
                  <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
                  <input aria-label="Search analyses" className={`${inputClass} pl-9`} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search project, campaign, call ID" value={query} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input aria-label="Filter project" className={inputClass} onChange={(event) => { setProjectFilter(event.target.value); setPage(1); }} placeholder="Project" value={projectFilter} />
                  <input aria-label="Filter campaign" className={inputClass} onChange={(event) => { setCampaignFilter(event.target.value); setPage(1); }} placeholder="Campaign" value={campaignFilter} />
                  <input aria-label="Filter call ID" className={inputClass} onChange={(event) => { setCallIdFilter(event.target.value); setPage(1); }} placeholder="Call ID" value={callIdFilter} />
                  <select aria-label="Filter suggested status" className={inputClass} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} value={statusFilter}>
                    <option value="">All statuses</option>
                    {VOICE_STATUSES.map((status) => <option key={status}>{status}</option>)}
                  </select>
                </div>
              </div>
              {listError && <p className="mt-3 text-sm text-rose-600 dark:text-rose-300" role="alert">{listError}</p>}
              {loading ? (
                <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={15} /> Loading saved analyses...</p>
              ) : records.items.length === 0 ? (
                <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">No saved analyses match these filters.</p>
              ) : (
                <ul className="mt-3 max-h-[360px] space-y-2 overflow-auto">
                  {records.items.map((record) => (
                    <li key={record.analysis_id}>
                      <button className={`w-full rounded-xl border p-3 text-left transition ${work?.analysis_id === record.analysis_id ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-400/40 dark:bg-indigo-400/10' : 'border-slate-100 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'}`} onClick={() => void openRecord(record)} type="button">
                        <span className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                          <span className="truncate">{record.call.call_id} · {record.call.campaign_name}</span>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] dark:bg-slate-800">{record.review_status}</span>
                        </span>
                        <span className="mt-1 block truncate text-[11px] text-slate-500 dark:text-slate-400">{record.call.project_name} · {record.result.suggested_status}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Page {page} of {maxPage}</span>
                <div className="flex gap-1">
                  <button aria-label="Previous analyses page" className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} type="button"><ChevronLeft size={15} /></button>
                  <button aria-label="Next analyses page" className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700" disabled={page >= maxPage} onClick={() => setPage((value) => value + 1)} type="button"><ChevronRight size={15} /></button>
                </div>
              </div>
            </section>
          </div>

          <section aria-label="Analysis review" className={`${cardClass} min-h-80 p-5 sm:p-6`}>
            {!work ? (
              <div className="flex min-h-64 flex-col items-center justify-center text-center">
                <span className="flex size-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-400/10 dark:text-indigo-300"><Sparkles size={20} /></span>
                <h3 className="mt-4 font-semibold text-slate-800 dark:text-white">Analysis results will appear here</h3>
                <p className="mt-1 max-w-md text-sm leading-6 text-slate-500 dark:text-slate-400">Enter a transcript and campaign rules, then analyze it. Review every result before marking it verified.</p>
              </div>
            ) : (
              <div>
                <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">Analysis review</h3>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${work.is_mock ? 'bg-violet-50 text-violet-700 dark:bg-violet-400/10 dark:text-violet-300' : 'bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300'}`}>{work.is_mock ? 'Mock-generated' : work.provider}</span>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${work.review_status === 'Verified' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300'}`}>{work.review_status}</span>
                      {dirty && <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">Unsaved changes</span>}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Call {work.call.call_id} · {work.call.project_name} / {work.call.campaign_name}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300" onClick={() => void copyResults()} type="button"><Clipboard size={14} /> Copy</button>
                    {canWrite && <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60" disabled={saving} onClick={() => void saveAnalysis()} type="button"><Save size={14} /> {saving ? 'Saving...' : work.is_saved ? 'Save changes' : 'Save analysis'}</button>}
                  </div>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <p className="text-xs font-semibold text-slate-500">Call summary</p>
                    <p className="mt-1 text-sm leading-6 text-slate-800 dark:text-slate-200">{work.result.call_summary}</p>
                    <p className="mt-3 text-xs font-semibold text-slate-500">What happened</p>
                    <p className="mt-1 text-sm leading-6 text-slate-700 dark:text-slate-300">{work.result.what_happened}</p>
                  </div>
                  {resultFields.map(({ key, label }) => (
                    <div key={key} className="sm:col-span-2">
                      <Field label={label} maxLength={8000} multiline onChange={(value) => updateResult(key, value)} value={work.result[key]} />
                    </div>
                  ))}
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>Suggested status</span>
                    <select aria-label="Suggested status" className={inputClass} onChange={(event) => updateResult('suggested_status', event.target.value as VoiceAnalysisResult['suggested_status'])} value={work.result.suggested_status}>
                      {VOICE_STATUSES.map((status) => <option key={status}>{status}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>Suggested severity</span>
                    <select aria-label="Suggested severity" className={inputClass} onChange={(event) => updateResult('suggested_severity', (event.target.value || null) as VoiceAnalysisResult['suggested_severity'])} value={work.result.suggested_severity ?? ''}>
                      <option value="">Not suggested</option>
                      {VOICE_SEVERITIES.map((severity) => <option key={severity}>{severity}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <span>Suggested priority</span>
                    <select aria-label="Suggested priority" className={inputClass} onChange={(event) => updateResult('suggested_priority', (event.target.value || null) as VoiceAnalysisResult['suggested_priority'])} value={work.result.suggested_priority ?? ''}>
                      <option value="">Not suggested</option>
                      {VOICE_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
                    </select>
                  </label>
                </div>

                <section className="mt-6">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">Identified defects</h4>
                    {canWrite && <button className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300" onClick={addFinding} type="button"><Plus size={14} /> Add finding</button>}
                  </div>
                  {work.result.identified_defects.length === 0 ? (
                    <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500 dark:bg-slate-950 dark:text-slate-400">No defect was identified by this draft analysis. Add a finding only when supported by your review.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {work.result.identified_defects.map((finding) => (
                        <article key={finding.finding_id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Finding title" maxLength={240} onChange={(value) => updateFinding(finding.finding_id, 'title', value)} value={finding.title} />
                            <Field label="Evidence timestamp (from transcript)" maxLength={32} onChange={(value) => updateFinding(finding.finding_id, 'timestamp', value || null)} value={finding.timestamp ?? ''} />
                            <div className="sm:col-span-2"><Field label="Finding description" maxLength={4000} multiline onChange={(value) => updateFinding(finding.finding_id, 'description', value)} value={finding.description} /></div>
                            <div className="sm:col-span-2"><Field label="Evidence quote (exact transcript words)" maxLength={2000} multiline onChange={(value) => updateFinding(finding.finding_id, 'evidence_quote', value)} value={finding.evidence_quote} /></div>
                            <label className="space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Severity</span><select aria-label={`Severity for ${finding.finding_id}`} className={inputClass} onChange={(event) => updateFinding(finding.finding_id, 'severity', (event.target.value || null) as VoiceFinding['severity'])} value={finding.severity ?? ''}><option value="">Not suggested</option>{VOICE_SEVERITIES.map((severity) => <option key={severity}>{severity}</option>)}</select></label>
                            <label className="space-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>Priority</span><select aria-label={`Priority for ${finding.finding_id}`} className={inputClass} onChange={(event) => updateFinding(finding.finding_id, 'priority', (event.target.value || null) as VoiceFinding['priority'])} value={finding.priority ?? ''}><option value="">Not suggested</option>{VOICE_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
                          </div>
                          {finding.linked_bug_id ? (
                            <p className="mt-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">Linked bug: {finding.linked_bug_id}</p>
                          ) : (
                            <div className="mt-3">
                              <button
                                className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-indigo-400/30 dark:text-indigo-300"
                                disabled={!canWrite || !work.is_saved || !finding.title.trim() || !finding.description.trim()}
                                onClick={() => onCreateBugDraft(bugDraftFromFinding(work, finding, settings))}
                                type="button"
                              >
                                Create Bug Tracker draft
                              </button>
                              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">The draft uses editable QA defaults; confirm its severity, priority, and environment.</p>
                            </div>
                          )}
                          {!work.is_saved && <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Save this analysis before creating a linked bug draft.</p>}
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                <section className="mt-6">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Campaign checks</h4>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Only checks named in the supplied business rules are considered in scope.</p>
                  <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                    <table className="w-full min-w-[620px] text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950"><tr><th className="px-3 py-2">Check</th><th className="px-3 py-2">Scope</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Evidence</th></tr></thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{work.result.validation_checks.map((check) => <tr key={check.check_key}><td className="px-3 py-2 font-medium text-slate-700 dark:text-slate-200">{check.label}</td><td className="px-3 py-2 text-slate-500">{check.scope}</td><td className="px-3 py-2 text-slate-500">{check.outcome}</td><td className="max-w-[260px] truncate px-3 py-2 text-slate-500" title={check.evidence_quote}>{check.evidence_quote || '—'}</td></tr>)}</tbody>
                    </table>
                  </div>
                </section>

                <section className="mt-6 grid gap-4 sm:grid-cols-2">
                  <div><h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Transcript evidence</h4>{work.result.transcript_evidence.length ? <ul className="mt-2 space-y-2">{work.result.transcript_evidence.map((item) => <li key={`${item.line_number}-${item.quote}`} className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600 dark:bg-slate-950 dark:text-slate-300">{item.timestamp ? formatTranscriptEvidence(item.quote, item.timestamp) : `Line ${item.line_number}: ${item.quote}`}</li>)}</ul> : <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">No transcript excerpts available.</p>}</div>
                  <div><h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Missing information & recommendations</h4><ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{[...work.result.missing_information, ...work.result.recommendations].map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
                </section>

                <section className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tester review</h4>
                      <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Saving changes resets verification. A tester must review and verify the saved analysis.</p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input aria-label="Reviewer name" className={`${inputClass} sm:w-48`} maxLength={120} onChange={(event) => { setReviewerTouched(true); setReviewer(event.target.value); }} placeholder="Reviewer name" value={reviewer} />
                      <button className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={!canWrite || !work.is_saved || dirty || !reviewer.trim() || saving || work.review_status === 'Verified'} onClick={markWorkReviewed} type="button"><Check size={14} /> Mark reviewed</button>
                    </div>
                  </div>
                  {work.reviewed_by && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">Verified by {work.reviewed_by} at {work.reviewed_at}</p>}
                </section>
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
