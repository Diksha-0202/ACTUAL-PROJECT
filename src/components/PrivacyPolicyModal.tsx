import { Shield, X } from 'lucide-react';

interface PrivacyPolicyModalProps {
  onClose: () => void;
}

export function PrivacyPolicyModal({ onClose }: PrivacyPolicyModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-modal-title"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-3xl max-h-[90vh] flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F2744] text-white">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="privacy-policy-modal-title"
                className="font-display text-base font-semibold text-slate-900"
              >
                FreedomFlow AI — Privacy Policy & Data Handling Notice
              </h2>
              <p className="text-xs text-slate-500">
                Prototype Transparency, Document Processing & Deletion Rights
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy policy"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs leading-relaxed text-slate-700">
          <section className="space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              1. Scope & Prototype Notice
            </h3>
            <p>
              FreedomFlow AI is a legal-aid bail compliance prototype. It is not connected to any
              court registry, police station, prison authority, or government database. Users are
              encouraged to test with fictional or redacted bail orders wherever possible.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              2. How Uploaded Bail Orders & Personal Information Are Processed
            </h3>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Upload & Text Extraction:</strong> When you consent and submit a PDF bail
                order, the file is transmitted over HTTPS to the FreedomFlow AI application server
                (<span className="font-mono">/api/analyze-bail-order</span>). If the PDF contains
                selectable text, text is extracted locally on the server before analysis; scanned
                image PDFs are sent as inline PDF data to the AI extraction service.
              </li>
              <li>
                <strong>Server-Side AI Analysis:</strong> Structured fields (court name, case
                number, accused name, order date, bail decision, conditions, and deadlines) are
                extracted on the server using the configured Gemini API key. API keys and
                credentials are kept exclusively on the server and are never embedded in frontend
                browser code.
              </li>
              <li>
                <strong>Human Review Before Saving:</strong> Extracted details are not saved to the
                Release Tracker, Monitoring Dashboard, or Notifications until you review, correct,
                and explicitly confirm them.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              3. Storage, Retention & Security Controls
            </h3>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Where Records Are Stored:</strong> Confirmed case records and attached PDFs
                are stored in the application server&apos;s local data directory (with restricted
                directory/file permissions and path-confinement validation) and mirrored in your
                browser&apos;s <span className="font-mono">localStorage</span> and{' '}
                <span className="font-mono">IndexedDB</span> so your cases survive page refreshes.
              </li>
              <li>
                <strong>Prototype Storage Limitations:</strong> Stored files in this prototype are
                not encrypted at rest with institutional KMS keys, and full raw extracted text from
                PDFs is not persisted in saved case records.
              </li>
              <li>
                <strong>HTTP & Log Hygiene:</strong> API responses enforce{' '}
                <span className="font-mono">Cache-Control: no-store</span> and{' '}
                <span className="font-mono">X-Content-Type-Options: nosniff</span>, and server logs
                avoid recording API keys or extracted document contents.
              </li>
              <li>
                <strong>Temporary Staged PDFs:</strong> Uploaded PDFs analyzed but not saved to the
                Release Tracker are purged automatically after 60 minutes, or immediately if you
                click Discard.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              4. Your Deletion & Minimization Controls
            </h3>
            <p>
              You can delete an attached PDF document while keeping the case record, or delete an
              entire case record together with its uploaded PDF from the Release Tracker or the
              Privacy &amp; Data Security section. Deleting a case removes its data from the
              Release Tracker, Monitoring Dashboard, Notifications &amp; Alerts, server storage,
              and browser storage. You can also mask personal identifiers on screen using the
              Privacy Masking toggle.
            </p>
          </section>

          <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-1.5 text-amber-950">
            <h3 className="font-display text-sm font-semibold">
              5. AI Verification, Legal Advice & Regulatory Compliance Disclaimer
            </h3>
            <p>
              All AI-extracted fields, timelines, and alerts must be independently verified against
              the original signed court order by a qualified human reviewer. FreedomFlow AI does not
              provide legal advice and is not a substitute for official judicial records.
            </p>
            <p>
              Furthermore, FreedomFlow AI is an evolving prototype and{' '}
              <strong>
                does not claim full compliance with the Digital Personal Data Protection (DPDP) Act
                or other statutory data-protection laws
              </strong>{' '}
              without a formal legal and technical assessment, institutional access controls, and
              encryption-at-rest infrastructure.
            </p>
          </section>
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0F2744] px-4 py-2 text-xs font-medium text-white hover:bg-[#16365C] transition-colors"
          >
            Close Privacy Policy
          </button>
        </div>
      </div>
    </div>
  );
}
