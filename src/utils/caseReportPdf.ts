import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { BAIL_STAGES, type BailCaseRecord } from '../types/bail';

const PAGE_WIDTH = 595.28; // A4 pt
const PAGE_HEIGHT = 841.89; // A4 pt
const MARGIN_X = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const TOP_START_Y = PAGE_HEIGHT - 54;
const BOTTOM_LIMIT_Y = 58;
const ABSENT_TEXT = 'Not specified in the uploaded order';

const COLORS = {
  navy: rgb(0.059, 0.153, 0.267), // #0F2744
  navySoft: rgb(0.935, 0.955, 0.985),
  slate900: rgb(0.059, 0.09, 0.165),
  slate700: rgb(0.2, 0.255, 0.333),
  slate500: rgb(0.392, 0.455, 0.545),
  slate300: rgb(0.796, 0.835, 0.882),
  slate100: rgb(0.945, 0.961, 0.976),
  emerald: rgb(0.086, 0.639, 0.29), // #16A34A
  emeraldSoft: rgb(0.925, 0.984, 0.949),
  amber: rgb(0.706, 0.325, 0.035),
  amberSoft: rgb(0.996, 0.969, 0.918),
  crimson: rgb(0.863, 0.149, 0.149), // #DC2626
  white: rgb(1, 1, 1),
};

