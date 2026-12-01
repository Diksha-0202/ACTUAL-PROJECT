import type {
  BailCaseRecord,
  NotificationCategory,
  NotificationResolution,
  SmartNotification,
} from '../types/bail';

const ABSENT_TEXT = 'Not specified in the uploaded order';

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function toValidIsoDate(year: number, monthIndex0: number, day: number): string | null {
  if (year < 1900 || year > 2100 || monthIndex0 < 0 || monthIndex0 > 11 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, monthIndex0, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== monthIndex0 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function extractExplicitIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === ABSENT_TEXT.toLowerCase() ||
    trimmed.includes('_') ||
    trimmed.toLowerCase().includes('not specified')
  ) {
    return null;
  }

  // 1. YYYY-MM-DD anywhere in text
  const isoMatch = trimmed.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const valid = toValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    if (valid) return valid;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = trimmed.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/);
  if (dmyMatch) {
    const valid = toValidIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    if (valid) return valid;
  }

  // 3. "17 Nov 2026" or "17th November, 2026"
  const dayMonthYearMatch = trimmed.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})\b/
  );
  if (dayMonthYearMatch) {
    const mIdx = MONTH_INDEX[dayMonthYearMatch[2].toLowerCase()];
    if (mIdx !== undefined) {
      const valid = toValidIsoDate(Number(dayMonthYearMatch[3]), mIdx, Number(dayMonthYearMatch[1]));
      if (valid) return valid;
    }
  }

  // 4. "Nov 17, 2026" or "November 17 2026"
  const monthDayYearMatch = trimmed.match(
    /\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/
  );
  if (monthDayYearMatch) {
    const mIdx = MONTH_INDEX[monthDayYearMatch[1].toLowerCase()];
    if (mIdx !== undefined) {
      const valid = toValidIsoDate(
        Number(monthDayYearMatch[3]),
        mIdx,
        Number(monthDayYearMatch[2])
      );
      if (valid) return valid;
    }
  }

  return null;
}

