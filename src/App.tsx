import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { Menu } from 'lucide-react';
import { BailOrderAnalyzer } from './components/BailOrderAnalyzer';
import { HomeOverview } from './components/HomeOverview';
import { MonitoringDashboard } from './components/MonitoringDashboard';
import { NotificationsCenter } from './components/NotificationsCenter';
import { PdfViewerModal } from './components/PdfViewerModal';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { PrivacySecurityCenter } from './components/PrivacySecurityCenter';
import { ReleaseTracker } from './components/ReleaseTracker';
import { Sidebar, type ActiveView } from './components/Sidebar';
import {
  BAIL_STAGES,
  type BailCaseRecord,
  type BailStage,
  type DashboardMetrics,
  type DemoRoleId,
  type NotificationResolution,
  type SmartNotification,
  type VerifiedBailOrderPayload,
} from './types/bail';
import { parseJsonResponse } from './utils/api';
import {
  clearAllPdfsFromBrowser,
  clearNotificationResolutionsFromBrowser,
  clearUserCasesFromBrowser,
  computeMetricsFromCases,
  deletePdfFromBrowser,
  loadCasesFromBrowser,
  loadNotificationResolutionsFromBrowser,
  loadPdfFromBrowser,
  mergeServerAndBrowserCases,
  saveCasesToBrowser,
  saveNotificationResolutionsToBrowser,
  savePdfToBrowser,
} from './utils/caseStorage';
import {
  buildSmartNotifications,
  getNotificationSummaryCounts,
} from './utils/notifications';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ViewErrorBoundary extends Component<
  { children: ReactNode; onReset: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FreedomFlow UI] Caught render error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-red-200 bg-white p-6 space-y-3">
          <h2 className="font-display text-base font-semibold text-red-900">
            Unable to render this view
          </h2>
          <p className="text-sm text-slate-700">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              this.props.onReset();
            }}
            className="rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C]"
          >
            Return to Overview
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const INITIAL_METRICS: DashboardMetrics = {
  totalCases: 0,
  completedReleases: 0,
  pendingCases: 0,
  delayedCases: 0,
  rejectedCases: 0,
  delayThresholdDays: 3,
  avgTurnaroundDays: 0,
  avgReleaseDays: null,
  releaseDurationSampleCount: 0,
  stageCounts: BAIL_STAGES.map((stage) => ({ stage, count: 0 })),
  delayReasonCounts: [],
};

