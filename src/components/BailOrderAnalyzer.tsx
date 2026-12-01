import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Download,
  FileText,
  FileUp,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  BAIL_STAGES,
  DELAY_REASONS,
  DEMO_ROLES,
  type BailOrderAnalysis,
  type BailStage,
  type DemoRoleId,
  type VerifiedBailOrderPayload,
} from '../types/bail';
import { parseJsonResponse } from '../utils/api';

interface BailOrderAnalyzerProps {
  activeRole: DemoRoleId;
  onCreateVerifiedCase: (
    payload: VerifiedBailOrderPayload,
    pdfBlob?: Blob | null
  ) => Promise<void>;
  onOpenDashboard?: () => void;
  onOpenPrivacyPolicy?: () => void;
}

const ABSENT_TEXT = 'Not specified in the uploaded order';

interface VerificationDraft {
  caseNumber: string;
  caseReference: string;
  accusedName: string;
  courtName: string;
  bailGrantedDate: string;
  bailType: string;
  bailDecision: string;
  currentStage: BailStage;
  complianceReportingDates: string;
  nextHearingDate: string;
  suretySummary: string;
  bailConditionsText: string;
  documentsRequiredText: string;
  additionalStepsText: string;
  isDelayed: boolean;
  delayReason: string;
  delayNotes: string;
  verificationNote: string;
  verificationConfirmed: boolean;
}

