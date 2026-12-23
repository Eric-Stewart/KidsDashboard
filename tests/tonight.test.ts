import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDemo } from "../lib/demo";
import {
  buildChildTonightSummary,
  buildTonightView,
  formatLunchBalance,
  formatStaleAge,
  getChildFreshness,
  isZeroScore,
  STALE_AFTER_MS,
} from "../lib/tonight";
import type { Assignment, DashboardData, Integration } from "../lib/types";

function makeAssignment(overrides: Partial<Assignment> = {}): Assignment {
  return {
    id: "a-1",
    child: "E",
    courseId: "e-math",
    course: "Mathematics",
    title: "Practice sheet",
    description: "",
    dueDate: "2026-12-23T20:00:00.000Z",
    dueDateOnly: true,
    assignedDate: "2026-12-20T20:00:00.000Z",
    status: "DUE_SOON",
    type: "ASSIGNMENT",
    pointsEarned: null,
    pointsPossible: 10,
    grade: null,
    sources: [{ source: "GENESIS", url: null }],
    ...overrides,
  };
}

function makeIntegration(
  id: string,
  lastSuccess: string | null,
): Integration {
  return {
    id,
    label: id,
    status: lastSuccess ? "SUCCESS" : "NOT_CONNECTED",
    lastAttempt: lastSuccess,
    lastSuccess,
  };
}

test("isZeroScore flags explicit zero points or zero percent, not null or 0/0", () => {
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: 0, pointsPossible: 10 })), true);
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: 0, pointsPossible: null })), true);
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: null, grade: 0, pointsPossible: 20 })), true);
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: null, grade: null })), false);
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: 8, pointsPossible: 10 })), false);
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: 0, pointsPossible: 0 })), false);
  assert.equal(isZeroScore(makeAssignment({ pointsEarned: null, grade: 0, pointsPossible: 0 })), false);
});

test("buildChildTonightSummary buckets due tonight, tomorrow, missing/zero, and tests this week", () => {
  // Wednesday Dec 23, 2026 at 16:00 EST (21:00 UTC)
  const now = "2026-12-23T21:00:00.000Z";
  const data: DashboardData = {
    demo: false,
    now,
    courses: [],
    changes: [],
    lunch: [
      { child: "E", balance: 14.5, observedAt: "2026-12-23T18:00:00.000Z" },
      { child: "A", balance: null, observedAt: null },
    ],
    integrations: [
      makeIntegration("genesis", "2026-12-23T19:30:00.000Z"),
      makeIntegration("google-e", "2026-12-23T20:15:00.000Z"),
      makeIntegration("google-a", "2026-12-23T20:15:00.000Z"),
    ],
    assignments: [
      makeAssignment({ id: "today", title: "Due today", dueDate: "2026-12-23T20:00:00.000Z" }),
      makeAssignment({ id: "today-done", title: "Already submitted", dueDate: "2026-12-23T20:00:00.000Z", status: "SUBMITTED" }),
      makeAssignment({ id: "tomorrow-test", title: "Math quiz", type: "TEST", status: "UPCOMING", dueDate: "2026-12-24T20:00:00.000Z" }),
      makeAssignment({ id: "sunday-test", title: "Science quiz", type: "TEST", status: "UPCOMING", dueDate: "2026-12-27T20:00:00.000Z" }),
      makeAssignment({ id: "next-week-test", title: "Next week exam", type: "TEST", status: "UPCOMING", dueDate: "2026-12-28T20:00:00.000Z" }),
      makeAssignment({ id: "graded-test", title: "Past graded test", type: "TEST", status: "GRADED", pointsEarned: 90, pointsPossible: 100, dueDate: "2026-12-23T20:00:00.000Z" }),
      makeAssignment({ id: "missing", title: "Missing lab", status: "MISSING", dueDate: "2026-12-21T20:00:00.000Z" }),
      makeAssignment({ id: "zero", title: "Zero quiz", status: "GRADED", pointsEarned: 0, pointsPossible: 10, dueDate: "2026-12-22T20:00:00.000Z" }),
      makeAssignment({ id: "missing-zero", title: "Missing zero", status: "MISSING", pointsEarned: 0, pointsPossible: 5, dueDate: "2026-12-20T20:00:00.000Z" }),
      makeAssignment({ id: "other-child", child: "A", title: "Ada homework", dueDate: "2026-12-23T20:00:00.000Z" }),
    ],
  };

  const eric = buildChildTonightSummary(data, "E");
  assert.deepEqual(eric.dueTonight.map((a) => a.id), ["today"]);
  assert.deepEqual(eric.dueTomorrow.map((a) => a.id), ["tomorrow-test"]);
  assert.deepEqual(
    eric.missingOrZero.map((x) => [x.assignment.id, x.reason]),
    [
      ["missing-zero", "missing-and-zero"],
      ["missing", "missing"],
      ["zero", "zero"],
    ],
  );
  assert.deepEqual(eric.testsThisWeek.map((a) => a.id), [
    "tomorrow-test",
    "sunday-test",
  ]);
  assert.equal(eric.weekEndLabel, "Sun, Dec 27");
  assert.equal(eric.lunch.balance, 14.5);
  assert.equal(eric.freshness.stale, false);
  assert.equal(eric.freshness.timeLabel, "14:30");

  const ada = buildChildTonightSummary(data, "A");
  assert.deepEqual(ada.dueTonight.map((a) => a.id), ["other-child"]);
  assert.equal(ada.lunch.balance, null);
});

