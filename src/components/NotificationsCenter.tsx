import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  Lock,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  DEMO_ROLES,
  type BailCaseRecord,
  type DemoRoleId,
  type NotificationCategory,
  type NotificationSourceType,
  type SmartNotification,
} from '../types/bail';
import type { ActiveView } from './Sidebar';
import { getNotificationSummaryCounts } from '../utils/notifications';
import { maskCaseReference } from '../utils/privacy';

interface NotificationsCenterProps {
  cases: BailCaseRecord[];
  notifications: SmartNotification[];
  activeRole: DemoRoleId;
  onResolveNotification: (notification: SmartNotification, resolved: boolean) => Promise<void>;
  onOpenCase: (caseId: string) => void;
  onNavigate: (view: ActiveView) => void;
  onViewPdf?: (record: BailCaseRecord) => void;
  privacyMaskEnabled?: boolean;
}

type CategoryFilter = 'active' | NotificationCategory | 'all';

const SOURCE_TYPE_LABELS: Record<NotificationSourceType, string> = {
  compliance_deadline: 'Compliance Deadline',
  reporting_requirement: 'Reporting Requirement',
  hearing_date: 'Upcoming Hearing',
  pending_task: 'Release Task',
  delayed_release: 'Delayed Release',
};

const CATEGORY_TEXT_STYLES: Record<NotificationCategory, string> = {
  Urgent: 'text-[#DC2626]',
  Upcoming: 'text-[#D97706]',
  Pending: 'text-[#0F2744]',
  Completed: 'text-[#16A34A]',
};

function renderCategoryIcon(category: NotificationCategory) {
  if (category === 'Urgent') {
    return <AlertTriangle className="h-3.5 w-3.5 text-[#DC2626] shrink-0" aria-hidden="true" />;
  }
  if (category === 'Upcoming') {
    return <Calendar className="h-3.5 w-3.5 text-[#D97706] shrink-0" aria-hidden="true" />;
  }
  if (category === 'Pending') {
    return <Clock className="h-3.5 w-3.5 text-[#0F2744] shrink-0" aria-hidden="true" />;
  }
  return <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />;
}

