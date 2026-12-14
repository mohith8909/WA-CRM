// ============================================================
// Departments — shared types and pure helpers.
//
// The rules themselves are enforced in Postgres (migration 071,
// public.can_view_department). These helpers only mirror them for the
// Settings screen, so admins can see the effect of a change before
// anyone logs in. Keep the two in step.
// ============================================================

export interface Department {
  id: string;
  account_id: string;
  name: string;
  is_reception: boolean;
  created_at: string;
  /** Screens its people can open (migration 075); null = the starting set for its name. */
  screens?: string[] | null;
}

export interface DepartmentMember {
  account_id: string;
  department_id: string;
  user_id: string;
}

export interface DepartmentVisibility {
  account_id: string;
  viewer_department_id: string;
  target_department_id: string;
}

/** Stable key for one cell of the visibility grid. */
export function visibilityKey(viewerId: string, targetId: string): string {
  return `${viewerId}>${targetId}`;
}

/** The grid as a set of "viewer>target" keys. */
export function visibilitySet(rows: DepartmentVisibility[]): Set<string> {
  return new Set(
    rows.map((r) =>
      visibilityKey(r.viewer_department_id, r.target_department_id)
    )
  );
}

/** Department ids a user belongs to. */
export function departmentsOfUser(
  userId: string,
  members: DepartmentMember[]
): Set<string> {
  return new Set(
    members.filter((m) => m.user_id === userId).map((m) => m.department_id)
  );
}

export interface AccessSummary {
  /** Sees every conversation (owner/admin, or no departments yet). */
  all: boolean;
  /** Department ids whose chats are visible. */
  departments: Set<string>;
  /** Sees unrouted (reception) chats. */
  unrouted: boolean;
}

/**
 * What a staff member can see, mirroring public.can_view_department.
 * Assigned chats are always visible on top of this and aren't listed.
 */
export function accessFor(
  userId: string,
  isAdmin: boolean,
  departments: Department[],
  members: DepartmentMember[],
  visibility: DepartmentVisibility[]
): AccessSummary {
  if (isAdmin || departments.length === 0) {
    return {
      all: true,
      departments: new Set(departments.map((d) => d.id)),
      unrouted: true,
    };
  }
  const own = departmentsOfUser(userId, members);
  const visible = new Set(own);
  for (const v of visibility) {
    if (own.has(v.viewer_department_id)) visible.add(v.target_department_id);
  }
  const reception = departments.find((d) => d.is_reception);
  const unrouted = reception ? own.has(reception.id) : true;
  return { all: false, departments: visible, unrouted };
}

/** Trimmed name, or an error key when it can't be saved. */
export function validateDepartmentName(
  raw: string,
  existing: Department[],
  ignoreId?: string
):
  | { ok: true; name: string }
  | { ok: false; error: 'empty' | 'tooLong' | 'duplicate' } {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) return { ok: false, error: 'empty' };
  if (name.length > 60) return { ok: false, error: 'tooLong' };
  const lower = name.toLowerCase();
  if (
    existing.some(
      (d) => d.id !== ignoreId && d.name.trim().toLowerCase() === lower
    )
  ) {
    return { ok: false, error: 'duplicate' };
  }
  return { ok: true, name };
}

/** Departments sorted with reception first, then by name. */
export function sortDepartments(departments: Department[]): Department[] {
  return [...departments].sort((a, b) => {
    if (a.is_reception !== b.is_reception) return a.is_reception ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}
