import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  BAIL_STAGES,
  DEMO_ROLES,
  type BailCaseRecord,
  type BailStage,
  type DashboardMetrics,
  type DemoRoleDefinition,
  type DemoRoleId,
  type NotificationResolution,
} from './src/types/bail.ts';
import { buildStageHistory, createInitialSeedCases } from './server/data/seedCases.ts';
import {
  analyzeBailOrderPdf,
  BailAnalysisError,
  GEMINI_MODEL,
} from './server/services/bailOrderAnalyzer.ts';
import { generateSampleBailOrderPdf, type SamplePdfId } from './server/services/samplePdfGenerator.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const PDFS_DIR = path.join(DATA_DIR, 'pdfs');
const CASES_FILE = path.join(DATA_DIR, 'cases.json');
const NOTIFICATIONS_FILE = path.join(DATA_DIR, 'notifications.json');

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_NOTIFICATION_ID_REGEX = /^[a-zA-Z0-9_:-]{1,160}$/;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function ensurePdfsDir(): void {
  ensureDataDir();
  if (!fs.existsSync(PDFS_DIR)) {
    fs.mkdirSync(PDFS_DIR, { recursive: true, mode: 0o700 });
  }
}

function resolveConfinedPdfPath(fileKey: string): string | null {
  if (!SAFE_ID_REGEX.test(fileKey)) return null;
  const resolved = path.resolve(PDFS_DIR, `${fileKey}.pdf`);
  if (!resolved.startsWith(PDFS_DIR + path.sep)) return null;
  return resolved;
}

