export const TESTING_TYPES = [
  'Functional',
  'Positive',
  'Negative',
  'Boundary',
  'UI',
  'API',
  'Regression',
  'UAT',
] as const;

export const TEST_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;

export type TestCaseTestingType = (typeof TESTING_TYPES)[number];
export type TestCasePriority = (typeof TEST_PRIORITIES)[number];
export type TestCaseStatus = 'Not Executed' | 'Pass' | 'Fail' | 'Blocked' | 'UTR';

export type ManagedTestCase = {
  test_case_id: string;
  module_name: string;
  test_scenario: string;
  test_case_title: string;
  test_case_description: string;
  preconditions: string;
  test_steps: string;
  test_data: string;
  expected_result: string;
  actual_result: string;
  testing_type: TestCaseTestingType;
  priority: TestCasePriority;
  status: TestCaseStatus;
  created_at: string;
  updated_at: string;
  is_archived: boolean;
};

export type TestCaseInput = Omit<
  ManagedTestCase,
  'created_at' | 'updated_at' | 'is_archived' | 'status'
> & { status: 'Not Executed' };

export type TestCaseListResponse = {
  items: ManagedTestCase[];
  total: number;
  page: number;
  page_size: number;
};
