import { describe, expect, it } from "vitest";
import en from "./en.json";
import te from "./te.json";
import { t } from "./index";
import { TRANSITIONS } from "../domain/booking";

const keys = (o: unknown, prefix = ""): string[] =>
  Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
    typeof v === "object" && v ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]);

describe("translations", () => {
  it("Telugu and English have exactly the same keys", () => {
    expect(keys(te).sort()).toEqual(keys(en).sort());
  });
  it("no empty strings", () => {
    for (const d of [en, te]) for (const k of keys(d)) expect(t(d === en ? "en" : "te", k).trim()).not.toBe("");
  });
  it("every status has a label in both languages", () => {
    const statuses = new Set(TRANSITIONS.flatMap(([f, to]) => [f, to]));
    for (const s of statuses) { expect(keys(en)).toContain(`status.${s}`); expect(keys(te)).toContain(`status.${s}`); }
  });
  it("every error code the actions can emit has a label", () => {
    for (const c of ["required", "phone", "consent", "service", "zone", "generic"]) expect(keys(te)).toContain(`error.${c}`);
  });
  it("falls back to English then to the key", () => {
    expect(t("te", "nope.missing")).toBe("nope.missing");
  });
});
