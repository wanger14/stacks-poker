import { describe, expect, it } from "vitest";
import {
  ageOn, buildInvitePath, checkAge, minimumAge, parseInviteUrl, REGIONS, validateDisplayName, validateUsername,
} from "../src";

describe("age gate", () => {
  const today = new Date("2026-12-02T12:00:00Z");

  it("computes age by calendar date", () => {
    expect(ageOn("2007-12-02", today)).toBe(19); // birthday today
    expect(ageOn("2007-12-03", today)).toBe(18); // birthday tomorrow
    expect(ageOn("2000-01-01", today)).toBe(26);
  });

  it("treats Feb 29 birthdays as reached on Mar 1 in non-leap years", () => {
    expect(ageOn("2008-02-29", new Date("2027-02-28T12:00:00Z"))).toBe(18);
    expect(ageOn("2008-02-29", new Date("2027-03-01T12:00:00Z"))).toBe(19);
    expect(ageOn("2008-02-29", new Date("2028-02-29T12:00:00Z"))).toBe(20);
  });

  it("uses 19+ in Canada and 21+ in the US by default", () => {
    expect(minimumAge("CA-BC")).toBe(19);
    expect(minimumAge("CA-QC")).toBe(19);
    expect(minimumAge("US-NY")).toBe(21);
    expect(() => minimumAge("FR-75")).toThrow(/region/);
  });

  it("checks eligibility with a clear message", () => {
    expect(checkAge("2007-12-02", "CA-ON", today)).toMatchObject({ ok: true, age: 19, minimumAge: 19 });
    const no = checkAge("2008-06-01", "CA-ON", today);
    expect(no.ok).toBe(false);
    expect(no.message).toMatch(/19/);
    expect(checkAge("2005-06-01", "US-CA", today).ok).toBe(true);
  });

  it("rejects impossible dates", () => {
    expect(() => ageOn("2007-02-30", today)).toThrow(/date/);
    expect(() => ageOn("07-01-01", today)).toThrow(/date/);
    expect(() => ageOn("2030-01-01", today)).toThrow(/future/);
  });

  it("lists every Canadian province/territory and US state", () => {
    expect(REGIONS.filter((r) => r.country === "CA")).toHaveLength(13);
    expect(REGIONS.filter((r) => r.country === "US")).toHaveLength(51); // 50 + DC
    REGIONS.forEach((r) => expect(() => minimumAge(r.code)).not.toThrow());
  });
});

describe("usernames and display names", () => {
  it.each(["leo", "Maya_22", "a_b_c", "x".repeat(20)])("accepts %s", (u) => expect(validateUsername(u)).toEqual({ ok: true }));
  it.each([
    ["ab", /3/],
    ["x".repeat(21), /20/],
    ["leo wang", /letters/],
    ["léo", /letters/],
    ["admin", /taken/],
    ["Stacks", /taken/],
  ])("rejects %s", (u, msg) => {
    const r = validateUsername(u);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(msg);
  });

  it("validates display names", () => {
    expect(validateDisplayName("  Leo  ")).toEqual({ ok: true, value: "Leo" });
    expect(validateDisplayName("   ").ok).toBe(false);
    expect(validateDisplayName("x".repeat(41)).ok).toBe(false);
  });
});

describe("invite links", () => {
  it("builds paths", () => {
    expect(buildInvitePath({ type: "friend", username: "Leo_W" })).toBe("add/leo_w");
    expect(buildInvitePath({ type: "room", code: "a1b2c3d4e5f6" })).toBe("join/a1b2c3d4e5f6");
  });
  it.each([
    ["stacks://add/leo", { type: "friend", username: "leo" }],
    ["exp://192.168.1.5:8081/--/add/maya_22", { type: "friend", username: "maya_22" }],
    ["https://stacks.example.com/add/Leo?ref=qr", { type: "friend", username: "leo" }],
    ["stacks://join/a1b2c3d4e5f6", { type: "room", code: "a1b2c3d4e5f6" }],
  ])("parses %s", (url, expected) => expect(parseInviteUrl(url)).toEqual(expected));
  it.each(["stacks://add/", "stacks://add/a b", "https://x.com/hello", "not a url", "stacks://join/ZZZ"])("ignores %s", (url) =>
    expect(parseInviteUrl(url)).toBeNull());
});
