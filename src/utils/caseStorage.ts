import {
  BAIL_STAGES,
  type BailCaseRecord,
  type BailStage,
  type DashboardMetrics,
  type NotificationResolution,
  type PendingTask,
  type StageHistoryEntry,
} from '../types/bail';

const CASES_STORAGE_KEY = 'freedomflow_saved_cases_v1';
const USER_MODIFIED_IDS_KEY = 'freedomflow_user_case_ids_v1';
const NOTIFICATION_RESOLUTIONS_KEY = 'freedomflow_notification_resolutions_v1';
const PDF_DB_NAME = 'freedomflow_pdf_store_v1';
const PDF_STORE_NAME = 'pdfs';

export const SEED_CASE_IDS = new Set([
  'case-1041',
  'case-1038',
  'case-1044',
  'case-1029',
  'case-1015',
  'case-1033',
]);

export function isUserCreatedCase(record: BailCaseRecord): boolean {
  if (record.origin === 'bail-order-analyzer' || record.origin === 'manual-registration') {
    return true;
  }
  return !SEED_CASE_IDS.has(record.id);
}

function buildDefaultStageHistory(currentStage: BailStage): StageHistoryEntry[] {
  const currentIdx = Math.max(0, BAIL_STAGES.indexOf(currentStage));
  return BAIL_STAGES.map((stage, idx) => ({
    stage,
    status:
      idx < currentIdx || (currentStage === 'Release Confirmed' && idx === currentIdx)
        ? 'completed'
        : idx === currentIdx
        ? 'current'
        : 'pending',
    updatedAt: null,
    updatedByRole: null,
    note: null,
  }));
}

