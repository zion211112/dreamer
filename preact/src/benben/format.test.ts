import { describe, expect, it } from 'vitest';
import { describeBenbenError, kes, roleLabel } from './format';
import { splitTerms } from './format';

describe('Benben display formatting', () => {
  it('formats KES cents without converting missing amounts into another unit', () => {
    expect(kes(1250500)).toContain('12,505');
    expect(kes(null)).toContain('0');
  });
  it('splits a valid school year into three contiguous terms and rejects invalid dates', () => {
    const terms = splitTerms('2026-01-05', '2026-11-27');
    expect(terms).toHaveLength(3);
    expect(terms[0]?.startsOn).toBe('2026-01-05');
    expect(terms[2]?.endsOn).toBe('2026-11-27');
    expect(splitTerms('2026-11-27', '2026-01-05')).toEqual([]);
  });
  it('labels school roles and the explicit multiple-membership state', () => {
    expect(roleLabel('principal')).toBe('Principal');
    expect(describeBenbenError('school_selection_required')).toContain('School selection is not available yet');
  });
});