export function getTodayIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeDaysUntilIsoDate(isoDate: string, todayIso: string): number | null {
  const targetMs = Date.parse(`${isoDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(targetMs) || Number.isNaN(todayMs)) return null;
  return Math.round((targetMs - todayMs) / 86400000);
}

function isReportingOrComplianceCondition(text: string): boolean {
  const normalized = text.trim();
  if (!normalized || normalized.toLowerCase() === ABSENT_TEXT.toLowerCase()) return false;
  // Match concrete reporting/compliance obligations stated in the bail order
  return /\b(report|attendance|police station|investigating officer|surrender|passport|deposit|weekly|fortnightly|monthly|within\s+\d+\s+day|mark\s+presence)\b/i.test(
    normalized
  );
}

function describeDateProximity(isoDate: string, daysUntil: number): string {
  if (daysUntil < 0) {
    const overdueDays = Math.abs(daysUntil);
    return `Date ${isoDate} passed ${overdueDays} day${overdueDays === 1 ? '' : 's'} ago`;
  }
  if (daysUntil === 0) {
    return `Scheduled for today (${isoDate})`;
  }
  if (daysUntil === 1) {
    return `Due tomorrow (${isoDate})`;
  }
  return `Scheduled for ${isoDate} (in ${daysUntil} days)`;
}

const CATEGORY_ORDER: Record<NotificationCategory, number> = {
  Urgent: 0,
  Upcoming: 1,
  Pending: 2,
  Completed: 3,
};

export function buildSmartNotifications(
  cases: BailCaseRecord[],
  delayThresholdDays: number,
  resolutions: Record<string, NotificationResolution> = {},
  referenceDate: Date = new Date()
): SmartNotification[] {
  const todayIso = getTodayIsoDate(referenceDate);
  const notifications: SmartNotification[] = [];

  for (const record of cases) {
    const caseTitle = record.caseReference || record.caseTitle || record.caseNumber;
    const isRejected = record.bailDecision === 'Bail Rejected';
    const isReleased = record.currentStage === 'Release Confirmed';

    // 1. Upcoming Hearing Dates (only when an explicit valid date is specified in the case record)
    if (
      record.nextHearingDate &&
      record.nextHearingDate.trim() !== '' &&
      record.nextHearingDate.trim().toLowerCase() !== ABSENT_TEXT.toLowerCase()
    ) {
      const hearingIso = extractExplicitIsoDate(record.nextHearingDate);
      if (hearingIso) {
        const id = `hearing:${record.id}:${hearingIso}`;
        const resolution = resolutions[id];
        const daysUntilDue = computeDaysUntilIsoDate(hearingIso, todayIso);
        const autoRejected = isRejected ? 'Bail application was marked rejected' : null;
        const resolved = Boolean(resolution) || Boolean(autoRejected);

        let category: NotificationCategory = 'Upcoming';
        if (resolved) {
          category = 'Completed';
        } else if (daysUntilDue !== null && daysUntilDue <= 2) {
          category = 'Urgent';
        }

        const proximity =
          daysUntilDue !== null ? describeDateProximity(hearingIso, daysUntilDue) : hearingIso;

        notifications.push({
          id,
          caseId: record.id,
          caseNumber: record.caseNumber,
          caseTitle,
          courtName: record.courtName,
          sourceType: 'hearing_date',
          category,
          title: `Court Hearing Scheduled (${hearingIso})`,
          reason: `${proximity} — Next hearing date recorded from bail order (${record.nextHearingDate}).`,
          dueDate: hearingIso,
          daysUntilDue,
          resolved,
          resolvedAt: resolution?.resolvedAt ?? null,
          resolvedBy: resolution?.resolvedBy ?? null,
          autoCompletedReason: autoRejected,
        });
      }
    }

    // 2. Compliance Deadlines & Pending Reporting Requirements (only from explicit order/tracker fields)
    const complianceText = record.complianceReportingDates?.trim() || '';
    if (complianceText && complianceText.toLowerCase() !== ABSENT_TEXT.toLowerCase()) {
      const explicitIso = extractExplicitIsoDate(complianceText);
      if (explicitIso) {
        const id = `compliance:${record.id}:${explicitIso}`;
        const resolution = resolutions[id];
        const daysUntilDue = computeDaysUntilIsoDate(explicitIso, todayIso);
        const resolved = Boolean(resolution);

        let category: NotificationCategory = 'Upcoming';
        if (resolved) {
          category = 'Completed';
        } else if (daysUntilDue !== null && daysUntilDue <= 2) {
          category = 'Urgent';
        }

        const proximity =
          daysUntilDue !== null ? describeDateProximity(explicitIso, daysUntilDue) : explicitIso;

        notifications.push({
          id,
          caseId: record.id,
          caseNumber: record.caseNumber,
          caseTitle,
          courtName: record.courtName,
          sourceType: 'compliance_deadline',
          category,
          title: `Compliance Deadline (${explicitIso})`,
          reason: `${proximity} — Specified in bail order: ${complianceText}`,
          dueDate: explicitIso,
          daysUntilDue,
          resolved,
          resolvedAt: resolution?.resolvedAt ?? null,
          resolvedBy: resolution?.resolvedBy ?? null,
          autoCompletedReason: null,
        });
      } else {
        // Explicit reporting instruction without a calendar date: classify as Pending, never invent a deadline date
        const id = `reporting:${record.id}:primary`;
        const resolution = resolutions[id];
        const resolved = Boolean(resolution);

        notifications.push({
          id,
          caseId: record.id,
          caseNumber: record.caseNumber,
          caseTitle,
          courtName: record.courtName,
          sourceType: 'reporting_requirement',
          category: resolved ? 'Completed' : 'Pending',
          title: 'Pending Reporting / Compliance Requirement',
          reason: `Specified in saved bail record: ${complianceText}`,
          dueDate: null,
          daysUntilDue: null,
          resolved,
          resolvedAt: resolution?.resolvedAt ?? null,
          resolvedBy: resolution?.resolvedBy ?? null,
          autoCompletedReason: null,
        });
      }
    }

    // Check explicit bail conditions for reporting/surrender obligations not already covered above
    const conditions = Array.isArray(record.bailConditions) ? record.bailConditions : [];
    conditions.forEach((cond, idx) => {
      const trimmedCond = cond.trim();
      if (!isReportingOrComplianceCondition(trimmedCond)) return;
      if (
        complianceText &&
        complianceText.toLowerCase().includes(trimmedCond.toLowerCase().slice(0, 24))
      ) {
        return;
      }

      const explicitIso = extractExplicitIsoDate(trimmedCond);
      if (explicitIso) {
        const id = `cond-deadline:${record.id}:${idx}:${explicitIso}`;
        const resolution = resolutions[id];
        const daysUntilDue = computeDaysUntilIsoDate(explicitIso, todayIso);
        const resolved = Boolean(resolution);
        let category: NotificationCategory = 'Upcoming';
        if (resolved) {
          category = 'Completed';
        } else if (daysUntilDue !== null && daysUntilDue <= 2) {
          category = 'Urgent';
        }
        const proximity =
          daysUntilDue !== null ? describeDateProximity(explicitIso, daysUntilDue) : explicitIso;

        notifications.push({
          id,
          caseId: record.id,
          caseNumber: record.caseNumber,
          caseTitle,
          courtName: record.courtName,
          sourceType: 'compliance_deadline',
          category,
          title: `Bail Condition Deadline (${explicitIso})`,
          reason: `${proximity} — Condition in order: ${trimmedCond}`,
          dueDate: explicitIso,
          daysUntilDue,
          resolved,
          resolvedAt: resolution?.resolvedAt ?? null,
          resolvedBy: resolution?.resolvedBy ?? null,
          autoCompletedReason: null,
        });
      } else {
        const id = `cond-reporting:${record.id}:${idx}`;
        const resolution = resolutions[id];
        const resolved = Boolean(resolution);

        notifications.push({
          id,
          caseId: record.id,
          caseNumber: record.caseNumber,
          caseTitle,
          courtName: record.courtName,
          sourceType: 'reporting_requirement',
          category: resolved ? 'Completed' : 'Pending',
          title: 'Bail Reporting / Compliance Condition',
          reason: `Required by bail condition: ${trimmedCond}`,
          dueDate: null,
          daysUntilDue: null,
          resolved,
          resolvedAt: resolution?.resolvedAt ?? null,
          resolvedBy: resolution?.resolvedBy ?? null,
          autoCompletedReason: null,
        });
      }
    });

    // 3. Incomplete (and Completed) Release-Related Tasks
    const tasks = Array.isArray(record.pendingTasks) ? record.pendingTasks : [];
    for (const task of tasks) {
      const id = `task:${record.id}:${task.id}`;
      const resolution = resolutions[id];
      const isTaskDone = Boolean(task.completed);
      const resolved = isTaskDone || Boolean(resolution);

      const detailReason = task.reason?.trim()
        ? task.reason.trim()
        : `Assigned to ${task.assignedTo} (${record.currentStage})`;

      notifications.push({
        id,
        caseId: record.id,
        caseNumber: record.caseNumber,
        caseTitle,
        courtName: record.courtName,
        sourceType: 'pending_task',
        category: resolved ? 'Completed' : 'Pending',
        title: task.title,
        reason: task.requiresVerification
          ? `${detailReason} · Manual verification required`
          : detailReason,
        dueDate: null,
        daysUntilDue: null,
        taskId: task.id,
        resolved,
        resolvedAt: resolution?.resolvedAt ?? null,
        resolvedBy: resolution?.resolvedBy ?? null,
        autoCompletedReason: isTaskDone ? 'Task marked completed in Release Tracker' : null,
      });
    }

    // 4. Delayed Release Processes
    const exceedsThreshold = record.daysElapsed > delayThresholdDays;
    const isActivelyDelayed = !isReleased && !isRejected && (record.isDelayed || exceedsThreshold);
    const delayNotificationId = `delay:${record.id}`;
    const delayResolution = resolutions[delayNotificationId];

    if (isActivelyDelayed) {
      const resolved = Boolean(delayResolution);
      const reasonText = record.delayReason
        ? `${record.delayReason}${record.delayNotes ? ` — ${record.delayNotes}` : ''}`
        : `Case has remained at "${record.currentStage}" for ${record.daysElapsed} days (exceeds ${delayThresholdDays}-day threshold).`;

      notifications.push({
        id: delayNotificationId,
        caseId: record.id,
        caseNumber: record.caseNumber,
        caseTitle,
        courtName: record.courtName,
        sourceType: 'delayed_release',
        category: resolved ? 'Completed' : 'Urgent',
        title: `Delayed Release Process (${record.currentStage})`,
        reason: reasonText,
        dueDate: null,
        daysUntilDue: null,
        resolved,
        resolvedAt: delayResolution?.resolvedAt ?? null,
        resolvedBy: delayResolution?.resolvedBy ?? null,
        autoCompletedReason: null,
      });
    } else if (isReleased && (exceedsThreshold || Boolean(delayResolution))) {
      // Automatically mark prior delay alert completed once Release Confirmed is reached
      notifications.push({
        id: delayNotificationId,
        caseId: record.id,
        caseNumber: record.caseNumber,
        caseTitle,
        courtName: record.courtName,
        sourceType: 'delayed_release',
        category: 'Completed',
        title: 'Release Confirmed — Delay Cleared',
        reason: 'Post-bail release has been confirmed in the Release Tracker.',
        dueDate: null,
        daysUntilDue: null,
        resolved: true,
        resolvedAt: delayResolution?.resolvedAt ?? record.updatedAt ?? null,
        resolvedBy: delayResolution?.resolvedBy ?? null,
        autoCompletedReason: 'Release Confirmed in Release Tracker',
      });
    }
  }

  return notifications.sort((a, b) => {
    const catDiff = CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
    if (catDiff !== 0) return catDiff;
    if (a.daysUntilDue !== null && b.daysUntilDue !== null) {
      return a.daysUntilDue - b.daysUntilDue;
    }
    if (a.daysUntilDue !== null) return -1;
    if (b.daysUntilDue !== null) return 1;
    return a.caseNumber.localeCompare(b.caseNumber);
  });
}

export interface NotificationSummaryCounts {
  activeTotal: number;
  urgent: number;
  upcoming: number;
  pending: number;
  completed: number;
  all: number;
}

export function getNotificationSummaryCounts(
  notifications: SmartNotification[]
): NotificationSummaryCounts {
  let urgent = 0;
  let upcoming = 0;
  let pending = 0;
  let completed = 0;

  for (const n of notifications) {
    if (n.category === 'Urgent') urgent++;
    else if (n.category === 'Upcoming') upcoming++;
    else if (n.category === 'Pending') pending++;
    else if (n.category === 'Completed') completed++;
  }

  return {
    activeTotal: urgent + upcoming + pending,
    urgent,
    upcoming,
    pending,
    completed,
    all: notifications.length,
  };
}
