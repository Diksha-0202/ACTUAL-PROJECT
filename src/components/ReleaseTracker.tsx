import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileDown,
  FileText,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  BAIL_STAGES,
  DELAY_REASONS,
  DEMO_ROLES,
  type BailCaseRecord,
  type BailStage,
  type DemoRoleId,
} from '../types/bail';
import { generateCaseReportPdf } from '../utils/caseReportPdf';
import { extractExplicitIsoDate } from '../utils/notifications';
import { maskCaseReference, maskPersonalIdentifier } from '../utils/privacy';
import { PdfViewerModal } from './PdfViewerModal';

export interface EditCasePayload {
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

interface ReleaseTrackerProps {
  cases: BailCaseRecord[];
  selectedCaseId: string | null;
  onSelectCase: (caseId: string) => void;
  activeRole: DemoRoleId;
  delayThresholdDays: number;
  onUpdateThreshold: (days: number) => Promise<void>;
  onCreateCase: (payload: {
    caseTitle: string;
    caseReference: string;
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
  }) => Promise<void>;
  onEditCase?: (caseId: string, payload: EditCasePayload) => Promise<void>;
  onUpdateStage: (
    caseId: string,
    stage: BailStage,
    note: string,
    stageDate: string
  ) => Promise<void>;
  onUpdateDelay: (
    caseId: string,
    isDelayed: boolean,
    delayReason: string | null,
    delayNotes: string | null
  ) => Promise<void>;
  onToggleTask: (caseId: string, taskId: string) => Promise<void>;
  onAddTask: (
    caseId: string,
    title: string,
    reason: string,
    requiresVerification: boolean
  ) => Promise<void>;
  onUpdateTaskReason: (caseId: string, taskId: string, reason: string) => Promise<void>;
  onResetDemoCases: () => Promise<void>;
  recentTransferNotice?: {
    caseNumber: string;
    caseReference: string;
    sourceFile: string;
  } | null;
  onDismissTransferNotice?: () => void;
  onOpenDashboard?: () => void;
  onViewPdf?: (record: BailCaseRecord) => void;
  onDeleteCase?: (caseId: string) => Promise<void>;
  onDeleteCasePdf?: (caseId: string) => Promise<void>;
  privacyMaskEnabled?: boolean;
}

type TrackerFilter =
  | 'all'
  | 'bail_granted'
  | 'bail_rejected'
  | 'pending'
  | 'completed'
  | 'delayed';

type BailOrderSort = 'default' | 'order_desc' | 'order_asc';

export function isEffectiveDelayed(c: BailCaseRecord, thresholdDays: number): boolean {
  if (c.currentStage === 'Release Confirmed' || c.bailDecision === 'Bail Rejected') return false;
  return c.isDelayed || c.daysElapsed > thresholdDays;
}

const ABSENT_TEXT = 'Not specified in the uploaded order';

function hasValidIsoOrderDate(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^\d{4}-\d{2}-\d{2}/.test(value.trim());
}

export function ReleaseTracker({
  cases,
  selectedCaseId,
  onSelectCase,
  activeRole,
  delayThresholdDays,
  onUpdateThreshold,
  onCreateCase,
  onEditCase,
  onUpdateStage,
  onUpdateDelay,
  onToggleTask,
  onAddTask,
  onUpdateTaskReason,
  onResetDemoCases,
  recentTransferNotice,
  onDismissTransferNotice,
  onOpenDashboard,
  onViewPdf,
  onDeleteCase,
  onDeleteCasePdf,
  privacyMaskEnabled = false,
}: ReleaseTrackerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<TrackerFilter>('all');
  const [sortOrder, setSortOrder] = useState<BailOrderSort>('default');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pendingDeleteAction, setPendingDeleteAction] = useState<
    | { kind: 'delete-case'; record: BailCaseRecord }
    | { kind: 'delete-pdf'; record: BailCaseRecord }
    | null
  >(null);

  const [thresholdInput, setThresholdInput] = useState<string>(String(delayThresholdDays));

  // Progress update form state
  const [targetStageInput, setTargetStageInput] = useState<BailStage>('Order Received');
  const [stageDateInput, setStageDateInput] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [stageNote, setStageNote] = useState('');

