import { differenceInCalendarDays, endOfWeek, format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import {
  dayDistance,
  openAssignment,
  SCHOOL_TIMEZONE,
  schoolDay,
} from "./dates";
import type { Assignment, Child, DashboardData, Integration } from "./types";

export const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

export type SourceFreshness = {
  id: string;
  label: string;
  lastSuccess: string | null;
  timeLabel: string | null;
  stale: boolean;
};

export type CollectionFreshness = {
  asOf: string | null;
  timeLabel: string | null;
  ageMs: number | null;
  stale: boolean;
  reason: "fresh" | "stale" | "missing" | "demo";
  sources: SourceFreshness[];
};

export type TonightIssueReason = "missing" | "zero" | "missing-and-zero";

export type TonightIssue = {
  assignment: Assignment;
  reason: TonightIssueReason;
};

export type ChildTonightSummary = {
  child: Child;
  freshness: CollectionFreshness;
  dueTonight: Assignment[];
  dueTomorrow: Assignment[];
  missingOrZero: TonightIssue[];
  testsThisWeek: Assignment[];
  weekEndLabel: string;
  lunch: {
    balance: number | null;
    observedAt: string | null;
  };
};

const shortSourceLabels: Record<string, string> = {
  genesis: "Genesis",
  "google-e": "Classroom",
  "google-a": "Classroom",
};

function compareAssignments(a: Assignment, b: Assignment): number {
  const aDue = a.dueDate ?? "\uffff";
  const bDue = b.dueDate ?? "\uffff";
  return (
    aDue.localeCompare(bDue) ||
    a.course.localeCompare(b.course) ||
    a.title.localeCompare(b.title)
  );
}

export function isZeroScore(assignment: Assignment): boolean {
  if (assignment.pointsPossible === 0) return false;
  return assignment.pointsEarned === 0 || assignment.grade === 0;
}

export function formatTimeHHMM(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatInTimeZone(date, SCHOOL_TIMEZONE, "HH:mm");
}

export function formatStaleAge(ageMs: number): string {
  const totalMinutes = Math.max(0, Math.floor(ageMs / 60_000));
  const totalHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (totalHours >= 48) {
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days}d ${hours}h old` : `${days}d old`;
  }
  return minutes > 0 ? `${totalHours}h ${minutes}m old` : `${totalHours}h old`;
}

export function formatLunchBalance(balance: number | null): string {
  if (balance == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(balance);
}

export function formatIssueScore(assignment: Assignment): string | null {
  if (assignment.pointsEarned != null) {
    return `${assignment.pointsEarned} / ${assignment.pointsPossible ?? "—"}`;
  }
  if (assignment.grade != null) {
    return `${assignment.grade}%`;
  }
  return null;
}

function buildFreshness(
  integrations: Integration[],
  sourceIds: string[],
  now: string,
  demo: boolean,
): CollectionFreshness {
  const nowMs = new Date(now).getTime();
  const sources: SourceFreshness[] = sourceIds.map((id) => {
    const match = integrations.find((i) => i.id === id);
    const lastSuccess = match?.lastSuccess ?? null;
    const ageMs = lastSuccess ? nowMs - new Date(lastSuccess).getTime() : null;
    const label = shortSourceLabels[id] ?? match?.label ?? id;
    return {
      id,
      label,
      lastSuccess,
      timeLabel: formatTimeHHMM(lastSuccess),
      stale: demo ? false : ageMs == null || ageMs > STALE_AFTER_MS,
    };
  });

  if (demo) {
    return {
      asOf: now,
      timeLabel: formatTimeHHMM(now),
      ageMs: 0,
      stale: false,
      reason: "demo",
      sources,
    };
  }

  const collected = sources.filter(
    (s): s is SourceFreshness & { lastSuccess: string } =>
      s.lastSuccess !== null,
  );
  if (collected.length === 0) {
    return {
      asOf: null,
      timeLabel: null,
      ageMs: null,
      stale: true,
      reason: "missing",
      sources,
    };
  }

  // Use the oldest successful collection so staleness is never masked by a newer source.
  const oldest = collected.reduce((prev, curr) =>
    new Date(curr.lastSuccess).getTime() < new Date(prev.lastSuccess).getTime()
      ? curr
      : prev,
  );
  const ageMs = nowMs - new Date(oldest.lastSuccess).getTime();
  const stale = ageMs > STALE_AFTER_MS;

  return {
    asOf: oldest.lastSuccess,
    timeLabel: formatTimeHHMM(oldest.lastSuccess),
    ageMs,
    stale,
    reason: stale ? "stale" : "fresh",
    sources,
  };
}

export function getChildFreshness(
  integrations: Integration[],
  child: Child,
  now: string,
  demo: boolean,
): CollectionFreshness {
  return buildFreshness(
    integrations,
    ["genesis", `google-${child.toLowerCase()}`],
    now,
    demo,
  );
}

export function getOverallFreshness(
  integrations: Integration[],
  now: string,
  demo: boolean,
): CollectionFreshness {
  return buildFreshness(
    integrations,
    ["genesis", "google-e", "google-a"],
    now,
    demo,
  );
}

export function buildChildTonightSummary(
  data: DashboardData,
  child: Child,
): ChildTonightSummary {
  const today = schoolDay(data.now);
  const weekEnd = endOfWeek(today, { weekStartsOn: 1 });
  const weekDaysLeft = differenceInCalendarDays(weekEnd, today);
  const weekEndLabel = format(weekEnd, "EEE, MMM d");

  const childAssignments = data.assignments.filter((a) => a.child === child);

  const dueTonight = childAssignments
    .filter(
      (a) =>
        openAssignment(a) &&
        a.dueDate !== null &&
        dayDistance(a.dueDate, data.now) === 0,
    )
    .sort(compareAssignments);

  const dueTomorrow = childAssignments
    .filter(
      (a) =>
        openAssignment(a) &&
        a.dueDate !== null &&
        dayDistance(a.dueDate, data.now) === 1,
    )
    .sort(compareAssignments);

  const missingOrZero: TonightIssue[] = childAssignments
    .flatMap<TonightIssue>((a) => {
      const missing = a.status === "MISSING";
      const zero = isZeroScore(a);
      if (!missing && !zero) return [];
      const reason: TonightIssueReason =
        missing && zero ? "missing-and-zero" : missing ? "missing" : "zero";
      return [{ assignment: a, reason }];
    })
    .sort((a, b) => {
      const aMissing = a.reason === "zero" ? 1 : 0;
      const bMissing = b.reason === "zero" ? 1 : 0;
      return aMissing - bMissing || compareAssignments(a.assignment, b.assignment);
    });

  const testsThisWeek = childAssignments
    .filter((a) => {
      if (a.type !== "TEST" || !openAssignment(a) || !a.dueDate) return false;
      const diff = dayDistance(a.dueDate, data.now);
      return diff >= 0 && diff <= weekDaysLeft;
    })
    .sort(compareAssignments);

  const lunchEntry = data.lunch.find((l) => l.child === child);

  return {
    child,
    freshness: getChildFreshness(
      data.integrations,
      child,
      data.now,
      data.demo,
    ),
    dueTonight,
    dueTomorrow,
    missingOrZero,
    testsThisWeek,
    weekEndLabel,
    lunch: {
      balance: lunchEntry?.balance ?? null,
      observedAt: lunchEntry?.observedAt ?? null,
    },
  };
}

export function buildTonightView(data: DashboardData) {
  return {
    freshness: getOverallFreshness(data.integrations, data.now, data.demo),
    children: (["E", "A"] as const).map((child) =>
      buildChildTonightSummary(data, child),
    ),
  };
}