export function NotificationsCenter({
  cases,
  notifications,
  activeRole,
  onResolveNotification,
  onOpenCase,
  onNavigate,
  onViewPdf,
  privacyMaskEnabled = false,
}: NotificationsCenterProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('active');
  const [sourceFilter, setSourceFilter] = useState<NotificationSourceType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const roleObj = DEMO_ROLES.find((r) => r.id === activeRole) ?? DEMO_ROLES[0];
  const counts = useMemo(() => getNotificationSummaryCounts(notifications), [notifications]);

  const caseMap = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (categoryFilter === 'active' && n.category === 'Completed') return false;
      if (
        categoryFilter !== 'active' &&
        categoryFilter !== 'all' &&
        n.category !== categoryFilter
      ) {
        return false;
      }

      if (sourceFilter !== 'all' && n.sourceType !== sourceFilter) return false;

      if (!q) return true;
      return (
        n.caseNumber.toLowerCase().includes(q) ||
        n.caseTitle.toLowerCase().includes(q) ||
        n.title.toLowerCase().includes(q) ||
        n.reason.toLowerCase().includes(q) ||
        n.courtName.toLowerCase().includes(q)
      );
    });
  }, [notifications, categoryFilter, sourceFilter, searchQuery]);

  const hasFilters = categoryFilter !== 'active' || sourceFilter !== 'all' || searchQuery !== '';

  const handleToggleResolution = async (item: SmartNotification, nextResolved: boolean) => {
    setActionError(null);
    setBusyId(item.id);
    try {
      await onResolveNotification(item, nextResolved);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update notification status.'
      );
    } finally {
      setBusyId(null);
    }
  };

  if (cases.length === 0) {
    return (
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="font-display text-xl font-semibold text-slate-900">
            Smart Notifications & Deadline Alerts
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Alerts are derived directly from saved Release Tracker records and verified bail order
            fields. No deadlines or hearing dates are ever invented.
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#0F2744]">
            <Bell className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="font-display text-base font-semibold text-slate-900">
              No Saved Bail Records to Monitor
            </h2>
            <p className="text-sm text-slate-600">
              Analyze a bail order PDF or register a case in the Post-Bail Release Tracker to
              generate real deadline alerts, reporting reminders, and task notifications.
            </p>
          </div>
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
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900">
              Smart Notifications & Deadline Alerts
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Live compliance deadlines, reporting requirements, specified hearing dates, pending
              tasks, and delayed releases derived strictly from saved case records.
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {counts.activeTotal}
            </span>{' '}
            active alerts
            <span className="mx-1.5 text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="font-mono tabular-nums text-slate-700">{counts.completed}</span>{' '}
            completed
          </div>
        </div>

        {/* Category Filter Tabs + Type Filter + Search */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Alert Category</span>
            <div
              className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
              role="tablist"
              aria-label="Filter notifications by category"
            >
              {(
                [
                  { id: 'active', label: `Active (${counts.activeTotal})` },
                  { id: 'Urgent', label: `Urgent (${counts.urgent})` },
                  { id: 'Upcoming', label: `Upcoming (${counts.upcoming})` },
                  { id: 'Pending', label: `Pending (${counts.pending})` },
                  { id: 'Completed', label: `Completed (${counts.completed})` },
                  { id: 'all', label: `All (${counts.all})` },
                ] as { id: CategoryFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={categoryFilter === tab.id}
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    categoryFilter === tab.id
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
                htmlFor="notif-type-filter"
                className="flex items-center gap-1 text-xs font-medium text-slate-600 mb-1"
              >
                <Filter className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Alert Source</span>
              </label>
              <select
                id="notif-type-filter"
                value={sourceFilter}
                onChange={(e) =>
                  setSourceFilter(e.target.value as NotificationSourceType | 'all')
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0F2744] focus:outline-none"
              >
                <option value="all">All Alert Sources</option>
                <option value="delayed_release">Delayed Releases</option>
                <option value="compliance_deadline">Compliance Deadlines</option>
                <option value="reporting_requirement">Reporting Requirements</option>
                <option value="hearing_date">Upcoming Hearings</option>
                <option value="pending_task">Incomplete Release Tasks</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="notif-search"
                className="flex items-center gap-1 text-xs font-medium text-slate-600 mb-1"
              >
                <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Search</span>
              </label>
              <input
                id="notif-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Case number or reason..."
                className="w-52 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2744] focus:outline-none"
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('active');
                  setSourceFilter('all');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4 Category Summary Cards */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setCategoryFilter('Urgent')}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Urgent</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#DC2626]">
            {counts.urgent}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Delayed releases or deadlines within 48h
          </p>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('Upcoming')}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Upcoming</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#D97706]">
            {counts.upcoming}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Scheduled compliance & hearing dates
          </p>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('Pending')}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Pending</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#0F2744]">
            {counts.pending}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Incomplete tasks & reporting duties
          </p>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('Completed')}
          className="text-left rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Completed</p>
          <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#16A34A]">
            {counts.completed}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Resolved alerts & finished tasks
          </p>
        </button>
      </section>

      {!roleObj.canManageTasksAndDelays && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600"
        >
          <Lock className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold text-slate-800">{roleObj.label}</span> is read-only.
            Switch to Legal Aid Counsel, Court Clerk Liaison, or Surety Verifier in the sidebar to
            mark notifications completed or resolved.
          </span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-medium underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Notification Feed */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Notification Feed ({filteredNotifications.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Completing a task or confirming release in the Release Tracker updates matching alerts
              automatically
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F2744] hover:text-blue-700"
          >
            <span>Monitoring Dashboard</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {filteredNotifications.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              {categoryFilter === 'active'
                ? 'All active notifications have been completed or resolved.'
                : 'No notifications match your current filter selection.'}
            </p>
            <p className="text-xs text-slate-500">
              {categoryFilter === 'active'
                ? 'Switch to the Completed tab to review resolved items or check the Release Tracker.'
                : 'Try resetting the category or source filters.'}
            </p>
            {hasFilters && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setSourceFilter('all');
                    setSearchQuery('');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Show All Notifications
                </button>
              </div>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-200" aria-label="Smart notifications list">
            {filteredNotifications.map((item) => {
              const sourceCase = caseMap.get(item.caseId);
              const isBusy = busyId === item.id;
              const isAutoReleaseCleared =
                item.sourceType === 'delayed_release' &&
                item.autoCompletedReason === 'Release Confirmed in Release Tracker';
              const isAutoRejected =
                item.sourceType === 'hearing_date' &&
                Boolean(item.autoCompletedReason);

              return (
                <li
                  key={item.id}
                  className={`px-6 py-4 transition-colors ${
                    item.resolved ? 'bg-slate-50/50' : 'hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      {/* Quiet 1-line unboxed metadata */}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            CATEGORY_TEXT_STYLES[item.category]
                          }`}
                        >
                          {renderCategoryIcon(item.category)}
                          <span>{item.category}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700">
                          {SOURCE_TYPE_LABELS[item.sourceType]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-[#0F2744]">
                          {item.caseNumber}
                        </span>
                        {item.dueDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-700">
                              Date: {item.dueDate}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Primary title & case context */}
                      <p
                        className={`text-sm font-semibold ${
                          item.resolved ? 'text-slate-600 line-through' : 'text-slate-900'
                        }`}
                      >
                        {item.title}
                      </p>

                      {/* Reason */}
                      <p className="text-xs leading-relaxed text-slate-700">
                        <span className="font-medium text-slate-800">Reason:</span> {item.reason}
                      </p>

                      <p className="text-[11px] text-slate-500">
                        {maskCaseReference(item.caseTitle, privacyMaskEnabled)}
                        <span aria-hidden="true" className="mx-1.5 text-slate-300">
                          ·
                        </span>
                        {item.courtName}
                      </p>

                      {item.resolved && (
                        <p className="text-[11px] font-medium text-emerald-700">
                          {item.autoCompletedReason
                            ? item.autoCompletedReason
                            : item.resolvedBy
                            ? `Marked resolved by ${item.resolvedBy}${
                                item.resolvedAt ? ` on ${item.resolvedAt.slice(0, 10)}` : ''
                              }`
                            : 'Marked completed'}
                        </p>
                      )}
                    </div>

                    {/* Action Controls */}
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0 lg:pt-0.5">
                      {!item.resolved ? (
                        <button
                          type="button"
                          disabled={isBusy || !roleObj.canManageTasksAndDelays}
                          onClick={() => handleToggleResolution(item, true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2744] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {isBusy
                              ? 'Updating...'
                              : item.sourceType === 'pending_task'
                              ? 'Mark Completed'
                              : 'Mark Resolved'}
                          </span>
                        </button>
                      ) : (
                        !isAutoReleaseCleared &&
                        !isAutoRejected && (
                          <button
                            type="button"
                            disabled={isBusy || !roleObj.canManageTasksAndDelays}
                            onClick={() => handleToggleResolution(item, false)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isBusy ? 'Updating...' : 'Reopen'}</span>
                          </button>
                        )
                      )}

                      {onViewPdf &&
                        sourceCase &&
                        (sourceCase.sourcePdfId ||
                          sourceCase.sourcePdfName ||
                          sourceCase.sourceAnalysisId) && (
                          <button
                            type="button"
                            onClick={() => onViewPdf(sourceCase)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>View PDF</span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => onOpenCase(item.caseId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                      >
                        <span>Open in Tracker</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