function savePdfBuffer(fileKey: string, buffer: Buffer): boolean {
  const resolved = resolveConfinedPdfPath(fileKey);
  if (!resolved) return false;
  try {
    ensurePdfsDir();
    fs.writeFileSync(resolved, buffer, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function getSafePdfPath(fileKey: string): string | null {
  const resolved = resolveConfinedPdfPath(fileKey);
  if (!resolved) return null;
  return fs.existsSync(resolved) ? resolved : null;
}

function deletePdfBuffer(fileKey: string): boolean {
  const resolved = resolveConfinedPdfPath(fileKey);
  if (!resolved) return false;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function cleanupStagedPdfs(maxAgeMs = 60 * 60 * 1000): number {
  let removed = 0;
  try {
    if (!fs.existsSync(PDFS_DIR)) return 0;
    const now = Date.now();
    for (const entry of fs.readdirSync(PDFS_DIR)) {
      if (!entry.startsWith('staged-') || !entry.endsWith('.pdf')) continue;
      const resolved = path.resolve(PDFS_DIR, entry);
      if (!resolved.startsWith(PDFS_DIR + path.sep)) continue;
      const stat = fs.statSync(resolved);
      if (now - stat.mtimeMs >= maxAgeMs) {
        fs.unlinkSync(resolved);
        removed++;
      }
    }
  } catch {
    // Non-fatal cleanup error
  }
  return removed;
}

function purgeNotificationResolutionsForCases(
  resolutions: Record<string, NotificationResolution>,
  caseIds: Set<string>
): { next: Record<string, NotificationResolution>; changed: boolean } {
  const next: Record<string, NotificationResolution> = {};
  let changed = false;
  for (const [key, value] of Object.entries(resolutions)) {
    const belongsToDeletedCase = Array.from(caseIds).some(
      (cid) =>
        key === `delay:${cid}` ||
        key.startsWith(`hearing:${cid}:`) ||
        key.startsWith(`compliance:${cid}:`) ||
        key.startsWith(`reporting:${cid}:`) ||
        key.startsWith(`cond-deadline:${cid}:`) ||
        key.startsWith(`cond-reporting:${cid}:`) ||
        key.startsWith(`task:${cid}:`)
    );
    if (belongsToDeletedCase) {
      changed = true;
    } else {
      next[key] = value;
    }
  }
  return { next, changed };
}

function sanitizeDownloadFilename(name: string): string {
  const base = path.basename(name).replace(/["\r\n\\]/g, '_').trim();
  return base || 'bail-order.pdf';
}

function loadThreshold(): number {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) as {
        delayThresholdDays?: unknown;
      };
      if (
        typeof parsed.delayThresholdDays === 'number' &&
        Number.isFinite(parsed.delayThresholdDays) &&
        parsed.delayThresholdDays >= 1
      ) {
        return Math.round(parsed.delayThresholdDays);
      }
    }
  } catch {
    // Fallback to default threshold
  }
  return 3;
}

function saveThreshold(days: number): void {
  try {
    ensureDataDir();
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ delayThresholdDays: days }, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
}

function loadCases(): BailCaseRecord[] {
  try {
    if (fs.existsSync(CASES_FILE)) {
      const raw = fs.readFileSync(CASES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as BailCaseRecord[];
      }
    }
  } catch {
    // Fallback to seed cases if store cannot be read
  }
  const seeded = createInitialSeedCases();
  saveCases(seeded);
  return seeded;
}

function saveCases(cases: BailCaseRecord[]): void {
  try {
    ensureDataDir();
    fs.writeFileSync(CASES_FILE, JSON.stringify(cases, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal if filesystem is read-only; in-memory state still works
  }
}

function loadNotificationResolutions(): Record<string, NotificationResolution> {
  try {
    if (fs.existsSync(NOTIFICATIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NOTIFICATIONS_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, NotificationResolution>;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return {};
}

function saveNotificationResolutions(resolutions: Record<string, NotificationResolution>): void {
  try {
    ensureDataDir();
    fs.writeFileSync(NOTIFICATIONS_FILE, JSON.stringify(resolutions, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal
  }
}

cleanupStagedPdfs();

let casesStore: BailCaseRecord[] = loadCases();
let delayThresholdDays: number = loadThreshold();
let notificationResolutionsStore: Record<string, NotificationResolution> =
  loadNotificationResolutions();

function getRoleFromRequest(req: Request): DemoRoleDefinition {
  const headerRole = req.header('x-demo-role') as DemoRoleId | undefined;
  const found = DEMO_ROLES.find((r) => r.id === headerRole);
  return found ?? DEMO_ROLES[0];
}

function isCaseEffectivelyDelayed(c: BailCaseRecord, threshold: number): boolean {
  if (c.currentStage === 'Release Confirmed' || c.bailDecision === 'Bail Rejected') return false;
  return c.isDelayed || c.daysElapsed > threshold;
}

function parseIsoDateOnlyMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const ms = Date.parse(`${match[1]}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

function computeDashboardMetrics(cases: BailCaseRecord[], threshold: number): DashboardMetrics {
  const totalCases = cases.length;
  const completedReleases = cases.filter((c) => c.currentStage === 'Release Confirmed').length;
  const rejectedCases = cases.filter((c) => c.bailDecision === 'Bail Rejected').length;
  const pendingCases = cases.filter(
    (c) => c.currentStage !== 'Release Confirmed' && c.bailDecision !== 'Bail Rejected'
  ).length;
  const delayedCases = cases.filter((c) => isCaseEffectivelyDelayed(c, threshold)).length;

  const avgTurnaroundDays =
    totalCases > 0
      ? Number((cases.reduce((acc, c) => acc + c.daysElapsed, 0) / totalCases).toFixed(1))
      : 0;

  const releaseDurations: number[] = [];
  for (const c of cases) {
    if (c.currentStage !== 'Release Confirmed') continue;
    const bailMs = parseIsoDateOnlyMs(c.bailGrantedDate);
    const releaseEntry = c.stageHistory.find((h) => h.stage === 'Release Confirmed');
    const releaseMs = parseIsoDateOnlyMs(releaseEntry?.updatedAt);
    if (bailMs !== null && releaseMs !== null) {
      const diffDays = Math.max(0, Math.round((releaseMs - bailMs) / 86400000));
      releaseDurations.push(diffDays);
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

  const delayedList = cases.filter((c) => isCaseEffectivelyDelayed(c, threshold));
  const reasonMap = new Map<string, number>();
  for (const item of delayedList) {
    const key =
      item.delayReason ?? `Pending Beyond ${threshold} Day${threshold === 1 ? '' : 's'} Threshold`;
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
    delayThresholdDays: threshold,
    avgTurnaroundDays,
    avgReleaseDays,
    releaseDurationSampleCount: releaseDurations.length,
    stageCounts,
    delayReasonCounts,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files (.pdf) are supported for bail order analysis.'));
    }
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.type('application/json').json({
      status: 'ok',
      prototype: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      geminiModel: GEMINI_MODEL,
    });
  });

  app.get('/api/privacy/summary', (_req: Request, res: Response) => {
    let storedPdfCount = 0;
    let storedPdfBytes = 0;
    try {
      if (fs.existsSync(PDFS_DIR)) {
        for (const entry of fs.readdirSync(PDFS_DIR)) {
          if (!entry.endsWith('.pdf')) continue;
          const resolved = path.resolve(PDFS_DIR, entry);
          if (!resolved.startsWith(PDFS_DIR + path.sep)) continue;
          storedPdfCount++;
          storedPdfBytes += fs.statSync(resolved).size;
        }
      }
    } catch {
      // Non-fatal
    }

    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      apiKeyExposedInFrontend: false,
      totalCases: casesStore.length,
      userCreatedCases: casesStore.filter(
        (c) => c.origin === 'bail-order-analyzer' || c.origin === 'manual-registration'
      ).length,
      storedPdfCount,
      storedPdfBytes,
      serverStorageMode: 'Local prototype filesystem (.data/) with 0600 file permissions',
      encryptionAtRest: false,
      dpdpComplianceClaimed: false,
    });
  });

  app.get('/api/cases', (_req: Request, res: Response) => {
    res.json({
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
      resolvedNotifications: notificationResolutionsStore,
    });
  });

  app.patch('/api/settings/threshold', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawDays = Number(body.delayThresholdDays);
    if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 90) {
      res.status(400).json({ error: 'Threshold must be between 1 and 90 days.' });
      return;
    }
    delayThresholdDays = Math.round(rawDays);
    saveThreshold(delayThresholdDays);
    res.json({
      delayThresholdDays,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.post('/api/cases/reset', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canCreateCases) {
      res.status(401).json({ error: `${role.label} is not authorized to reset demo cases.` });
      return;
    }
    try {
      if (fs.existsSync(PDFS_DIR)) {
        for (const entry of fs.readdirSync(PDFS_DIR)) {
          if (!entry.endsWith('.pdf')) continue;
          const resolved = path.resolve(PDFS_DIR, entry);
          if (resolved.startsWith(PDFS_DIR + path.sep)) {
            fs.unlinkSync(resolved);
          }
        }
      }
    } catch {
      // Non-fatal
    }
    casesStore = createInitialSeedCases();
    saveCases(casesStore);
    notificationResolutionsStore = {};
    saveNotificationResolutions(notificationResolutionsStore);
    res.json({
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
      resolvedNotifications: notificationResolutionsStore,
    });
  });

  app.post('/api/notifications/resolve', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot resolve or reopen notifications.`,
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const notificationId =
      typeof body.notificationId === 'string' ? body.notificationId.trim() : '';
    const resolved = body.resolved !== false;

    if (!notificationId || !SAFE_NOTIFICATION_ID_REGEX.test(notificationId)) {
      res.status(400).json({ error: 'Valid notificationId is required.' });
      return;
    }

    const next = { ...notificationResolutionsStore };
    if (resolved) {
      next[notificationId] = {
        id: notificationId,
        resolvedAt: new Date().toISOString(),
        resolvedBy: role.label,
      };
    } else {
      delete next[notificationId];
    }

    notificationResolutionsStore = next;
    saveNotificationResolutions(notificationResolutionsStore);

    res.json({
      resolvedNotifications: notificationResolutionsStore,
    });
  });

  app.post('/api/notifications/sync', (req: Request, res: Response) => {
    const body = req.body as { resolutions?: unknown };
    if (!body?.resolutions || typeof body.resolutions !== 'object' || Array.isArray(body.resolutions)) {
      res.status(400).json({ error: 'Invalid resolutions payload.' });
      return;
    }

    const next = { ...notificationResolutionsStore };
    let changed = false;

    for (const [key, val] of Object.entries(body.resolutions as Record<string, unknown>)) {
      if (!SAFE_NOTIFICATION_ID_REGEX.test(key)) continue;
      if (!val || typeof val !== 'object') continue;
      const candidate = val as NotificationResolution;
      if (typeof candidate.resolvedAt !== 'string') continue;
      if (!next[key]) {
        next[key] = {
          id: key,
          resolvedAt: candidate.resolvedAt,
          resolvedBy:
            typeof candidate.resolvedBy === 'string'
              ? candidate.resolvedBy
              : 'Legal Aid Counsel (Demo)',
        };
        changed = true;
      }
    }

    if (changed) {
      notificationResolutionsStore = next;
      saveNotificationResolutions(notificationResolutionsStore);
    }

    res.json({
      resolvedNotifications: notificationResolutionsStore,
    });
  });

  app.post('/api/cases/sync', (req: Request, res: Response) => {
    const body = req.body as { cases?: unknown };
    if (!Array.isArray(body?.cases)) {
      res.status(400).json({ error: 'Invalid sync payload: cases array required.' });
      return;
    }

    const byId = new Map(casesStore.map((c) => [c.id, c]));
    let changed = false;

    for (const item of body.cases) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as BailCaseRecord;
      if (typeof candidate.id !== 'string' || !SAFE_ID_REGEX.test(candidate.id)) continue;
      if (typeof candidate.caseNumber !== 'string' || typeof candidate.courtName !== 'string') continue;

      const existing = byId.get(candidate.id);
      if (!existing) {
        byId.set(candidate.id, candidate);
        changed = true;
      } else {
        const incomingTime = Date.parse(candidate.updatedAt || '') || 0;
        const existingTime = Date.parse(existing.updatedAt || '') || 0;
        if (incomingTime > existingTime) {
          byId.set(candidate.id, candidate);
          changed = true;
        }
      }
    }

    if (changed) {
      casesStore = Array.from(byId.values()).sort((a, b) => {
        const aIsUser = a.origin === 'bail-order-analyzer' || a.origin === 'manual-registration' ? 1 : 0;
        const bIsUser = b.origin === 'bail-order-analyzer' || b.origin === 'manual-registration' ? 1 : 0;
        if (aIsUser !== bIsUser) return bIsUser - aIsUser;
        return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);
      });
      saveCases(casesStore);
    }

    res.json({
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.post('/api/cases', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canCreateCases) {
      res.status(401).json({
        error: `${role.label} is not authorized to create new case records. Switch to Legal Aid Counsel or Court Clerk Liaison.`,
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const humanVerified = Boolean(body.humanVerified);
    const ABSENT_TEXT = 'Not specified in the uploaded order';
    const caseTitle = typeof body.caseTitle === 'string' ? body.caseTitle.trim() : '';
    const caseReference =
      typeof body.caseReference === 'string' && body.caseReference.trim()
        ? body.caseReference.trim()
        : '';
    const accusedName =
      typeof body.accusedName === 'string' && body.accusedName.trim()
        ? body.accusedName.trim()
        : humanVerified
        ? ABSENT_TEXT
        : '';
    const courtName =
      typeof body.courtName === 'string' && body.courtName.trim()
        ? body.courtName.trim()
        : humanVerified
        ? ABSENT_TEXT
        : '';
    const caseNumber =
      typeof body.caseNumber === 'string' && body.caseNumber.trim()
        ? body.caseNumber.trim()
        : humanVerified
        ? ABSENT_TEXT
        : '';
    const bailGrantedDate =
      typeof body.bailGrantedDate === 'string' && body.bailGrantedDate.trim()
        ? body.bailGrantedDate.trim()
        : humanVerified
        ? ABSENT_TEXT
        : new Date().toISOString().slice(0, 10);
    const bailType =
      typeof body.bailType === 'string' && body.bailType.trim()
        ? body.bailType.trim()
        : humanVerified
        ? ABSENT_TEXT
        : 'Regular Bail';
    const bailDecision =
      typeof body.bailDecision === 'string' && body.bailDecision.trim()
        ? body.bailDecision.trim()
        : 'Bail Granted';
    const suretySummary =
      typeof body.suretySummary === 'string' && body.suretySummary.trim()
        ? body.suretySummary.trim()
        : humanVerified
        ? ABSENT_TEXT
        : 'Pending manual verification of surety requirements.';
    const complianceReportingDates =
      typeof body.complianceReportingDates === 'string' && body.complianceReportingDates.trim()
        ? body.complianceReportingDates.trim()
        : null;
    const nextHearingDate =
      typeof body.nextHearingDate === 'string' && body.nextHearingDate.trim()
        ? body.nextHearingDate.trim()
        : null;
    const initialStageRaw = typeof body.currentStage === 'string' ? body.currentStage : 'Bail Granted';
    const currentStage: BailStage = BAIL_STAGES.includes(initialStageRaw as BailStage)
      ? (initialStageRaw as BailStage)
      : 'Bail Granted';

    const resolvedTitle = caseTitle || caseReference;
    if (!humanVerified && (!resolvedTitle || !courtName)) {
      res.status(400).json({ error: 'Case Reference / Title and Court Name are required.' });
      return;
    }

    const bailConditions = Array.isArray(body.bailConditions)
      ? body.bailConditions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const documentsRequired = Array.isArray(body.documentsRequired)
      ? body.documentsRequired.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const rawTasks = Array.isArray(body.pendingTasks) ? body.pendingTasks : [];

    const nowIso = new Date().toISOString();
    const timestampLabel = nowIso.slice(0, 16).replace('T', ' ');
    const newId = `case-${Date.now()}`;
    const generatedCaseNumber =
      caseNumber || (humanVerified ? ABSENT_TEXT : `FF-2026-${Math.floor(1100 + Math.random() * 899)}`);

    const parsedDateMs = parseIsoDateOnlyMs(bailGrantedDate);
    const daysElapsed =
      parsedDateMs === null
        ? 0
        : Math.max(0, Math.round((Date.now() - parsedDateMs) / (1000 * 60 * 60 * 24)));

    const isDelayed = Boolean(body.isDelayed);
    const delayReason =
      isDelayed && typeof body.delayReason === 'string' && body.delayReason.trim()
        ? body.delayReason.trim()
        : isDelayed
        ? 'Condition Clarification Required'
        : null;
    const delayNotes =
      isDelayed && typeof body.delayNotes === 'string' && body.delayNotes.trim()
        ? body.delayNotes.trim()
        : null;

    const sourceAnalysisFile =
      typeof body.sourceAnalysisFile === 'string' && body.sourceAnalysisFile.trim()
        ? body.sourceAnalysisFile.trim()
        : undefined;
    const verificationNote =
      typeof body.verificationNote === 'string' && body.verificationNote.trim()
        ? body.verificationNote.trim()
        : '';

    const stageDateLabel =
      parsedDateMs !== null ? bailGrantedDate : timestampLabel;
    const stageTimestamps: Partial<Record<BailStage, { at: string; by: string; note: string }>> = {};
    if (currentStage !== 'Bail Granted') {
      stageTimestamps['Bail Granted'] = {
        at: stageDateLabel,
        by: role.label,
        note:
          parsedDateMs !== null
            ? 'Bail order date recorded upon case registration.'
            : 'Order date not specified in the uploaded order.',
      };
    }
    stageTimestamps[currentStage] = {
      at: currentStage === 'Bail Granted' ? stageDateLabel : timestampLabel,
      by: role.label,
      note: humanVerified
        ? `Human-verified against bail order (${sourceAnalysisFile ?? 'uploaded PDF'}) by ${role.label}.${
            verificationNote ? ` ${verificationNote}` : ''
          }`
        : 'Fictional case record registered in FreedomFlow AI tracker.',
    };

    const stagedPdfId =
      typeof body.stagedPdfId === 'string' && SAFE_ID_REGEX.test(body.stagedPdfId.trim())
        ? body.stagedPdfId.trim()
        : null;
    let attachedPdfId: string | null = null;
    let attachedPdfSizeBytes: number | null =
      typeof body.sourcePdfSizeBytes === 'number' && Number.isFinite(body.sourcePdfSizeBytes)
        ? body.sourcePdfSizeBytes
        : null;

    if (stagedPdfId) {
      const stagedPath = getSafePdfPath(stagedPdfId);
      if (stagedPath) {
        try {
          const pdfBytes = fs.readFileSync(stagedPath);
          if (savePdfBuffer(newId, pdfBytes)) {
            attachedPdfId = newId;
            attachedPdfSizeBytes = pdfBytes.length;
            deletePdfBuffer(stagedPdfId);
          }
        } catch {
          // Non-fatal; browser IndexedDB also retains the uploaded PDF
        }
      }
    }

    const newRecord: BailCaseRecord = {
      id: newId,
      caseNumber: generatedCaseNumber,
      caseReference: caseReference || resolvedTitle || `Bail Order (${sourceAnalysisFile ?? newId})`,
      caseTitle: resolvedTitle || `Bail Order (${sourceAnalysisFile ?? newId})`,
      accusedName: accusedName || resolvedTitle || ABSENT_TEXT,
      courtName: courtName || ABSENT_TEXT,
      bailGrantedDate,
      bailType,
      bailDecision,
      currentStage,
      isDelayed,
      delayReason,
      delayNotes,
      daysElapsed,
      suretySummary,
      bailConditions,
      documentsRequired,
      complianceReportingDates,
      nextHearingDate,
      pendingTasks:
        rawTasks.length > 0
          ? rawTasks
              .filter((t): t is { title: string; reason?: string; requiresVerification?: boolean } =>
                Boolean(t && typeof t === 'object' && typeof (t as { title?: unknown }).title === 'string')
              )
              .map((t, index) => ({
                id: `${newId}-t-${index}`,
                title: t.title,
                reason: typeof t.reason === 'string' ? t.reason.trim() || null : null,
                completed: false,
                requiresVerification: Boolean(t.requiresVerification),
                assignedTo: role.label,
              }))
          : [
              {
                id: `${newId}-t-0`,
                title: 'Obtain certified signed bail order copy',
                reason: 'Required prior to filing surety packet before trial clerk.',
                completed: currentStage !== 'Bail Granted',
                requiresVerification: true,
                assignedTo: 'Legal Aid Counsel (Demo)',
              },
            ],
      stageHistory: buildStageHistory(currentStage, stageTimestamps),
      sourceAnalysisId: sourceAnalysisFile,
      sourcePdfId: attachedPdfId,
      sourcePdfName: sourceAnalysisFile ?? null,
      sourcePdfSizeBytes: attachedPdfSizeBytes,
      origin: humanVerified ? 'bail-order-analyzer' : 'manual-registration',
      humanVerifiedAt: humanVerified ? nowIso : undefined,
      humanVerifiedBy: humanVerified ? role.label : undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    casesStore = [newRecord, ...casesStore];
    saveCases(casesStore);
    res.status(201).json({
      caseRecord: newRecord,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.post('/api/cases/:id/pdf', (req: Request, res: Response) => {
    const caseId = req.params.id;
    if (!SAFE_ID_REGEX.test(caseId)) {
      res.status(400).json({ error: 'Invalid case identifier.' });
      return;
    }
    const idx = casesStore.findIndex((c) => c.id === caseId);
    if (idx === -1) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    upload.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr || !req.file) {
        const msg =
          uploadErr instanceof Error ? uploadErr.message : 'Valid PDF file is required.';
        res.status(400).json({ error: msg });
        return;
      }
      const headerPreview = req.file.buffer.subarray(0, 1024).toString('latin1');
      if (!headerPreview.includes('%PDF-')) {
        res.status(400).json({ error: 'Uploaded file is not a valid PDF.' });
        return;
      }
      if (!savePdfBuffer(caseId, req.file.buffer)) {
        res.status(500).json({ error: 'Unable to store PDF document on server.' });
        return;
      }

      const updated: BailCaseRecord = {
        ...casesStore[idx],
        sourcePdfId: caseId,
        sourcePdfName: casesStore[idx].sourcePdfName || sanitizeDownloadFilename(req.file.originalname),
        sourcePdfSizeBytes: req.file.buffer.length,
        updatedAt: new Date().toISOString(),
      };
      casesStore = casesStore.map((c, i) => (i === idx ? updated : c));
      saveCases(casesStore);

      res.json({
        caseRecord: updated,
        cases: casesStore,
        metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
      });
    });
  });

  app.get('/api/cases/:id/pdf', (req: Request, res: Response) => {
    const caseId = req.params.id;
    if (!SAFE_ID_REGEX.test(caseId)) {
      res.status(400).json({ error: 'Invalid case identifier.' });
      return;
    }
    const foundCase = casesStore.find((c) => c.id === caseId);
    const pdfKey = foundCase?.sourcePdfId && SAFE_ID_REGEX.test(foundCase.sourcePdfId)
      ? foundCase.sourcePdfId
      : caseId;
    const pdfPath = getSafePdfPath(pdfKey);
    if (!pdfPath) {
      res.status(404).json({ error: 'No stored PDF found for this case.' });
      return;
    }
    const downloadName = sanitizeDownloadFilename(
      foundCase?.sourcePdfName || foundCase?.sourceAnalysisId || `${caseId}.pdf`
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${downloadName}"`);
    res.sendFile(pdfPath);
  });

  app.delete('/api/cases/:id/pdf', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot delete uploaded documents.`,
      });
      return;
    }

    const caseId = req.params.id;
    if (!SAFE_ID_REGEX.test(caseId)) {
      res.status(400).json({ error: 'Invalid case identifier.' });
      return;
    }

    const idx = casesStore.findIndex((c) => c.id === caseId);
    if (idx === -1) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    const existing = casesStore[idx];
    deletePdfBuffer(caseId);
    if (existing.sourcePdfId && existing.sourcePdfId !== caseId) {
      deletePdfBuffer(existing.sourcePdfId);
    }

    const updatedCase: BailCaseRecord = {
      ...existing,
      sourcePdfId: null,
      sourcePdfName: null,
      sourcePdfSizeBytes: null,
      sourceAnalysisId: undefined,
      updatedAt: new Date().toISOString(),
    };

    casesStore = casesStore.map((c, i) => (i === idx ? updatedCase : c));
    saveCases(casesStore);

    res.json({
      deletedPdfForCaseId: caseId,
      caseRecord: updatedCase,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.delete('/api/cases/:id', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot delete case records.`,
      });
      return;
    }

    const caseId = req.params.id;
    if (!SAFE_ID_REGEX.test(caseId)) {
      res.status(400).json({ error: 'Invalid case identifier.' });
      return;
    }

    const existing = casesStore.find((c) => c.id === caseId);
    if (!existing) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    deletePdfBuffer(caseId);
    if (existing.sourcePdfId && existing.sourcePdfId !== caseId) {
      deletePdfBuffer(existing.sourcePdfId);
    }

    casesStore = casesStore.filter((c) => c.id !== caseId);
    saveCases(casesStore);

    const { next: nextResolutions, changed } = purgeNotificationResolutionsForCases(
      notificationResolutionsStore,
      new Set([caseId])
    );
    if (changed) {
      notificationResolutionsStore = nextResolutions;
      saveNotificationResolutions(notificationResolutionsStore);
    }

    res.json({
      deletedCaseId: caseId,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
      resolvedNotifications: notificationResolutionsStore,
    });
  });

  app.delete('/api/privacy/user-data', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot delete stored case data.`,
      });
      return;
    }

    const scope = req.query.scope === 'all' ? 'all' : 'uploaded';
    const casesToRemove =
      scope === 'all'
        ? casesStore
        : casesStore.filter(
            (c) =>
              c.origin === 'bail-order-analyzer' ||
              c.origin === 'manual-registration' ||
              Boolean(c.sourcePdfId)
          );

    const removedIds = new Set(casesToRemove.map((c) => c.id));
    for (const record of casesToRemove) {
      deletePdfBuffer(record.id);
      if (record.sourcePdfId) {
        deletePdfBuffer(record.sourcePdfId);
      }
    }
    cleanupStagedPdfs(0);

    casesStore = casesStore.filter((c) => !removedIds.has(c.id));
    saveCases(casesStore);

    const { next: nextResolutions, changed } = purgeNotificationResolutionsForCases(
      notificationResolutionsStore,
      removedIds
    );
    if (changed) {
      notificationResolutionsStore = nextResolutions;
      saveNotificationResolutions(notificationResolutionsStore);
    }

    res.json({
      removedCount: removedIds.size,
      removedCaseIds: Array.from(removedIds),
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
      resolvedNotifications: notificationResolutionsStore,
    });
  });

  app.get('/api/staged-pdfs/:id', (req: Request, res: Response) => {
    const stagedId = req.params.id;
    const pdfPath = getSafePdfPath(stagedId);
    if (!pdfPath) {
      res.status(404).json({ error: 'Staged PDF not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="bail-order.pdf"');
    res.sendFile(pdfPath);
  });

  app.delete('/api/staged-pdfs/:id', (req: Request, res: Response) => {
    const stagedId = req.params.id;
    if (!SAFE_ID_REGEX.test(stagedId) || !stagedId.startsWith('staged-')) {
      res.status(400).json({ error: 'Invalid staged PDF identifier.' });
      return;
    }
    const deleted = deletePdfBuffer(stagedId);
    res.json({ deleted, stagedPdfId: stagedId });
  });

  app.patch('/api/cases/:id', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot edit case details.`,
      });
      return;
    }

    const caseId = req.params.id;
    if (!SAFE_ID_REGEX.test(caseId)) {
      res.status(400).json({ error: 'Invalid case identifier.' });
      return;
    }

    const idx = casesStore.findIndex((c) => c.id === caseId);
    if (idx === -1) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    const existing = casesStore[idx];
    const body = req.body as Record<string, unknown>;
    const ABSENT_TEXT = 'Not specified in the uploaded order';

    const nextCaseNumber =
      typeof body.caseNumber === 'string' && body.caseNumber.trim()
        ? body.caseNumber.trim()
        : existing.caseNumber;
    const nextCaseReference =
      typeof body.caseReference === 'string' && body.caseReference.trim()
        ? body.caseReference.trim()
        : existing.caseReference || existing.caseTitle;
    const nextCaseTitle =
      typeof body.caseTitle === 'string' && body.caseTitle.trim()
        ? body.caseTitle.trim()
        : nextCaseReference;
    const nextAccusedName =
      typeof body.accusedName === 'string'
        ? body.accusedName.trim() || ABSENT_TEXT
        : existing.accusedName;
    const nextCourtName =
      typeof body.courtName === 'string' && body.courtName.trim()
        ? body.courtName.trim()
        : existing.courtName;
    const nextBailGrantedDate =
      typeof body.bailGrantedDate === 'string'
        ? body.bailGrantedDate.trim() || ABSENT_TEXT
        : existing.bailGrantedDate;
    const nextBailType =
      typeof body.bailType === 'string' && body.bailType.trim()
        ? body.bailType.trim()
        : existing.bailType;
    const nextBailDecision =
      typeof body.bailDecision === 'string' && body.bailDecision.trim()
        ? body.bailDecision.trim()
        : existing.bailDecision || 'Bail Granted';
    const nextSuretySummary =
      typeof body.suretySummary === 'string'
        ? body.suretySummary.trim() || ABSENT_TEXT
        : existing.suretySummary;
    const nextComplianceReportingDates =
      body.complianceReportingDates === null
        ? null
        : typeof body.complianceReportingDates === 'string'
        ? body.complianceReportingDates.trim() || null
        : existing.complianceReportingDates ?? null;
    const nextHearingDate =
      body.nextHearingDate === null
        ? null
        : typeof body.nextHearingDate === 'string'
        ? body.nextHearingDate.trim() || null
        : existing.nextHearingDate ?? null;

    const nextBailConditions = Array.isArray(body.bailConditions)
      ? body.bailConditions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim())
      : existing.bailConditions;
    const nextDocumentsRequired = Array.isArray(body.documentsRequired)
      ? body.documentsRequired.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim())
      : existing.documentsRequired;

    if (!nextCaseNumber || !nextCaseReference || !nextCourtName) {
      res.status(400).json({ error: 'Case Number, Case Reference, and Court Name are required.' });
      return;
    }

    const parsedDateMs = parseIsoDateOnlyMs(nextBailGrantedDate);
    const recomputedDaysElapsed =
      nextBailGrantedDate === existing.bailGrantedDate
        ? existing.daysElapsed
        : parsedDateMs === null
        ? 0
        : Math.max(0, Math.round((Date.now() - parsedDateMs) / (1000 * 60 * 60 * 24)));

    const changedFields = new Set<string>(existing.userEditedFields ?? []);
    if (nextCaseNumber !== existing.caseNumber) changedFields.add('caseNumber');
    if (nextCaseReference !== (existing.caseReference || existing.caseTitle)) {
      changedFields.add('caseReference');
    }
    if (nextAccusedName !== existing.accusedName) changedFields.add('accusedName');
    if (nextCourtName !== existing.courtName) changedFields.add('courtName');
    if (nextBailGrantedDate !== existing.bailGrantedDate) changedFields.add('bailGrantedDate');
    if (nextBailType !== existing.bailType) changedFields.add('bailType');
    if (nextBailDecision !== (existing.bailDecision || 'Bail Granted')) {
      changedFields.add('bailDecision');
    }
    if (nextSuretySummary !== existing.suretySummary) changedFields.add('suretySummary');
    if ((nextComplianceReportingDates ?? null) !== (existing.complianceReportingDates ?? null)) {
      changedFields.add('complianceReportingDates');
    }
    if ((nextHearingDate ?? null) !== (existing.nextHearingDate ?? null)) {
      changedFields.add('nextHearingDate');
    }
    if (JSON.stringify(nextBailConditions) !== JSON.stringify(existing.bailConditions)) {
      changedFields.add('bailConditions');
    }
    if (JSON.stringify(nextDocumentsRequired) !== JSON.stringify(existing.documentsRequired)) {
      changedFields.add('documentsRequired');
    }

    const nowIso = new Date().toISOString();
    const updatedCase: BailCaseRecord = {
      ...existing,
      caseNumber: nextCaseNumber,
      caseReference: nextCaseReference,
      caseTitle: nextCaseTitle,
      accusedName: nextAccusedName,
      courtName: nextCourtName,
      bailGrantedDate: nextBailGrantedDate,
      bailType: nextBailType,
      bailDecision: nextBailDecision,
      daysElapsed: recomputedDaysElapsed,
      suretySummary: nextSuretySummary,
      complianceReportingDates: nextComplianceReportingDates,
      nextHearingDate: nextHearingDate,
      bailConditions: nextBailConditions,
      documentsRequired: nextDocumentsRequired,
      userEditedFields: Array.from(changedFields),
      lastEditedAt: changedFields.size > (existing.userEditedFields?.length ?? 0) ? nowIso : existing.lastEditedAt ?? nowIso,
      lastEditedBy: role.label,
      updatedAt: nowIso,
    };

    casesStore = casesStore.map((c, i) => (i === idx ? updatedCase : c));
    saveCases(casesStore);

    res.json({
      caseRecord: updatedCase,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.patch('/api/cases/:id/stage', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    const caseId = req.params.id;
    const body = req.body as Record<string, unknown>;
    const targetStage = body.stage as BailStage;
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    const stageDate =
      typeof body.stageDate === 'string' && body.stageDate.trim() ? body.stageDate.trim() : '';

    if (!BAIL_STAGES.includes(targetStage)) {
      res.status(400).json({ error: 'Invalid bail release stage specified.' });
      return;
    }

    if (!role.allowedStages.includes(targetStage)) {
      res.status(401).json({
        error: `${role.label} is not authorized to update stage "${targetStage}".`,
      });
      return;
    }

    const idx = casesStore.findIndex((c) => c.id === caseId);
    if (idx === -1) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    const existing = casesStore[idx];
    const targetIdx = BAIL_STAGES.indexOf(targetStage);
    const nowIso = new Date().toISOString();
    const timestampLabel = stageDate || nowIso.slice(0, 16).replace('T', ' ');

    const updatedHistory = existing.stageHistory.map((entry, entryIdx) => {
      if (entryIdx < targetIdx || (targetStage === 'Release Confirmed' && entryIdx === targetIdx)) {
        return {
          ...entry,
          status: 'completed' as const,
          updatedAt: entryIdx === targetIdx ? timestampLabel : entry.updatedAt ?? timestampLabel,
          updatedByRole: entryIdx === targetIdx ? role.label : entry.updatedByRole ?? role.label,
          note:
            entryIdx === targetIdx && note
              ? note
              : entry.note ?? `Marked completed by ${role.label}.`,
        };
      }
      if (entryIdx === targetIdx) {
        return {
          ...entry,
          status: 'current' as const,
          updatedAt: timestampLabel,
          updatedByRole: role.label,
          note: note || `Stage updated to ${targetStage} by ${role.label}.`,
        };
      }
      return {
        ...entry,
        status: 'pending' as const,
      };
    });

    const clearDelayOnRelease = targetStage === 'Release Confirmed';
    const updatedCase: BailCaseRecord = {
      ...existing,
      currentStage: targetStage,
      isDelayed: clearDelayOnRelease ? false : existing.isDelayed,
      delayReason: clearDelayOnRelease ? null : existing.delayReason,
      delayNotes: clearDelayOnRelease ? null : existing.delayNotes,
      stageHistory: updatedHistory,
      updatedAt: nowIso,
    };

    casesStore = casesStore.map((c, i) => (i === idx ? updatedCase : c));
    saveCases(casesStore);

    res.json({
      caseRecord: updatedCase,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.patch('/api/cases/:id/delay', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot update delay status.`,
      });
      return;
    }

    const caseId = req.params.id;
    const idx = casesStore.findIndex((c) => c.id === caseId);
    if (idx === -1) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const isDelayed = Boolean(body.isDelayed);
    const delayReason =
      isDelayed && typeof body.delayReason === 'string' && body.delayReason.trim()
        ? body.delayReason.trim()
        : null;
    const delayNotes =
      isDelayed && typeof body.delayNotes === 'string' && body.delayNotes.trim()
        ? body.delayNotes.trim()
        : null;

    const updatedCase: BailCaseRecord = {
      ...casesStore[idx],
      isDelayed,
      delayReason,
      delayNotes,
      updatedAt: new Date().toISOString(),
    };

    casesStore = casesStore.map((c, i) => (i === idx ? updatedCase : c));
    saveCases(casesStore);

    res.json({
      caseRecord: updatedCase,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.patch('/api/cases/:id/tasks', (req: Request, res: Response) => {
    const role = getRoleFromRequest(req);
    if (!role.canManageTasksAndDelays) {
      res.status(401).json({
        error: `${role.label} is read-only and cannot update pending tasks.`,
      });
      return;
    }

    const caseId = req.params.id;
    const idx = casesStore.findIndex((c) => c.id === caseId);
    if (idx === -1) {
      res.status(404).json({ error: 'Case record not found.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const existing = casesStore[idx];
    let updatedTasks = [...existing.pendingTasks];

    if (typeof body.toggleTaskId === 'string') {
      updatedTasks = updatedTasks.map((t) =>
        t.id === body.toggleTaskId ? { ...t, completed: !t.completed } : t
      );
    } else if (typeof body.updateTaskId === 'string') {
      const nextReason = typeof body.reason === 'string' ? body.reason.trim() || null : null;
      updatedTasks = updatedTasks.map((t) =>
        t.id === body.updateTaskId ? { ...t, reason: nextReason } : t
      );
    } else if (typeof body.newTaskTitle === 'string' && body.newTaskTitle.trim()) {
      const newReason =
        typeof body.newTaskReason === 'string' && body.newTaskReason.trim()
          ? body.newTaskReason.trim()
          : null;
      updatedTasks.push({
        id: `${caseId}-t-${Date.now()}`,
        title: body.newTaskTitle.trim(),
        reason: newReason,
        completed: false,
        requiresVerification: Boolean(body.requiresVerification),
        assignedTo: role.label,
      });
    } else {
      res.status(400).json({ error: 'Provide toggleTaskId, updateTaskId, or newTaskTitle.' });
      return;
    }

    const updatedCase: BailCaseRecord = {
      ...existing,
      pendingTasks: updatedTasks,
      updatedAt: new Date().toISOString(),
    };

    casesStore = casesStore.map((c, i) => (i === idx ? updatedCase : c));
    saveCases(casesStore);

    res.json({
      caseRecord: updatedCase,
      cases: casesStore,
      metrics: computeDashboardMetrics(casesStore, delayThresholdDays),
    });
  });

  app.get('/api/sample-pdfs/:id', async (req: Request, res: Response) => {
    const sampleId = req.params.id;
    if (sampleId !== 'complete' && sampleId !== 'ambiguous') {
      res.status(400).json({ error: 'Invalid sample PDF identifier.' });
      return;
    }
    try {
      const { buffer, fileName } = await generateSampleBailOrderPdf(sampleId as SamplePdfId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(Buffer.from(buffer));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate sample PDF.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/analyze-bail-order', (req: Request, res: Response) => {
    res.type('application/json');
    const reqStartMs = Date.now();
    console.info(
      `[POST /api/analyze-bail-order] Incoming request content-type="${req.header('content-type') || 'none'}"`
    );

    upload.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        console.warn('[POST /api/analyze-bail-order] Upload error:', uploadErr);
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).type('application/json').json({
            error: 'PDF file exceeds the 10 MB upload limit. Please upload a smaller PDF.',
          });
          return;
        }
        const msg =
          uploadErr instanceof Error ? uploadErr.message : 'Invalid file upload.';
        res.status(400).type('application/json').json({ error: msg });
        return;
      }

      try {
        let pdfBuffer: Buffer;
        let fileName: string;

        if (req.file) {
          pdfBuffer = req.file.buffer;
          fileName = req.file.originalname;
          console.info(
            `[POST /api/analyze-bail-order] Received PDF upload size=${pdfBuffer?.length ?? 0} mimetype="${req.file.mimetype}"`
          );
          if (!pdfBuffer || pdfBuffer.length === 0) {
            res.status(400).type('application/json').json({
              error: 'The uploaded PDF file is empty (0 bytes). Please choose a valid PDF bail order.',
            });
            return;
          }
          const headerPreview = pdfBuffer.subarray(0, 1024).toString('latin1');
          if (!headerPreview.includes('%PDF-')) {
            res.status(400).type('application/json').json({
              error: 'The uploaded file does not appear to be a valid PDF document.',
            });
            return;
          }
        } else if (
          req.body &&
          (req.body.sampleId === 'complete' || req.body.sampleId === 'ambiguous')
        ) {
          console.info(
            `[POST /api/analyze-bail-order] Generating sample PDF id="${req.body.sampleId}"`
          );
          const generated = await generateSampleBailOrderPdf(req.body.sampleId as SamplePdfId);
          pdfBuffer = Buffer.from(generated.buffer);
          fileName = generated.fileName;
        } else {
          res.status(400).type('application/json').json({
            error: 'Please upload a PDF bail order file or select a sample fictional PDF.',
          });
          return;
        }

        cleanupStagedPdfs();
        const analysis = await analyzeBailOrderPdf(pdfBuffer, fileName);
        const stagedPdfId = `staged-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const stagedSaved = savePdfBuffer(stagedPdfId, pdfBuffer);
        console.info(
          `[POST /api/analyze-bail-order] Success duration=${Date.now() - reqStartMs}ms stagedPdf=${stagedSaved ? 'stored' : 'none'}`
        );
        res.status(200).type('application/json').json({
          analysis,
          stagedPdfId: stagedSaved ? stagedPdfId : null,
          pdfSizeBytes: pdfBuffer.length,
        });
      } catch (err) {
        const isBailErr = err instanceof BailAnalysisError;
        const safeHttpStatus = isBailErr
          ? [403, 502, 503, 504].includes(err.httpStatus)
            ? 500
            : err.httpStatus
          : 500;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to analyze PDF bail order with Gemini AI.';

        console.error(
          `[POST /api/analyze-bail-order] Failed after ${Date.now() - reqStartMs}ms (http=${safeHttpStatus}, code=${isBailErr ? err.code : 'INTERNAL'}, upstreamStatus=${isBailErr ? err.upstreamStatus ?? 'none' : 'none'}, model=${GEMINI_MODEL}): ${message}`
        );

        if (!res.headersSent) {
          res.status(safeHttpStatus).type('application/json').json({
            error: message,
            code: isBailErr ? err.code : 'INTERNAL',
            upstreamStatus: isBailErr ? err.upstreamStatus : null,
            model: GEMINI_MODEL,
          });
        }
      }
    });
  });

  app.use('/api', (req: Request, res: Response) => {
    res.status(404).type('application/json').json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.originalUrl.startsWith('/api') || req.path.startsWith('/api')) {
      console.error(`[API Error] ${req.method} ${req.originalUrl}:`, err);
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      if (!res.headersSent) {
        res.status(500).type('application/json').json({ error: message });
      }
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `FreedomFlow AI server running on http://0.0.0.0:${PORT} (mode=${isProd ? 'production' : 'development'}, geminiConfigured=${Boolean(process.env.GEMINI_API_KEY)})`
    );
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[FreedomFlow Server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[FreedomFlow Server] Uncaught exception:', err);
});

startServer().catch((err) => {
  console.error('Failed to start FreedomFlow AI server:', err);
  process.exit(1);
});
