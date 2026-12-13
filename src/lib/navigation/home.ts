// Where someone lands after signing in. A person's own choice
// (profiles.home_page) wins; otherwise it follows their department.

export const HOME_PAGES = [
  "dashboard",
  "inbox",
  "campaigns",
  "my-work",
  "operations",
  "pipelines",
  "contacts",
] as const;
export type HomePage = (typeof HOME_PAGES)[number];

export function isHomePage(v: unknown): v is HomePage {
  return typeof v === "string" && (HOME_PAGES as readonly string[]).includes(v);
}

/** Department name patterns, checked in this order. */
const RULES: ReadonlyArray<[RegExp, HomePage]> = [
  [/operation|\bops\b|account manag|project manag/i, "operations"],
  [/design|creative|graphic|studio|video|content/i, "my-work"],
  [/digital|perform|media|social|\bads?\b|seo/i, "my-work"],
  [/business|\bbd\b|sales|growth/i, "pipelines"],
  [/reception|support|front/i, "inbox"],
];

export function homeFor(opts: {
  chosen?: string | null;
  role?: string | null;
  departmentNames?: readonly string[];
}): HomePage {
  if (isHomePage(opts.chosen)) return opts.chosen;
  // Owners and admins see the whole business first.
  if (opts.role === "owner" || opts.role === "admin") return "dashboard";
  for (const [pattern, page] of RULES) {
    if ((opts.departmentNames ?? []).some((n) => pattern.test(n))) return page;
  }
  return "dashboard";
}

/** Once per browser session, so opening Dashboard on purpose later stays there. */
export const HOME_ROUTED_KEY = "wacrm.home-routed";