export function normalizeCaseRecord(raw: unknown): BailCaseRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;

  const currentStage: BailStage = BAIL_STAGES.includes(obj.currentStage as BailStage)
    ? (obj.currentStage as BailStage)
    : 'Bail Granted';

  const stageHistory: StageHistoryEntry[] = Array.isArray(obj.stageHistory)
    ? (obj.stageHistory as StageHistoryEntry[]).filter(
        (h) => h && typeof h === 'object' && BAIL_STAGES.includes(h.stage)
      )
    : buildDefaultStageHistory(currentStage);

  const pendingTasks: PendingTask[] = Array.isArray(obj.pendingTasks)
    ? (obj.pendingTasks as PendingTask[]).filter(
        (t) => t && typeof t === 'object' && typeof t.id === 'string' && typeof t.title === 'string'
      )
    : [];

  const bailConditions = Array.isArray(obj.bailConditions)
    ? obj.bailConditions.filter((c): c is string => typeof c === 'string')
    : [];

  const documentsRequired = Array.isArray(obj.documentsRequired)
    ? obj.documentsRequired.filter((d): d is string => typeof d === 'string')
    : [];

  return {
    ...(obj as unknown as BailCaseRecord),
    id: obj.id,
    caseNumber: typeof obj.caseNumber === 'string' ? obj.caseNumber : obj.id,
    caseTitle:
      typeof obj.caseTitle === 'string'
        ? obj.caseTitle
        : typeof obj.caseReference === 'string'
        ? obj.caseReference
        : 'Bail Order Case',
    accusedName:
      typeof obj.accusedName === 'string'
        ? obj.accusedName
        : 'Not specified in the uploaded order',
    courtName:
      typeof obj.courtName === 'string'
        ? obj.courtName
        : 'Not specified in the uploaded order',
    bailGrantedDate:
      typeof obj.bailGrantedDate === 'string'
        ? obj.bailGrantedDate
        : 'Not specified in the uploaded order',
    bailType: typeof obj.bailType === 'string' ? obj.bailType : 'Regular Bail',
    currentStage,
    isDelayed: Boolean(obj.isDelayed),
    delayReason: typeof obj.delayReason === 'string' ? obj.delayReason : null,
    delayNotes: typeof obj.delayNotes === 'string' ? obj.delayNotes : null,
    daysElapsed:
      typeof obj.daysElapsed === 'number' && Number.isFinite(obj.daysElapsed)
        ? obj.daysElapsed
        : 0,
    suretySummary:
      typeof obj.suretySummary === 'string'
        ? obj.suretySummary
        : 'Not specified in the uploaded order',
    bailConditions,
    documentsRequired,
    pendingTasks,
    stageHistory: stageHistory.length > 0 ? stageHistory : buildDefaultStageHistory(currentStage),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

export function computeMetricsFromCases(
  cases: BailCaseRecord[],
  delayThresholdDays = 3
): DashboardMetrics {
  const totalCases = cases.length;
  const completedReleases = cases.filter((c) => c.currentStage === 'Release Confirmed').length;
  const rejectedCases = cases.filter((c) => c.bailDecision === 'Bail Rejected').length;
  const pendingCases = cases.filter(
    (c) => c.currentStage !== 'Release Confirmed' && c.bailDecision !== 'Bail Rejected'
  ).length;
  const delayedList = cases.filter(
    (c) =>
      c.currentStage !== 'Release Confirmed' &&
      c.bailDecision !== 'Bail Rejected' &&
      (c.isDelayed || c.daysElapsed > delayThresholdDays)
  );
  const delayedCases = delayedList.length;
  const avgTurnaroundDays =
    totalCases > 0
      ? Number((cases.reduce((acc, c) => acc + c.daysElapsed, 0) / totalCases).toFixed(1))
      : 0;

  const parseDateMs = (val: string | null | undefined): number | null => {
    if (!val) return null;
    const match = val.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (!match) return null;
    const ms = Date.parse(`${match[1]}T00:00:00Z`);
    return Number.isNaN(ms) ? null : ms;
  };

  const releaseDurations: number[] = [];
  for (const c of cases) {
    if (c.currentStage !== 'Release Confirmed') continue;
    const bailMs = parseDateMs(c.bailGrantedDate);
    const releaseEntry = c.stageHistory.find((h) => h.stage === 'Release Confirmed');
    const releaseMs = parseDateMs(releaseEntry?.updatedAt);
    if (bailMs !== null && releaseMs !== null) {
      releaseDurations.push(Math.max(0, Math.round((releaseMs - bailMs) / 86400000)));
    }
  }

  const avgReleaseDays =
    releaseDurations.length > 0
      ? Number(
          (
            releaseDurations.reduce((sum, d) => sum + d, 0) / releaseDurations.length
          ).toFixed(1)
        )
      : null;

  const stageCounts = BAIL_STAGES.map((stage) => ({
    stage,
    count: cases.filter((c) => c.currentStage === stage).length,
  }));

  const reasonMap = new Map<string, number>();
  for (const item of delayedList) {
    const key =
      item.delayReason?.trim() ||
      `Pending Beyond ${delayThresholdDays} Day${delayThresholdDays === 1 ? '' : 's'} Threshold`;
    reasonMap.set(key, (reasonMap.get(key) ?? 0) + 1);
  }
  const totalReasons = delayedList.length || 1;
  const delayReasonCounts = Array.from(reasonMap.entries())
    .map(([reason, count]) => ({
      reason,
      count,
      percentage: Math.round((count / totalReasons) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalCases,
    completedReleases,
    pendingCases,
    delayedCases,
    rejectedCases,
    delayThresholdDays,
    avgTurnaroundDays,
    avgReleaseDays,
    releaseDurationSampleCount: releaseDurations.length,
    stageCounts,
    delayReasonCounts,
  };
}

export function loadCasesFromBrowser(): BailCaseRecord[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(CASES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeCaseRecord).filter((c): c is BailCaseRecord => c !== null);
  } catch {
    return [];
  }
}

export function saveCasesToBrowser(cases: BailCaseRecord[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CASES_STORAGE_KEY, JSON.stringify(cases));
    const userIds = cases.filter(isUserCreatedCase).map((c) => c.id);
    window.localStorage.setItem(USER_MODIFIED_IDS_KEY, JSON.stringify(userIds));
  } catch {
    // Non-fatal if browser storage quota is exceeded or disabled in iframe
  }
}

export function clearUserCasesFromBrowser(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(CASES_STORAGE_KEY);
    window.localStorage.removeItem(USER_MODIFIED_IDS_KEY);
  } catch {
    // Non-fatal
  }
}

export function mergeServerAndBrowserCases(
  serverCases: BailCaseRecord[],
  browserCases: BailCaseRecord[]
): { merged: BailCaseRecord[]; needsServerSync: BailCaseRecord[] } {
  const normalizedServer = serverCases
    .map(normalizeCaseRecord)
    .filter((c): c is BailCaseRecord => c !== null);
  const normalizedBrowser = browserCases
    .map(normalizeCaseRecord)
    .filter((c): c is BailCaseRecord => c !== null);

  const serverById = new Map(normalizedServer.map((c) => [c.id, c]));
  const browserUserCases = normalizedBrowser.filter(isUserCreatedCase);
  const missingOnServer = browserUserCases.filter((c) => !serverById.has(c.id));

  const mergedMap = new Map<string, BailCaseRecord>();

  for (const localCase of missingOnServer) {
    mergedMap.set(localCase.id, localCase);
  }

  for (const serverCase of normalizedServer) {
    const browserMatch = normalizedBrowser.find((b) => b.id === serverCase.id);
    if (
      browserMatch &&
      browserMatch.updatedAt &&
      serverCase.updatedAt &&
      Date.parse(browserMatch.updatedAt) > Date.parse(serverCase.updatedAt)
    ) {
      mergedMap.set(serverCase.id, browserMatch);
    } else {
      mergedMap.set(serverCase.id, serverCase);
    }
  }

  const merged = Array.from(mergedMap.values()).sort((a, b) => {
    const aUser = isUserCreatedCase(a) ? 1 : 0;
    const bUser = isUserCreatedCase(b) ? 1 : 0;
    if (aUser !== bUser) return bUser - aUser;
    const aTime = Date.parse(a.createdAt || '') || 0;
    const bTime = Date.parse(b.createdAt || '') || 0;
    return bTime - aTime;
  });

  const needsServerSync = merged.filter((c) => {
    const srv = serverById.get(c.id);
    if (!srv) return isUserCreatedCase(c);
    return Date.parse(c.updatedAt || '') > Date.parse(srv.updatedAt || '');
  });

  return { merged, needsServerSync };
}

function openPdfDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
        reject(new Error('IndexedDB is unavailable in this browser.'));
        return;
      }
      const req = window.indexedDB.open(PDF_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PDF_STORE_NAME)) {
          db.createObjectStore(PDF_STORE_NAME, { keyPath: 'caseId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open PDF storage.'));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('IndexedDB access denied.'));
    }
  });
}

