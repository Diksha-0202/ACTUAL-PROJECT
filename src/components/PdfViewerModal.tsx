import { Download, FileText, X } from 'lucide-react';

interface PdfViewerModalProps {
  caseNumber: string;
  fileName: string;
  pdfUrl: string;
  onClose: () => void;
}

export function PdfViewerModal({
  caseNumber,
  fileName,
  pdfUrl,
  onClose,
}: PdfViewerModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-viewer-modal-title"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-slate-50">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F2744] text-white">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-[#0F2744] truncate">
                {caseNumber}
              </p>
              <h2
                id="pdf-viewer-modal-title"
                className="font-display text-sm font-semibold text-slate-900 truncate"
              >
                {fileName}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={pdfUrl}
              download={fileName}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download PDF</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF viewer"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 p-3">
          <iframe
            src={pdfUrl}
            title={`Uploaded Bail Order PDF: ${fileName}`}
            className="h-[72vh] w-full rounded-lg border border-slate-200 bg-white"
          />
        </div>
      </div>
    </div>
  );
}
