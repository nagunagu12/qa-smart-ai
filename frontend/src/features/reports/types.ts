export type ReportFilters = Partial<{
  project: string;
  module: string;
  date_from: string;
  date_to: string;
  test_status: string;
  bug_status: string;
  voice_status: string;
  verification_status: string;
  severity: string;
  priority: string;
  tester: string;
  environment: string;
}>;

export type ReportSummary = {
  total_test_cases: number;
  passed_tests: number;
  failed_tests: number;
  blocked_tests: number;
  not_executed_tests: number;
  utr_tests: number;
  other_test_statuses: Record<string, number>;
  total_executions: number;
  pass_rate: number;
  execution_coverage: number;
  total_bugs: number;
  open_bugs: number;
  in_progress_bugs: number;
  closed_bugs: number;
  total_voice_analyses: number;
  verified_analyses: number;
  unverified_analyses: number;
};

export type ReportDistribution = { label: string; count: number };

export type DailyExecutionPoint = {
  date: string;
  passed: number;
  failed: number;
  blocked: number;
  utr: number;
  other: number;
};

export type ModuleReportSummary = {
  module_name: string;
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  not_executed: number;
  utr: number;
  other: number;
};

export type TestCaseReport = {
  test_case_id: string;
  module_name: string;
  test_case_title: string;
  expected_result: string;
  actual_result: string;
  status: string;
  tester_name: string | null;
  environment: string | null;
  executed_at: string | null;
  evidence: string | null;
  execution_count: number;
};

export type ExecutionReport = {
  execution_id: number;
  test_case_id: string;
  module_name: string;
  test_case_title: string;
  expected_result: string;
  status: string;
  actual_result: string;
  tester_name: string;
  environment: string;
  executed_at: string;
  evidence: string;
  is_archived: boolean;
};

export type BugRetestReport = {
  result: string;
  actual_result: string;
  observation: string;
  tester_name: string;
  environment: string;
  evidence: string;
  linked_test_case_id: string | null;
  linked_execution_id: number | null;
  created_at: string;
};

export type BugReportRow = {
  bug_id: string;
  bug_title: string;
  module: string;
  severity: string;
  priority: string;
  status: string;
  assigned_to: string;
  linked_test_case_id: string | null;
  linked_execution_id: number | null;
  evidence: string;
  created_at: string;
  project_name: string;
  environment: string;
  reported_by: string;
  retests: BugRetestReport[];
};

export type VoiceFindingReport = {
  title: string;
  description: string;
  severity: string | null;
  priority: string | null;
};

export type VoiceAnalysisReport = {
  analysis_id: string;
  project_name: string;
  campaign_name: string;
  call_id: string;
  call_date: string;
  suggested_status: string;
  tester_confirmed_status: string | null;
  observations: string;
  identified_defects: VoiceFindingReport[];
  severity: string | null;
  priority: string | null;
  review_status: 'Verified' | 'Unverified';
  reviewed_by: string | null;
};

export type DashboardActivity = {
  id: string;
  record_type: 'execution' | 'bug' | 'voice-analysis';
  title: string;
  detail: string;
  occurred_at: string;
};

export type ReportFilterOptions = {
  projects: string[];
  modules: string[];
  test_statuses: string[];
  bug_statuses: string[];
  voice_statuses: string[];
  severities: string[];
  priorities: string[];
  testers: string[];
  environments: string[];
};

export type ReportOverview = {
  generated_at: string;
  applied_filters: Record<string, string | null>;
  summary: ReportSummary;
  test_status_distribution: ReportDistribution[];
  daily_execution_trend: DailyExecutionPoint[];
  bug_severity_distribution: ReportDistribution[];
  bug_status_distribution: ReportDistribution[];
  module_summary: ModuleReportSummary[];
  voice_status_distribution: ReportDistribution[];
  voice_verification_distribution: ReportDistribution[];
  recent_activity: DashboardActivity[];
  filter_options: ReportFilterOptions;
  test_cases: TestCaseReport[];
  executions: ExecutionReport[];
  bugs: BugReportRow[];
  voice_analyses: VoiceAnalysisReport[];
};
