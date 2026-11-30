import type { ExecutionRecord } from '../test-execution/types';
import type {
  BugEnvironment,
  BugPriority,
  BugReproducibility,
  BugSeverity,
} from '../ai-bug-report-generator/types';

export type BugLifecycleStatus =
  | 'Draft'
  | 'Open'
  | 'In Progress'
  | 'Fixed'
  | 'Retest'
  | 'Closed'
  | 'Reopened';
export type BugReadStatus = BugLifecycleStatus | 'Resolved';
export type BugRetestResult = 'Pass' | 'Fail' | 'Blocked' | 'UTR';

export type BugRecord = {
  bug_id: string;
  project_name: string;
  module_name: string;
  bug_title: string;
  bug_description: string;
  preconditions: string;
  steps_to_reproduce: string;
  test_data: string;
  expected_result: string;
  actual_result: string;
  observation: string;
  severity: BugSeverity;
  priority: BugPriority;
  status: BugReadStatus;
  reproducibility: BugReproducibility;
  environment: BugEnvironment;
  evidence: string;
  business_impact: string;
  load_id: string | null;
  campaign_id: string | null;
  linked_test_case_id: string | null;
  linked_execution_id: number | null;
  reported_by: string;
  assigned_to: string;
  resolution_notes: string;
  source_analysis_id: string | null;
  source_finding_id: string | null;
  retest_result: BugRetestResult | null;
  created_at: string;
  updated_at: string;
  is_archived: boolean;
};

export type BugStatusEvent = {
  event_id: number;
  previous_status: BugReadStatus | null;
  to_status: BugReadStatus;
  changed_at: string;
  changed_by: string;
  notes: string;
};

export type BugRetest = {
  retest_id: number;
  bug_id: string;
  result: BugRetestResult;
  actual_result: string;
  observation: string;
  tester_name: string;
  environment: BugEnvironment;
  evidence: string;
  linked_test_case_id: string | null;
  linked_execution_id: number | null;
  created_at: string;
};

export type BugExecutionLink = {
  link_id: number;
  execution_id: number;
  test_case_id: string;
  relation_type: 'initial' | 'retest';
  retest_id: number | null;
  linked_at: string;
};

export type BugDetail = BugRecord & {
  status_history: BugStatusEvent[];
  retests: BugRetest[];
  execution_links: BugExecutionLink[];
};

export type BugSummary = {
  total_bugs: number;
  open_bugs: number;
  in_progress_bugs: number;
  closed_bugs: number;
};

export type BugPage = {
  items: BugRecord[];
  total: number;
  page: number;
  page_size: number;
};

export type BugDraft = Omit<
  BugRecord,
  'bug_id' | 'status' | 'retest_result' | 'created_at' | 'updated_at' | 'is_archived'
>;

export type FailedExecutionPrefill = ExecutionRecord;