test("freshness uses school timezone HH:MM and flags stale strictly past 3 hours", () => {
  const now = "2026-12-23T21:00:00.000Z"; // 16:00 EST

  // Exactly 3h old (18:00 UTC = 13:00 EST) -> NOT stale
  const exact = getChildFreshness(
    [
      makeIntegration("genesis", new Date(Date.parse(now) - STALE_AFTER_MS).toISOString()),
      makeIntegration("google-e", now),
    ],
    "E",
    now,
    false,
  );
  assert.equal(exact.stale, false);
  assert.equal(exact.reason, "fresh");
  assert.equal(exact.timeLabel, "13:00");

  // 3h 1m old -> STALE, oldest source wins over newer Classroom sync
  const stale = getChildFreshness(
    [
      makeIntegration("genesis", new Date(Date.parse(now) - STALE_AFTER_MS - 60_000).toISOString()),
      makeIntegration("google-e", now),
    ],
    "E",
    now,
    false,
  );
  assert.equal(stale.stale, true);
  assert.equal(stale.reason, "stale");
  assert.equal(stale.timeLabel, "12:59");
  assert.equal(formatStaleAge(stale.ageMs!), "3h 1m old");

  // Missing collection -> stale with reason missing
  const missing = getChildFreshness(
    [makeIntegration("genesis", null), makeIntegration("google-e", null)],
    "E",
    now,
    false,
  );
  assert.equal(missing.stale, true);
  assert.equal(missing.reason, "missing");
  assert.equal(missing.timeLabel, null);

  // Future timestamp (clock skew) -> not stale
  const skewed = getChildFreshness(
    [makeIntegration("genesis", "2026-12-23T21:05:00.000Z")],
    "E",
    now,
    false,
  );
  assert.equal(skewed.stale, false);
  assert.equal(skewed.timeLabel, "16:05");
});

test("buildTonightView works with demo data without false stale warnings", () => {
  const now = "2026-12-23T21:00:00.000Z";
  const view = buildTonightView(makeDemo(now));
  assert.equal(view.freshness.reason, "demo");
  assert.equal(view.freshness.stale, false);
  assert.equal(view.freshness.timeLabel, "16:00");
  assert.equal(view.children.length, 2);
  assert.equal(view.children[0].child, "E");
  assert.equal(view.children[1].child, "A");
  assert.equal(view.children[0].missingOrZero.length, 2);
  assert.equal(view.children[0].dueTonight.length, 1);
  assert.equal(view.children[0].dueTomorrow.length, 1);
  assert.equal(view.children[1].dueTonight.length, 2);
  assert.equal(view.children[1].testsThisWeek.length, 1);
});

test("format helpers handle null, currency, and multi-day stale age", () => {
  assert.equal(formatLunchBalance(null), "—");
  assert.equal(formatLunchBalance(18.42), "$18.42");
  assert.equal(formatStaleAge(4 * 3_600_000), "4h old");
  assert.equal(formatStaleAge(52 * 3_600_000), "2d 4h old");
  assert.equal(formatStaleAge(48 * 3_600_000), "2d old");
});
