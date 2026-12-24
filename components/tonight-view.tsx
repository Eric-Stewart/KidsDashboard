"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Check,
  Clock,
  GraduationCap,
  Printer,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { childName } from "@/lib/children";
import { scheduleDashboardRefresh } from "@/lib/dashboard-refresh";
import { dateLabel, SCHOOL_TIMEZONE } from "@/lib/dates";
import { lunchBalanceLabel } from "@/lib/lunch-balance-label";
import {
  buildTonightView,
  formatIssueScore,
  formatLunchBalance,
  formatStaleAge,
  type ChildTonightSummary,
  type CollectionFreshness,
} from "@/lib/tonight";
import type { Assignment, DashboardData } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  AssignmentDetail,
  ChildAvatar,
  DataWarning,
  PageHeading,
  StatusBadge,
} from "./shared";

function sourceListLabel(freshness: CollectionFreshness): string | null {
  if (freshness.reason === "demo") return null;
  const parts = freshness.sources.map((s) =>
    s.timeLabel ? `${s.label} ${s.timeLabel}` : `${s.label} not synced`,
  );
  return parts.length ? parts.join(" · ") : null;
}

function FreshnessNotice({
  freshness,
  compact = false,
}: {
  freshness: CollectionFreshness;
  compact?: boolean;
}) {
  const details = sourceListLabel(freshness);

  if (freshness.reason === "demo") {
    return (
      <div className={`freshness-bar demo ${compact ? "compact" : ""}`} role="status">
        <Clock size={compact ? 13 : 15} aria-hidden="true" />
        <span>
          <strong>Sample data as of {freshness.timeLabel}</strong>
          {!compact && " · Eastern Time · fictional preview"}
        </span>
      </div>
    );
  }

  if (freshness.stale) {
    const headline =
      freshness.reason === "missing"
        ? "No collection recorded yet"
        : `Data as of ${freshness.timeLabel}`;
    const detail =
      freshness.reason === "missing"
        ? "Stale · waiting for school data"
        : `Stale (${formatStaleAge(freshness.ageMs ?? 0)} — over 3h old)`;
    return (
      <div className={`freshness-bar stale ${compact ? "compact" : ""}`} role="status">
        <AlertTriangle size={compact ? 14 : 16} aria-hidden="true" />
        <div className="freshness-copy">
          <span>
            <strong>{headline}</strong>
            <span aria-hidden="true">·</span>
            <span className="stale-tag">{detail}</span>
          </span>
          {!compact && details && (
            <span className="freshness-sources">{details}</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`freshness-bar fresh ${compact ? "compact" : ""}`} role="status">
      <Clock size={compact ? 13 : 15} aria-hidden="true" />
      <div className="freshness-copy">
        <span>
          <strong>Data as of {freshness.timeLabel}</strong>
          {!compact && " ET"}
        </span>
        {!compact && details && (
          <span className="freshness-sources">{details}</span>
        )}
      </div>
    </div>
  );
}

function sourceSummary(assignment: Assignment): string {
  return assignment.sources
    .map((s) => (s.source === "GENESIS" ? "Genesis" : "Classroom"))
    .join(" + ");
}

function TonightRow({
  assignment,
  now,
  onSelect,
  trailing,
  showCheckbox = true,
}: {
  assignment: Assignment;
  now: string;
  onSelect: (a: Assignment) => void;
  trailing: React.ReactNode;
  showCheckbox?: boolean;
}) {
  return (
    <button
      type="button"
      className="tonight-row"
      onClick={() => onSelect(assignment)}
    >
      {showCheckbox && <span className="print-check" aria-hidden="true" />}
      <div className="tonight-row-main">
        <span className="assignment-course">
          {assignment.course}
          {assignment.type !== "ASSIGNMENT" && (
            <span className="type-label">
              {assignment.type === "TEST" ? "Test" : "Project"}
            </span>
          )}
        </span>
        <strong>{assignment.title}</strong>
        <span className="tonight-row-meta">
          {sourceSummary(assignment)}
          {assignment.dueDate && (
            <>
              {" · "}
              {dateLabel(assignment.dueDate, now)}
            </>
          )}
        </span>
      </div>
      <div className="tonight-row-end">{trailing}</div>
    </button>
  );
}

function SectionEmpty({ text }: { text: string }) {
  return (
    <p className="tonight-empty">
      <Check size={14} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

function ChildSummaryCard({
  summary,
  data,
  onSelect,
}: {
  summary: ChildTonightSummary;
  data: DashboardData;
  onSelect: (a: Assignment) => void;
}) {
  const name = childName(summary.child);
  const issueCount = summary.missingOrZero.length;
  const subtitleParts = [
    issueCount
      ? `${issueCount} missing / zero`
      : "No missing or zero",
    summary.dueTonight.length
      ? `${summary.dueTonight.length} due tonight`
      : "Nothing due tonight",
    summary.testsThisWeek.length
      ? `${summary.testsThisWeek.length} test${summary.testsThisWeek.length === 1 ? "" : "s"} this week`
      : null,
  ].filter(Boolean);

  return (
    <article
      className={`panel tonight-card child-${summary.child.toLowerCase()}`}
      aria-labelledby={`tonight-child-${summary.child}`}
    >
      <header className="tonight-card-head">
        <div className="tonight-card-identity">
          <ChildAvatar child={summary.child} />
          <div>
            <h2 id={`tonight-child-${summary.child}`}>{name}</h2>
            <p className="tonight-card-subtitle">
              {subtitleParts.join(" · ")}
            </p>
          </div>
        </div>
        <div className="tonight-lunch">
          <span className="tonight-lunch-amount">
            {formatLunchBalance(summary.lunch.balance)}
          </span>
          <span className="tonight-lunch-label">
            <Wallet size={13} aria-hidden="true" /> Lunch balance
          </span>
          <span className="tonight-lunch-note">
            {lunchBalanceLabel(summary.lunch.observedAt, data.demo)}
          </span>
        </div>
      </header>

      <div className="tonight-card-freshness">
        <FreshnessNotice freshness={summary.freshness} compact />
        {!data.demo &&
          summary.freshness.sources.some((s) => s.lastSuccess === null) &&
          summary.freshness.reason !== "missing" && (
            <span className="tonight-partial-note">
              {summary.freshness.sources
                .filter((s) => s.lastSuccess === null)
                .map((s) => s.label)
                .join(", ")}{" "}
              not synced yet
            </span>
          )}
      </div>

      <div className="tonight-sections">
        <section className="tonight-section">
          <div className="tonight-section-head">
            <span className="section-icon attention-icon" aria-hidden="true">
              <AlertCircle size={16} />
            </span>
            <h3>Missing / zero items</h3>
            <span
              className={`count-pill ${issueCount ? "tonight-count-alert" : "tonight-count-muted"}`}
            >
              {issueCount}
            </span>
          </div>
          {issueCount ? (
            <div className="tonight-list">
              {summary.missingOrZero.map(({ assignment, reason }) => {
                const score = formatIssueScore(assignment);
                const badgeText =
                  reason === "missing-and-zero"
                    ? "Missing · Zero"
                    : reason === "missing"
                      ? "Missing"
                      : "Zero score";
                return (
                  <TonightRow
                    key={assignment.id}
                    assignment={assignment}
                    now={data.now}
                    onSelect={onSelect}
                    trailing={
                      <>
                        {score && <span className="score-label">{score}</span>}
                        <span className="status-badge status-missing">
                          {badgeText}
                        </span>
                      </>
                    }
                  />
                );
              })}
            </div>
          ) : (
            <SectionEmpty text="No missing or zero items reported." />
          )}
        </section>

        <section className="tonight-section">
          <div className="tonight-section-head">
            <span className="section-icon" aria-hidden="true">
              <Clock size={16} />
            </span>
            <h3>Due tonight</h3>
            <span
              className={`count-pill ${summary.dueTonight.length ? "" : "tonight-count-muted"}`}
            >
              {summary.dueTonight.length}
            </span>
          </div>
          {summary.dueTonight.length ? (
            <div className="tonight-list">
              {summary.dueTonight.map((a) => (
                <TonightRow
                  key={a.id}
                  assignment={a}
                  now={data.now}
                  onSelect={onSelect}
                  trailing={<StatusBadge assignment={a} now={data.now} />}
                />
              ))}
            </div>
          ) : (
            <SectionEmpty text="Nothing due tonight." />
          )}
        </section>

        <section className="tonight-section">
          <div className="tonight-section-head">
            <span className="section-icon" aria-hidden="true">
              <CalendarDays size={16} />
            </span>
            <h3>Due tomorrow</h3>
            <span
              className={`count-pill ${summary.dueTomorrow.length ? "" : "tonight-count-muted"}`}
            >
              {summary.dueTomorrow.length}
            </span>
          </div>
          {summary.dueTomorrow.length ? (
            <div className="tonight-list">
              {summary.dueTomorrow.map((a) => (
                <TonightRow
                  key={a.id}
                  assignment={a}
                  now={data.now}
                  onSelect={onSelect}
                  trailing={<StatusBadge assignment={a} now={data.now} />}
                />
              ))}
            </div>
          ) : (
            <SectionEmpty text="Nothing due tomorrow." />
          )}
        </section>

        <section className="tonight-section">
          <div className="tonight-section-head">
            <span className="section-icon" aria-hidden="true">
              <GraduationCap size={16} />
            </span>
            <h3>Tests this week</h3>
            <span
              className={`count-pill ${summary.testsThisWeek.length ? "" : "tonight-count-muted"}`}
            >
              {summary.testsThisWeek.length}
            </span>
            <span className="tonight-section-hint">
              through {summary.weekEndLabel}
            </span>
          </div>
          {summary.testsThisWeek.length ? (
            <div className="tonight-list">
              {summary.testsThisWeek.map((a) => (
                <TonightRow
                  key={a.id}
                  assignment={a}
                  now={data.now}
                  onSelect={onSelect}
                  showCheckbox={false}
                  trailing={
                    <span className="due-label">
                      {dateLabel(a.dueDate, data.now)}
                    </span>
                  }
                />
              ))}
            </div>
          ) : (
            <SectionEmpty text="No tests remaining this week." />
          )}
        </section>
      </div>
    </article>
  );
}

export function TonightView({ data }: { data: DashboardData }) {
  const router = useRouter();
  const params = useSearchParams();
  const [reloading, startReload] = useTransition();
  const [selected, setSelected] = useState<Assignment | null>(null);
  const [childFilter, setChildFilter] = useState<"both" | "E" | "A">(() => {
    const value = params.get("child");
    return value === "E" || value === "A" ? value : "both";
  });

  useEffect(() => scheduleDashboardRefresh(() => router.refresh()), [router]);

  const view = buildTonightView(data);
  const visibleChildren = view.children.filter(
    (entry) => childFilter === "both" || entry.child === childFilter,
  );

  return (
    <div className="tonight-page">
      <PageHeading
        eyebrow={formatInTimeZone(data.now, SCHOOL_TIMEZONE, "EEEE, MMMM d")}
        title="Tonight’s checklist."
        description="Everything to review tonight and tomorrow, per child."
        action={
          <div className="tonight-actions no-print">
            <Button
              variant="outline"
              disabled={reloading}
              onClick={() => startReload(() => router.refresh())}
            >
              <RefreshCw size={15} className={reloading ? "spin" : ""} />
              {reloading ? "Reloading…" : "Reload"}
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer size={15} />
              Print
            </Button>
          </div>
        }
      />

      <DataWarning data={data} />

      <div className="tonight-toolbar">
        <FreshnessNotice freshness={view.freshness} />
        <div
          className="child-filter no-print"
          role="group"
          aria-label="Filter tonight view by child"
        >
          {(["both", "E", "A"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={childFilter === value}
              className={childFilter === value ? "selected" : ""}
              onClick={() => setChildFilter(value)}
            >
              {value === "both" ? (
                "Both children"
              ) : (
                <>
                  <span className={`filter-dot ${value.toLowerCase()}`} />
                  {childName(value)}
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      <div
        className={`tonight-grid ${visibleChildren.length === 1 ? "single" : ""}`}
      >
        {visibleChildren.map((summary) => (
          <ChildSummaryCard
            key={summary.child}
            summary={summary}
            data={data}
            onSelect={setSelected}
          />
        ))}
      </div>

      <AssignmentDetail
        assignment={selected}
        now={data.now}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