export function sanitizePdfText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u20B9/g, 'INR ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u00B7/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const cleaned = sanitizePdfText(text);
  if (!cleaned) return [''];

  const paragraphs = cleaned.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) {
      lines.push('');
      continue;
    }

    const words = trimmedPara.split(' ');
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Handle single very long token cleanly
        if (font.widthOfTextAtSize(word, size) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

function formatDateTimeNow(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function sanitizeFileSegment(value: string): string {
  const safe = sanitizePdfText(value)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return safe || 'case';
}

export interface GeneratedCaseReport {
  buffer: Uint8Array;
  fileName: string;
  generatedAt: string;
  pageCount: number;
}

export async function generateCaseReportPdf(
  record: BailCaseRecord,
  delayThresholdDays: number,
  generatedAtDate: Date = new Date()
): Promise<GeneratedCaseReport> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  const generatedAtLabel = formatDateTimeNow(generatedAtDate);
  const generatedDateOnly = generatedAtLabel.slice(0, 10);
  const editedFields = new Set(record.userEditedFields ?? []);

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = TOP_START_Y;

  const startNewPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    // Subtle continuation header
    page.drawText(
      sanitizePdfText(
        `FreedomFlow AI | Case Report: ${record.caseNumber} (Continued)`
      ),
      {
        x: MARGIN_X,
        y: PAGE_HEIGHT - 32,
        size: 8.5,
        font: fontItalic,
        color: COLORS.slate500,
      }
    );
    page.drawLine({
      start: { x: MARGIN_X, y: PAGE_HEIGHT - 40 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: PAGE_HEIGHT - 40 },
      thickness: 0.5,
      color: COLORS.slate300,
    });
    y = PAGE_HEIGHT - 60;
  };

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < BOTTOM_LIMIT_Y) {
      startNewPage();
    }
  };

  const drawWrappedText = (
    text: string,
    opts?: {
      x?: number;
      maxWidth?: number;
      font?: PDFFont;
      size?: number;
      color?: ReturnType<typeof rgb>;
      lineHeight?: number;
    }
  ) => {
    const x = opts?.x ?? MARGIN_X;
    const maxWidth = opts?.maxWidth ?? PAGE_WIDTH - MARGIN_X - x;
    const font = opts?.font ?? fontRegular;
    const size = opts?.size ?? 9.5;
    const color = opts?.color ?? COLORS.slate900;
    const lineHeight = opts?.lineHeight ?? size + 4;

    const lines = wrapTextLines(text, font, size, maxWidth);
    for (const line of lines) {
      ensureSpace(lineHeight);
      if (line) {
        page.drawText(line, { x, y, size, font, color });
      }
      y -= lineHeight;
    }
  };

  const drawSectionHeading = (title: string, subtitle: string) => {
    ensureSpace(44);
    y -= 6;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 20,
      width: CONTENT_WIDTH,
      height: 24,
      color: COLORS.navySoft,
    });
    page.drawLine({
      start: { x: MARGIN_X, y: y + 4 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: y + 4 },
      thickness: 1.2,
      color: COLORS.navy,
    });
    page.drawText(sanitizePdfText(title), {
      x: MARGIN_X + 10,
      y: y - 12,
      size: 10.5,
      font: fontBold,
      color: COLORS.navy,
    });
    y -= 32;
    drawWrappedText(subtitle, {
      font: fontItalic,
      size: 8.5,
      color: COLORS.slate500,
      lineHeight: 12,
    });
    y -= 6;
  };

  const drawFieldRow = (
    label: string,
    value: string,
    fieldKey?: string,
    opts?: { monoValue?: boolean }
  ) => {
    const isUserEdited = Boolean(fieldKey && editedFields.has(fieldKey));
    const displayLabel = isUserEdited ? `${label} [Updated by User]` : label;
    const displayValue = sanitizePdfText(value) || ABSENT_TEXT;

    const labelWidth = 175;
    const valueX = MARGIN_X + labelWidth + 12;
    const valueWidth = CONTENT_WIDTH - labelWidth - 16;
    const valueFont = opts?.monoValue ? fontMono : fontRegular;

    const labelLines = wrapTextLines(displayLabel, fontBold, 9, labelWidth);
    const valueLines = wrapTextLines(displayValue, valueFont, 9.5, valueWidth);
    const rowLines = Math.max(labelLines.length, valueLines.length);
    const rowHeight = rowLines * 13 + 8;

    ensureSpace(rowHeight + 2);

    const startY = y;
    for (let i = 0; i < labelLines.length; i++) {
      page.drawText(labelLines[i], {
        x: MARGIN_X + 4,
        y: startY - i * 13,
        size: 8.8,
        font: fontBold,
        color: isUserEdited ? COLORS.amber : COLORS.slate700,
      });
    }
    for (let i = 0; i < valueLines.length; i++) {
      page.drawText(valueLines[i], {
        x: valueX,
        y: startY - i * 13,
        size: 9.3,
        font: valueFont,
        color: COLORS.slate900,
      });
    }

    y -= rowHeight;
    page.drawLine({
      start: { x: MARGIN_X, y: y + 4 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: y + 4 },
      thickness: 0.4,
      color: COLORS.slate300,
    });
    y -= 4;
  };

  // ==================== REPORT HEADER BANNER ====================
  page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - 86,
    width: PAGE_WIDTH,
    height: 86,
    color: COLORS.navy,
  });

  page.drawText('FREEDOMFLOW AI | LEGAL AID & BAIL COMPLIANCE PROTOTYPE', {
    x: MARGIN_X,
    y: PAGE_HEIGHT - 28,
    size: 8.5,
    font: fontBold,
    color: rgb(0.72, 0.82, 0.95),
  });

  page.drawText('POST-BAIL COMPLIANCE & CASE STATUS REPORT', {
    x: MARGIN_X,
    y: PAGE_HEIGHT - 49,
    size: 15,
    font: fontBold,
    color: COLORS.white,
  });

  page.drawText(sanitizePdfText(`Case No: ${record.caseNumber}`), {
    x: MARGIN_X,
    y: PAGE_HEIGHT - 68,
    size: 9.5,
    font: fontMono,
    color: rgb(0.88, 0.93, 0.99),
  });

  const rightMeta = sanitizePdfText(`Report Generated: ${generatedAtLabel}`);
  const rightMetaWidth = fontMono.widthOfTextAtSize(rightMeta, 8.8);
  page.drawText(rightMeta, {
    x: PAGE_WIDTH - MARGIN_X - rightMetaWidth,
    y: PAGE_HEIGHT - 68,
    size: 8.8,
    font: fontMono,
    color: rgb(0.88, 0.93, 0.99),
  });

  y = PAGE_HEIGHT - 106;

  // Case Reference Title & Provenance Strip
  drawWrappedText(record.caseReference || record.caseTitle || record.caseNumber, {
    font: fontBold,
    size: 12.5,
    color: COLORS.slate900,
    lineHeight: 16,
  });

  const originDesc =
    record.origin === 'bail-order-analyzer'
      ? `Order Source: Extracted from uploaded PDF (${record.sourcePdfName || record.sourceAnalysisId || 'bail-order.pdf'})${
          record.humanVerifiedAt ? ` and human-verified on ${record.humanVerifiedAt.slice(0, 10)}` : ''
        }. Original uploaded bail order PDF remains unaltered.`
      : record.origin === 'manual-registration'
      ? 'Record Source: Manually registered in Post-Bail Release Tracker by user.'
      : 'Record Source: Demonstration baseline record in Post-Bail Release Tracker.';

  drawWrappedText(originDesc, {
    font: fontRegular,
    size: 8.8,
    color: COLORS.slate500,
    lineHeight: 12.5,
  });
  y -= 6;

  // ==================== SECTION 1: EXTRACTED BAIL ORDER INFORMATION ====================
  const section1Subtitle =
    record.origin === 'bail-order-analyzer'
      ? 'Details extracted from the uploaded bail order (verified upon saving). Fields marked [Updated by User] were subsequently edited in the Release Tracker.'
      : 'Core bail order details stored on the case record. Fields marked [Updated by User] were edited after initial registration.';

  drawSectionHeading(
    'SECTION 1: INFORMATION EXTRACTED FROM BAIL ORDER',
    section1Subtitle
  );

  drawFieldRow('Court Name', record.courtName || ABSENT_TEXT, 'courtName');
  drawFieldRow('Case Number', record.caseNumber || ABSENT_TEXT, 'caseNumber', {
    monoValue: true,
  });
  drawFieldRow('Name of the Accused', record.accusedName || ABSENT_TEXT, 'accusedName');
  drawFieldRow('Date of Bail Order', record.bailGrantedDate || ABSENT_TEXT, 'bailGrantedDate', {
    monoValue: true,
  });
  drawFieldRow(
    'Bail Decision',
    `${record.bailDecision || 'Bail Granted'} (${record.bailType || 'Regular Bail'})`,
    'bailDecision'
  );
  drawFieldRow(
    'Upcoming Hearing Date(s)',
    record.nextHearingDate || ABSENT_TEXT,
    'nextHearingDate'
  );
  drawFieldRow(
    'Compliance / Reporting Dates',
    record.complianceReportingDates || ABSENT_TEXT,
    'complianceReportingDates'
  );
  drawFieldRow(
    'Bond & Surety Requirements',
    record.suretySummary || ABSENT_TEXT,
    'suretySummary'
  );

  // Bail Conditions list
  ensureSpace(32);
  y -= 4;
  const conditionsEdited = editedFields.has('bailConditions');
  drawWrappedText(
    `Bail Conditions (${record.bailConditions.length})${
      conditionsEdited ? ' [Updated by User]' : ''
    }:`,
    {
      font: fontBold,
      size: 9.5,
      color: conditionsEdited ? COLORS.amber : COLORS.navy,
      lineHeight: 14,
    }
  );
  if (record.bailConditions.length === 0) {
    drawWrappedText(ABSENT_TEXT, {
      x: MARGIN_X + 12,
      font: fontItalic,
      size: 9.2,
      color: COLORS.slate500,
      lineHeight: 13,
    });
  } else {
    record.bailConditions.forEach((cond, idx) => {
      drawWrappedText(`${idx + 1}. ${cond}`, {
        x: MARGIN_X + 12,
        size: 9.2,
        color: COLORS.slate900,
        lineHeight: 13,
      });
    });
  }

  // Required Documents list
  ensureSpace(32);
  y -= 4;
  const docsEdited = editedFields.has('documentsRequired');
  drawWrappedText(
    `Documents Required (${record.documentsRequired.length})${
      docsEdited ? ' [Updated by User]' : ''
    }:`,
    {
      font: fontBold,
      size: 9.5,
      color: docsEdited ? COLORS.amber : COLORS.navy,
      lineHeight: 14,
    }
  );
  if (record.documentsRequired.length === 0) {
    drawWrappedText(ABSENT_TEXT, {
      x: MARGIN_X + 12,
      font: fontItalic,
      size: 9.2,
      color: COLORS.slate500,
      lineHeight: 13,
    });
  } else {
    record.documentsRequired.forEach((d, idx) => {
      drawWrappedText(`${idx + 1}. ${d}`, {
        x: MARGIN_X + 12,
        size: 9.2,
        color: COLORS.slate900,
        lineHeight: 13,
      });
    });
  }

  // ==================== SECTION 2: USER-UPDATED POST-BAIL TRACKING ====================
  drawSectionHeading(
    'SECTION 2: POST-BAIL TRACKING & SUBSEQUENT USER UPDATES',
    'Release progression, visual stage timeline, task updates, and delay logs recorded in the Post-Bail Release Tracker.'
  );

  const isRejected = record.bailDecision === 'Bail Rejected';
  const isReleased = record.currentStage === 'Release Confirmed';
  const isDelayed =
    !isRejected && !isReleased && (record.isDelayed || record.daysElapsed > delayThresholdDays);
  const hasIsoDate = /^\d{4}-\d{2}-\d{2}/.test((record.bailGrantedDate || '').trim());

  drawFieldRow(
    'Current Release Status [User Tracked]',
    isRejected ? 'Bail Rejected' : record.currentStage,
  );
  drawFieldRow(
    'Elapsed Time Since Order',
    hasIsoDate ? `${record.daysElapsed} days` : 'Not specified (order date missing or partial)',
    undefined,
    { monoValue: true }
  );
  drawFieldRow(
    'Delay Assessment',
    isDelayed
      ? `DELAYED${record.delayReason ? ` - ${record.delayReason}` : ` (Exceeds ${delayThresholdDays}-day threshold)`}`
      : isReleased
      ? 'Completed - Release Confirmed'
      : isRejected
      ? 'Not applicable (Bail Rejected)'
      : `Within ${delayThresholdDays}-day threshold`,
  );

  // Visual Release Timeline (6 Stages)
  ensureSpace(46);
  y -= 6;
  drawWrappedText('Visual Release Timeline (6 Workflow Stages - User Updated):', {
    font: fontBold,
    size: 10,
    color: COLORS.navy,
    lineHeight: 15,
  });
  y -= 4;

  BAIL_STAGES.forEach((stage, idx) => {
    const entry = record.stageHistory.find((h) => h.stage === stage);
    const isCompleted = entry?.status === 'completed';
    const isCurrent = record.currentStage === stage && !isRejected;

    const noteLines = entry?.note
      ? wrapTextLines(`Note: ${entry.note}`, fontRegular, 8.5, CONTENT_WIDTH - 48)
      : [];
    const metaText = entry?.updatedAt
      ? `Recorded: ${entry.updatedAt}${entry.updatedByRole ? ` | By: ${entry.updatedByRole}` : ''}`
      : 'Status: Pending';
    const blockHeight = 28 + noteLines.length * 11.5;

    ensureSpace(blockHeight + 4);

    const nodeCenterX = MARGIN_X + 14;
    const nodeCenterY = y - 6;

    // Vertical connector to next stage if not last
    if (idx < BAIL_STAGES.length - 1) {
      page.drawLine({
        start: { x: nodeCenterX, y: nodeCenterY - 8 },
        end: { x: nodeCenterX, y: y - blockHeight + 2 },
        thickness: 1.3,
        color: isCompleted ? COLORS.emerald : COLORS.slate300,
      });
    }

    // Vector Stage Circle Node
    if (isCompleted) {
      page.drawCircle({
        x: nodeCenterX,
        y: nodeCenterY,
        size: 8.5,
        color: COLORS.emerald,
      });
      page.drawText('OK', {
        x: nodeCenterX - 5.2,
        y: nodeCenterY - 2.6,
        size: 6.8,
        font: fontBold,
        color: COLORS.white,
      });
    } else if (isCurrent) {
      page.drawCircle({
        x: nodeCenterX,
        y: nodeCenterY,
        size: 10.5,
        color: COLORS.navySoft,
      });
      page.drawCircle({
        x: nodeCenterX,
        y: nodeCenterY,
        size: 8,
        color: COLORS.navy,
      });
      page.drawText(String(idx + 1), {
        x: nodeCenterX - 2.5,
        y: nodeCenterY - 2.8,
        size: 7.5,
        font: fontBold,
        color: COLORS.white,
      });
    } else {
      page.drawCircle({
        x: nodeCenterX,
        y: nodeCenterY,
        size: 8,
        color: COLORS.white,
        borderColor: COLORS.slate300,
        borderWidth: 1.2,
      });
      page.drawText(String(idx + 1), {
        x: nodeCenterX - 2.5,
        y: nodeCenterY - 2.8,
        size: 7.5,
        font: fontBold,
        color: COLORS.slate500,
      });
    }

    const statusBadge = isCompleted ? 'COMPLETED' : isCurrent ? 'CURRENT STAGE' : 'PENDING';
    const textX = MARGIN_X + 34;

    page.drawText(sanitizePdfText(`${stage}`), {
      x: textX,
      y: y - 9,
      size: 9.5,
      font: fontBold,
      color: isCurrent ? COLORS.navy : isCompleted ? COLORS.slate900 : COLORS.slate500,
    });

    const badgeWidth = fontBold.widthOfTextAtSize(statusBadge, 7.5);
    page.drawText(statusBadge, {
      x: PAGE_WIDTH - MARGIN_X - badgeWidth,
      y: y - 9,
      size: 7.5,
      font: fontBold,
      color: isCompleted ? COLORS.emerald : isCurrent ? COLORS.navy : COLORS.slate500,
    });

    page.drawText(sanitizePdfText(metaText), {
      x: textX,
      y: y - 21,
      size: 8.2,
      font: fontMono,
      color: COLORS.slate500,
    });

    let noteY = y - 33;
    for (const nLine of noteLines) {
      page.drawText(nLine, {
        x: textX,
        y: noteY,
        size: 8.5,
        font: fontRegular,
        color: COLORS.slate700,
      });
      noteY -= 11.5;
    }

    y -= blockHeight;
  });

  // Pending Compliance Requirements & Open Tasks
  y -= 6;
  const openTasks = record.pendingTasks.filter((t) => !t.completed);
  const hasComplianceText =
    Boolean(record.complianceReportingDates?.trim()) &&
    record.complianceReportingDates?.trim().toLowerCase() !== ABSENT_TEXT.toLowerCase();

  ensureSpace(34);
  drawWrappedText(
    `Pending Compliance Requirements & Incomplete Tasks (${openTasks.length}):`,
    {
      font: fontBold,
      size: 9.8,
      color: COLORS.navy,
      lineHeight: 14,
    }
  );

  if (hasComplianceText && record.complianceReportingDates) {
    drawWrappedText(
      `- Order Compliance / Reporting Requirement: ${record.complianceReportingDates}`,
      {
        x: MARGIN_X + 10,
        size: 9,
        color: COLORS.slate900,
        lineHeight: 13,
      }
    );
  }

  if (openTasks.length === 0) {
    drawWrappedText('No incomplete release tasks remaining.', {
      x: MARGIN_X + 10,
      font: fontItalic,
      size: 9,
      color: COLORS.slate500,
      lineHeight: 13,
    });
  } else {
    openTasks.forEach((task, idx) => {
      const verifyTag = task.requiresVerification ? ' [Requires Manual Verification]' : '';
      drawWrappedText(`${idx + 1}. ${task.title}${verifyTag}`, {
        x: MARGIN_X + 10,
        font: fontBold,
        size: 9,
        color: COLORS.slate900,
        lineHeight: 13,
      });
      const detail = `Assigned: ${task.assignedTo}${task.reason ? ` | Reason: ${task.reason}` : ''}`;
      drawWrappedText(detail, {
        x: MARGIN_X + 22,
        size: 8.4,
        color: COLORS.slate700,
        lineHeight: 12,
      });
    });
  }

  // Completed Tasks
  y -= 6;
  const completedTasks = record.pendingTasks.filter((t) => t.completed);
  ensureSpace(32);
  drawWrappedText(`Completed Tasks (${completedTasks.length}):`, {
    font: fontBold,
    size: 9.8,
    color: COLORS.navy,
    lineHeight: 14,
  });

  if (completedTasks.length === 0) {
    drawWrappedText('No tasks marked completed yet.', {
      x: MARGIN_X + 10,
      font: fontItalic,
      size: 9,
      color: COLORS.slate500,
      lineHeight: 13,
    });
  } else {
    completedTasks.forEach((task, idx) => {
      drawWrappedText(`${idx + 1}. [Completed] ${task.title}`, {
        x: MARGIN_X + 10,
        font: fontRegular,
        size: 9,
        color: COLORS.slate900,
        lineHeight: 13,
      });
      const detail = `Assigned: ${task.assignedTo}${task.reason ? ` | Note: ${task.reason}` : ''}`;
      drawWrappedText(detail, {
        x: MARGIN_X + 22,
        size: 8.4,
        color: COLORS.slate500,
        lineHeight: 12,
      });
    });
  }

  // Delay Log
  y -= 6;
  ensureSpace(44);
  drawWrappedText('Delay Log (User-Recorded & Threshold Monitoring):', {
    font: fontBold,
    size: 9.8,
    color: COLORS.navy,
    lineHeight: 14,
  });

  if (isDelayed || record.delayReason || record.delayNotes) {
    drawWrappedText(
      `- Status: ${isDelayed ? 'Active Delay Flagged' : 'Historical Delay Notes Recorded'} (Configured threshold: ${delayThresholdDays} days)`,
      {
        x: MARGIN_X + 10,
        font: fontBold,
        size: 9,
        color: isDelayed ? COLORS.amber : COLORS.slate700,
        lineHeight: 13,
      }
    );
    if (record.delayReason) {
      drawWrappedText(`- Recorded Delay Reason: ${record.delayReason}`, {
        x: MARGIN_X + 10,
        size: 9,
        color: COLORS.slate900,
        lineHeight: 13,
      });
    }
    if (record.delayNotes) {
      drawWrappedText(`- Delay Notes / Action Taken: ${record.delayNotes}`, {
        x: MARGIN_X + 10,
        size: 9,
        color: COLORS.slate700,
        lineHeight: 13,
      });
    }
  } else {
    drawWrappedText('No delay log recorded for this case.', {
      x: MARGIN_X + 10,
      font: fontItalic,
      size: 9,
      color: COLORS.slate500,
      lineHeight: 13,
    });
  }

  // Provenance & Audit Trail Summary
  y -= 8;
  ensureSpace(48);
  drawWrappedText('Data Provenance & Edit Audit Log:', {
    font: fontBold,
    size: 9.5,
    color: COLORS.navy,
    lineHeight: 14,
  });
  drawWrappedText(`- Case Created: ${record.createdAt.slice(0, 16).replace('T', ' ')} UTC`, {
    x: MARGIN_X + 10,
    font: fontMono,
    size: 8.3,
    color: COLORS.slate700,
    lineHeight: 12,
  });
  drawWrappedText(`- Last Updated: ${record.updatedAt.slice(0, 16).replace('T', ' ')} UTC`, {
    x: MARGIN_X + 10,
    font: fontMono,
    size: 8.3,
    color: COLORS.slate700,
    lineHeight: 12,
  });
  if (record.humanVerifiedAt) {
    drawWrappedText(
      `- Bail Order Human Verification: ${record.humanVerifiedAt.slice(0, 16).replace('T', ' ')} UTC by ${record.humanVerifiedBy || 'Authorized User'}`,
      {
        x: MARGIN_X + 10,
        size: 8.5,
        color: COLORS.slate700,
        lineHeight: 12,
      }
    );
  }
  if (editedFields.size > 0) {
    drawWrappedText(
      `- Order Fields Edited After Creation: ${Array.from(editedFields).join(', ')}${
        record.lastEditedAt ? ` (${record.lastEditedAt.slice(0, 16).replace('T', ' ')} UTC` : ''
      }${record.lastEditedBy ? ` by ${record.lastEditedBy})` : record.lastEditedAt ? ')' : ''}`,
      {
        x: MARGIN_X + 10,
        size: 8.5,
        color: COLORS.amber,
        lineHeight: 12,
      }
    );
  }
  drawWrappedText(
    '- Disclaimer: Generated strictly from stored FreedomFlow AI prototype records. Original uploaded PDF (if any) was not altered.',
    {
      x: MARGIN_X + 10,
      font: fontItalic,
      size: 8.2,
      color: COLORS.slate500,
      lineHeight: 12,
    }
  );

  // ==================== STAMP PAGE NUMBERS ON EVERY PAGE ====================
  const allPages = doc.getPages();
  const totalPages = allPages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = allPages[i];
    p.drawLine({
      start: { x: MARGIN_X, y: 40 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: 40 },
      thickness: 0.5,
      color: COLORS.slate300,
    });
    p.drawText(
      sanitizePdfText(
        `FreedomFlow AI Case Report | ${record.caseNumber} | Generated ${generatedAtLabel}`
      ),
      {
        x: MARGIN_X,
        y: 26,
        size: 8,
        font: fontRegular,
        color: COLORS.slate500,
      }
    );
    const pageLabel = `Page ${i + 1} of ${totalPages}`;
    const pageLabelWidth = fontBold.widthOfTextAtSize(pageLabel, 8);
    p.drawText(pageLabel, {
      x: PAGE_WIDTH - MARGIN_X - pageLabelWidth,
      y: 26,
      size: 8,
      font: fontBold,
      color: COLORS.slate700,
    });
  }

  const buffer = await doc.save();
  const fileName = `FreedomFlow-Case-Report-${sanitizeFileSegment(record.caseNumber)}-${generatedDateOnly}.pdf`;

  return {
    buffer,
    fileName,
    generatedAt: generatedAtLabel,
    pageCount: totalPages,
  };
}