function normalizeIsoDate(rawDate: string | null): string {
  if (!rawDate) return '';
  const trimmed = rawDate.trim();
  if (!trimmed || trimmed.includes('_') || trimmed.toLowerCase().includes('partial')) return '';
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const dmyMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

function inferBailDecision(bailGranted: string | null): string {
  if (!bailGranted) return ABSENT_TEXT;
  const lower = bailGranted.toLowerCase();
  if (
    lower.includes('rejected') ||
    lower.includes('denied') ||
    lower.includes('dismissed') ||
    lower.includes('refused') ||
    lower.startsWith('no')
  ) {
    return 'Bail Rejected';
  }
  if (
    lower.includes('granted') ||
    lower.includes('allowed') ||
    lower.includes('enlarged') ||
    lower.startsWith('yes')
  ) {
    return 'Bail Granted';
  }
  return ABSENT_TEXT;
}

function buildVerificationDraft(analysis: BailOrderAnalysis): VerificationDraft {
  const combinedBondParts = [
    analysis.personalBondRequirements.summary
      ? `Personal Bond: ${analysis.personalBondRequirements.summary}`
      : analysis.personalBondRequirements.amount
      ? `Personal Bond: ${analysis.personalBondRequirements.amount}`
      : null,
    analysis.suretyRequirements.summary
      ? `Surety: ${analysis.suretyRequirements.summary}`
      : analysis.suretyRequirements.suretyCount || analysis.suretyRequirements.bondAmount
      ? `Surety: ${[
          analysis.suretyRequirements.suretyCount
            ? `${analysis.suretyRequirements.suretyCount} surety/sureties`
            : null,
          analysis.suretyRequirements.bondAmount
            ? `Amount ${analysis.suretyRequirements.bondAmount}`
            : null,
          analysis.suretyRequirements.localSuretyRequired
            ? `Local surety: ${analysis.suretyRequirements.localSuretyRequired}`
            : null,
        ]
          .filter(Boolean)
          .join(', ')}`
      : null,
  ].filter(Boolean);

  const hasVerificationFlags =
    analysis.missingFields.length > 0 ||
    analysis.manualVerificationItems.some((item) => item.severity === 'high');

  const bailDecision = inferBailDecision(analysis.bailGranted);

  return {
    caseNumber: analysis.caseNumber ?? '',
    caseReference:
      analysis.caseTitle ||
      (analysis.accusedName ? `State vs. ${analysis.accusedName}` : `Bail Order (${analysis.fileName})`),
    accusedName: analysis.accusedName ?? '',
    courtName: analysis.courtName ?? '',
    bailGrantedDate: normalizeIsoDate(analysis.orderDate),
    bailType: analysis.bailType || '',
    bailDecision,
    currentStage: bailDecision === 'Bail Rejected' ? 'Bail Granted' : 'Order Received',
    complianceReportingDates: analysis.complianceReportingDates ?? '',
    nextHearingDate: analysis.nextHearingDate ?? '',
    suretySummary: combinedBondParts.join(' | '),
    bailConditionsText: analysis.bailConditions.map((c) => c.condition).join('\n'),
    documentsRequiredText: analysis.documentsRequired
      .map((d) => (d.details ? `${d.document} — ${d.details}` : d.document))
      .join('\n'),
    additionalStepsText: analysis.additionalStepsBeforeRelease.map((s) => s.step).join('\n'),
    isDelayed: hasVerificationFlags,
    delayReason: hasVerificationFlags ? 'Condition Clarification Required' : DELAY_REASONS[0],
    delayNotes: hasVerificationFlags
      ? `Flagged during bail order review (${analysis.fileName}): ${
          analysis.missingFields.length + analysis.manualVerificationItems.length
        } item(s) require clarification.`
      : '',
    verificationNote: '',
    verificationConfirmed: false,
  };
}

export function BailOrderAnalyzer({
  activeRole,
  onCreateVerifiedCase,
  onOpenDashboard,
  onOpenPrivacyPolicy,
}: BailOrderAnalyzerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const verificationSectionRef = useRef<HTMLElement | null>(null);
  const attestationCheckboxRef = useRef<HTMLInputElement | null>(null);
  const consentCheckboxRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadConsentAccepted, setUploadConsentAccepted] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [creatingCase, setCreatingCase] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<BailOrderAnalysis | null>(null);
  const [stagedPdfId, setStagedPdfId] = useState<string | null>(null);
  const [analyzedPdfSizeBytes, setAnalyzedPdfSizeBytes] = useState<number | null>(null);
  const [analyzedPdfBlob, setAnalyzedPdfBlob] = useState<Blob | null>(null);
  const [draft, setDraft] = useState<VerificationDraft | null>(null);
  const [caseCreatedSuccess, setCaseCreatedSuccess] = useState(false);
  const [showExtractedText, setShowExtractedText] = useState(false);

  const roleObj = DEMO_ROLES.find((r) => r.id === activeRole) ?? DEMO_ROLES[0];

  const handleFileSelected = (file: File | null) => {
    setError(null);
    setCaseCreatedSuccess(false);
    if (!file) return;
    if (!uploadConsentAccepted) {
      setError(
        'Please review and accept the Document Upload & Privacy Consent notice before uploading a legal PDF.'
      );
      consentCheckboxRef.current?.focus();
      return;
    }
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Unsupported file format. Please upload a PDF (.pdf) bail order.');
      return;
    }
    if (file.size === 0) {
      setError('The selected PDF file is empty (0 bytes). Please choose a valid PDF bail order.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('PDF file exceeds the 10 MB limit for prototype analysis.');
      return;
    }
    setSelectedFile(file);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    handleFileSelected(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    handleFileSelected(file);
  };

  const runAnalysis = async (sampleId?: 'complete' | 'ambiguous') => {
    setError(null);
    setVerificationError(null);
    setCaseCreatedSuccess(false);
    setShowExtractedText(false);
    if (!sampleId && !uploadConsentAccepted) {
      setError(
        'Please accept the Document Upload & Privacy Consent notice before analyzing an uploaded PDF.'
      );
      consentCheckboxRef.current?.focus();
      return;
    }
    setAnalyzing(true);
    const endpoint = '/api/analyze-bail-order';
    try {
      let response: Response;
      if (sampleId) {
        console.info(`[BailOrderAnalyzer] POST ${endpoint} (sampleId=${sampleId})`);
        response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          redirect: 'manual',
          body: JSON.stringify({ sampleId }),
        });
      } else if (selectedFile) {
        console.info(
          `[BailOrderAnalyzer] POST ${endpoint} (file="${selectedFile.name}", size=${selectedFile.size})`
        );
        const formData = new FormData();
        formData.append('file', selectedFile);
        response = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          redirect: 'manual',
          body: formData,
        });
      } else {
        setError('Select a PDF file or choose a fictional sample bail order to analyze.');
        setAnalyzing(false);
        return;
      }

      console.info(
        `[BailOrderAnalyzer] Response status=${response.status} type=${response.type} content-type="${response.headers.get('content-type') || 'none'}"`
      );

      const data = await parseJsonResponse<{
        analysis: BailOrderAnalysis;
        stagedPdfId?: string | null;
        pdfSizeBytes?: number | null;
      }>(response, 'Failed to analyze PDF bail order.');
      const nextAnalysis = data.analysis;
      setAnalysis(nextAnalysis);
      setStagedPdfId(data.stagedPdfId ?? null);
      setAnalyzedPdfSizeBytes(data.pdfSizeBytes ?? selectedFile?.size ?? null);
      if (!sampleId && selectedFile) {
        setAnalyzedPdfBlob(selectedFile);
      } else if (data.stagedPdfId) {
        setAnalyzedPdfBlob(null);
        fetch(`/api/staged-pdfs/${data.stagedPdfId}`, { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.blob() : null))
          .then((blob) => {
            if (blob) setAnalyzedPdfBlob(blob);
          })
          .catch(() => {
            // Non-fatal; server still retains stagedPdfId
          });
      }
      setDraft(buildVerificationDraft(nextAnalysis));
    } catch (err) {
      console.error('[BailOrderAnalyzer] Analysis error:', err);
      setError(err instanceof Error ? err.message : 'Unable to analyze bail order PDF.');
    } finally {
      setAnalyzing(false);
    }
  };

  const scrollToVerificationForm = () => {
    verificationSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const firstInput = document.getElementById('verify-court-name');
    if (firstInput) {
      firstInput.focus({ preventScroll: true });
    }
  };

  const handleVerifiedTransferSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!analysis || !draft) return;
    setVerificationError(null);

    if (!draft.verificationConfirmed) {
      setVerificationError(
        'Please check the Human Verification Attestation box below after reviewing the extracted details against the original judicial order.'
      );
      attestationCheckboxRef.current?.focus();
      return;
    }

    const resolvedAccusedName = draft.accusedName.trim() || ABSENT_TEXT;
    const resolvedCaseReference =
      draft.caseReference.trim() ||
      (draft.accusedName.trim()
        ? `State vs. ${draft.accusedName.trim()}`
        : `Bail Order (${analysis.fileName})`);

    setCreatingCase(true);
    try {
      await onCreateVerifiedCase(
        {
          caseNumber: draft.caseNumber.trim() || ABSENT_TEXT,
          caseReference: resolvedCaseReference,
          accusedName: resolvedAccusedName,
          courtName: draft.courtName.trim() || ABSENT_TEXT,
          bailGrantedDate: draft.bailGrantedDate.trim() || ABSENT_TEXT,
          bailType: draft.bailType.trim() || ABSENT_TEXT,
          bailDecision: draft.bailDecision.trim() || ABSENT_TEXT,
          currentStage: draft.currentStage,
          suretySummary: draft.suretySummary.trim() || ABSENT_TEXT,
          bailConditions: draft.bailConditionsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          documentsRequired: draft.documentsRequiredText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          additionalSteps: draft.additionalStepsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          complianceReportingDates: draft.complianceReportingDates.trim() || null,
          nextHearingDate: draft.nextHearingDate.trim() || null,
          isDelayed: draft.isDelayed,
          delayReason: draft.isDelayed ? draft.delayReason : undefined,
          delayNotes: draft.isDelayed ? draft.delayNotes.trim() : undefined,
          sourceAnalysisFile: analysis.fileName,
          stagedPdfId,
          sourcePdfSizeBytes: analyzedPdfSizeBytes,
          verificationNote: draft.verificationNote.trim(),
        },
        analyzedPdfBlob
      );
      setCaseCreatedSuccess(true);
    } catch (err) {
      setVerificationError(
        err instanceof Error ? err.message : 'Could not create verified tracker case.'
      );
    } finally {
      setCreatingCase(false);
    }
  };

  const resetAnalyzer = (discardServerStaged = true) => {
    const currentStagedId = stagedPdfId;
    if (discardServerStaged && currentStagedId && currentStagedId.startsWith('staged-')) {
      fetch(`/api/staged-pdfs/${currentStagedId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      }).catch(() => {
        // Non-fatal cleanup
      });
    }
    setSelectedFile(null);
    setAnalysis(null);
    setStagedPdfId(null);
    setAnalyzedPdfSizeBytes(null);
    setAnalyzedPdfBlob(null);
    setDraft(null);
    setError(null);
    setVerificationError(null);
    setCaseCreatedSuccess(false);
    setShowExtractedText(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const renderVerificationBadge = (needsVerification: boolean, missing: boolean) => {
    if (missing) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
          <span>Verify (Absent)</span>
        </span>
      );
    }
    if (needsVerification) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
          <span>Verify Manually</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Extracted</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Upload Area */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="space-y-1 max-w-2xl">
            <h1 className="font-display text-xl font-semibold text-slate-900">
              AI Bail Order Analyzer
            </h1>
            <p className="text-sm text-slate-600">
              Upload a PDF bail order to extract its text and analyze key compliance fields using
              server-side Gemini AI. Missing information is reported verbatim without creating
              unwritten legal conditions.
            </p>
          </div>
          {analysis && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!caseCreatedSuccess && (
                <button
                  type="button"
                  onClick={() => resetAnalyzer(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Discard Uploaded PDF</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => resetAnalyzer(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Analyze Another PDF</span>
              </button>
            </div>
          )}
        </div>

        {/* Mandatory Human Reviewer & Legal Advice Disclaimer */}
        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-[#0F2744] mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-slate-700">
            <span className="font-semibold text-slate-900">Human Verification &amp; Legal Advice Disclaimer: </span>
            All AI-generated information must be verified against the original court order by a
            qualified human reviewer. This application does not provide legal advice, does not invent
            missing bail conditions, and is not a substitute for official judicial records.
          </p>
        </div>

        {/* Upload + Fictional Sample Selector */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            {/* Pre-Upload Consent Notice */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#0F2744] mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Consent &amp; Data Processing Notice Before Upload
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Uploaded PDFs are sent to the FreedomFlow AI backend for server-side text
                      extraction and Gemini AI analysis. Use fictional or redacted orders where
                      possible. Nothing is saved to your tracker until you verify and submit it, and
                      you can delete uploaded files at any time.
                    </p>
                  </div>
                </div>
                {onOpenPrivacyPolicy && (
                  <button
                    type="button"
                    onClick={onOpenPrivacyPolicy}
                    className="text-xs font-medium text-[#0F2744] underline hover:no-underline whitespace-nowrap shrink-0"
                  >
                    Review Privacy Policy
                  </button>
                )}
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer pt-1">
                <input
                  ref={consentCheckboxRef}
                  type="checkbox"
                  checked={uploadConsentAccepted}
                  onChange={(e) => {
                    setError(null);
                    setUploadConsentAccepted(e.target.checked);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F2744] focus:ring-[#0F2744]"
                />
                <span>
                  I understand how uploaded bail orders are processed, will verify AI outputs against
                  the original court order, and consent to uploading this PDF for analysis.
                </span>
              </label>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition-colors ${
                dragActive
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-300 bg-slate-50/70 hover:bg-slate-50'
              }`}
            >
              <FileUp className="h-8 w-8 text-[#0F2744]" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-900">
                Drop a PDF bail order here, or browse your files
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Supports PDF documents up to 10 MB (accept the consent notice above to upload)
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleInputChange}
                disabled={!uploadConsentAccepted}
                className="sr-only"
                id="bail-order-pdf-input"
              />

              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                {uploadConsentAccepted ? (
                  <label
                    htmlFor="bail-order-pdf-input"
                    className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap"
                  >
                    Choose PDF File
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setError(
                        'Please accept the Document Upload & Privacy Consent notice above before selecting a PDF.'
                      );
                      consentCheckboxRef.current?.focus();
                    }}
                    className="rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-medium text-slate-500 hover:bg-slate-200 transition-colors whitespace-nowrap"
                  >
                    Accept Consent to Choose PDF
                  </button>
                )}
                {selectedFile && (
                  <>
                    <button
                      type="button"
                      disabled={analyzing || !uploadConsentAccepted}
                      onClick={() => runAnalysis()}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <span>{analyzing ? 'Extracting & Analyzing...' : 'Extract & Analyze PDF'}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={() => resetAnalyzer(true)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      Remove File
                    </button>
                  </>
                )}
              </div>

              {selectedFile && (
                <div className="mt-4 flex items-center gap-2 text-xs text-slate-700">
                  <FileText className="h-3.5 w-3.5 text-[#0F2744]" aria-hidden="true" />
                  <span className="font-medium">{selectedFile.name}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {(selectedFile.size / 1024).toFixed(1)} KB
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Test with Sample Fictional Bail Orders
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Run real text extraction and Gemini analysis on generated fictional PDFs, or
                download them to inspect and upload manually.
              </p>
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    01. Complete Regular Bail Order (Fictional)
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    State vs. Arjun Malhotra · Personal bond, two sureties & documents specified
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => runAnalysis('complete')}
                    className="rounded-md bg-[#0F2744] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    Analyze Sample PDF
                  </button>
                  <a
                    href="/api/sample-pdfs/complete"
                    download="sample-bail-order-complete.pdf"
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download PDF</span>
                  </a>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    02. Incomplete / Ambiguous Order (Fictional)
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    State vs. Vikramjit Singh · Missing amounts & document list for non-hallucination check
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => runAnalysis('ambiguous')}
                    className="rounded-md bg-[#0F2744] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    Analyze Sample PDF
                  </button>
                  <a
                    href="/api/sample-pdfs/ambiguous"
                    download="sample-bail-order-incomplete.pdf"
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download PDF</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
          >
            <AlertCircle className="h-4 w-4 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Loading Skeleton */}
      {analyzing && (
        <section
          aria-live="polite"
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="h-5 w-64 rounded bg-slate-200 animate-pulse" />
              <div className="h-3.5 w-96 rounded bg-slate-100 animate-pulse" />
            </div>
            <div className="h-9 w-44 rounded-lg bg-slate-200 animate-pulse" />
          </div>
          <div className="h-64 rounded-lg bg-slate-100 animate-pulse" />
        </section>
      )}

      {/* Extracted Results */}
      {!analyzing && analysis && (
        <div className="space-y-6">
          {/* Result Action Header */}
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono text-slate-700">{analysis.fileName}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {analysis.extractionMethod === 'pdf-text'
                      ? `Extracted ${analysis.extractedTextCharCount.toLocaleString()} text characters`
                      : 'Analyzed via multimodal PDF'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {new Date(analysis.analyzedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  {analysis.caseTitle ?? ABSENT_TEXT}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {analysis.extractedTextPreview && (
                  <button
                    type="button"
                    onClick={() => setShowExtractedText((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <span>{showExtractedText ? 'Hide Extracted Text' : 'View Extracted Text'}</span>
                    {showExtractedText ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}

                {caseCreatedSuccess ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Saved to Release Tracker</span>
                    </span>
                    {onOpenDashboard && (
                      <button
                        type="button"
                        onClick={onOpenDashboard}
                        className="rounded-lg bg-[#0F2744] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap"
                      >
                        View in Monitoring Dashboard
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={scrollToVerificationForm}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors whitespace-nowrap shrink-0"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Review & Save to Release Tracker</span>
                  </button>
                )}
              </div>
            </div>

            {showExtractedText && analysis.extractedTextPreview && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Extracted PDF Text Preview ({analysis.extractedTextCharCount.toLocaleString()} characters)
                </p>
                <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-700">
                  {analysis.extractedTextPreview}
                </pre>
              </div>
            )}
          </section>

          {/* Structured 9-Field Extraction Table */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Structured Bail Order Extraction Results
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  All extracted information must be verified against the original judicial order by a
                  qualified human reviewer.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                  <tr>
                    <th className="px-6 py-3 w-12">#</th>
                    <th className="px-6 py-3 w-64">Extracted Field</th>
                    <th className="px-6 py-3">Extracted Details</th>
                    <th className="px-6 py-3 w-40">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {/* 1. Court name */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">01</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">Court name</td>
                    <td className="px-6 py-4 text-sm text-slate-800">
                      {analysis.courtName ?? (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(false, !analysis.courtName)}
                    </td>
                  </tr>

                  {/* 2. Case number */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">02</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">Case number</td>
                    <td className="px-6 py-4 text-sm font-mono tabular-nums text-slate-900">
                      {analysis.caseNumber ?? (
                        <span className="font-sans text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(false, !analysis.caseNumber)}
                    </td>
                  </tr>

                  {/* 3. Name of the accused */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">03</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Name of the accused
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-900">
                      {analysis.accusedName ?? (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(false, !analysis.accusedName)}
                    </td>
                  </tr>

                  {/* 4. Date of order */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">04</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Date of bail order
                    </td>
                    <td className="px-6 py-4 text-sm font-mono tabular-nums text-slate-900">
                      {analysis.orderDate ?? (
                        <span className="font-sans text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(
                        Boolean(
                          analysis.orderDate &&
                            (analysis.orderDate.includes('_') ||
                              analysis.orderDate.toLowerCase().includes('partial'))
                        ),
                        !analysis.orderDate
                      )}
                    </td>
                  </tr>

                  {/* 5. Bail granted or rejected */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">05</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Bail granted or rejected
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-900">
                      {analysis.bailGranted ? (
                        <span className="font-medium">{analysis.bailGranted}</span>
                      ) : (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(false, !analysis.bailGranted)}
                    </td>
                  </tr>

                  {/* 6. Bail conditions */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">06</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Bail conditions
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-800">
                      {analysis.bailConditions.length === 0 ? (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      ) : (
                        <ul className="space-y-2">
                          {analysis.bailConditions.map((item, idx) => (
                            <li key={idx} className="leading-relaxed">
                              <span>
                                {idx + 1}. {item.condition}
                              </span>
                              {item.needsVerification && item.verificationReason && (
                                <p className="mt-0.5 text-xs text-amber-800">
                                  Verification note: {item.verificationReason}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(
                        analysis.bailConditions.some((c) => c.needsVerification),
                        analysis.bailConditions.length === 0
                      )}
                    </td>
                  </tr>

                  {/* 7. Required compliance or reporting dates */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">07</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Compliance / reporting dates
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-800">
                      {analysis.complianceReportingDates ?? (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(false, !analysis.complianceReportingDates)}
                    </td>
                  </tr>

                  {/* 8. Next hearing date */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">08</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Next hearing date
                    </td>
                    <td className="px-6 py-4 text-sm font-mono tabular-nums text-slate-900">
                      {analysis.nextHearingDate ?? (
                        <span className="font-sans text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(false, !analysis.nextHearingDate)}
                    </td>
                  </tr>

                  {/* 9. Personal bond requirements */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">09</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Personal bond requirements
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-800 space-y-1">
                      {analysis.personalBondRequirements.summary ||
                      analysis.personalBondRequirements.amount ? (
                        <>
                          {analysis.personalBondRequirements.amount && (
                            <p className="font-mono text-xs font-semibold text-slate-900">
                              Amount: {analysis.personalBondRequirements.amount}
                            </p>
                          )}
                          {analysis.personalBondRequirements.summary && (
                            <p>{analysis.personalBondRequirements.summary}</p>
                          )}
                          {analysis.personalBondRequirements.verificationReason && (
                            <p className="text-xs text-amber-800">
                              Verification note:{' '}
                              {analysis.personalBondRequirements.verificationReason}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(
                        analysis.personalBondRequirements.needsVerification,
                        !analysis.personalBondRequirements.summary &&
                          !analysis.personalBondRequirements.amount
                      )}
                    </td>
                  </tr>

                  {/* 10. Surety requirements */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">10</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Surety requirements
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-800 space-y-1.5">
                      {analysis.suretyRequirements.summary ||
                      analysis.suretyRequirements.suretyCount ||
                      analysis.suretyRequirements.bondAmount ? (
                        <>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                            <span>
                              Count:{' '}
                              <strong className="font-mono">
                                {analysis.suretyRequirements.suretyCount ?? ABSENT_TEXT}
                              </strong>
                            </span>
                            <span>
                              Amount:{' '}
                              <strong className="font-mono">
                                {analysis.suretyRequirements.bondAmount ?? ABSENT_TEXT}
                              </strong>
                            </span>
                            <span>
                              Local surety:{' '}
                              <strong>
                                {analysis.suretyRequirements.localSuretyRequired ?? ABSENT_TEXT}
                              </strong>
                            </span>
                          </div>
                          {analysis.suretyRequirements.summary && (
                            <p>{analysis.suretyRequirements.summary}</p>
                          )}
                          {analysis.suretyRequirements.verificationReason && (
                            <p className="text-xs text-amber-800">
                              Verification note: {analysis.suretyRequirements.verificationReason}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(
                        analysis.suretyRequirements.needsVerification,
                        !analysis.suretyRequirements.summary &&
                          !analysis.suretyRequirements.suretyCount &&
                          !analysis.suretyRequirements.bondAmount
                      )}
                    </td>
                  </tr>

                  {/* 11. Documents required */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">11</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Documents required
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-800">
                      {analysis.documentsRequired.length === 0 ? (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      ) : (
                        <ul className="space-y-1.5">
                          {analysis.documentsRequired.map((docItem, idx) => (
                            <li key={idx}>
                              <span className="font-medium text-slate-900">
                                {idx + 1}. {docItem.document}
                              </span>
                              {docItem.details && (
                                <span className="text-slate-600"> — {docItem.details}</span>
                              )}
                              {docItem.needsVerification && docItem.verificationReason && (
                                <p className="text-xs text-amber-800">
                                  Verification note: {docItem.verificationReason}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(
                        analysis.documentsRequired.some((d) => d.needsVerification),
                        analysis.documentsRequired.length === 0
                      )}
                    </td>
                  </tr>

                  {/* 12. Any additional steps before release */}
                  <tr className="align-top hover:bg-slate-50/60">
                    <td className="px-6 py-4 font-mono text-xs text-slate-500">12</td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-900">
                      Any additional steps before release
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-800">
                      {analysis.additionalStepsBeforeRelease.length === 0 ? (
                        <span className="text-slate-600 italic">{ABSENT_TEXT}</span>
                      ) : (
                        <ul className="space-y-1.5">
                          {analysis.additionalStepsBeforeRelease.map((stepItem, idx) => (
                            <li key={idx}>
                              <span>
                                {idx + 1}. {stepItem.step}
                              </span>
                              {stepItem.needsVerification && stepItem.verificationReason && (
                                <p className="text-xs text-amber-800">
                                  Verification note: {stepItem.verificationReason}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {renderVerificationBadge(
                        analysis.additionalStepsBeforeRelease.some((s) => s.needsVerification),
                        analysis.additionalStepsBeforeRelease.length === 0
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Manual Verification Checklist */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Manual Verification Checklist
              </h3>
              <span className="text-xs text-slate-500">
                Must be reviewed against the original judicial order by a qualified human reviewer
              </span>
            </div>

            {analysis.manualVerificationItems.length === 0 &&
            analysis.missingFields.length === 0 ? (
              <p className="text-sm text-emerald-700 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  All core fields were explicitly present in the uploaded PDF. Still verify against
                  the original signed judicial order before filing.
                </span>
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {analysis.manualVerificationItems.map((item, idx) => (
                  <div key={`${item.field}-${idx}`} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{item.field}</p>
                      <span
                        className={`text-xs font-medium ${
                          item.severity === 'high' ? 'text-red-700' : 'text-amber-800'
                        }`}
                      >
                        {item.severity === 'high' ? 'High Priority Verification' : 'Review Required'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{item.issue}</p>
                    <p className="mt-1 text-xs text-slate-500">{item.reason}</p>
                  </div>
                ))}
              </div>
            )}

            {analysis.rawExtractionNotes && (
              <div className="mt-2 border-t border-slate-200 pt-3 text-xs text-slate-600">
                <span className="font-medium text-slate-800">Extraction Note: </span>
                {analysis.rawExtractionNotes}
              </div>
            )}
          </section>

          {/* Step 2: Human Verification & Create Release Tracker Case */}
          {draft && (
            <section
              id="human-verification-transfer"
              ref={verificationSectionRef}
              className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="space-y-1 max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#0F2744]">
                    Step 2 · Human Verification & Case Registration
                  </p>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Verify Extracted Order Details Before Sending to Release Tracker
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Review and correct any missing or ambiguous fields below against the original
                    bail order. Confirmed records are added to the Post-Bail Release Tracker and
                    reflected immediately on the Legal Aid Monitoring Dashboard.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-600">
                  Reviewer Role: <strong className="text-slate-900">{roleObj.label}</strong>
                </span>
              </div>

              {(analysis.missingFields.length > 0 ||
                analysis.manualVerificationItems.length > 0) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950">
                  <AlertTriangle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      Manual review required on{' '}
                      {analysis.missingFields.length + analysis.manualVerificationItems.length}{' '}
                      item(s) before tracker creation
                    </p>
                    <p className="text-amber-900">
                      Fields highlighted below were absent or flagged in the PDF. Enter verified
                      values from the physical or certified judicial copy before confirming.
                    </p>
                  </div>
                </div>
              )}

              {!roleObj.canCreateCases && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950">
                  <Lock className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    Your active demo role ({roleObj.label}) cannot create new tracker cases. Switch
                    to <strong>Legal Aid Counsel</strong> or <strong>Court Clerk Liaison</strong>{' '}
                    in the sidebar to register this verified order in the Release Tracker.
                  </span>
                </div>
              )}

              {verificationError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
                >
                  <AlertCircle className="h-4 w-4 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{verificationError}</span>
                </div>
              )}

              <form onSubmit={handleVerifiedTransferSubmit} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label
                      htmlFor="verify-court-name"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Court Name</span>
                      {!analysis.courtName && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Absent in PDF
                        </span>
                      )}
                    </label>
                    <input
                      id="verify-court-name"
                      type="text"
                      value={draft.courtName}
                      onChange={(e) =>
                        setDraft((prev) => (prev ? { ...prev, courtName: e.target.value } : prev))
                      }
                      placeholder={ABSENT_TEXT}
                      className={`w-full rounded-lg border px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none ${
                        !draft.courtName.trim()
                          ? 'border-amber-400 bg-amber-50/40'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-case-number"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Case Number</span>
                      {!analysis.caseNumber && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Absent in PDF
                        </span>
                      )}
                    </label>
                    <input
                      id="verify-case-number"
                      type="text"
                      value={draft.caseNumber}
                      onChange={(e) =>
                        setDraft((prev) => (prev ? { ...prev, caseNumber: e.target.value } : prev))
                      }
                      placeholder={ABSENT_TEXT}
                      className={`w-full rounded-lg border px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none ${
                        !draft.caseNumber.trim()
                          ? 'border-amber-400 bg-amber-50/40'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-accused-name"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Name of the Accused</span>
                      {!analysis.accusedName && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Absent in PDF
                        </span>
                      )}
                    </label>
                    <input
                      id="verify-accused-name"
                      type="text"
                      value={draft.accusedName}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, accusedName: e.target.value } : prev
                        )
                      }
                      placeholder={ABSENT_TEXT}
                      className={`w-full rounded-lg border px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none ${
                        !draft.accusedName.trim()
                          ? 'border-amber-400 bg-amber-50/40'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-case-reference"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Case Reference / Title</span>
                      {!analysis.caseTitle && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Verify title
                        </span>
                      )}
                    </label>
                    <input
                      id="verify-case-reference"
                      type="text"
                      value={draft.caseReference}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, caseReference: e.target.value } : prev
                        )
                      }
                      placeholder="e.g., Bail App. 2041/2026 — State vs. Arjun Malhotra"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                      <label htmlFor="verify-order-date">Date of Bail Order</label>
                      {!analysis.orderDate && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Absent in PDF
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <Calendar
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="verify-order-date"
                        type="date"
                        value={draft.bailGrantedDate}
                        onChange={(e) =>
                          setDraft((prev) =>
                            prev ? { ...prev, bailGrantedDate: e.target.value } : prev
                          )
                        }
                        className={`w-full rounded-lg border py-2 pl-8 pr-2.5 font-mono text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none ${
                          !draft.bailGrantedDate
                            ? 'border-amber-400 bg-amber-50/40'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                    </div>
                    {!draft.bailGrantedDate && (
                      <p className="mt-1 text-[11px] text-slate-600">
                        {analysis.orderDate
                          ? `Extracted as "${analysis.orderDate}" — enter verified date or leave blank to store "${ABSENT_TEXT}".`
                          : `Leave blank if unavailable (will save as "${ABSENT_TEXT}").`}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="verify-bail-decision"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Bail Granted or Rejected</span>
                      {!analysis.bailGranted && (
                        <span className="text-[11px] font-medium text-amber-800">
                          Absent in PDF
                        </span>
                      )}
                    </label>
                    <select
                      id="verify-bail-decision"
                      value={draft.bailDecision}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, bailDecision: e.target.value } : prev
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    >
                      <option value="Bail Granted">Bail Granted</option>
                      <option value="Bail Rejected">Bail Rejected</option>
                      <option value={ABSENT_TEXT}>{ABSENT_TEXT}</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="verify-bail-type"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Bail Category
                    </label>
                    <input
                      id="verify-bail-type"
                      type="text"
                      value={draft.bailType}
                      onChange={(e) =>
                        setDraft((prev) => (prev ? { ...prev, bailType: e.target.value } : prev))
                      }
                      placeholder={ABSENT_TEXT}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-compliance-dates"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Compliance / Reporting Dates</span>
                      {!analysis.complianceReportingDates && (
                        <span className="text-[11px] font-medium text-slate-500">
                          Optional / If specified
                        </span>
                      )}
                    </label>
                    <input
                      id="verify-compliance-dates"
                      type="text"
                      value={draft.complianceReportingDates}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, complianceReportingDates: e.target.value } : prev
                        )
                      }
                      placeholder={ABSENT_TEXT}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-next-hearing"
                      className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                    >
                      <span>Next Hearing Date</span>
                      {!analysis.nextHearingDate && (
                        <span className="text-[11px] font-medium text-slate-500">
                          Optional / If specified
                        </span>
                      )}
                    </label>
                    <input
                      id="verify-next-hearing"
                      type="text"
                      value={draft.nextHearingDate}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, nextHearingDate: e.target.value } : prev
                        )
                      }
                      placeholder={ABSENT_TEXT}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-initial-stage"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Initial Tracker Stage
                    </label>
                    <select
                      id="verify-initial-stage"
                      value={draft.currentStage}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, currentStage: e.target.value as BailStage } : prev
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    >
                      {BAIL_STAGES.map((stage) => (
                        <option key={stage} value={stage}>
                          {stage}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="verify-surety-summary"
                    className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1"
                  >
                    <span>Verified Personal Bond & Surety Requirements</span>
                    {(analysis.suretyRequirements.needsVerification ||
                      analysis.personalBondRequirements.needsVerification) && (
                      <span className="text-[11px] font-medium text-amber-800">
                        Needs verification
                      </span>
                    )}
                  </label>
                  <input
                    id="verify-surety-summary"
                    type="text"
                    value={draft.suretySummary}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, suretySummary: e.target.value } : prev
                      )
                    }
                    placeholder="Confirm bond amount, number of sureties, and local/solvency terms"
                    className={`w-full rounded-lg border px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none ${
                      !draft.suretySummary.trim()
                        ? 'border-amber-400 bg-amber-50/40'
                        : 'border-slate-300 bg-white'
                    }`}
                  />
                </div>

                <div className="grid gap-4 lg:grid-cols-3">
                  <div>
                    <label
                      htmlFor="verify-conditions"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Verified Bail Conditions (one per line)
                    </label>
                    <textarea
                      id="verify-conditions"
                      rows={4}
                      value={draft.bailConditionsText}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, bailConditionsText: e.target.value } : prev
                        )
                      }
                      placeholder="Enter verified bail conditions..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-documents"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Verified Documents Required (one per line)
                    </label>
                    <textarea
                      id="verify-documents"
                      rows={4}
                      value={draft.documentsRequiredText}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, documentsRequiredText: e.target.value } : prev
                        )
                      }
                      placeholder="Each document becomes a trackable compliance task..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="verify-steps"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Pre-Release Steps / Tasks (one per line)
                    </label>
                    <textarea
                      id="verify-steps"
                      rows={4}
                      value={draft.additionalStepsText}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, additionalStepsText: e.target.value } : prev
                        )
                      }
                      placeholder="Additional court or jail release steps..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-[#0F2744] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Optional Delay Flagging During Verification */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.isDelayed}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, isDelayed: e.target.checked } : prev
                        )
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#0F2744] focus:ring-[#0F2744]"
                    />
                    <span>
                      Flag initial delay / clarification bottleneck on tracker & monitoring dashboard
                    </span>
                  </label>

                  {draft.isDelayed && (
                    <div className="grid gap-3 sm:grid-cols-2 pt-1">
                      <div>
                        <label
                          htmlFor="verify-delay-reason"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Recorded Reason for Delay
                        </label>
                        <select
                          id="verify-delay-reason"
                          value={draft.delayReason}
                          onChange={(e) =>
                            setDraft((prev) =>
                              prev ? { ...prev, delayReason: e.target.value } : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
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
                          htmlFor="verify-delay-notes"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Delay / Clarification Notes
                        </label>
                        <input
                          id="verify-delay-notes"
                          type="text"
                          value={draft.delayNotes}
                          onChange={(e) =>
                            setDraft((prev) =>
                              prev ? { ...prev, delayNotes: e.target.value } : prev
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="verify-reviewer-note"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Human Reviewer Verification Note (optional, stored in case timeline)
                  </label>
                  <input
                    id="verify-reviewer-note"
                    type="text"
                    value={draft.verificationNote}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, verificationNote: e.target.value } : prev
                      )
                    }
                    placeholder="e.g., Cross-checked bond amount and surety clauses with signed copy"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F2744] focus:outline-none"
                  />
                </div>

                {/* Mandatory Human Verification Attestation */}
                <div className="rounded-lg border border-slate-300 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-4">
                  <label className="flex items-start gap-2.5 text-xs text-slate-800 max-w-2xl cursor-pointer">
                    <input
                      ref={attestationCheckboxRef}
                      type="checkbox"
                      checked={draft.verificationConfirmed}
                      onChange={(e) => {
                        setVerificationError(null);
                        setDraft((prev) =>
                          prev ? { ...prev, verificationConfirmed: e.target.checked } : prev
                        );
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F2744] focus:ring-[#0F2744]"
                    />
                    <span>
                      <strong className="text-slate-900">Human Verification Attestation: </strong>
                      I confirm that I have verified all extracted and edited details above against
                      the original judicial bail order before creating a record in the Post-Bail
                      Release Tracker.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={
                      creatingCase ||
                      !roleObj.canCreateCases ||
                      caseCreatedSuccess
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F2744] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#16365C] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {creatingCase
                        ? 'Saving to Release Tracker...'
                        : caseCreatedSuccess
                        ? 'Saved to Release Tracker'
                        : 'Save to Release Tracker'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