const VIEW_TITLES: Record<ActiveView, string> = {
  home: 'Overview',
  analyzer: 'AI Bail Order Analyzer',
  tracker: 'Post-Bail Release Tracker',
  dashboard: 'Legal Aid Monitoring Dashboard',
  notifications: 'Smart Notifications & Deadline Alerts',
  privacy: 'Data Privacy & Security Center',
};

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [activeRole, setActiveRole] = useState<DemoRoleId>('legal_aid_counsel');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [showPrivacyPolicyModal, setShowPrivacyPolicyModal] = useState(false);

  const [cases, setCases] = useState<BailCaseRecord[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics>(INITIAL_METRICS);
  const [resolvedNotifications, setResolvedNotifications] = useState<
    Record<string, NotificationResolution>
  >({});
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [recentTransferNotice, setRecentTransferNotice] = useState<{
    caseNumber: string;
    caseReference: string;
    sourceFile: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [activePdfPreview, setActivePdfPreview] = useState<{
    caseId?: string;
    caseNumber: string;
    fileName: string;
    pdfUrl: string;
  } | null>(null);

  const fetchCases = useCallback(async () => {
    setLoadError(null);
    const browserCases = loadCasesFromBrowser();
    const browserResolutions = loadNotificationResolutionsFromBrowser();
    if (Object.keys(browserResolutions).length > 0) {
      setResolvedNotifications(browserResolutions);
    }
    if (browserCases.length > 0) {
      setCases(browserCases);
      setMetrics(computeMetricsFromCases(browserCases));
      setSelectedCaseId((prev) => prev ?? (browserCases[0]?.id ?? null));
    }

    try {
      const res = await fetch('/api/cases', { credentials: 'same-origin' });
      const data = await parseJsonResponse<{
        cases: BailCaseRecord[];
        metrics: DashboardMetrics;
        resolvedNotifications?: Record<string, NotificationResolution>;
      }>(res, 'Failed to load cases.');

      const serverResolutions = data.resolvedNotifications ?? {};
      const mergedResolutions: Record<string, NotificationResolution> = {
        ...browserResolutions,
        ...serverResolutions,
      };
      const hasMissingOnServer = Object.keys(browserResolutions).some(
        (key) => !serverResolutions[key]
      );
      if (hasMissingOnServer) {
        fetch('/api/notifications/sync', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resolutions: browserResolutions }),
        }).catch(() => {
          // Non-fatal
        });
      }
      setResolvedNotifications(mergedResolutions);
      saveNotificationResolutionsToBrowser(mergedResolutions);

      const { merged, needsServerSync } = mergeServerAndBrowserCases(
        data.cases,
        browserCases
      );

      let finalCases = merged;
      let finalMetrics =
        merged.length !== data.cases.length
          ? computeMetricsFromCases(merged, data.metrics.delayThresholdDays)
          : data.metrics;

      if (needsServerSync.length > 0) {
        try {
          const syncRes = await fetch('/api/cases/sync', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cases: needsServerSync }),
          });
          if (syncRes.ok) {
            const syncData = await parseJsonResponse<{
              cases: BailCaseRecord[];
              metrics: DashboardMetrics;
            }>(syncRes, 'Failed to sync saved cases.');
            finalCases = syncData.cases;
            finalMetrics = syncData.metrics;

            // Re-upload any PDFs stored in browser IndexedDB for synced cases missing a server PDF
            for (const syncedCase of needsServerSync) {
              const localPdf = await loadPdfFromBrowser(syncedCase.id);
              if (localPdf) {
                const form = new FormData();
                form.append('file', localPdf.blob, localPdf.fileName);
                fetch(`/api/cases/${syncedCase.id}/pdf`, {
                  method: 'POST',
                  credentials: 'same-origin',
                  body: form,
                }).catch(() => {
                  // Non-fatal; browser IndexedDB copy remains available
                });
              }
            }
          }
        } catch {
          // Non-fatal; keep merged local cases
        }
      }

      setCases(finalCases);
      setMetrics(finalMetrics);
      saveCasesToBrowser(finalCases);
      setSelectedCaseId((prev) => {
        if (prev && finalCases.some((c) => c.id === prev)) return prev;
        return finalCases[0]?.id ?? null;
      });
    } catch (err) {
      if (browserCases.length === 0) {
        setLoadError(err instanceof Error ? err.message : 'Unable to connect to server.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCases();
  }, [fetchCases]);

  useEffect(() => {
    return () => {
      if (activePdfPreview?.pdfUrl) {
        URL.revokeObjectURL(activePdfPreview.pdfUrl);
      }
    };
  }, [activePdfPreview]);

  const handleCreateCase = async (payload: {
    caseTitle: string;
    caseReference?: string;
    accusedName: string;
    courtName: string;
    caseNumber: string;
    bailGrantedDate: string;
    bailType: string;
    bailDecision?: string;
    currentStage: BailStage;
    suretySummary: string;
    bailConditions: string[];
    documentsRequired: string[];
    isDelayed: boolean;
    delayReason?: string;
    delayNotes?: string;
  }) => {
    const res = await fetch('/api/cases', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonResponse<{
      caseRecord: BailCaseRecord;
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Could not create fictional case record.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
    setSelectedCaseId(data.caseRecord.id);
  };

  const handleCreateVerifiedCase = async (
    payload: VerifiedBailOrderPayload,
    pdfBlob?: Blob | null
  ) => {
    const pendingTasks = [
      ...payload.additionalSteps.map((step) => ({
        title: step,
        reason: `Verified pre-release requirement from ${payload.sourceAnalysisFile}.`,
        requiresVerification: false,
      })),
      ...payload.documentsRequired.map((doc) => ({
        title: `Collect & file: ${doc}`,
        reason: `Verified document requirement from ${payload.sourceAnalysisFile}.`,
        requiresVerification: false,
      })),
    ];

    if (pendingTasks.length === 0) {
      pendingTasks.push({
        title: 'Confirm certified order copy & surety filing readiness',
        reason: `Created from human-verified order (${payload.sourceAnalysisFile}).`,
        requiresVerification: false,
      });
    }

    const res = await fetch('/api/cases', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({
        caseTitle: payload.caseReference,
        caseReference: payload.caseReference,
        accusedName: payload.accusedName,
        courtName: payload.courtName,
        caseNumber: payload.caseNumber,
        bailGrantedDate: payload.bailGrantedDate,
        bailType: payload.bailType,
        bailDecision: payload.bailDecision,
        currentStage: payload.currentStage,
        suretySummary: payload.suretySummary,
        bailConditions: payload.bailConditions,
        documentsRequired: payload.documentsRequired,
        complianceReportingDates: payload.complianceReportingDates,
        nextHearingDate: payload.nextHearingDate,
        pendingTasks,
        isDelayed: payload.isDelayed,
        delayReason: payload.isDelayed ? payload.delayReason : undefined,
        delayNotes: payload.isDelayed ? payload.delayNotes : undefined,
        sourceAnalysisFile: payload.sourceAnalysisFile,
        stagedPdfId: payload.stagedPdfId ?? null,
        sourcePdfSizeBytes: payload.sourcePdfSizeBytes ?? null,
        humanVerified: true,
        verificationNote: payload.verificationNote,
      }),
    });

    const data = await parseJsonResponse<{
      caseRecord: BailCaseRecord;
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Could not create tracker record from verified bail order.');

    let created = data.caseRecord;
    let nextCases = data.cases;
    let nextMetrics = data.metrics;

    // Preserve the original uploaded PDF in browser IndexedDB (and re-upload to server if needed)
    let resolvedBlob = pdfBlob ?? null;
    if (!resolvedBlob && created.sourcePdfId) {
      try {
        const pdfRes = await fetch(`/api/cases/${created.id}/pdf`, { credentials: 'same-origin' });
        if (pdfRes.ok) {
          resolvedBlob = await pdfRes.blob();
        }
      } catch {
        // Non-fatal
      }
    }

    if (resolvedBlob) {
      await savePdfToBrowser(created.id, resolvedBlob, payload.sourceAnalysisFile);
      if (!created.sourcePdfId) {
        try {
          const uploadForm = new FormData();
          uploadForm.append('file', resolvedBlob, payload.sourceAnalysisFile);
          const pdfUploadRes = await fetch(`/api/cases/${created.id}/pdf`, {
            method: 'POST',
            credentials: 'same-origin',
            body: uploadForm,
          });
          if (pdfUploadRes.ok) {
            const pdfData = await parseJsonResponse<{
              caseRecord: BailCaseRecord;
              cases: BailCaseRecord[];
              metrics: DashboardMetrics;
            }>(pdfUploadRes, 'Failed to attach PDF.');
            created = pdfData.caseRecord;
            nextCases = pdfData.cases;
            nextMetrics = pdfData.metrics;
          }
        } catch {
          // Browser IndexedDB still holds the PDF
        }
      }
    }

    setCases(nextCases);
    setMetrics(nextMetrics);
    saveCasesToBrowser(nextCases);
    setSelectedCaseId(created.id);
    setRecentTransferNotice({
      caseNumber: created.caseNumber,
      caseReference: created.caseReference || created.caseTitle,
      sourceFile: payload.sourceAnalysisFile,
    });
    setActiveView('tracker');
  };

  const handleUpdateThreshold = async (delayThresholdDays: number) => {
    const res = await fetch('/api/settings/threshold', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ delayThresholdDays }),
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to update threshold.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleEditCase = async (
    caseId: string,
    payload: {
      caseNumber: string;
      caseReference: string;
      accusedName: string;
      courtName: string;
      bailGrantedDate: string;
      bailType: string;
      bailDecision: string;
      suretySummary: string;
      complianceReportingDates: string | null;
      nextHearingDate: string | null;
      bailConditions: string[];
      documentsRequired: string[];
    }
  ) => {
    const res = await fetch(`/api/cases/${caseId}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({
        ...payload,
        caseTitle: payload.caseReference,
      }),
    });
    const data = await parseJsonResponse<{
      caseRecord: BailCaseRecord;
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to update case information.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleUpdateStage = async (
    caseId: string,
    stage: BailStage,
    note: string,
    stageDate: string
  ) => {
    const res = await fetch(`/api/cases/${caseId}/stage`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({ stage, note, stageDate }),
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to update stage.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleUpdateDelay = async (
    caseId: string,
    isDelayed: boolean,
    delayReason: string | null,
    delayNotes: string | null
  ) => {
    const res = await fetch(`/api/cases/${caseId}/delay`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({ isDelayed, delayReason, delayNotes }),
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to update delay status.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleToggleTask = async (caseId: string, taskId: string) => {
    const res = await fetch(`/api/cases/${caseId}/tasks`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({ toggleTaskId: taskId }),
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to update task.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleAddTask = async (
    caseId: string,
    title: string,
    reason: string,
    requiresVerification: boolean
  ) => {
    const res = await fetch(`/api/cases/${caseId}/tasks`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({
        newTaskTitle: title,
        newTaskReason: reason,
        requiresVerification,
      }),
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to add task.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleUpdateTaskReason = async (caseId: string, taskId: string, reason: string) => {
    const res = await fetch(`/api/cases/${caseId}/tasks`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({ updateTaskId: taskId, reason }),
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to update task reason.');
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
  };

  const handleResetDemoCases = async () => {
    const res = await fetch('/api/cases/reset', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Demo-Role': activeRole,
      },
    });
    const data = await parseJsonResponse<{
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
      resolvedNotifications?: Record<string, NotificationResolution>;
    }>(res, 'Failed to reset sample cases.');
    clearUserCasesFromBrowser();
    clearNotificationResolutionsFromBrowser();
    await clearAllPdfsFromBrowser();
    saveCasesToBrowser(data.cases);
    setCases(data.cases);
    setMetrics(data.metrics);
    setResolvedNotifications(data.resolvedNotifications ?? {});
    setSelectedCaseId(data.cases[0]?.id ?? null);
  };

  const handleDeleteCasePdf = async (caseId: string) => {
    const res = await fetch(`/api/cases/${caseId}/pdf`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        'X-Demo-Role': activeRole,
      },
    });
    const data = await parseJsonResponse<{
      caseRecord: BailCaseRecord;
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
    }>(res, 'Failed to delete uploaded PDF document.');
    await deletePdfFromBrowser(caseId);
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
    if (activePdfPreview?.caseId === caseId) {
      setActivePdfPreview(null);
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    const res = await fetch(`/api/cases/${caseId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        'X-Demo-Role': activeRole,
      },
    });
    const data = await parseJsonResponse<{
      deletedCaseId: string;
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
      resolvedNotifications?: Record<string, NotificationResolution>;
    }>(res, 'Failed to delete case record.');
    await deletePdfFromBrowser(caseId);
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
    const nextResolutions = data.resolvedNotifications ?? {};
    setResolvedNotifications(nextResolutions);
    saveNotificationResolutionsToBrowser(nextResolutions);
    setSelectedCaseId((prev) => {
      if (prev && prev !== caseId && data.cases.some((c) => c.id === prev)) return prev;
      return data.cases[0]?.id ?? null;
    });
    if (activePdfPreview?.caseId === caseId) {
      setActivePdfPreview(null);
    }
    setRecentTransferNotice(null);
  };

  const handleDeleteAllUserData = async (scope: 'uploaded' | 'all') => {
    const res = await fetch(`/api/privacy/user-data?scope=${scope}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        'X-Demo-Role': activeRole,
      },
    });
    const data = await parseJsonResponse<{
      removedCaseIds: string[];
      cases: BailCaseRecord[];
      metrics: DashboardMetrics;
      resolvedNotifications?: Record<string, NotificationResolution>;
    }>(res, 'Failed to delete stored case data.');
    if (scope === 'all') {
      await clearAllPdfsFromBrowser();
      clearUserCasesFromBrowser();
      clearNotificationResolutionsFromBrowser();
    } else {
      for (const removedId of data.removedCaseIds) {
        await deletePdfFromBrowser(removedId);
      }
    }
    setCases(data.cases);
    setMetrics(data.metrics);
    saveCasesToBrowser(data.cases);
    const nextResolutions = data.resolvedNotifications ?? {};
    setResolvedNotifications(nextResolutions);
    saveNotificationResolutionsToBrowser(nextResolutions);
    setSelectedCaseId(data.cases[0]?.id ?? null);
    setActivePdfPreview(null);
    setRecentTransferNotice(null);
  };

  const handleResolveNotification = async (
    notification: SmartNotification,
    resolved: boolean
  ) => {
    if (notification.sourceType === 'pending_task' && notification.taskId) {
      await handleToggleTask(notification.caseId, notification.taskId);
      if (resolvedNotifications[notification.id]) {
        const next = { ...resolvedNotifications };
        delete next[notification.id];
        setResolvedNotifications(next);
        saveNotificationResolutionsToBrowser(next);
      }
      return;
    }

    const res = await fetch('/api/notifications/resolve', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Demo-Role': activeRole,
      },
      body: JSON.stringify({ notificationId: notification.id, resolved }),
    });
    const data = await parseJsonResponse<{
      resolvedNotifications: Record<string, NotificationResolution>;
    }>(res, 'Failed to update notification status.');
    setResolvedNotifications(data.resolvedNotifications);
    saveNotificationResolutionsToBrowser(data.resolvedNotifications);
  };

  const smartNotifications = useMemo(
    () =>
      buildSmartNotifications(
        cases,
        metrics.delayThresholdDays,
        resolvedNotifications
      ),
    [cases, metrics.delayThresholdDays, resolvedNotifications]
  );

  const notificationCounts = useMemo(
    () => getNotificationSummaryCounts(smartNotifications),
    [smartNotifications]
  );

  const openCaseInTracker = (caseId: string) => {
    setSelectedCaseId(caseId);
    setActiveView('tracker');
  };

  const openCasePdf = async (record: BailCaseRecord) => {
    setPdfNotice(null);
    const fileName =
      record.sourcePdfName || record.sourceAnalysisId || `${record.caseNumber || record.id}.pdf`;

    const localPdf = await loadPdfFromBrowser(record.id);
    if (localPdf?.blob) {
      const pdfUrl = URL.createObjectURL(localPdf.blob);
      setActivePdfPreview({
        caseId: record.id,
        caseNumber: record.caseNumber,
        fileName: localPdf.fileName || fileName,
        pdfUrl,
      });
      return;
    }

    try {
      const res = await fetch(`/api/cases/${record.id}/pdf`, { credentials: 'same-origin' });
      if (res.ok) {
        const blob = await res.blob();
        await savePdfToBrowser(record.id, blob, fileName);
        const pdfUrl = URL.createObjectURL(blob);
        setActivePdfPreview({
          caseId: record.id,
          caseNumber: record.caseNumber,
          fileName,
          pdfUrl,
        });
        return;
      }
    } catch {
      // Fall through to notice below
    }

    setPdfNotice(
      `The original PDF for ${record.caseNumber} (${fileName}) is unavailable in this browser session.`
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeView={activeView}
        onNavigate={setActiveView}
        activeRole={activeRole}
        onRoleChange={setActiveRole}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        counts={{
          total: metrics.totalCases,
          delayed: metrics.delayedCases,
          activeNotifications: notificationCounts.activeTotal,
        }}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-8 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-medium text-slate-500 whitespace-nowrap">FreedomFlow AI</span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {VIEW_TITLES[activeView]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeView !== 'analyzer' ? (
              <button
                type="button"
                onClick={() => setActiveView('analyzer')}
                className="rounded-lg bg-[#0F2744] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap shrink-0"
              >
                Analyze Bail Order
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveView('tracker')}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Go to Release Tracker
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 max-w-[1360px] w-full mx-auto">
          {loadError && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
            >
              {loadError}
            </div>
          )}

          {pdfNotice && (
            <div
              role="status"
              className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950"
            >
              <span>{pdfNotice}</span>
              <button
                type="button"
                onClick={() => setPdfNotice(null)}
                className="font-medium underline hover:no-underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              <div className="h-44 rounded-xl bg-white border border-slate-200 animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
                <div className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
                <div className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
                <div className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
              </div>
            </div>
          ) : (
            <ViewErrorBoundary onReset={() => setActiveView('home')}>
              {activeView === 'home' && (
                <HomeOverview
                  cases={cases}
                  metrics={metrics}
                  onNavigate={setActiveView}
                  onOpenCase={openCaseInTracker}
                />
              )}
              {activeView === 'analyzer' && (
                <BailOrderAnalyzer
                  activeRole={activeRole}
                  onCreateVerifiedCase={handleCreateVerifiedCase}
                  onOpenDashboard={() => setActiveView('dashboard')}
                  onOpenPrivacyPolicy={() => setShowPrivacyPolicyModal(true)}
                />
              )}
              {activeView === 'tracker' && (
                <ReleaseTracker
                  cases={cases}
                  selectedCaseId={selectedCaseId}
                  onSelectCase={(id) => {
                    setSelectedCaseId(id);
                    setRecentTransferNotice(null);
                  }}
                  activeRole={activeRole}
                  delayThresholdDays={metrics.delayThresholdDays}
                  onUpdateThreshold={handleUpdateThreshold}
                  onCreateCase={handleCreateCase}
                  onEditCase={handleEditCase}
                  onUpdateStage={handleUpdateStage}
                  onUpdateDelay={handleUpdateDelay}
                  onToggleTask={handleToggleTask}
                  onAddTask={handleAddTask}
                  onUpdateTaskReason={handleUpdateTaskReason}
                  onResetDemoCases={handleResetDemoCases}
                  recentTransferNotice={recentTransferNotice}
                  onDismissTransferNotice={() => setRecentTransferNotice(null)}
                  onOpenDashboard={() => setActiveView('dashboard')}
                  onViewPdf={openCasePdf}
                  onDeleteCase={handleDeleteCase}
                  onDeleteCasePdf={handleDeleteCasePdf}
                  privacyMaskEnabled={privacyMaskEnabled}
                />
              )}
              {activeView === 'dashboard' && (
                <MonitoringDashboard
                  cases={cases}
                  metrics={metrics}
                  notificationCounts={notificationCounts}
                  onOpenCase={openCaseInTracker}
                  onNavigate={setActiveView}
                  onViewPdf={openCasePdf}
                  privacyMaskEnabled={privacyMaskEnabled}
                />
              )}
              {activeView === 'notifications' && (
                <NotificationsCenter
                  cases={cases}
                  notifications={smartNotifications}
                  activeRole={activeRole}
                  onResolveNotification={handleResolveNotification}
                  onOpenCase={openCaseInTracker}
                  onNavigate={setActiveView}
                  onViewPdf={openCasePdf}
                  privacyMaskEnabled={privacyMaskEnabled}
                />
              )}
              {activeView === 'privacy' && (
                <PrivacySecurityCenter
                  cases={cases}
                  activeRole={activeRole}
                  privacyMaskEnabled={privacyMaskEnabled}
                  onTogglePrivacyMask={setPrivacyMaskEnabled}
                  onDeleteCase={handleDeleteCase}
                  onDeleteCasePdf={handleDeleteCasePdf}
                  onDeleteAllUserData={handleDeleteAllUserData}
                  onOpenPrivacyPolicy={() => setShowPrivacyPolicyModal(true)}
                  onOpenCase={openCaseInTracker}
                />
              )}
            </ViewErrorBoundary>
          )}
        </main>

        {activePdfPreview && (
          <PdfViewerModal
            caseNumber={activePdfPreview.caseNumber}
            fileName={activePdfPreview.fileName}
            pdfUrl={activePdfPreview.pdfUrl}
            onClose={() => setActivePdfPreview(null)}
          />
        )}

        {showPrivacyPolicyModal && (
          <PrivacyPolicyModal onClose={() => setShowPrivacyPolicyModal(false)} />
        )}

        <footer className="border-t border-slate-200 bg-white px-4 sm:px-8 py-4 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-3">
          <span>
            FreedomFlow AI Prototype · AI-generated outputs must be verified against the original
            court order · Does not provide legal advice.
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveView('privacy')}
              className="font-medium text-slate-600 hover:text-[#0F2744] hover:underline"
            >
              Privacy &amp; Data Security
            </button>
            <button
              type="button"
              onClick={() => setShowPrivacyPolicyModal(true)}
              className="font-medium text-[#0F2744] hover:underline"
            >
              Review Privacy Policy
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
