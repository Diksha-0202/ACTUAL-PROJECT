import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  ListChecks,
  RotateCcw,
  Scale,
  X,
} from 'lucide-react';
import {
  BAIL_STAGES,
  type BailCaseRecord,
  type BailStage,
  type DashboardMetrics,
} from '../types/bail';
import type { ActiveView } from './Sidebar';
import type { NotificationSummaryCounts } from '../utils/notifications';
import { maskCaseReference, maskPersonalIdentifier } from '../utils/privacy';

interface MonitoringDashboardProps {
  cases: BailCaseRecord[];
  metrics: DashboardMetrics;
  notificationCounts?: NotificationSummaryCounts;
  onOpenCase: (caseId: string) => void;
  onNavigate?: (view: ActiveView) => void;
  onViewPdf?: (record: BailCaseRecord) => void;
  privacyMaskEnabled?: boolean;
}

type StatusFilter = 'all' | 'pending' | 'completed' | 'delayed';

const ABSENT_TEXT = 'Not specified in the uploaded order';

const DONUT_COLORS = [
  '#0F2744',
  '#1D4ED8',
  '#D97706',
  '#0284C7',
  '#475569',
  '#B45309',
];

function parseIsoDateOnlyMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const ms = Date.parse(`${match[1]}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

function getReleaseDateLabel(record: BailCaseRecord): string | null {
  if (record.currentStage !== 'Release Confirmed') return null;
  const entry = record.stageHistory.find((h) => h.stage === 'Release Confirmed');
  return entry?.updatedAt ?? null;
}

function isBailGrantedRecord(record: BailCaseRecord): boolean {
  return (
    record.bailDecision !== 'Bail Rejected' &&
    record.bailDecision !== ABSENT_TEXT
  );
}

function getStageProgress(record: BailCaseRecord): {
  completedStages: number;
  totalStages: number;
  percent: number;
} {
  const totalStages = BAIL_STAGES.length;
  if (record.bailDecision === 'Bail Rejected') {
    return { completedStages: 0, totalStages, percent: 0 };
  }
  const idx = BAIL_STAGES.indexOf(record.currentStage);
  if (idx === -1) {
    return { completedStages: 0, totalStages, percent: 0 };
  }
  const completedStages = record.currentStage === 'Release Confirmed' ? totalStages : idx + 1;
  return {
    completedStages,
    totalStages,
    percent: Math.round((completedStages / totalStages) * 100),
  };
}

export function MonitoringDashboard({
  cases,
  metrics,
  notificationCounts,
  onOpenCase,
  onNavigate,
  onViewPdf,
  privacyMaskEnabled = false,
}: MonitoringDashboardProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [stageFilter, setStageFilter] = useState<BailStage | 'all'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timelineCaseId, setTimelineCaseId] = useState<string | null>(null);

  const threshold = metrics.delayThresholdDays;

  const isDelayedCase = (c: BailCaseRecord) =>
    c.currentStage !== 'Release Confirmed' &&
    c.bailDecision !== 'Bail Rejected' &&
    (c.isDelayed || c.daysElapsed > threshold);

  // Filter live cases from Post-Bail Release Tracker by status, stage, and bail order date range
  const filteredCases = useMemo(() => {
    const fromMs = parseIsoDateOnlyMs(dateFrom);
    const toMs = parseIsoDateOnlyMs(dateTo);

    return cases
      .filter((c) => {
        if (
          statusFilter === 'pending' &&
          (c.currentStage === 'Release Confirmed' || c.bailDecision === 'Bail Rejected')
        ) {
          return false;
        }
        if (statusFilter === 'completed' && c.currentStage !== 'Release Confirmed') return false;
        if (statusFilter === 'delayed' && !isDelayedCase(c)) return false;

        if (stageFilter !== 'all' && c.currentStage !== stageFilter) return false;

        if (fromMs !== null || toMs !== null) {
          const orderMs = parseIsoDateOnlyMs(c.bailGrantedDate);
          if (orderMs === null) return false;
          if (fromMs !== null && orderMs < fromMs) return false;
          if (toMs !== null && orderMs > toMs) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const aSaved = a.origin === 'bail-order-analyzer' || a.origin === 'manual-registration' ? 1 : 0;
        const bSaved = b.origin === 'bail-order-analyzer' || b.origin === 'manual-registration' ? 1 : 0;
        if (aSaved !== bSaved) return bSaved - aSaved;
        return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);
      });
  }, [cases, statusFilter, stageFilter, dateFrom, dateTo, threshold]);

  // Dynamically derive every KPI, attention list, and chart dataset directly from filteredCases
  const liveStats = useMemo(() => {
    const totalRegistered = filteredCases.length;
    const bailGrantedCount = filteredCases.filter((c) => isBailGrantedRecord(c)).length;
    const releaseConfirmedCount = filteredCases.filter(
      (c) => c.currentStage === 'Release Confirmed'
    ).length;
    const rejectedCount = filteredCases.filter(
      (c) => c.bailDecision === 'Bail Rejected'
    ).length;
    const pendingCount = filteredCases.filter(
      (c) => c.currentStage !== 'Release Confirmed' && c.bailDecision !== 'Bail Rejected'
    ).length;
    const delayedCasesList = filteredCases.filter((c) => isDelayedCase(c));
    const delayedCount = delayedCasesList.length;

    const releaseDurations: number[] = [];
    for (const item of filteredCases) {
      if (item.currentStage !== 'Release Confirmed') continue;
      const bailMs = parseIsoDateOnlyMs(item.bailGrantedDate);
      const releaseMs = parseIsoDateOnlyMs(getReleaseDateLabel(item));
      if (bailMs !== null && releaseMs !== null) {
        const days = Math.max(0, Math.round((releaseMs - bailMs) / 86400000));
        releaseDurations.push(days);
      }
    }

    const avgTimeToRelease =
      releaseDurations.length > 0
        ? Number(
            (
              releaseDurations.reduce((sum, d) => sum + d, 0) / releaseDurations.length
            ).toFixed(1)
          )
        : null;

    const stageCounts = BAIL_STAGES.map((stage) => ({
      stage,
      count: filteredCases.filter((c) => c.currentStage === stage).length,
    }));

    // Recorded reasons for delays across delayed cases
    const reasonMap = new Map<string, number>();
    for (const item of delayedCasesList) {
      const key =
        item.delayReason?.trim() ||
        `Pending Beyond ${threshold} Day${threshold === 1 ? '' : 's'} Threshold`;
      reasonMap.set(key, (reasonMap.get(key) ?? 0) + 1);
    }

    const totalDelayInstances = Array.from(reasonMap.values()).reduce((a, b) => a + b, 0) || 1;
    const delayReasons = Array.from(reasonMap.entries())
      .map(([reason, count], idx) => ({
        reason,
        count,
        percentage: Math.round((count / totalDelayInstances) * 100),
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
      }))
      .sort((a, b) => b.count - a.count);

    // Upcoming compliance deadlines & next hearing dates present in saved cases
    const complianceDeadlines = filteredCases
      .filter(
        (c) =>
          (c.complianceReportingDates &&
            c.complianceReportingDates.trim() !== '' &&
            c.complianceReportingDates.trim() !== ABSENT_TEXT) ||
          (c.nextHearingDate &&
            c.nextHearingDate.trim() !== '' &&
            c.nextHearingDate.trim() !== ABSENT_TEXT)
      )
      .map((c) => ({
        caseId: c.id,
        caseNumber: c.caseNumber,
        caseTitle: c.caseReference || c.caseTitle,
        courtName: c.courtName,
        complianceReportingDates:
          c.complianceReportingDates && c.complianceReportingDates !== ABSENT_TEXT
            ? c.complianceReportingDates
            : null,
        nextHearingDate:
          c.nextHearingDate && c.nextHearingDate !== ABSENT_TEXT ? c.nextHearingDate : null,
        currentStage: c.currentStage,
      }));

    // Open pending tasks requiring attention across filtered cases
    const openPendingTasks = filteredCases.flatMap((c) =>
      c.pendingTasks
        .filter((t) => !t.completed)
        .map((t) => ({
          taskId: t.id,
          caseId: c.id,
          caseNumber: c.caseNumber,
          caseTitle: c.caseReference || c.caseTitle,
          title: t.title,
          reason: t.reason ?? null,
          requiresVerification: t.requiresVerification,
          assignedTo: t.assignedTo,
        }))
    );

    return {
      totalRegistered,
      bailGrantedCount,
      releaseConfirmedCount,
      rejectedCount,
      pendingCount,
      delayedCount,
      delayedCasesList,
      avgTimeToRelease,
      releaseSampleCount: releaseDurations.length,
      stageCounts,
      delayReasons,
      complianceDeadlines,
      openPendingTasks,
    };
  }, [filteredCases, threshold]);

  const maxStageCount = useMemo(
    () => Math.max(1, ...liveStats.stageCounts.map((s) => s.count)),
    [liveStats.stageCounts]
  );

  const maxReasonCount = useMemo(
    () => Math.max(1, ...liveStats.delayReasons.map((r) => r.count)),
    [liveStats.delayReasons]
  );

  const hasActiveFilters =
    statusFilter !== 'all' || stageFilter !== 'all' || dateFrom !== '' || dateTo !== '';

  const resetFilters = () => {
    setStatusFilter('all');
    setStageFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  // Compute SVG donut arc segments for delay reasons
  const donutSegments = useMemo(() => {
    const total = liveStats.delayReasons.reduce((sum, item) => sum + item.count, 0);
    if (total === 0) return [];
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    let cumulativeFraction = 0;

    return liveStats.delayReasons.map((item) => {
      const fraction = item.count / total;
      const dashLength = fraction * circumference;
      const dashOffset = -cumulativeFraction * circumference;
      cumulativeFraction += fraction;
      return {
        ...item,
        radius,
        circumference,
        dashArray: `${dashLength} ${circumference - dashLength}`,
        dashOffset,
      };
    });
  }, [liveStats.delayReasons]);

  const timelineCase = useMemo(
    () => (timelineCaseId ? cases.find((c) => c.id === timelineCaseId) ?? null : null),
    [cases, timelineCaseId]
  );

  // Appropriate empty state when zero cases exist in the Release Tracker
  if (cases.length === 0) {
    return (
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="font-display text-xl font-semibold text-slate-900">
            Legal Aid Monitoring Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live metrics, compliance deadlines, pending tasks, and release progress read directly
            from your Post-Bail Release Tracker records.
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#0F2744]">
            <Scale className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="font-display text-base font-semibold text-slate-900">
              No Bail Cases Recorded Yet
            </h2>
            <p className="text-sm text-slate-600">
              The Monitoring Dashboard automatically reflects cases saved in the Post-Bail Release
              Tracker. Analyze a bail order PDF or register a case in the tracker to view live
              statistics.
            </p>
          </div>
          {onNavigate && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('analyzer')}
                className="rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors"
              >
                Analyze Bail Order PDF
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tracker')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Open Release Tracker
              </button>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Live Filters Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900">
              Legal Aid Monitoring Dashboard
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Live metrics, compliance deadlines, pending tasks, and release timelines computed
              directly from your Post-Bail Release Tracker records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {notificationCounts && onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Bell
                  className={`h-3.5 w-3.5 shrink-0 ${
                    notificationCounts.urgent > 0 ? 'text-[#DC2626]' : 'text-[#0F2744]'
                  }`}
                  aria-hidden="true"
                />
                <span>Notifications:</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {notificationCounts.activeTotal} active
                </span>
                {notificationCounts.urgent > 0 && (
                  <span className="font-mono tabular-nums text-[#DC2626]">
                    ({notificationCounts.urgent} urgent)
                  </span>
                )}
              </button>
            )}
            <p className="text-xs text-slate-500">
              Showing{' '}
              <span className="font-mono font-semibold text-slate-800">{filteredCases.length}</span>{' '}
              of <span className="font-mono font-semibold text-slate-800">{cases.length}</span>{' '}
              recorded cases
            </p>
          </div>
        </div>

        {/* Status & Date Range Filters */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Case Status</span>
            <div
              className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
              role="tablist"
              aria-label="Filter dashboard by case status"
            >
              {(
                [
                  { id: 'all', label: 'All Cases' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'delayed', label: 'Delayed' },
                ] as { id: StatusFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="dash-date-from"
                className="flex items-center gap-1 text-xs font-medium text-slate-600 mb-1"
              >
                <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Bail Order From</span>
              </label>
              <input
                id="dash-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="dash-date-to"
                className="flex items-center gap-1 text-xs font-medium text-slate-600 mb-1"
              >
                <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Bail Order To</span>
              </label>
              <input
                id="dash-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="dash-stage-filter"
                className="flex items-center gap-1 text-xs font-medium text-slate-600 mb-1"
              >
                <Filter className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Workflow Stage</span>
              </label>
              <select
                id="dash-stage-filter"
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as BailStage | 'all')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0F2744] focus:outline-none"
              >
                <option value="all">All 6 Stages</option>
                {BAIL_STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 6 Live KPI Summary Cards */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Bail Cases</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-900">
            {liveStats.totalRegistered}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Recorded in tracker</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Bail Granted</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-blue-700">
            {liveStats.bailGrantedCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {liveStats.rejectedCount > 0
              ? `${liveStats.rejectedCount} rejected`
              : 'Approved bail orders'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Pending Releases</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F2744]">
            {liveStats.pendingCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Awaiting post-bail steps</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Completed Releases</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-emerald-700">
            {liveStats.releaseConfirmedCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              {liveStats.totalRegistered > 0
                ? Math.round((liveStats.releaseConfirmedCount / liveStats.totalRegistered) * 100)
                : 0}
              %
            </span>{' '}
            of filtered cases
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Delayed Releases</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-amber-700">
            {liveStats.delayedCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Flagged or &gt; {threshold}d pending
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Avg Release Time</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-slate-900">
            {liveStats.avgTimeToRelease !== null ? `${liveStats.avgTimeToRelease}d` : 'N/A'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {liveStats.releaseSampleCount > 0
              ? `${liveStats.releaseSampleCount} released with dates`
              : 'Requires confirmed dates'}
          </p>
        </div>
      </section>

      {/* Visual Charts: Delay Reasons + Stage Pipeline */}
      <section className="grid gap-6 lg:grid-cols-12">
        {/* Recorded Reasons for Delays (Bar + Donut Breakdown) */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recorded Reasons for Delays
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live distribution of delay causes across delayed cases
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-amber-800">
              {liveStats.delayedCount} delayed
            </span>
          </div>

          {liveStats.delayReasons.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No recorded delays in the currently filtered case set.
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-12 sm:items-center">
              {/* SVG Donut Share Chart */}
              <div className="sm:col-span-5 flex flex-col items-center justify-center">
                <div className="relative h-36 w-36">
                  <svg
                    viewBox="0 0 140 140"
                    className="h-full w-full -rotate-90"
                    role="img"
                    aria-label="Donut chart of recorded delay reasons"
                  >
                    <circle
                      cx="70"
                      cy="70"
                      r="52"
                      fill="none"
                      stroke="#F1F5F9"
                      strokeWidth="20"
                    />
                    {donutSegments.map((seg) => (
                      <circle
                        key={seg.reason}
                        cx="70"
                        cy="70"
                        r={seg.radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="20"
                        strokeDasharray={seg.dashArray}
                        strokeDashoffset={seg.dashOffset}
                      />
                    ))}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-xl font-semibold tabular-nums text-slate-900">
                      {liveStats.delayedCount}
                    </span>
                    <span className="text-[11px] text-slate-500">Delayed</span>
                  </div>
                </div>
              </div>

              {/* Ranked Bar Breakdown */}
              <div className="sm:col-span-7 space-y-3.5">
                {liveStats.delayReasons.map((entry) => {
                  const widthPct = Math.round((entry.count / maxReasonCount) * 100);
                  return (
                    <div key={entry.reason} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="flex items-center gap-2 font-medium text-slate-800 min-w-0">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-sm"
                            style={{ backgroundColor: entry.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{entry.reason}</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {entry.count} ({entry.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-sm bg-slate-100 overflow-hidden">
                        <svg width="100%" height="8" aria-hidden="true" className="block">
                          <rect
                            x="0"
                            y="0"
                            width={`${Math.max(6, widthPct)}%`}
                            height="8"
                            rx="2"
                            fill={entry.color}
                          />
                        </svg>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Stage Distribution Chart */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Cases by Release Stage
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any stage bar to filter
              </p>
            </div>
            {stageFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setStageFilter('all')}
                className="text-xs font-medium text-[#0F2744] hover:text-blue-700 whitespace-nowrap"
              >
                Clear stage
              </button>
            )}
          </div>

          <div className="space-y-2.5" role="list" aria-label="Stage counts chart">
            {liveStats.stageCounts.map((item) => {
              const widthPct = Math.round((item.count / maxStageCount) * 100);
              const isSelected = stageFilter === item.stage;
              const isRelease = item.stage === 'Release Confirmed';
              return (
                <button
                  key={item.stage}
                  type="button"
                  onClick={() =>
                    setStageFilter((prev) => (prev === item.stage ? 'all' : item.stage))
                  }
                  className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                    isSelected
                      ? 'border-[#0F2744] bg-blue-50/50'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-800">{item.stage}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-sm bg-slate-100 overflow-hidden">
                    <svg width="100%" height="8" aria-hidden="true" className="block">
                      <rect
                        x="0"
                        y="0"
                        width={`${item.count === 0 ? 0 : Math.max(4, widthPct)}%`}
                        height="8"
                        rx="2"
                        fill={isRelease ? '#16A34A' : '#0F2744'}
                      />
                    </svg>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Actionable Attention Panels: Upcoming Compliance Deadlines, Pending Tasks, Delayed Cases */}
      <section className="grid gap-6 lg:grid-cols-3">
        {/* Upcoming Compliance Deadlines */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0F2744]" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Upcoming Compliance Deadlines
              </h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {liveStats.complianceDeadlines.length}
            </span>
          </div>

          {liveStats.complianceDeadlines.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 my-auto">
              No compliance deadlines or next hearing dates have been specified in the recorded
              cases.
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {liveStats.complianceDeadlines.map((entry) => (
                <li key={entry.caseId} className="py-3 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => setTimelineCaseId(entry.caseId)}
                    className="w-full text-left group space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#0F2744] group-hover:underline">
                        {entry.caseNumber}
                      </span>
                      <span className="text-[11px] text-slate-500 truncate">
                        {entry.currentStage}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-900 truncate">{entry.caseTitle}</p>
                    {entry.complianceReportingDates && (
                      <p className="text-xs text-slate-700">
                        <span className="font-medium text-slate-800">Reporting: </span>
                        {entry.complianceReportingDates}
                      </p>
                    )}
                    {entry.nextHearingDate && (
                      <p className="text-xs font-mono text-slate-700">
                        <span className="font-sans font-medium text-slate-800">Next hearing: </span>
                        {entry.nextHearingDate}
                      </p>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Pending Tasks Requiring Attention */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-[#0F2744]" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Pending Tasks Requiring Attention
              </h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {liveStats.openPendingTasks.length}
            </span>
          </div>

          {liveStats.openPendingTasks.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 my-auto">
              All recorded tasks in the filtered cases are complete.
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {liveStats.openPendingTasks.map((task) => (
                <li key={task.taskId} className="py-3 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => setTimelineCaseId(task.caseId)}
                    className="w-full text-left group space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#0F2744] group-hover:underline">
                        {task.caseNumber}
                      </span>
                      {task.requiresVerification && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Verify manually
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-slate-900">{task.title}</p>
                    {task.reason && (
                      <p className="text-xs text-slate-600 line-clamp-2">{task.reason}</p>
                    )}
                    <p className="text-[11px] text-slate-500">{task.assignedTo}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Delayed Release Cases */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Delayed Release Cases
              </h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-amber-800">
              {liveStats.delayedCasesList.length}
            </span>
          </div>

          {liveStats.delayedCasesList.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 my-auto">
              No delayed release cases in the current view.
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {liveStats.delayedCasesList.map((item) => (
                <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => setTimelineCaseId(item.id)}
                    className="w-full text-left group space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#0F2744] group-hover:underline">
                        {item.caseNumber}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-amber-800">
                        {parseIsoDateOnlyMs(item.bailGrantedDate) !== null
                          ? `${item.daysElapsed}d elapsed`
                          : 'Delayed'}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-900 truncate">
                      {item.caseReference || item.caseTitle}
                    </p>
                    <p className="text-xs text-amber-900">
                      {item.delayReason ?? `Pending > ${threshold}d threshold`}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Stage: {item.currentStage}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Case-Wise Overview Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Case-Wise Overview ({filteredCases.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any case row to view its detailed release timeline or open it in the Release
              Tracker
            </p>
          </div>
        </div>

        {filteredCases.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              No recorded cases match your selected status or date filters.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-6 py-3">Case Number</th>
                  <th className="px-6 py-3">Case Reference & Court</th>
                  <th className="px-6 py-3">Bail Order Date</th>
                  <th className="px-6 py-3">Bail Status</th>
                  <th className="px-6 py-3">Release Progress</th>
                  <th className="px-6 py-3 text-right">Duration</th>
                  <th className="px-6 py-3 text-right">Timeline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredCases.map((item) => {
                  const isReleased = item.currentStage === 'Release Confirmed';
                  const isRejected = item.bailDecision === 'Bail Rejected';
                  const effectivelyDelayed = isDelayedCase(item);
                  const releaseDateStr = getReleaseDateLabel(item);
                  const hasOrderDate = parseIsoDateOnlyMs(item.bailGrantedDate) !== null;
                  const progress = getStageProgress(item);

                  let durationLabel = hasOrderDate
                    ? `${item.daysElapsed}d elapsed`
                    : 'Date not specified';
                  if (isReleased && releaseDateStr) {
                    const bailMs = parseIsoDateOnlyMs(item.bailGrantedDate);
                    const releaseMs = parseIsoDateOnlyMs(releaseDateStr);
                    if (bailMs !== null && releaseMs !== null) {
                      durationLabel = `${Math.max(
                        0,
                        Math.round((releaseMs - bailMs) / 86400000)
                      )}d to release`;
                    }
                  }

                  return (
                    <tr
                      key={item.id}
                      onClick={() => setTimelineCaseId(item.id)}
                      className="cursor-pointer hover:bg-slate-50/90 transition-colors"
                    >
                      <td className="px-6 py-3.5 font-mono text-xs font-medium text-[#0F2744] whitespace-nowrap">
                        <div>{item.caseNumber}</div>
                        {(item.sourcePdfName || item.sourceAnalysisId) && (
                          <span className="mt-0.5 inline-flex items-center gap-1 font-sans text-[11px] font-medium text-emerald-700">
                            <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Uploaded PDF</span>
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5">
                        <p className="font-medium text-slate-900">
                          {maskCaseReference(item.caseReference || item.caseTitle, privacyMaskEnabled)}
                        </p>
                        <p className="text-xs text-slate-500">{item.courtName}</p>
                        {(item.nextHearingDate || item.complianceReportingDates) && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {item.nextHearingDate && item.nextHearingDate !== ABSENT_TEXT
                              ? `Next hearing: ${item.nextHearingDate}`
                              : ''}
                            {item.nextHearingDate &&
                            item.nextHearingDate !== ABSENT_TEXT &&
                            item.complianceReportingDates &&
                            item.complianceReportingDates !== ABSENT_TEXT
                              ? ' · '
                              : ''}
                            {item.complianceReportingDates &&
                            item.complianceReportingDates !== ABSENT_TEXT
                              ? `Compliance: ${item.complianceReportingDates}`
                              : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {item.bailGrantedDate}
                      </td>
                      <td className="px-6 py-3.5">
                        <div className="space-y-0.5">
                          <span
                            className={`block text-xs font-semibold ${
                              isRejected
                                ? 'text-red-700'
                                : item.bailDecision === ABSENT_TEXT
                                ? 'text-amber-800'
                                : 'text-slate-900'
                            }`}
                          >
                            {item.bailDecision || 'Bail Granted'}
                          </span>
                          {!isRejected && (
                            <>
                              {isReleased ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>
                                    Release Confirmed
                                    {releaseDateStr ? ` (${releaseDateStr.slice(0, 10)})` : ''}
                                  </span>
                                </span>
                              ) : effectivelyDelayed ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                                  <AlertTriangle
                                    className="h-3.5 w-3.5 text-amber-600 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    Delayed:{' '}
                                    {item.delayReason ?? `Pending > ${threshold}d threshold`}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-xs text-slate-600">Pending Release</span>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 min-w-[180px]">
                        {isRejected ? (
                          <span className="text-xs text-slate-500">N/A (Bail Rejected)</span>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-800 truncate">
                                {item.currentStage}
                              </span>
                              <span className="font-mono text-[11px] tabular-nums text-slate-500 shrink-0">
                                {progress.completedStages}/{progress.totalStages}
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-sm bg-slate-100 overflow-hidden">
                              <svg width="100%" height="6" aria-hidden="true" className="block">
                                <rect
                                  x="0"
                                  y="0"
                                  width={`${progress.percent}%`}
                                  height="6"
                                  rx="2"
                                  fill={isReleased ? '#16A34A' : '#0F2744'}
                                />
                              </svg>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {durationLabel}
                        </span>
                      </td>
                      <td
                        className="px-6 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-3">
                          {onViewPdf && (item.sourcePdfId || item.sourcePdfName || item.sourceAnalysisId) ? (
                            <button
                              type="button"
                              onClick={() => onViewPdf(item)}
                              title={`View PDF: ${item.sourcePdfName || item.sourceAnalysisId}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 hover:underline"
                            >
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>View PDF</span>
                            </button>
                          ) : (
                            <span
                              className="text-[11px] text-slate-400"
                              title="No PDF uploaded for this record"
                            >
                              No PDF
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setTimelineCaseId(item.id)}
                            className="text-xs font-medium text-[#0F2744] hover:text-blue-700 hover:underline"
                          >
                            View Timeline
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCase(item.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                            title="Open in Release Tracker"
                          >
                            <span>Tracker</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Detailed Release Timeline Modal */}
      {timelineCase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-timeline-title"
          onClick={() => setTimelineCaseId(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#0F2744]">
                    {timelineCase.caseNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-semibold ${
                      timelineCase.bailDecision === 'Bail Rejected'
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {timelineCase.bailDecision || 'Bail Granted'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Order Date: {timelineCase.bailGrantedDate}</span>
                </div>
                <h2
                  id="dashboard-timeline-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  {maskCaseReference(
                    timelineCase.caseReference || timelineCase.caseTitle,
                    privacyMaskEnabled
                  )}
                </h2>
                <p className="text-xs text-slate-600">
                  <span className="font-medium text-slate-800">Accused:</span>{' '}
                  {maskPersonalIdentifier(timelineCase.accusedName, privacyMaskEnabled)}{' '}
                  <span aria-hidden="true" className="mx-1 text-slate-300">
                    |
                  </span>{' '}
                  <span className="font-medium text-slate-800">Court:</span>{' '}
                  {timelineCase.courtName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTimelineCaseId(null)}
                aria-label="Close release timeline"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Key Order Dates & Compliance Summary */}
            <div className="grid gap-3 sm:grid-cols-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Current Release Stage</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {timelineCase.bailDecision === 'Bail Rejected'
                    ? 'Bail Rejected'
                    : timelineCase.currentStage}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">
                  Compliance / Reporting Dates
                </p>
                <p className="mt-1 text-slate-800">
                  {timelineCase.complianceReportingDates || ABSENT_TEXT}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Next Hearing Date</p>
                <p className="mt-1 font-mono text-slate-900">
                  {timelineCase.nextHearingDate || ABSENT_TEXT}
                </p>
              </div>
            </div>

            {/* Visual 6-Stage Release Timeline */}
            <div className="space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Detailed Release Timeline
              </h3>
              <ol className="space-y-3" aria-label="Case release timeline">
                {BAIL_STAGES.map((stage, index) => {
                  const entry = timelineCase.stageHistory.find((h) => h.stage === stage);
                  const isCompleted = entry?.status === 'completed';
                  const isCurrent = timelineCase.currentStage === stage;

                  return (
                    <li
                      key={stage}
                      className={`flex items-start gap-3 rounded-lg border p-3.5 ${
                        isCurrent
                          ? 'border-[#0F2744] bg-blue-50/40'
                          : isCompleted
                          ? 'border-emerald-200 bg-emerald-50/30'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-mono font-semibold ${
                          isCompleted
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : isCurrent
                            ? 'border-[#0F2744] bg-[#0F2744] text-white'
                            : 'border-slate-300 bg-white text-slate-500'
                        }`}
                      >
                        {isCompleted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : index + 1}
                      </span>
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900">{stage}</p>
                          <span className="font-mono text-[11px] text-slate-500">
                            {entry?.updatedAt ? entry.updatedAt : 'Pending'}
                          </span>
                        </div>
                        {entry?.updatedByRole && (
                          <p className="text-[11px] text-slate-500">
                            Recorded by {entry.updatedByRole}
                          </p>
                        )}
                        {entry?.note && (
                          <p className="text-xs text-slate-700 leading-relaxed">{entry.note}</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Open Tasks & Delay Notes */}
            {(timelineCase.pendingTasks.some((t) => !t.completed) || timelineCase.delayNotes) && (
              <div className="grid gap-4 sm:grid-cols-2 border-t border-slate-200 pt-4">
                <div>
                  <p className="text-xs font-semibold text-slate-900 mb-2">
                    Open Tasks ({timelineCase.pendingTasks.filter((t) => !t.completed).length})
                  </p>
                  {timelineCase.pendingTasks.filter((t) => !t.completed).length === 0 ? (
                    <p className="text-xs text-slate-500">No pending tasks.</p>
                  ) : (
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {timelineCase.pendingTasks
                        .filter((t) => !t.completed)
                        .map((t) => (
                          <li key={t.id}>
                            <span className="font-medium text-slate-900">{t.title}</span>
                            {t.reason ? ` — ${t.reason}` : ''}
                          </li>
                        ))}
                    </ul>
                  )}
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-900 mb-2">Delay Status & Notes</p>
                  {isDelayedCase(timelineCase) ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                      <p className="font-semibold">
                        {timelineCase.delayReason ?? `Pending beyond ${threshold}-day threshold`}
                      </p>
                      {timelineCase.delayNotes && <p>{timelineCase.delayNotes}</p>}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">No active delay recorded.</p>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <div>
                {onViewPdf &&
                  (timelineCase.sourcePdfId ||
                    timelineCase.sourcePdfName ||
                    timelineCase.sourceAnalysisId) && (
                    <button
                      type="button"
                      onClick={() => onViewPdf(timelineCase)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-[#0F2744] hover:bg-slate-50"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>View PDF</span>
                    </button>
                  )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setTimelineCaseId(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = timelineCase.id;
                    setTimelineCaseId(null);
                    onOpenCase(id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C]"
                >
                  <span>Manage in Release Tracker</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
