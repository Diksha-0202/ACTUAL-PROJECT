import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { DEMO_ROLES, type BailCaseRecord, type DemoRoleId } from '../types/bail';
import { parseJsonResponse } from '../utils/api';
import { isUserCreatedCase } from '../utils/caseStorage';
import { formatStorageBytes, maskPersonalIdentifier } from '../utils/privacy';

interface PrivacySummaryResponse {
  geminiConfigured: boolean;
  apiKeyExposedInFrontend: boolean;
  totalCases: number;
  userCreatedCases: number;
  storedPdfCount: number;
  storedPdfBytes: number;
  serverStorageMode: string;
  encryptionAtRest: boolean;
  dpdpComplianceClaimed: boolean;
}

interface PrivacySecurityCenterProps {
  cases: BailCaseRecord[];
  activeRole: DemoRoleId;
  privacyMaskEnabled: boolean;
  onTogglePrivacyMask: (enabled: boolean) => void;
  onDeleteCase: (caseId: string) => Promise<void>;
  onDeleteCasePdf: (caseId: string) => Promise<void>;
  onDeleteAllUserData: (scope: 'uploaded' | 'all') => Promise<void>;
  onOpenPrivacyPolicy: () => void;
  onOpenCase: (caseId: string) => void;
}

type ConfirmAction =
  | { kind: 'delete-pdf'; record: BailCaseRecord }
  | { kind: 'delete-case'; record: BailCaseRecord }
  | { kind: 'delete-user-data'; scope: 'uploaded' | 'all' };

