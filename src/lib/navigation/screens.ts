// Which screens a person can open, by department (migration 075).
//
// Owners and admins see every screen. Before any department exists, everyone
// does (as before departments). Otherwise a person sees the screens of every
// department they're in: the department's own ticks (departments.screens), or,
// until an admin sets them, a starting set picked from the department's name.
// Notifications and personal Settings are always open and aren't listed here.

export const SCREENS = [
  "dashboard",
  "inbox",
  "campaigns",
  "my-work",
  "operations",
  "contacts",
  "pipelines",
  "broadcasts",
  "automations",
  "flows",
  "agents",
  "lead-radar",
  "beebird",
] as const;
export type Screen = (typeof SCREENS)[number];

export function isScreen(v: unknown): v is Screen {
  return typeof v === "string" && (SCREENS as readonly string[]).includes(v);
}

/** Starting sets by department name, checked in this order (mirrors home.ts). */
const DEFAULTS: ReadonlyArray<[RegExp, readonly Screen[]]> = [
  [/operation|\bops\b|account manag|project manag/i, ["dashboard", "inbox", "campaigns", "my-work", "operations", "contacts", "pipelines"]],
  [/design|creative|graphic|studio|video|content/i, ["campaigns", "my-work"]],
  [/digital|perform|media|social|\bads?\b|seo/i, ["inbox", "campaigns", "my-work", "contacts", "broadcasts", "automations", "flows", "agents"]],
  [/business|\bbd\b|sales|growth/i, ["dashboard", "inbox", "campaigns", "my-work", "contacts", "pipelines", "lead-radar", "beebird"]],
  [/reception|support|front/i, ["inbox", "my-work", "contacts"]],
];
/** A department whose name matches none of the above. */
const FALLBACK: readonly Screen[] = ["dashboard", "inbox", "campaigns", "my-work", "contacts"];

export function defaultScreens(departmentName: string): Screen[] {
  for (const [pattern, screens] of DEFAULTS) if (pattern.test(departmentName)) return [...screens];
  return [...FALLBACK];
}

/** A department's screens: its saved ticks, or the starting set for its name. */
export function screensOfDepartment(d: { name: string; screens?: readonly string[] | null }): Screen[] {
  return Array.isArray(d.screens) ? d.screens.filter(isScreen) : defaultScreens(d.name);
}

/**
 * The screens someone can open, or null for "every screen".
 * `myDepartments` are the departments they belong to; `accountHasDepartments`
 * is whether the account has set up any departments at all.
 */
export function allowedScreens(opts: {
  role?: string | null;
  accountHasDepartments: boolean;
  myDepartments: ReadonlyArray<{ name: string; screens?: readonly string[] | null }>;
}): Set<Screen> | null {
  if (opts.role === "owner" || opts.role === "admin") return null;
  if (!opts.accountHasDepartments) return null;
  const out = new Set<Screen>();
  for (const d of opts.myDepartments) for (const s of screensOfDepartment(d)) out.add(s);
  return out;
}

/** The screen a path belongs to ("/pipelines/123" → "pipelines"), or null if it's always open. */
export function screenOfPath(pathname: string): Screen | null {
  const first = pathname.split("/")[1] ?? "";
  return isScreen(first) ? first : null;
}

/** Can open this path? Paths outside the list (settings, notifications) are always open. */
export function canOpen(pathname: string, allowed: Set<Screen> | null): boolean {
  const screen = screenOfPath(pathname);
  return !screen || !allowed || allowed.has(screen);
}

/** Where to send someone who can't open a page: their start page if allowed, else their first screen. */
export function fallbackPath(home: string, allowed: Set<Screen> | null): string {
  if (!allowed || (isScreen(home) && allowed.has(home))) return `/${home}`;
  const first = SCREENS.find((s) => allowed.has(s) && s !== "beebird");
  return first ? `/${first}` : "/notifications";
}
