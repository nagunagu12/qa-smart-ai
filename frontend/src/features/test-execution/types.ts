import type { ManagedTestCase, TestCaseTestingType, TestCasePriority } from '../test-cases/types';

export type ExecutionTestCase = ManagedTestCase;
export type ExecutionStatus = 'Pass' | 'Fail' | 'Blocked' | 'UTR';
export type ExecutionEnvironment = 'Development' | 'QA' | 'UAT' | 'Production';

export type TestCaseSnapshot = {
  module_name: string;
  test_scenario: string;
  test_case_title: string;
  test_case_description: string;
  preconditions: string;
  test_steps: string;
  test_data: string;
  expected_result: string;
  testing_type: TestCaseTestingType;
  priority: TestCasePriority;
};

export type ExecutionRecord = {
  execution_id: number;
  test_case_id: string;
  test_case_snapshot: TestCaseSnapshot;
  status: ExecutionStatus;
  actual_result: string;
  observation: string;
  execution_notes: string;
  tester_name: string;
  environment: ExecutionEnvironment;
  evidence: string;
  executed_at: string;
};

export type ExecutionPage = {
  items: ExecutionRecord[];
  total: number;
  page: number;
  page_size: number;
};
