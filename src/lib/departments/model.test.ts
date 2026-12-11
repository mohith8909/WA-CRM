import { describe, expect, it } from 'vitest';
import {
  accessFor,
  sortDepartments,
  validateDepartmentName,
  visibilityKey,
  visibilitySet,
  type Department,
  type DepartmentMember,
  type DepartmentVisibility,
} from './model';

const A = 'acc';
const dept = (id: string, name: string, is_reception = false): Department => ({
  id,
  account_id: A,
  name,
  is_reception,
  created_at: '2026-12-12T00:00:00Z',
});
const bd = dept('bd', 'Business Development', true);
const design = dept('design', 'Graphic Design');
const ops = dept('ops', 'Operations');
const digital = dept('digital', 'Digital');
const departments = [bd, design, ops, digital];

const members: DepartmentMember[] = [
  { account_id: A, department_id: 'bd', user_id: 'u-bd' },
  { account_id: A, department_id: 'design', user_id: 'u-design' },
  { account_id: A, department_id: 'ops', user_id: 'u-ops' },
  { account_id: A, department_id: 'ops', user_id: 'u-both' },
  { account_id: A, department_id: 'digital', user_id: 'u-both' },
];
const visibility: DepartmentVisibility[] = [
  { account_id: A, viewer_department_id: 'ops', target_department_id: 'bd' },
  {
    account_id: A,
    viewer_department_id: 'ops',
    target_department_id: 'design',
  },
];

describe('accessFor (mirrors public.can_view_department)', () => {
  it('admins see everything', () => {
    const a = accessFor('anyone', true, departments, members, visibility);
    expect(a.all).toBe(true);
    expect(a.unrouted).toBe(true);
  });

  it('everyone sees everything before departments exist', () => {
    expect(accessFor('u-design', false, [], [], []).all).toBe(true);
  });

  it('a member sees their own department only', () => {
    const a = accessFor('u-design', false, departments, members, visibility);
    expect(a.all).toBe(false);
    expect([...a.departments]).toEqual(['design']);
    expect(a.unrouted).toBe(false);
  });

  it('reception members see unrouted chats', () => {
    expect(
      accessFor('u-bd', false, departments, members, visibility).unrouted
    ).toBe(true);
  });

  it('ticked departments add to what a department sees', () => {
    const a = accessFor('u-ops', false, departments, members, visibility);
    expect([...a.departments].sort()).toEqual(['bd', 'design', 'ops']);
  });

  it('several departments give the union', () => {
    const a = accessFor('u-both', false, departments, members, visibility);
    expect([...a.departments].sort()).toEqual([
      'bd',
      'design',
      'digital',
      'ops',
    ]);
  });

  it('with no reception set, unrouted chats are visible to all', () => {
    const noReception = departments.map((d) => ({ ...d, is_reception: false }));
    expect(
      accessFor('u-design', false, noReception, members, visibility).unrouted
    ).toBe(true);
  });

  it('someone in no department sees nothing but their assigned chats', () => {
    const a = accessFor('u-new', false, departments, members, visibility);
    expect(a.departments.size).toBe(0);
    expect(a.unrouted).toBe(false);
  });
});

describe('visibility grid helpers', () => {
  it('builds keys', () => {
    const s = visibilitySet(visibility);
    expect(s.has(visibilityKey('ops', 'bd'))).toBe(true);
    expect(s.has(visibilityKey('bd', 'ops'))).toBe(false);
  });
});

describe('validateDepartmentName', () => {
  it('trims and collapses spaces', () => {
    expect(validateDepartmentName('  Social   Media ', departments)).toEqual({
      ok: true,
      name: 'Social Media',
    });
  });
  it('rejects empty, too long and duplicates (case-insensitive)', () => {
    expect(validateDepartmentName('   ', departments)).toEqual({
      ok: false,
      error: 'empty',
    });
    expect(validateDepartmentName('x'.repeat(61), departments)).toEqual({
      ok: false,
      error: 'tooLong',
    });
    expect(validateDepartmentName('operations', departments)).toEqual({
      ok: false,
      error: 'duplicate',
    });
  });
  it('allows keeping the same name when renaming', () => {
    expect(validateDepartmentName('Operations', departments, 'ops')).toEqual({
      ok: true,
      name: 'Operations',
    });
  });
});

describe('sortDepartments', () => {
  it('puts reception first, then alphabetical', () => {
    expect(sortDepartments(departments).map((d) => d.id)).toEqual([
      'bd',
      'digital',
      'design',
      'ops',
    ]);
  });
});
