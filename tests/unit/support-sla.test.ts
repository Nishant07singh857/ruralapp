import { describe, expect, it } from "vitest";
import {
  priorityForCategory,
  requiredEscalationLevel,
  slaDueTimes,
  slaState,
} from "@/lib/support-sla";

// Support SLA: auto-priority, due windows, breach + escalation levels.

const CREATED = new Date("2026-12-12T10:00:00Z");
const hoursAfter = (h: number) => new Date(CREATED.getTime() + h * 3600_000);

describe("priorityForCategory", () => {
  it("maps categories to priorities, unknown -> NORMAL", () => {
    expect(priorityForCategory("PRESCRIPTION")).toBe("URGENT");
    expect(priorityForCategory("PAYMENT")).toBe("URGENT");
    expect(priorityForCategory("ORDER")).toBe("HIGH");
    expect(priorityForCategory("DELIVERY")).toBe("HIGH");
    expect(priorityForCategory("REFUND")).toBe("HIGH");
    expect(priorityForCategory("ACCOUNT")).toBe("NORMAL");
    expect(priorityForCategory("WHATEVER")).toBe("NORMAL");
  });
});

describe("slaDueTimes", () => {
  it("URGENT 1h/8h, HIGH 4h/24h, NORMAL 8h/48h, LOW 24h/120h", () => {
    expect(slaDueTimes("URGENT", CREATED)).toEqual({
      firstResponseDueAt: hoursAfter(1),
      resolutionDueAt: hoursAfter(8),
    });
    expect(slaDueTimes("HIGH", CREATED).firstResponseDueAt).toEqual(hoursAfter(4));
    expect(slaDueTimes("NORMAL", CREATED).resolutionDueAt).toEqual(hoursAfter(48));
    expect(slaDueTimes("LOW", CREATED).resolutionDueAt).toEqual(hoursAfter(120));
  });
});

describe("slaState / requiredEscalationLevel", () => {
  const urgent = {
    status: "OPEN",
    priority: "URGENT",
    createdAt: CREATED,
    ...slaDueTimes("URGENT", CREATED),
  };

  it("on track before deadlines, at risk in last 25% of window", () => {
    expect(slaState(urgent, hoursAfter(0.5)).firstResponseStatus).toBe("ON_TRACK");
    expect(slaState(urgent, hoursAfter(0.9)).firstResponseStatus).toBe("AT_RISK");
    expect(requiredEscalationLevel(urgent, hoursAfter(0.9))).toBe(0);
  });

  it("first-response breach -> level 1, resolution breach -> level 2", () => {
    const at2h = slaState(urgent, hoursAfter(2));
    expect(at2h.firstResponseStatus).toBe("BREACHED");
    expect(at2h.breached).toBe(true);
    expect(requiredEscalationLevel(urgent, hoursAfter(2))).toBe(1);
    expect(requiredEscalationLevel(urgent, hoursAfter(9))).toBe(2);
  });

  it("answered in time = MET; answered late = MET_LATE but no live escalation", () => {
    const answered = { ...urgent, status: "IN_PROGRESS", firstRespondedAt: hoursAfter(0.5) };
    expect(slaState(answered, hoursAfter(2)).firstResponseStatus).toBe("MET");
    expect(requiredEscalationLevel(answered, hoursAfter(2))).toBe(0);

    const late = { ...urgent, status: "IN_PROGRESS", firstRespondedAt: hoursAfter(2) };
    expect(slaState(late, hoursAfter(3)).firstResponseStatus).toBe("MET_LATE");
    expect(slaState(late, hoursAfter(3)).breached).toBe(true);
    expect(requiredEscalationLevel(late, hoursAfter(3))).toBe(0); // resolution still open
    expect(requiredEscalationLevel(late, hoursAfter(9))).toBe(2);
  });

  it("resolved tickets never escalate; legacy null due fields are derived", () => {
    const resolved = {
      status: "RESOLVED", priority: "HIGH", createdAt: CREATED,
      firstResponseDueAt: null, resolutionDueAt: null,
      firstRespondedAt: hoursAfter(1), resolvedAt: hoursAfter(10),
    };
    const state = slaState(resolved, hoursAfter(100));
    expect(state.firstResponseDueAt).toEqual(hoursAfter(4)); // derived
    expect(state.resolutionStatus).toBe("MET");
    expect(requiredEscalationLevel(resolved, hoursAfter(100))).toBe(0);

    const legacyOpen = {
      status: "OPEN", priority: "NORMAL", createdAt: CREATED,
      firstResponseDueAt: null, resolutionDueAt: null, firstRespondedAt: null,
    };
    expect(requiredEscalationLevel(legacyOpen, hoursAfter(9))).toBe(1);
  });
});
