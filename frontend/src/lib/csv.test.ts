import { describe, expect, it } from 'vitest';
import { serializeCsv } from './csv';

describe('CSV privacy preferences', () => {
  it('omits sensitive columns when export redaction is enabled', () => {
    const csv = serializeCsv(
      ['Bug ID', 'Assigned To', 'Evidence reference', 'Status'],
      [['BUG-SYN-1', 'Synthetic QA', 'EVIDENCE-SYN-1', 'Open']],
      true,
    );

    expect(csv).toContain('"BUG-SYN-1"');
    expect(csv).toContain('"Open"');
    expect(csv).not.toContain('Synthetic QA');
    expect(csv).not.toContain('EVIDENCE-SYN-1');
  });

  it('allows evidence columns only when the user disables CSV redaction', () => {
    const csv = serializeCsv(
      ['Evidence reference'],
      [['EVIDENCE-SYN-1']],
      false,
    );
    expect(csv).toContain('EVIDENCE-SYN-1');
  });
});
