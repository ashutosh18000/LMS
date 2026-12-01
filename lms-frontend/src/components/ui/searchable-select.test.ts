import { describe, it, expect } from 'vitest';
import {
  filterSearchableOptions,
  type SearchableOption,
} from './searchable-select';

const SAMPLE_OPTIONS: SearchableOption[] = [
  { value: '1', label: 'Alice Owner', hint: 'owner@acme.com - org_owner' },
  { value: '2', label: 'Sam Staff', hint: 'sam.staff@acme.com - staff' },
  { value: '3', label: 'Maya Manager', hint: 'maya@acme.com - manager' },
];

describe('filterSearchableOptions', () => {
  it('returns all options when query is empty or whitespace', () => {
    expect(filterSearchableOptions(SAMPLE_OPTIONS, '')).toHaveLength(3);
    expect(filterSearchableOptions(SAMPLE_OPTIONS, '   ')).toHaveLength(3);
  });

  it('matches by employee name (label)', () => {
    const result = filterSearchableOptions(SAMPLE_OPTIONS, 'Maya');
    expect(result).toHaveLength(1);
    expect(result[0].value).toBe('3');
  });

  it('matches by employee email (hint)', () => {
    const result = filterSearchableOptions(SAMPLE_OPTIONS, 'sam.staff@acme.com');
    expect(result).toHaveLength(1);
    expect(result[0].value).toBe('2');
  });

  it('is case-insensitive for both name and email', () => {
    expect(filterSearchableOptions(SAMPLE_OPTIONS, 'ALICE')).toHaveLength(1);
    expect(filterSearchableOptions(SAMPLE_OPTIONS, 'OWNER@ACME.COM')).toHaveLength(1);
  });

  it('returns empty array when nothing matches', () => {
    expect(filterSearchableOptions(SAMPLE_OPTIONS, 'nonexistent-xyz')).toEqual([]);
  });
});
