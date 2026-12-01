import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Clock,
  FileSearch,
  Info,
  ListChecks,
} from 'lucide-react';
import type { BailCaseRecord, DashboardMetrics } from '../types/bail';
import type { ActiveView } from './Sidebar';

interface HomeOverviewProps {
  cases: BailCaseRecord[];
  metrics: DashboardMetrics;
  onNavigate: (view: ActiveView) => void;
  onOpenCase: (caseId: string) => void;
}

export function HomeOverview({
  cases,
  metrics,
  onNavigate,
  onOpenCase,
}: HomeOverviewProps) {
  const delayedPreview = cases
    .filter(
      (c) =>
        c.currentStage !== 'Release Confirmed' &&
        (c.isDelayed || c.daysElapsed > metrics.delayThresholdDays)
    )
    .slice(0, 4);

  return (
    <div className="space-y-8">
      {/* Hero & Project Description */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-8 space-y-4">
            <p className="text-xs font-medium text-blue-800">
              Bail Compliance & Post-Bail Release Monitoring System
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 text-balance">
              FreedomFlow AI
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-slate-600">
              An AI-assisted bail compliance and post-bail release monitoring prototype designed to
              identify and reduce avoidable delays between the grant of bail by a court and the
              actual release of an accused person. Extract order requirements without inventing
              missing terms, track every post-bail milestone, and monitor systemic bottlenecks.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('analyzer')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F2744] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap shrink-0"
              >
                <FileSearch className="h-4 w-4" aria-hidden="true" />
                <span>Analyze Bail Order PDF</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tracker')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <ListChecks className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>Open Release Tracker</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <BarChart3 className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>View Monitoring Dashboard</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-lg border border-slate-200 bg-slate-50 p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <Info className="h-4 w-4 text-[#0F2744] mt-0.5 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Prototype & Fictional Data Notice
              </h2>
            </div>
            <ul className="space-y-2 text-xs leading-relaxed text-slate-600">
              <li>All case titles, court benches, individuals, and PDFs in this application are strictly fictional.</li>
              <li>This system does not connect to actual courts, police stations, prison authorities, or judicial registries.</li>
              <li>Outputs are for demonstration only and are not a substitute for legal advice or official judicial records.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Live Snapshot Strip */}
      <section aria-label="Current demo caseload summary">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Demo Cases</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
              {metrics.totalCases}
            </p>
            <p className="mt-1 text-xs text-slate-500">Fictional sample & created records</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Pending Releases</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F2744]">
              {metrics.pendingCases}
            </p>
            <p className="mt-1 text-xs text-slate-500">Awaiting order, surety, or warrant</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Delayed Cases</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-700">
              {metrics.delayedCases}
            </p>
            <p className="mt-1 text-xs text-slate-500">Flagged for post-bail bottlenecks</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Completed Releases</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
              {metrics.completedReleases}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Avg elapsed {metrics.avgTurnaroundDays} days
            </p>
          </div>
        </div>
      </section>

      {/* Connected 3 Modules */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Connected Compliance Modules
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-slate-500">Module 01</span>
                <FileSearch className="h-4 w-4 text-[#0F2744]" aria-hidden="true" />
              </div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                AI Bail Order Analyzer
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Upload a PDF bail order to extract court metadata, bail conditions, surety terms,
                and required documents. Ambiguous or missing clauses are flagged for manual
                verification without fabrication.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analyzer')}
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F2744] hover:text-blue-700 transition-colors"
            >
              <span>Open Analyzer</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-slate-500">Module 02</span>
                <ListChecks className="h-4 w-4 text-[#0F2744]" aria-hidden="true" />
              </div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Post-Bail Release Tracker
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Create fictional case records directly or from analyzed orders. Update all six
                stages from Bail Granted to Release Confirmed with role authorization, pending
                tasks, and delay logs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tracker')}
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F2744] hover:text-blue-700 transition-colors"
            >
              <span>Open Release Tracker</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-slate-500">Module 03</span>
                <BarChart3 className="h-4 w-4 text-[#0F2744]" aria-hidden="true" />
              </div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Legal Aid Monitoring Dashboard
              </h3>
              <p className="text-sm leading-relaxed text-slate-600">
                Monitor overall caseload metrics, stage bottlenecks, and primary delay reasons
                across fictional cases in real time as tracker records are updated.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F2744] hover:text-blue-700 transition-colors"
            >
              <span>Open Dashboard</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Active Delayed Cases Watchlist */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Active Delayed Cases Requiring Attention
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Fictional cases currently experiencing post-bail procedural delays
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tracker')}
            className="text-xs font-medium text-[#0F2744] hover:text-blue-700 whitespace-nowrap"
          >
            View all in tracker
          </button>
        </div>

        {delayedPreview.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            No fictional cases are currently flagged as delayed.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-6 py-3">Case No.</th>
                  <th className="px-6 py-3">Fictional Case</th>
                  <th className="px-6 py-3">Current Stage</th>
                  <th className="px-6 py-3">Delay Reason</th>
                  <th className="px-6 py-3 text-right">Elapsed</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {delayedPreview.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/75 transition-colors">
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {item.caseNumber}
                    </td>
                    <td className="px-6 py-3.5">
                      <p className="font-medium text-slate-900">{item.caseTitle}</p>
                      <p className="text-xs text-slate-500">{item.courtName}</p>
                    </td>
                    <td className="px-6 py-3.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                      {item.currentStage}
                    </td>
                    <td className="px-6 py-3.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                        <span>{item.delayReason ?? 'Pending review'}</span>
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {item.daysElapsed}d
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenCase(item.id)}
                        className="text-xs font-medium text-[#0F2744] hover:text-blue-700"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
