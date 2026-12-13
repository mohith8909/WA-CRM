import { describe, expect, it } from "vitest";
import { homeFor, isHomePage } from "./home";

describe("homeFor", () => {
  it("uses the person's own choice first", () => {
    expect(homeFor({ chosen: "inbox", role: "owner", departmentNames: ["Operations"] })).toBe("inbox");
  });
  it("sends owners and admins to the dashboard", () => {
    expect(homeFor({ role: "owner", departmentNames: ["Graphic Design"] })).toBe("dashboard");
    expect(homeFor({ role: "admin" })).toBe("dashboard");
  });
  it("follows the department", () => {
    expect(homeFor({ role: "agent", departmentNames: ["Graphic Design"] })).toBe("my-work");
    expect(homeFor({ role: "agent", departmentNames: ["Digital"] })).toBe("my-work");
    expect(homeFor({ role: "agent", departmentNames: ["Operations"] })).toBe("operations");
    expect(homeFor({ role: "agent", departmentNames: ["Business Development"] })).toBe("pipelines");
    expect(homeFor({ role: "agent", departmentNames: ["Reception"] })).toBe("inbox");
  });
  it("prefers Operations when someone is in several departments", () => {
    expect(homeFor({ role: "agent", departmentNames: ["Digital", "Operations"] })).toBe("operations");
  });
  it("falls back to the dashboard", () => {
    expect(homeFor({ role: "agent", departmentNames: [] })).toBe("dashboard");
    expect(homeFor({ role: "viewer", departmentNames: ["Finance"] })).toBe("dashboard");
  });
  it("ignores an unknown saved value", () => {
    expect(isHomePage("settings")).toBe(false);
    expect(homeFor({ chosen: "settings", role: "agent", departmentNames: ["Digital"] })).toBe("my-work");
  });
});