export async function savePdfToBrowser(
  caseId: string,
  blob: Blob,
  fileName: string
): Promise<void> {
  try {
    const db = await openPdfDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_STORE_NAME, 'readwrite');
      tx.objectStore(PDF_STORE_NAME).put({
        caseId,
        fileName,
        blob,
        savedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save PDF.'));
    });
    db.close();
  } catch {
    // Non-fatal; server copy may still be available
  }
}

export async function loadPdfFromBrowser(
  caseId: string
): Promise<{ blob: Blob; fileName: string } | null> {
  try {
    const db = await openPdfDatabase();
    const record = await new Promise<{
      caseId: string;
      fileName: string;
      blob: Blob;
    } | null>((resolve, reject) => {
      const tx = db.transaction(PDF_STORE_NAME, 'readonly');
      const req = tx.objectStore(PDF_STORE_NAME).get(caseId);
      req.onsuccess = () =>
        resolve((req.result as { caseId: string; fileName: string; blob: Blob }) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read PDF.'));
    });
    db.close();
    if (!record || !record.blob) return null;
    return { blob: record.blob, fileName: record.fileName };
  } catch {
    return null;
  }
}

export async function deletePdfFromBrowser(caseId: string): Promise<void> {
  try {
    const db = await openPdfDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_STORE_NAME, 'readwrite');
      tx.objectStore(PDF_STORE_NAME).delete(caseId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete PDF from browser.'));
    });
    db.close();
  } catch {
    // Non-fatal
  }
}

export async function clearAllPdfsFromBrowser(): Promise<void> {
  try {
    const db = await openPdfDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_STORE_NAME, 'readwrite');
      tx.objectStore(PDF_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear PDFs.'));
    });
    db.close();
  } catch {
    // Non-fatal
  }
}

export function loadNotificationResolutionsFromBrowser(): Record<string, NotificationResolution> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(NOTIFICATION_RESOLUTIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, NotificationResolution> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof (val as NotificationResolution).id === 'string' &&
        typeof (val as NotificationResolution).resolvedAt === 'string'
      ) {
        clean[key] = {
          id: (val as NotificationResolution).id,
          resolvedAt: (val as NotificationResolution).resolvedAt,
          resolvedBy:
            typeof (val as NotificationResolution).resolvedBy === 'string'
              ? (val as NotificationResolution).resolvedBy
              : 'Legal Aid Counsel (Demo)',
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveNotificationResolutionsToBrowser(
  resolutions: Record<string, NotificationResolution>
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(NOTIFICATION_RESOLUTIONS_KEY, JSON.stringify(resolutions));
  } catch {
    // Non-fatal
  }
}

export function clearNotificationResolutionsFromBrowser(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(NOTIFICATION_RESOLUTIONS_KEY);
  } catch {
    // Non-fatal
  }
}