export function PrivacySecurityCenter({
  cases,
  activeRole,
  privacyMaskEnabled,
  onTogglePrivacyMask,
  onDeleteCase,
  onDeleteCasePdf,
  onDeleteAllUserData,
  onOpenPrivacyPolicy,
  onOpenCase,
}: PrivacySecurityCenterProps) {
  const [summary, setSummary] = useState<PrivacySummaryResponse | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const roleObj = DEMO_ROLES.find((r) => r.id === activeRole) ?? DEMO_ROLES[0];

  const loadSummary = async () => {
    try {
      const res = await fetch('/api/privacy/summary', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await parseJsonResponse<PrivacySummaryResponse>(
          res,
          'Unable to load privacy summary.'
        );
        setSummary(data);
      }
    } catch {
      // Non-fatal fallback to client case counts
    }
  };

  useEffect(() => {
    void loadSummary();
  }, [cases.length]);

  const casesWithPdf = cases.filter(
    (c) => Boolean(c.sourcePdfId || c.sourcePdfName || c.sourceAnalysisId)
  );
  const userCreatedCount = cases.filter(isUserCreatedCase).length;

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setBusyAction(true);

    try {
      if (confirmAction.kind === 'delete-pdf') {
        await onDeleteCasePdf(confirmAction.record.id);
        setFeedbackSuccess(
          `Deleted the uploaded PDF document for ${confirmAction.record.caseNumber}. The case record remains available without an attached file.`
        );
      } else if (confirmAction.kind === 'delete-case') {
        await onDeleteCase(confirmAction.record.id);
        setFeedbackSuccess(
          `Deleted case ${confirmAction.record.caseNumber} and its associated document from the Release Tracker, Monitoring Dashboard, Notifications, and storage.`
        );
      } else if (confirmAction.kind === 'delete-user-data') {
        await onDeleteAllUserData(confirmAction.scope);
        setFeedbackSuccess(
          confirmAction.scope === 'all'
            ? 'Deleted all stored cases, uploaded PDFs, and notification records.'
            : 'Deleted all user-uploaded documents, created cases, and related notifications.'
        );
      }
      setConfirmAction(null);
      await loadSummary();
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to complete the deletion request.'
      );
      setConfirmAction(null);
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="font-display text-xl font-semibold text-slate-900">
              Data Privacy &amp; Security Center
            </h1>
            <p className="text-sm text-slate-600">
              Review how uploaded bail order PDFs and personal details are processed, verify server
              credential boundaries, mask sensitive names on screen, and permanently delete stored
              documents or case records.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPrivacyPolicy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Review Privacy Policy</span>
          </button>
        </div>

        {/* Mandatory Disclaimers */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex items-start gap-2.5 text-xs text-amber-950">
            <ShieldAlert className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">AI Verification &amp; Non-Legal-Advice Disclaimer</p>
              <p className="leading-relaxed">
                All AI-extracted bail terms, deadlines, and notifications must be verified against
                the original court order by a qualified human reviewer. This application does not
                provide legal advice and is not a substitute for official court records.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex items-start gap-2.5 text-xs text-slate-700">
            <AlertTriangle className="h-4 w-4 text-[#0F2744] mt-0.5 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-slate-900">
                DPDP Act &amp; Prototype Compliance Notice
              </p>
              <p className="leading-relaxed">
                FreedomFlow AI is an early-stage prototype. It{' '}
                <strong className="text-slate-900">
                  does not claim full compliance with the Digital Personal Data Protection (DPDP)
                  Act
                </strong>{' '}
                or statutory data-protection regulations without a formal legal and technical
                assessment, institutional encryption at rest, and production identity controls.
              </p>
            </div>
          </div>
        </div>
      </section>

      {feedbackError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900"
        >
          <AlertCircle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{feedbackError}</span>
        </div>
      )}

      {feedbackSuccess && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{feedbackSuccess}</span>
        </div>
      )}

      {/* Security Architecture & Processing Transparency */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            How Uploaded Bail Orders &amp; Personal Data Are Processed
          </h2>

          <div className="divide-y divide-slate-200 text-xs leading-relaxed text-slate-700">
            <div className="py-3 first:pt-0 space-y-1">
              <p className="font-semibold text-slate-900">
                01. Consent Before Upload &amp; Server-Side AI Extraction
              </p>
              <p>
                Users must accept the processing notice before uploading a PDF. Uploaded files are
                validated for PDF structure (<span className="font-mono">%PDF-</span> header, 10 MB
                limit) and analyzed on the server using the Gemini API. Extracted text is used only
                for structured field extraction and is never saved into case records or{' '}
                <span className="font-mono">localStorage</span>.
              </p>
            </div>

            <div className="py-3 space-y-1">
              <p className="font-semibold text-slate-900">
                02. Credential Isolation (No Frontend API Keys)
              </p>
              <p>
                The <span className="font-mono">GEMINI_API_KEY</span> environment secret is read
                exclusively inside the Node.js backend service and is never bundled into Vite/React
                client files or returned in API responses. API routes enforce{' '}
                <span className="font-mono">Cache-Control: no-store</span> and{' '}
                <span className="font-mono">X-Content-Type-Options: nosniff</span>.
              </p>
            </div>

            <div className="py-3 last:pb-0 space-y-1">
              <p className="font-semibold text-slate-900">
                03. Storage Posture &amp; Honest Risk Disclosure
              </p>
              <p>
                Confirmed case records and attached PDFs are stored on the application server under
                path-confined local files (with restricted <span className="font-mono">0600</span>{' '}
                POSIX permissions) and mirrored in your browser&apos;s{' '}
                <span className="font-mono">localStorage</span> and{' '}
                <span className="font-mono">IndexedDB</span> for continuity across refreshes. Files
                in this prototype are not encrypted at rest with a dedicated KMS—please avoid
                uploading unredacted sensitive personal records on shared computers, and delete
                records below once finished.
              </p>
            </div>
          </div>
        </div>

        {/* Verified Security & Display Controls */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Verified Technical Safeguards
            </h2>
            <dl className="divide-y divide-slate-200 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">API Keys Isolated on Server</dt>
                <dd className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {summary?.apiKeyExposedInFrontend === false ? 'Verified' : 'Server-Only'}
                  </span>
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Gemini Backend Configuration</dt>
                <dd className="font-mono text-slate-900">
                  {summary ? (summary.geminiConfigured ? 'Configured' : 'Not Configured') : 'Checking...'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Stored Case Records</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {summary?.totalCases ?? cases.length} ({userCreatedCount} user-added)
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Stored PDF Documents on Server</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {summary
                    ? `${summary.storedPdfCount} file(s) · ${formatStorageBytes(summary.storedPdfBytes)}`
                    : `${casesWithPdf.length} linked`}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <dt className="text-slate-600">Encryption at Rest (Prototype)</dt>
                <dd className="font-medium text-amber-800">Not enabled (use deletion controls)</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Screen Privacy Masking
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Mask accused names and party identifiers across the Release Tracker, Monitoring
                  Dashboard, and Notifications when working in shared spaces.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={privacyMaskEnabled}
                onClick={() => onTogglePrivacyMask(!privacyMaskEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  privacyMaskEnabled
                    ? 'border-[#0F2744] bg-[#0F2744] text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {privacyMaskEnabled ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Masking On</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Masking Off</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Delete Uploaded Documents & Case Records */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Delete Uploaded Documents &amp; Stored Case Records
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Deleting a case permanently removes its record and PDF from the Release Tracker,
              Monitoring Dashboard, Notifications, server files, and browser storage.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!roleObj.canManageTasksAndDelays || busyAction || (userCreatedCount === 0 && casesWithPdf.length === 0)}
              onClick={() => setConfirmAction({ kind: 'delete-user-data', scope: 'uploaded' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete All Uploaded Cases &amp; PDFs</span>
            </button>
          </div>
        </div>

        {!roleObj.canManageTasksAndDelays && (
          <div className="mx-6 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex items-center gap-2 text-xs text-amber-950">
            <Lock className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
            <span>
              Your active demo role ({roleObj.label}) is read-only and cannot delete stored records
              or documents.
            </span>
          </div>
        )}

        {cases.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No case records or uploaded documents are currently stored in the application.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-6 py-3">Case Number</th>
                  <th className="px-6 py-3">Accused &amp; Court</th>
                  <th className="px-6 py-3">Source</th>
                  <th className="px-6 py-3">Attached Document</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {cases.map((record) => {
                  const hasPdf = Boolean(
                    record.sourcePdfId || record.sourcePdfName || record.sourceAnalysisId
                  );
                  const pdfName = record.sourcePdfName || record.sourceAnalysisId || 'Attached PDF';
                  return (
                    <tr key={record.id} className="hover:bg-slate-50/75">
                      <td className="px-6 py-3.5 font-mono text-xs font-medium text-[#0F2744] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenCase(record.id)}
                          className="hover:underline text-left"
                        >
                          {record.caseNumber}
                        </button>
                      </td>
                      <td className="px-6 py-3.5 text-xs">
                        <p className="font-medium text-slate-900">
                          {maskPersonalIdentifier(record.accusedName, privacyMaskEnabled)}
                        </p>
                        <p className="text-slate-500">{record.courtName}</p>
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {record.origin === 'bail-order-analyzer'
                          ? 'Uploaded Bail Order'
                          : record.origin === 'manual-registration'
                          ? 'Manual Entry'
                          : 'Sample Record'}
                      </td>
                      <td className="px-6 py-3.5 text-xs">
                        {hasPdf ? (
                          <span className="font-mono text-slate-800">
                            {pdfName}
                            {record.sourcePdfSizeBytes
                              ? ` (${formatStorageBytes(record.sourcePdfSizeBytes)})`
                              : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">No PDF stored</span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {hasPdf && (
                            <button
                              type="button"
                              disabled={!roleObj.canManageTasksAndDelays || busyAction}
                              onClick={() => setConfirmAction({ kind: 'delete-pdf', record })}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              Delete PDF
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!roleObj.canManageTasksAndDelays || busyAction}
                            onClick={() => setConfirmAction({ kind: 'delete-case', record })}
                            className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            Delete Case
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

      {/* Confirmation Modal */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-confirm-title"
          onClick={() => !busyAction && setConfirmAction(null)}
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
                  id="privacy-confirm-title"
                  className="font-display text-base font-semibold text-slate-900"
                >
                  {confirmAction.kind === 'delete-pdf'
                    ? 'Delete Uploaded PDF Document?'
                    : confirmAction.kind === 'delete-case'
                    ? 'Permanently Delete Case & Document?'
                    : 'Delete All Uploaded Cases & PDFs?'}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  {confirmAction.kind === 'delete-pdf'
                    ? `This will permanently delete the attached PDF for ${confirmAction.record.caseNumber} from server storage and browser storage. The case record will remain in the tracker.`
                    : confirmAction.kind === 'delete-case'
                    ? `This will permanently delete ${confirmAction.record.caseNumber} and any attached PDF from the Release Tracker, Monitoring Dashboard, Notifications & Alerts, server storage, and browser storage.`
                    : 'This will permanently delete all user-created case records, uploaded PDFs, staged PDFs, and related notifications from both server storage and browser storage.'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={executeConfirmedAction}
                className="rounded-lg bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                {busyAction ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
