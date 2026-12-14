import { describe, expect, it } from "vitest";
import { allowedScreens, canOpen, defaultScreens, fallbackPath, screenOfPath, screensOfDepartment } from "./screens";

const bd = { name: "Business Development" };
const design = { name: "Graphic Design" };

describe("department screens", () => {
  it("owners, admins and accounts without departments see everything", () => {
    expect(allowedScreens({ role: "owner", accountHasDepartments: true, myDepartments: [bd] })).toBeNull();
    expect(allowedScreens({ role: "admin", accountHasDepartments: true, myDepartments: [] })).toBeNull();
    expect(allowedScreens({ role: "agent", accountHasDepartments: false, myDepartments: [] })).toBeNull();
  });

  it("gives Business Development its starting screens", () => {
    const s = allowedScreens({ role: "agent", accountHasDepartments: true, myDepartments: [bd] })!;
    expect(s.has("pipelines")).toBe(true);
    expect(s.has("lead-radar")).toBe(true);
    expect(s.has("operations")).toBe(false);
    expect(s.has("broadcasts")).toBe(false);
  });

  it("joins the screens of every department someone is in", () => {
    const s = allowedScreens({ role: "agent", accountHasDepartments: true, myDepartments: [bd, design] })!;
    expect(s.has("pipelines") && s.has("my-work")).toBe(true);
  });

  it("uses an admin's saved ticks over the starting set, and drops unknown names", () => {
    expect(screensOfDepartment({ name: "Business Development", screens: ["inbox", "nope"] })).toEqual(["inbox"]);
    expect(screensOfDepartment({ name: "Business Development", screens: [] })).toEqual([]);
  });

  it("someone in no department sees nothing listed once departments exist", () => {
    expect(allowedScreens({ role: "agent", accountHasDepartments: true, myDepartments: [] })!.size).toBe(0);
  });

  it("matches department names like the start-page rules", () => {
    expect(defaultScreens("Operations")).toContain("operations");
    expect(defaultScreens("Reception")).toEqual(["inbox", "my-work", "contacts"]);
    expect(defaultScreens("Something new")).toContain("dashboard");
  });

  it("maps paths to screens and keeps settings and notifications open", () => {
    expect(screenOfPath("/pipelines/abc")).toBe("pipelines");
    expect(screenOfPath("/settings")).toBeNull();
    const s = allowedScreens({ role: "agent", accountHasDepartments: true, myDepartments: [design] });
    expect(canOpen("/operations", s)).toBe(false);
    expect(canOpen("/my-work", s)).toBe(true);
    expect(canOpen("/notifications", s)).toBe(true);
  });

  it("falls back to the start page, or the first open screen", () => {
    const s = allowedScreens({ role: "agent", accountHasDepartments: true, myDepartments: [design] });
    expect(fallbackPath("my-work", s)).toBe("/my-work");
    expect(fallbackPath("dashboard", s)).toBe("/campaigns");
    expect(fallbackPath("dashboard", new Set())).toBe("/notifications");
    expect(fallbackPath("dashboard", null)).toBe("/dashboard");
  });
});
