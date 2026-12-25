import { describe, expect, it } from "vitest";
import { CAKTO_ANNUAL_URL, CAKTO_MONTHLY_URL, trialPhase } from "./trial";
describe("trial controlado no app", () => {
  it("avisa a partir do dia 12 (2 dias restantes)", () => {
    expect(trialPhase("trial", 14)).toBe("active");
    expect(trialPhase("trial", 2)).toBe("ending");
    expect(trialPhase("trial", 0)).toBe("ended");
    expect(trialPhase("paid", 2)).toBe("none");
  });
  it("links Cakto oficiais", () => {
    expect(CAKTO_MONTHLY_URL).toContain("ry3yceb_1038441");
    expect(CAKTO_ANNUAL_URL).toContain("znf5ego");
  });
});