  // Pending task form & inline edit state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskReason, setNewTaskReason] = useState('');
  const [newTaskNeedsVerify, setNewTaskNeedsVerify] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTaskReason, setEditingTaskReason] = useState('');

  // Delay log state
  const [delayReasonInput, setDelayReasonInput] = useState<string>(DELAY_REASONS[0]);
  const [delayNotesInput, setDelayNotesInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<{
    caseId: string;
    caseNumber: string;
    fileName: string;
    pdfUrl: string;
    generatedAt: string;
    pageCount: number;
    sizeKb: number;
  } | null>(null);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Case Registration modal form state
  const [formCaseNumber, setFormCaseNumber] = useState('');
  const [formCaseReference, setFormCaseReference] = useState('');
  const [formAccusedName, setFormAccusedName] = useState('');
  const [formCourtName, setFormCourtName] = useState('');
  const [formBailDate, setFormBailDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formBailType, setFormBailType] = useState('Regular Bail');
  const [formBailDecision, setFormBailDecision] = useState('Bail Granted');
  const [formInitialStage, setFormInitialStage] = useState<BailStage>('Bail Granted');
  const [formSuretySummary, setFormSuretySummary] = useState('');
  const [formConditions, setFormConditions] = useState('');
  const [formDocuments, setFormDocuments] = useState('');
  const [formIsDelayed, setFormIsDelayed] = useState(false);
  const [formDelayReason, setFormDelayReason] = useState<string>(DELAY_REASONS[0]);
  const [formDelayNotes, setFormDelayNotes] = useState('');

  // Edit Case modal form state
  const [editCaseNumber, setEditCaseNumber] = useState('');
  const [editCaseReference, setEditCaseReference] = useState('');
  const [editAccusedName, setEditAccusedName] = useState('');
  const [editCourtName, setEditCourtName] = useState('');
  const [editBailDate, setEditBailDate] = useState('');
  const [editBailType, setEditBailType] = useState('Regular Bail');
  const [editBailDecision, setEditBailDecision] = useState('Bail Granted');
  const [editSuretySummary, setEditSuretySummary] = useState('');
  const [editComplianceDates, setEditComplianceDates] = useState('');
  const [editNextHearingDate, setEditNextHearingDate] = useState('');
  const [editConditions, setEditConditions] = useState('');
  const [editDocuments, setEditDocuments] = useState('');

  const roleObj = DEMO_ROLES.find((r) => r.id === activeRole) ?? DEMO_ROLES[0];

  useEffect(() => {
    setThresholdInput(String(delayThresholdDays));
  }, [delayThresholdDays]);

  useEffect(() => {
    return () => {
      if (generatedReport?.pdfUrl) {
        URL.revokeObjectURL(generatedReport.pdfUrl);
      }
    };
  }, [generatedReport]);

  useEffect(() => {
    if (generatedReport && !cases.some((c) => c.id === generatedReport.caseId)) {
      setShowReportPreview(false);
      setGeneratedReport(null);
    }
  }, [cases, generatedReport]);

  const filterCounts = useMemo(() => {
    const all = cases.length;
    const bailGranted = cases.filter(
      (c) => c.bailDecision !== 'Bail Rejected' && c.bailDecision !== ABSENT_TEXT
    ).length;
    const bailRejected = cases.filter((c) => c.bailDecision === 'Bail Rejected').length;
    const completed = cases.filter((c) => c.currentStage === 'Release Confirmed').length;
    const pending = cases.filter(
      (c) => c.currentStage !== 'Release Confirmed' && c.bailDecision !== 'Bail Rejected'
    ).length;
    const delayed = cases.filter((c) => isEffectiveDelayed(c, delayThresholdDays)).length;
    return { all, bailGranted, bailRejected, pending, completed, delayed };
  }, [cases, delayThresholdDays]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = cases.filter((c) => {
      if (
        statusFilter === 'bail_granted' &&
        (c.bailDecision === 'Bail Rejected' || c.bailDecision === ABSENT_TEXT)
      ) {
        return false;
      }
      if (statusFilter === 'bail_rejected' && c.bailDecision !== 'Bail Rejected') {
        return false;
      }
      if (
        statusFilter === 'pending' &&
        (c.currentStage === 'Release Confirmed' || c.bailDecision === 'Bail Rejected')
      ) {
        return false;
      }
      if (statusFilter === 'completed' && c.currentStage !== 'Release Confirmed') return false;
      if (statusFilter === 'delayed' && !isEffectiveDelayed(c, delayThresholdDays)) return false;

      if (!q) return true;
      return (
        c.caseNumber.toLowerCase().includes(q) ||
        c.courtName.toLowerCase().includes(q) ||
        c.accusedName.toLowerCase().includes(q) ||
        c.caseTitle.toLowerCase().includes(q) ||
        (c.caseReference ?? '').toLowerCase().includes(q)
      );
    });

    if (sortOrder === 'default') return matched;

    return [...matched].sort((a, b) => {
      const isoA = extractExplicitIsoDate(a.bailGrantedDate);
      const isoB = extractExplicitIsoDate(b.bailGrantedDate);
      if (isoA && isoB) {
        return sortOrder === 'order_desc'
          ? isoB.localeCompare(isoA)
          : isoA.localeCompare(isoB);
      }
      if (isoA && !isoB) return -1;
      if (!isoA && isoB) return 1;
      return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);
    });
  }, [cases, searchQuery, statusFilter, sortOrder, delayThresholdDays]);

  const activeCase = useMemo(() => {
    if (selectedCaseId) {
      const match = filteredCases.find((c) => c.id === selectedCaseId);
      if (match) return match;
    }
    return filteredCases[0] ?? null;
  }, [filteredCases, selectedCaseId]);

  useEffect(() => {
    if (activeCase) {
      const currentIdx = BAIL_STAGES.indexOf(activeCase.currentStage);
      const nextStage =
        currentIdx < BAIL_STAGES.length - 1
          ? BAIL_STAGES[currentIdx + 1]
          : activeCase.currentStage;
      setTargetStageInput(nextStage);
      setDelayReasonInput(activeCase.delayReason ?? DELAY_REASONS[0]);
      setDelayNotesInput(activeCase.delayNotes ?? '');
    }
    setEditingTaskId(null);
    setActionError(null);
    setActionSuccess(null);
  }, [activeCase?.id]);

  const handleThresholdApply = async (nextVal: number) => {
    const clamped = Math.max(1, Math.min(90, Math.round(nextVal)));
    setThresholdInput(String(clamped));
    setActionError(null);
    try {
      await onUpdateThreshold(clamped);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update delay threshold.');
    }
  };

  const handleProgressSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCase) return;
    await handleStageUpdate(targetStageInput);
  };

  const handleStageUpdate = async (stage: BailStage) => {
    if (!activeCase) return;
    setActionError(null);
    setActionSuccess(null);
    setSubmitting(true);
    try {
      await onUpdateStage(activeCase.id, stage, stageNote, stageDateInput);
      setStageNote('');
      setActionSuccess(`Recorded "${stage}" on ${stageDateInput}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update case progress.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDelay = async (markDelayed: boolean) => {
    if (!activeCase) return;
    setActionError(null);
    setActionSuccess(null);
    setSubmitting(true);
    try {
      await onUpdateDelay(
        activeCase.id,
        markDelayed,
        markDelayed ? delayReasonInput : null,
        markDelayed ? delayNotesInput : null
      );
      setActionSuccess(markDelayed ? 'Delay status recorded.' : 'Manual delay flag cleared.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update delay status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTaskSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCase || !newTaskTitle.trim()) return;
    setActionError(null);
    setSubmitting(true);
    try {
      await onAddTask(
        activeCase.id,
        newTaskTitle.trim(),
        newTaskReason.trim(),
        newTaskNeedsVerify
      );
      setNewTaskTitle('');
      setNewTaskReason('');
      setNewTaskNeedsVerify(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to add pending task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTaskReason = async (taskId: string) => {
    if (!activeCase) return;
    setActionError(null);
    setSubmitting(true);
    try {
      await onUpdateTaskReason(activeCase.id, taskId, editingTaskReason);
      setEditingTaskId(null);
      setEditingTaskReason('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update task reason.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditCaseModal = () => {
    if (!activeCase) return;
    setActionError(null);
    setEditCaseNumber(activeCase.caseNumber);
    setEditCaseReference(activeCase.caseReference || activeCase.caseTitle);
    setEditAccusedName(activeCase.accusedName || '');
    setEditCourtName(activeCase.courtName);
    setEditBailDate(
      activeCase.bailGrantedDate === ABSENT_TEXT ? '' : activeCase.bailGrantedDate
    );
    setEditBailType(activeCase.bailType || 'Regular Bail');
    setEditBailDecision(activeCase.bailDecision || 'Bail Granted');
    setEditSuretySummary(
      activeCase.suretySummary === ABSENT_TEXT ? '' : activeCase.suretySummary
    );
    setEditComplianceDates(
      activeCase.complianceReportingDates && activeCase.complianceReportingDates !== ABSENT_TEXT
        ? activeCase.complianceReportingDates
        : ''
    );
    setEditNextHearingDate(
      activeCase.nextHearingDate && activeCase.nextHearingDate !== ABSENT_TEXT
        ? activeCase.nextHearingDate
        : ''
    );
    setEditConditions(activeCase.bailConditions.join('\n'));
    setEditDocuments(activeCase.documentsRequired.join('\n'));
    setShowEditModal(true);
  };

  const handleGenerateReport = async (record: BailCaseRecord) => {
    setActionError(null);
    setGeneratingReport(true);
    try {
      const report = await generateCaseReportPdf(record, delayThresholdDays);
      const blob = new Blob([new Uint8Array(report.buffer)], {
        type: 'application/pdf',
      });
      const pdfUrl = URL.createObjectURL(blob);
      setGeneratedReport({
        caseId: record.id,
        caseNumber: record.caseNumber,
        fileName: report.fileName,
        pdfUrl,
        generatedAt: report.generatedAt,
        pageCount: report.pageCount,
        sizeKb: Math.max(1, Math.round(blob.size / 1024)),
      });
      setShowReportPreview(true);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to generate PDF case report.'
      );
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteAction) return;
    setActionError(null);
    setActionSuccess(null);
    setSubmitting(true);
    try {
      if (pendingDeleteAction.kind === 'delete-pdf' && onDeleteCasePdf) {
        await onDeleteCasePdf(pendingDeleteAction.record.id);
        setActionSuccess(
          `Uploaded PDF removed from ${pendingDeleteAction.record.caseNumber}. Case tracking record kept.`
        );
      } else if (pendingDeleteAction.kind === 'delete-case' && onDeleteCase) {
        const deletedNum = pendingDeleteAction.record.caseNumber;
        await onDeleteCase(pendingDeleteAction.record.id);
        setActionSuccess(
          `Case ${deletedNum} and its attached document were deleted from the Release Tracker, Monitoring Dashboard, and Notifications.`
        );
      }
      setPendingDeleteAction(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to delete the selected record.'
      );
      setPendingDeleteAction(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCase || !onEditCase) return;
    setActionError(null);
    if (!editCaseNumber.trim() || !editCaseReference.trim() || !editCourtName.trim()) {
      setActionError('Case Number, Case Reference, and Court Name are required.');
      return;
    }
    setSubmitting(true);
    try {
      await onEditCase(activeCase.id, {
        caseNumber: editCaseNumber.trim(),
        caseReference: editCaseReference.trim(),
        accusedName: editAccusedName.trim() || ABSENT_TEXT,
        courtName: editCourtName.trim(),
        bailGrantedDate: editBailDate.trim() || ABSENT_TEXT,
        bailType: editBailType.trim() || 'Regular Bail',
        bailDecision: editBailDecision,
        suretySummary: editSuretySummary.trim() || ABSENT_TEXT,
        complianceReportingDates: editComplianceDates.trim() || null,
        nextHearingDate: editNextHearingDate.trim() || null,
        bailConditions: editConditions
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        documentsRequired: editDocuments
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setShowEditModal(false);
      setActionSuccess(
        `Updated case details for ${editCaseNumber.trim()}. Monitoring Dashboard and Notifications reflect the changes automatically.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save case edits.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!formCaseNumber.trim() || !formCaseReference.trim() || !formCourtName.trim()) {
      setActionError('Fictional Case ID, Case Reference, and Court Name are required.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateCase({
        caseTitle: formCaseReference.trim(),
        caseReference: formCaseReference.trim(),
        accusedName: formAccusedName.trim() || formCaseReference.trim(),
        courtName: formCourtName.trim(),
        caseNumber: formCaseNumber.trim(),
        bailGrantedDate: formBailDate,
        bailType: formBailType,
        bailDecision: formBailDecision,
        currentStage: formInitialStage,
        suretySummary:
          formSuretySummary.trim() || 'Pending confirmation of surety requirements.',
        bailConditions: formConditions
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        documentsRequired: formDocuments
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        isDelayed: formIsDelayed,
        delayReason: formIsDelayed ? formDelayReason : undefined,
        delayNotes: formIsDelayed ? formDelayNotes : undefined,
      });

      setShowCreateModal(false);
      setFormCaseNumber('');
      setFormCaseReference('');
      setFormAccusedName('');
      setFormCourtName('');
      setFormBailDecision('Bail Granted');
      setFormSuretySummary('');
      setFormConditions('');
      setFormDocuments('');
      setFormIsDelayed(false);
      setFormDelayNotes('');
      setActionSuccess('Fictional case registered and stored for this prototype session.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to register fictional case.');
    } finally {
      setSubmitting(false);
    }
  };

  const isAutoDelayed =
    activeCase !== null &&
    activeCase.currentStage !== 'Release Confirmed' &&
    activeCase.bailDecision !== 'Bail Rejected' &&
    hasValidIsoOrderDate(activeCase.bailGrantedDate) &&
    activeCase.daysElapsed > delayThresholdDays;

  return (
    <div className="space-y-6">
      {recentTransferNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-emerald-950">
                Verified Case Added to Post-Bail Release Tracker
              </p>
              <p className="text-xs text-emerald-900">
                <span className="font-mono font-medium">{recentTransferNotice.caseNumber}</span> (
                {recentTransferNotice.caseReference}) was created from human-verified bail order{' '}
                <span className="font-mono">{recentTransferNotice.sourceFile}</span>. Monitoring
                Dashboard counts have been updated automatically.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenDashboard && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="rounded-lg bg-[#0F2744] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap"
              >
                View Monitoring Dashboard
              </button>
            )}
            {onDismissTransferNotice && (
              <button
                type="button"
                onClick={onDismissTransferNotice}
                aria-label="Dismiss notification"
                className="rounded-md p-1.5 text-emerald-800 hover:bg-emerald-100 transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900">
              Post-Bail Release Tracker
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Register fictional cases, track progress across the six release stages, record dates,
              log pending task reasons, and auto-detect delays beyond your configured threshold.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {confirmReset ? (
              <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5">
                <span className="text-xs font-medium text-amber-900">Reset to 6 sample cases?</span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    try {
                      await onResetDemoCases();
                      setConfirmReset(false);
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="text-xs font-semibold text-red-700 hover:underline"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-xs text-slate-600 hover:underline"
                >
                  Cancel
                </button>
              </div>
            ) : (
              roleObj.canCreateCases && (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Sample Cases</span>
                </button>
              )
            )}

            <button
              type="button"
              disabled={!roleObj.canCreateCases}
              onClick={() => {
                setActionError(null);
                setFormCaseNumber(`FF-2026-${Math.floor(1100 + Math.random() * 899)}`);
                setShowCreateModal(true);
              }}
              title={
                roleObj.canCreateCases
                  ? 'Register a new fictional case record'
                  : `${roleObj.label} cannot register cases`
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Register Fictional Case</span>
            </button>
          </div>
        </div>

        {/* Search, Sort by Bail Order Date, Delay Threshold Config, and Filter Tabs */}
        <div className="mt-5 space-y-3 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search cases by case number, court name, or accused name"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by case number, court name, or accused..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2744] focus:outline-none"
                />
              </div>

              <div className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5">
                <ArrowUpDown className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                <label
                  htmlFor="tracker-sort-order"
                  className="text-xs font-medium text-slate-600 whitespace-nowrap"
                >
                  Sort:
                </label>
                <select
                  id="tracker-sort-order"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as BailOrderSort)}
                  className="bg-transparent text-xs font-medium text-slate-900 focus:outline-none"
                >
                  <option value="default">Default Queue</option>
                  <option value="order_desc">Bail Order Date (Newest First)</option>
                  <option value="order_asc">Bail Order Date (Oldest First)</option>
                </select>
              </div>
            </div>

            {/* Configurable Delay Threshold Control */}
            <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F2744]" aria-hidden="true" />
              <label
                htmlFor="delay-threshold-input"
                className="text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                Auto-flag pending &gt;
              </label>
              <input
                id="delay-threshold-input"
                type="number"
                min={1}
                max={90}
                value={thresholdInput}
                onChange={(e) => {
                  setThresholdInput(e.target.value);
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 1 && val <= 90) {
                    void onUpdateThreshold(Math.round(val));
                  }
                }}
                onBlur={() => {
                  const val = Number(thresholdInput);
                  if (!Number.isFinite(val) || val < 1) {
                    void handleThresholdApply(1);
                  } else if (val > 90) {
                    void handleThresholdApply(90);
                  }
                }}
                className="w-14 rounded border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-[#0F2744] focus:outline-none"
              />
              <span className="text-xs text-slate-600 whitespace-nowrap">days</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
              role="tablist"
              aria-label="Filter tracker cases"
            >
              {(
                [
                  { id: 'all', label: `All Cases (${filterCounts.all})` },
                  { id: 'bail_granted', label: `Bail Granted (${filterCounts.bailGranted})` },
                  { id: 'bail_rejected', label: `Bail Rejected (${filterCounts.bailRejected})` },
                  { id: 'pending', label: `Release Pending (${filterCounts.pending})` },
                  { id: 'completed', label: `Release Completed (${filterCounts.completed})` },
                  { id: 'delayed', label: `Delayed (${filterCounts.delayed})` },
                ] as { id: TrackerFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {(searchQuery !== '' || statusFilter !== 'all' || sortOrder !== 'default') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setSortOrder('default');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F2744] hover:underline whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear search & filters</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Master-Detail Grid */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Case List */}
        <section
          aria-label="Fictional cases list"
          className="lg:col-span-4 rounded-xl border border-slate-200 bg-white overflow-hidden"
        >
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Case Queue ({filteredCases.length})
            </span>
            <span className="text-xs text-slate-500">Select to manage</span>
          </div>

          {filteredCases.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No cases match your current search or filter.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 max-h-[760px] overflow-y-auto">
              {filteredCases.map((item) => {
                const isSelected = activeCase?.id === item.id;
                const isReleased = item.currentStage === 'Release Confirmed';
                const isRejected = item.bailDecision === 'Bail Rejected';
                const itemDelayed = isEffectiveDelayed(item, delayThresholdDays);
                const autoTriggered =
                  !isReleased &&
                  !isRejected &&
                  hasValidIsoOrderDate(item.bailGrantedDate) &&
                  item.daysElapsed > delayThresholdDays;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectCase(item.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-medium text-slate-600 truncate">
                          {item.caseNumber}
                        </span>
                        {isRejected ? (
                          <span className="text-xs font-medium text-red-700 shrink-0">
                            Bail Rejected
                          </span>
                        ) : isReleased ? (
                          <span className="text-xs font-medium text-emerald-700 shrink-0">
                            Completed
                          </span>
                        ) : itemDelayed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 shrink-0">
                            <AlertTriangle className="h-3 w-3 text-amber-600" aria-hidden="true" />
                            <span>{autoTriggered ? `Delayed (> ${delayThresholdDays}d)` : 'Delayed'}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500 shrink-0">Pending</span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900 truncate">
                        {maskCaseReference(item.caseReference || item.caseTitle, privacyMaskEnabled)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 truncate">
                        {item.accusedName && item.accusedName !== ABSENT_TEXT
                          ? `${maskPersonalIdentifier(item.accusedName, privacyMaskEnabled)} · ${item.courtName}`
                          : item.courtName}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
                        <span className="font-medium text-[#0F2744] truncate">
                          {isRejected ? 'Bail Rejected' : item.currentStage}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0 ml-2">
                          {hasValidIsoOrderDate(item.bailGrantedDate)
                            ? `${item.daysElapsed}d elapsed`
                            : 'Order date N/A'}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Active Case Detail Workspace */}
        <section className="lg:col-span-8 space-y-6">
          {!activeCase ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                {cases.length === 0
                  ? 'No cases saved yet. Analyze a bail order PDF or register a new case record.'
                  : 'No saved cases match your current search or filter criteria.'}
              </p>
              {(searchQuery !== '' || statusFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Reset Search & Filters
                </button>
              )}
            </div>
          ) : (
            <>
              {actionError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
                >
                  <AlertCircle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{actionError}</span>
                </div>
              )}

              {actionSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{actionSuccess}</span>
                </div>
              )}

              {/* Auto-Delay Threshold Alert */}
              {isAutoDelayed && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      Automatically Flagged as Delayed (Pending Beyond {delayThresholdDays}-Day
                      Threshold)
                    </p>
                    <p className="mt-0.5 text-amber-900">
                      This case has remained pending for{' '}
                      <span className="font-mono font-semibold">{activeCase.daysElapsed} days</span>{' '}
                      since the bail order dated{' '}
                      <span className="font-mono">{activeCase.bailGrantedDate}</span>.
                    </p>
                  </div>
                </div>
              )}

              {/* Case Summary Header */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-800">
                        ID: {activeCase.caseNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          activeCase.bailDecision === 'Bail Rejected'
                            ? 'text-red-700'
                            : activeCase.bailDecision === ABSENT_TEXT
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                        }`}
                      >
                        {activeCase.bailDecision || 'Bail Granted'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeCase.bailType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Order Date: {activeCase.bailGrantedDate}
                      </span>
                      {activeCase.sourceAnalysisId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium">
                            Verified from {activeCase.sourceAnalysisId}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-display text-lg font-semibold text-slate-900">
                      {maskCaseReference(
                        activeCase.caseReference || activeCase.caseTitle,
                        privacyMaskEnabled
                      )}
                    </h2>
                    <p className="text-sm text-slate-600">
                      <span className="font-medium text-slate-800">Accused:</span>{' '}
                      {maskPersonalIdentifier(activeCase.accusedName, privacyMaskEnabled)}{' '}
                      <span aria-hidden="true" className="mx-1 text-slate-300">
                        |
                      </span>{' '}
                      <span className="font-medium text-slate-800">Court:</span>{' '}
                      {activeCase.courtName}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    <div className="text-right space-y-1">
                      <p className="text-xs text-slate-500">Post-Bail Elapsed Time</p>
                      <p className="font-mono text-xl font-semibold tabular-nums text-slate-900 inline-flex items-center gap-1.5">
                        <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        <span>
                          {hasValidIsoOrderDate(activeCase.bailGrantedDate)
                            ? `${activeCase.daysElapsed} days`
                            : 'Not specified'}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={generatingReport}
                        onClick={() => handleGenerateReport(activeCase)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2744] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {generatingReport ? 'Generating Report...' : 'Generate Case Report'}
                        </span>
                      </button>
                      {onEditCase && (
                        <button
                          type="button"
                          disabled={!roleObj.canManageTasksAndDelays}
                          onClick={openEditCaseModal}
                          title={
                            roleObj.canManageTasksAndDelays
                              ? 'Edit case details, dates, conditions, or bail decision'
                              : `${roleObj.label} is read-only`
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit Case Info</span>
                        </button>
                      )}
                      {onViewPdf && (
                        <button
                          type="button"
                          disabled={!(activeCase.sourcePdfId || activeCase.sourcePdfName || activeCase.sourceAnalysisId)}
                          onClick={() => onViewPdf(activeCase)}
                          title={
                            activeCase.sourcePdfId || activeCase.sourcePdfName || activeCase.sourceAnalysisId
                              ? `View uploaded bail order PDF (${activeCase.sourcePdfName || activeCase.sourceAnalysisId})`
                              : 'No PDF uploaded for this case'
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0F2744] hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {activeCase.sourcePdfId || activeCase.sourcePdfName || activeCase.sourceAnalysisId
                              ? 'View Original PDF'
                              : 'No PDF Attached'}
                          </span>
                        </button>
                      )}
                      {onDeleteCasePdf &&
                        (activeCase.sourcePdfId ||
                          activeCase.sourcePdfName ||
                          activeCase.sourceAnalysisId) && (
                          <button
                            type="button"
                            disabled={!roleObj.canManageTasksAndDelays}
                            onClick={() =>
                              setPendingDeleteAction({ kind: 'delete-pdf', record: activeCase })
                            }
                            title={
                              roleObj.canManageTasksAndDelays
                                ? 'Delete only the attached PDF document'
                                : `${roleObj.label} is read-only`
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Delete PDF</span>
                          </button>
                        )}
                      {onDeleteCase && (
                        <button
                          type="button"
                          disabled={!roleObj.canManageTasksAndDelays}
                          onClick={() =>
                            setPendingDeleteAction({ kind: 'delete-case', record: activeCase })
                          }
                          title={
                            roleObj.canManageTasksAndDelays
                              ? 'Delete this case and its attached PDF across Tracker, Dashboard, and Notifications'
                              : `${roleObj.label} is read-only`
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete Case</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {generatedReport && generatedReport.caseId === activeCase.id && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        Case Report Ready: <span className="font-mono">{generatedReport.fileName}</span>
                      </p>
                      <p className="text-slate-600 font-mono tabular-nums">
                        Generated {generatedReport.generatedAt} · {generatedReport.pageCount} page
                        {generatedReport.pageCount === 1 ? '' : 's'} · {generatedReport.sizeKb} KB
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowReportPreview(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Preview Report</span>
                      </button>
                      <a
                        href={generatedReport.pdfUrl}
                        download={generatedReport.fileName}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2744] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download Report PDF</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Visual Timeline & Interactive Stage Progress */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Visual Release Timeline
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Acting as <span className="font-medium text-slate-800">{roleObj.label}</span>
                    </p>
                  </div>
                  {roleObj.allowedStages.length === 0 && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Read-only role (switch role in sidebar to update)</span>
                    </span>
                  )}
                </div>

                {/* Connected Visual Horizontal Timeline (Desktop) / Vertical (Mobile) */}
                <div className="relative">
                  <ol className="grid gap-4 md:grid-cols-6" aria-label="Post-bail release stages timeline">
                    {BAIL_STAGES.map((stage, index) => {
                      const hist = activeCase.stageHistory.find((h) => h.stage === stage);
                      const isCompleted = hist?.status === 'completed';
                      const isCurrent = activeCase.currentStage === stage;
                      const isAuthorized = roleObj.allowedStages.includes(stage);

                      return (
                        <li key={stage} className="relative flex md:flex-col items-start md:items-center gap-3 md:gap-2 text-left md:text-center">
                          {/* Connector line between nodes on desktop */}
                          {index < BAIL_STAGES.length - 1 && (
                            <div
                              aria-hidden="true"
                              className={`hidden md:block absolute top-4 left-1/2 w-full h-0.5 ${
                                isCompleted ? 'bg-emerald-500' : 'bg-slate-200'
                              }`}
                            />
                          )}

                          <button
                            type="button"
                            disabled={!isAuthorized || submitting}
                            onClick={() => handleStageUpdate(stage)}
                            title={
                              isAuthorized
                                ? `Click to record "${stage}" on ${stageDateInput}`
                                : `Role restricted for ${roleObj.label}`
                            }
                            className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-mono font-semibold transition-colors ${
                              isCompleted
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : isCurrent
                                ? 'border-[#0F2744] bg-[#0F2744] text-white ring-4 ring-blue-100'
                                : 'border-slate-300 bg-white text-slate-500 hover:border-[#0F2744] hover:text-[#0F2744]'
                            } disabled:opacity-70`}
                          >
                            {isCompleted ? (
                              <Check className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <span>{index + 1}</span>
                            )}
                          </button>

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p
                              className={`text-xs font-semibold leading-snug ${
                                isCurrent
                                  ? 'text-[#0F2744]'
                                  : isCompleted
                                  ? 'text-slate-900'
                                  : 'text-slate-500'
                              }`}
                            >
                              {stage}
                            </p>
                            <p className="font-mono text-[11px] tabular-nums text-slate-500">
                              {hist?.updatedAt ? hist.updatedAt : 'Pending'}
                            </p>
                            {hist?.note && (
                              <p className="text-[11px] text-slate-500 line-clamp-2" title={hist.note}>
                                {hist.note}
                              </p>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>

                {/* Progress Update & Record Date Form */}
                <form
                  onSubmit={handleProgressSubmit}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
                >
                  <p className="text-xs font-semibold text-slate-900">
                    Update Case Progress & Record Stage Date
                  </p>
                  <div className="grid gap-3 sm:grid-cols-12 items-end">
                    <div className="sm:col-span-4">
                      <label
                        htmlFor="progress-stage-select"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Workflow Stage
                      </label>
                      <select
                        id="progress-stage-select"
                        value={targetStageInput}
                        disabled={roleObj.allowedStages.length === 0}
                        onChange={(e) => setTargetStageInput(e.target.value as BailStage)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none disabled:bg-slate-100"
                      >
                        {BAIL_STAGES.map((stage) => {
                          const allowed = roleObj.allowedStages.includes(stage);
                          return (
                            <option key={stage} value={stage} disabled={!allowed}>
                              {stage}
                              {!allowed ? ' (Role restricted)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label
                        htmlFor="progress-stage-date"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Stage Date
                      </label>
                      <div className="relative">
                        <Calendar
                          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                          aria-hidden="true"
                        />
                        <input
                          id="progress-stage-date"
                          type="date"
                          value={stageDateInput}
                          disabled={roleObj.allowedStages.length === 0}
                          onChange={(e) => setStageDateInput(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-2.5 font-mono text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-5">
                      <label
                        htmlFor="stage-transition-note"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Progress Note (optional)
                      </label>
                      <input
                        id="stage-transition-note"
                        type="text"
                        value={stageNote}
                        onChange={(e) => setStageNote(e.target.value)}
                        disabled={roleObj.allowedStages.length === 0}
                        placeholder="e.g., Certified copy received from copying branch"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2744] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        submitting || !roleObj.allowedStages.includes(targetStageInput)
                      }
                      className="rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {submitting ? 'Saving Progress...' : 'Update Progress & Date'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Pending Tasks (with Reasons) & Delay Management */}
              <div className="grid gap-6 lg:grid-cols-2">
                {/* Pending Tasks */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Pending Tasks & Reasons (
                      {activeCase.pendingTasks.filter((t) => !t.completed).length} open)
                    </h3>
                  </div>

                  {activeCase.pendingTasks.length === 0 ? (
                    <p className="text-xs text-slate-500">No tasks recorded for this case.</p>
                  ) : (
                    <ul className="space-y-3">
                      {activeCase.pendingTasks.map((task) => {
                        const isEditing = editingTaskId === task.id;
                        return (
                          <li
                            key={task.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                          >
                            <div className="flex items-start gap-3">
                              <input
                                type="checkbox"
                                checked={task.completed}
                                disabled={!roleObj.canManageTasksAndDelays || submitting}
                                onChange={() => onToggleTask(activeCase.id, task.id)}
                                aria-label={`Mark task "${task.title}" as completed`}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F2744] focus:ring-[#0F2744]"
                              />
                              <div className="flex-1 min-w-0 space-y-1">
                                <p
                                  className={`text-xs leading-relaxed ${
                                    task.completed
                                      ? 'line-through text-slate-400'
                                      : 'font-medium text-slate-900'
                                  }`}
                                >
                                  {task.title}
                                </p>

                                {task.reason && !isEditing && (
                                  <p className="text-xs text-slate-600">
                                    <span className="font-medium text-slate-700">Reason: </span>
                                    {task.reason}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                  <span>{task.assignedTo}</span>
                                  {task.requiresVerification && !task.completed && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-amber-800">
                                        Manual Verification
                                      </span>
                                    </>
                                  )}
                                  {roleObj.canManageTasksAndDelays && !isEditing && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingTaskId(task.id);
                                          setEditingTaskReason(task.reason ?? '');
                                        }}
                                        className="inline-flex items-center gap-1 text-[#0F2744] hover:underline"
                                      >
                                        <Pencil className="h-3 w-3" aria-hidden="true" />
                                        <span>{task.reason ? 'Edit reason' : 'Add reason'}</span>
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            {isEditing && (
                              <div className="pl-7 flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={editingTaskReason}
                                  onChange={(e) => setEditingTaskReason(e.target.value)}
                                  placeholder="Enter reason for pending task..."
                                  className="flex-1 min-w-[180px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleSaveTaskReason(task.id)}
                                  className="rounded-md bg-[#0F2744] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#16365C]"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTaskId(null)}
                                  className="text-xs text-slate-600 hover:underline"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {roleObj.canManageTasksAndDelays && (
                    <form
                      onSubmit={handleAddTaskSubmit}
                      className="pt-3 border-t border-slate-200 space-y-2.5"
                    >
                      <input
                        type="text"
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="Add pending compliance task..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2744] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={newTaskReason}
                        onChange={(e) => setNewTaskReason(e.target.value)}
                        placeholder="Reason why task is pending (e.g., awaiting surety document)..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2744] focus:outline-none"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={newTaskNeedsVerify}
                            onChange={(e) => setNewTaskNeedsVerify(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-[#0F2744]"
                          />
                          <span>Requires manual verification</span>
                        </label>
                        <button
                          type="submit"
                          disabled={!newTaskTitle.trim() || submitting}
                          className="rounded-md bg-[#0F2744] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 whitespace-nowrap"
                        >
                          Add Pending Task
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Delay Logging & Resolution */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Delay Monitoring & Reason Log
                    </h3>
                    {isEffectiveDelayed(activeCase, delayThresholdDays) ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                        <span>Delayed</span>
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-emerald-700">No Active Delay</span>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="delay-reason-select"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Primary Delay Reason
                      </label>
                      <select
                        id="delay-reason-select"
                        value={delayReasonInput}
                        disabled={!roleObj.canManageTasksAndDelays}
                        onChange={(e) => setDelayReasonInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none disabled:bg-slate-50"
                      >
                        {DELAY_REASONS.map((reason) => (
                          <option key={reason} value={reason}>
                            {reason}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="delay-notes-input"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Delay Notes / Action Taken
                      </label>
                      <textarea
                        id="delay-notes-input"
                        rows={3}
                        value={delayNotesInput}
                        disabled={!roleObj.canManageTasksAndDelays}
                        onChange={(e) => setDelayNotesInput(e.target.value)}
                        placeholder="Describe cause of delay or follow-up steps..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F2744] focus:outline-none disabled:bg-slate-50"
                      />
                    </div>

                    {roleObj.canManageTasksAndDelays && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleSaveDelay(true)}
                          className="rounded-md bg-amber-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {activeCase.isDelayed ? 'Update Delay Log' : 'Flag Case as Delayed'}
                        </button>
                        {activeCase.isDelayed && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleSaveDelay(false)}
                            className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            Clear Manual Flag
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Order Conditions & Documents Reference */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                <h3 className="font-display text-base font-semibold text-slate-900 border-b border-slate-200 pb-3">
                  Bail Order Compliance Summary
                </h3>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Name of the Accused</p>
                    <p className="mt-1 text-xs font-semibold text-slate-900">
                      {activeCase.accusedName || ABSENT_TEXT}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Bail Decision</p>
                    <p
                      className={`mt-1 text-xs font-semibold ${
                        activeCase.bailDecision === 'Bail Rejected'
                          ? 'text-red-700'
                          : activeCase.bailDecision === ABSENT_TEXT
                          ? 'text-amber-800'
                          : 'text-emerald-700'
                      }`}
                    >
                      {activeCase.bailDecision || 'Bail Granted'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">
                      Compliance / Reporting Dates
                    </p>
                    <p className="mt-1 text-xs text-slate-800">
                      {activeCase.complianceReportingDates || ABSENT_TEXT}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Next Hearing Date</p>
                    <p className="mt-1 font-mono text-xs text-slate-900">
                      {activeCase.nextHearingDate || ABSENT_TEXT}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-500">Bond & Surety Requirements</p>
                  <p className="text-sm text-slate-800">
                    {activeCase.suretySummary || ABSENT_TEXT}
                  </p>
                </div>
                <div className="grid gap-6 md:grid-cols-2 pt-2">
                  <div>
                    <p className="text-xs font-medium text-slate-500 mb-2">
                      Bail Conditions ({activeCase.bailConditions.length})
                    </p>
                    {activeCase.bailConditions.length === 0 ? (
                      <p className="text-xs italic text-slate-500">{ABSENT_TEXT}</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                        {activeCase.bailConditions.map((cond, idx) => (
                          <li key={idx}>{cond}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 mb-2">
                      Documents Required ({activeCase.documentsRequired.length})
                    </p>
                    {activeCase.documentsRequired.length === 0 ? (
                      <p className="text-xs italic text-slate-500">{ABSENT_TEXT}</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                        {activeCase.documentsRequired.map((doc, idx) => (
                          <li key={idx}>{doc}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Case Registration Form Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-case-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2
                  id="create-case-modal-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Case Registration Form (Fictional)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Register a fictional case ID, case reference, bail order date, and current release
                  status. Stored in this prototype session.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fictional Case ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={formCaseNumber}
                    onChange={(e) => setFormCaseNumber(e.target.value)}
                    placeholder="e.g., FF-2026-1142"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 font-mono focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Case Reference *
                  </label>
                  <input
                    type="text"
                    required
                    value={formCaseReference}
                    onChange={(e) => setFormCaseReference(e.target.value)}
                    placeholder="e.g., Bail App 412/2026 — State vs. Rajeshwari Rao (Fictional)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date of Bail Order *
                  </label>
                  <input
                    type="date"
                    required
                    value={formBailDate}
                    onChange={(e) => setFormBailDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 font-mono focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Current Release Status *
                  </label>
                  <select
                    value={formInitialStage}
                    onChange={(e) => setFormInitialStage(e.target.value as BailStage)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  >
                    {BAIL_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {stage}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Name of the Accused
                  </label>
                  <input
                    type="text"
                    value={formAccusedName}
                    onChange={(e) => setFormAccusedName(e.target.value)}
                    placeholder="e.g., Rajeshwari Rao (Fictional)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Court Name (Fictional) *
                  </label>
                  <input
                    type="text"
                    required
                    value={formCourtName}
                    onChange={(e) => setFormCourtName(e.target.value)}
                    placeholder="e.g., Sessions Court, West Zone (Fictional Bench)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bail Decision
                  </label>
                  <select
                    value={formBailDecision}
                    onChange={(e) => setFormBailDecision(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  >
                    <option value="Bail Granted">Bail Granted</option>
                    <option value="Bail Rejected">Bail Rejected</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bail Type
                  </label>
                  <select
                    value={formBailType}
                    onChange={(e) => setFormBailType(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  >
                    <option value="Regular Bail">Regular Bail</option>
                    <option value="Interim Bail">Interim Bail</option>
                    <option value="Anticipatory Bail">Anticipatory Bail</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Personal Bond & Surety Requirements Summary
                </label>
                <input
                  type="text"
                  value={formSuretySummary}
                  onChange={(e) => setFormSuretySummary(e.target.value)}
                  placeholder="e.g., Personal bond INR 20,000 + 2 local sureties of INR 20,000 each"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bail Conditions (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={formConditions}
                    onChange={(e) => setFormConditions(e.target.value)}
                    placeholder="Appear on all hearing dates&#10;Do not contact witnesses"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Required Documents (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={formDocuments}
                    onChange={(e) => setFormDocuments(e.target.value)}
                    placeholder="Certified bail order&#10;Surety photo ID & address proof"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={formIsDelayed}
                    onChange={(e) => setFormIsDelayed(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F2744]"
                  />
                  <span>Manually flag case as delayed</span>
                </label>

                {formIsDelayed && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select
                      value={formDelayReason}
                      onChange={(e) => setFormDelayReason(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {DELAY_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={formDelayNotes}
                      onChange={(e) => setFormDelayNotes(e.target.value)}
                      placeholder="Brief delay explanation..."
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50"
                >
                  {submitting ? 'Registering...' : 'Register Case'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Case Information Modal */}
      {showEditModal && activeCase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-case-modal-title"
          onClick={() => setShowEditModal(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2
                  id="edit-case-modal-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Edit Case Information
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Updates sync immediately with the Post-Bail Release Tracker, Monitoring
                  Dashboard, and Smart Notifications.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close edit modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Case Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={editCaseNumber}
                    onChange={(e) => setEditCaseNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 font-mono focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Case Reference *
                  </label>
                  <input
                    type="text"
                    required
                    value={editCaseReference}
                    onChange={(e) => setEditCaseReference(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Name of the Accused
                  </label>
                  <input
                    type="text"
                    value={editAccusedName}
                    onChange={(e) => setEditAccusedName(e.target.value)}
                    placeholder={ABSENT_TEXT}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Court Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editCourtName}
                    onChange={(e) => setEditCourtName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date of Bail Order
                  </label>
                  <input
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}/.test(editBailDate) ? editBailDate.slice(0, 10) : ''}
                    onChange={(e) => setEditBailDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 font-mono focus:border-[#0F2744] focus:outline-none"
                  />
                  {!editBailDate && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Leave blank if not specified in the order.
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bail Decision
                    </label>
                    <select
                      value={editBailDecision}
                      onChange={(e) => setEditBailDecision(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    >
                      <option value="Bail Granted">Bail Granted</option>
                      <option value="Bail Rejected">Bail Rejected</option>
                      <option value={ABSENT_TEXT}>Not Specified</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bail Type
                    </label>
                    <input
                      type="text"
                      value={editBailType}
                      onChange={(e) => setEditBailType(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Compliance / Reporting Dates
                  </label>
                  <input
                    type="text"
                    value={editComplianceDates}
                    onChange={(e) => setEditComplianceDates(e.target.value)}
                    placeholder="e.g., 2026-12-08 or Every Monday at 10 AM"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Next Hearing Date
                  </label>
                  <input
                    type="text"
                    value={editNextHearingDate}
                    onChange={(e) => setEditNextHearingDate(e.target.value)}
                    placeholder="e.g., 2026-12-15 (leave blank if not specified)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 font-mono focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Bond & Surety Requirements Summary
                </label>
                <input
                  type="text"
                  value={editSuretySummary}
                  onChange={(e) => setEditSuretySummary(e.target.value)}
                  placeholder={ABSENT_TEXT}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bail Conditions (one per line)
                  </label>
                  <textarea
                    rows={4}
                    value={editConditions}
                    onChange={(e) => setEditConditions(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Documents Required (one per line)
                  </label>
                  <textarea
                    rows={4}
                    value={editDocuments}
                    onChange={(e) => setEditDocuments(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50"
                >
                  {submitting ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showReportPreview && generatedReport && (
        <PdfViewerModal
          caseNumber={generatedReport.caseNumber}
          fileName={generatedReport.fileName}
          pdfUrl={generatedReport.pdfUrl}
          onClose={() => setShowReportPreview(false)}
        />
      )}

      {pendingDeleteAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tracker-delete-confirm-title"
          onClick={() => !submitting && setPendingDeleteAction(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700 border border-red-200">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h3
                  id="tracker-delete-confirm-title"
                  className="font-display text-base font-semibold text-slate-900"
                >
                  {pendingDeleteAction.kind === 'delete-pdf'
                    ? 'Delete Uploaded PDF Document?'
                    : 'Permanently Delete Case & Document?'}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  {pendingDeleteAction.kind === 'delete-pdf'
                    ? `This will permanently delete the attached PDF for ${pendingDeleteAction.record.caseNumber} from server and browser storage while keeping the case record.`
                    : `This will permanently delete case ${pendingDeleteAction.record.caseNumber} and its attached PDF from the Release Tracker, Monitoring Dashboard, Notifications & Alerts, server files, and browser storage.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPendingDeleteAction(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                {submitting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
