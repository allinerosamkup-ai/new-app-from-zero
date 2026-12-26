import { describe, expect, it } from "vitest";
import { CAKTO_ANNUAL_URL, CAKTO_MONTHLY_URL, DEFAULT_BILLING_PLAN, resolveTrialSchedule, trialPhase } from "./trial";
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

describe("datas do teste", () => {
  it("mensal é o plano padrão", () => {
    expect(DEFAULT_BILLING_PLAN).toBe("monthly");
  });

  it("teste novo começa hoje e a primeira cobrança cai 14 dias depois", () => {
    const schedule = resolveTrialSchedule({ now: new Date(2026, 11, 26, 12, 0, 0) });
    expect(schedule.isExistingTrial).toBe(false);
    expect(schedule.startsAt?.getDate()).toBe(26);
    expect(schedule.trialEndsAt.getFullYear()).toBe(2027);
    expect(schedule.trialEndsAt.getMonth()).toBe(0);
    expect(schedule.trialEndsAt.getDate()).toBe(9);
    expect(schedule.firstChargeAt.getTime()).toBe(schedule.trialEndsAt.getTime());
  });

  it("teste já em andamento usa a data real de término", () => {
    const schedule = resolveTrialSchedule({
      now: new Date(2026, 11, 26, 12, 0, 0),
      trialEndsAt: "2026-12-30T12:00:00.000Z",
    });
    expect(schedule.isExistingTrial).toBe(true);
    expect(schedule.startsAt).toBeNull();
    expect(schedule.firstChargeAt.toISOString()).toBe("2026-12-30T12:00:00.000Z");
  });

  it("data vencida ou inválida não vira promessa: recomeça a conta a partir de hoje", () => {
    const schedule = resolveTrialSchedule({
      now: new Date(2026, 11, 26, 12, 0, 0),
      trialEndsAt: "não-é-data",
    });
    expect(schedule.isExistingTrial).toBe(false);
    expect(schedule.trialEndsAt.getDate()).toBe(9);
  });
});
