export const BAIL_STAGES = [
  'Bail Granted',
  'Order Received',
  'Documents Submitted',
  'Surety Verification Pending',
  'Surety Verified',
  'Release Confirmed',
] as const;

export type BailStage = (typeof BAIL_STAGES)[number];

export const DELAY_REASONS = [
  'Certified Order Copy Awaited',
  'Surety Address / Solvency Verification Delay',
  'Incomplete Identity / Tax Documents',
  'Prison Warrant Transmission Lag',
  'Condition Clarification Required',
  'Outstation Surety Verification Delay',
] as const;

export type DelayReason = (typeof DELAY_REASONS)[number];

export type DemoRoleId =
  | 'legal_aid_counsel'
  | 'court_clerk'
  | 'surety_verifier'
  | 'observer';

export interface DemoRoleDefinition {
  id: DemoRoleId;
  label: string;
  description: string;
  canCreateCases: boolean;
  allowedStages: BailStage[];
  canManageTasksAndDelays: boolean;
}

export const DEMO_ROLES: DemoRoleDefinition[] = [
  {
    id: 'legal_aid_counsel',
    label: 'Legal Aid Counsel (Demo)',
    description: 'Full access to create fictional cases, update all 6 release stages, manage tasks, and log delays.',
    canCreateCases: true,
    allowedStages: [...BAIL_STAGES],
    canManageTasksAndDelays: true,
  },
  {
    id: 'court_clerk',
    label: 'Court Clerk Liaison (Demo)',
    description: 'Authorized for Bail Granted, Order Received, and Release Confirmed stages plus delay logging.',
    canCreateCases: true,
    allowedStages: ['Bail Granted', 'Order Received', 'Release Confirmed'],
    canManageTasksAndDelays: true,
  },
  {
    id: 'surety_verifier',
    label: 'Surety Verifier (Demo)',
    description: 'Authorized for Documents Submitted, Surety Verification Pending, Surety Verified, and Release Confirmed.',
    canCreateCases: false,
    allowedStages: [
      'Documents Submitted',
      'Surety Verification Pending',
      'Surety Verified',
      'Release Confirmed',
    ],
    canManageTasksAndDelays: true,
  },
  {
    id: 'observer',
    label: 'Read-Only Observer (Demo)',
    description: 'View-only access across analyzer, release tracker, and monitoring dashboard.',
    canCreateCases: false,
    allowedStages: [],
    canManageTasksAndDelays: false,
  },
];

export interface ExtractedCondition {
  condition: string;
  needsVerification: boolean;
  verificationReason: string | null;
}

export interface ExtractedDocument {
  document: string;
  details: string | null;
  needsVerification: boolean;
  verificationReason: string | null;
}

export interface ManualVerificationItem {
  field: string;
  issue: string;
  reason: string;
  severity: 'high' | 'medium';
}

export interface ExtractedAdditionalStep {
  step: string;
  needsVerification: boolean;
  verificationReason: string | null;
}

export interface BailOrderAnalysis {
  fileName: string;
  analyzedAt: string;
  extractionMethod: 'pdf-text' | 'multimodal-pdf';
  extractedTextCharCount: number;
  extractedTextPreview: string | null;
  caseTitle: string | null;
  accusedName: string | null;
  courtName: string | null;
  caseNumber: string | null;
  orderDate: string | null;
  bailType: string | null;
  bailGranted: string | null;
  bailConditions: ExtractedCondition[];
  personalBondRequirements: {
    summary: string | null;
    amount: string | null;
    needsVerification: boolean;
    verificationReason: string | null;
  };
  suretyRequirements: {
    summary: string | null;
    suretyCount: string | null;
    bondAmount: string | null;
    localSuretyRequired: string | null;
    needsVerification: boolean;
    verificationReason: string | null;
  };
  documentsRequired: ExtractedDocument[];
  additionalStepsBeforeRelease: ExtractedAdditionalStep[];
  complianceReportingDates: string | null;
  nextHearingDate: string | null;
  manualVerificationItems: ManualVerificationItem[];
  missingFields: string[];
  rawExtractionNotes: string | null;
}

export interface StageHistoryEntry {
  stage: BailStage;
  status: 'completed' | 'current' | 'pending';
  updatedAt: string | null;
  updatedByRole: string | null;
  note: string | null;
}

export interface PendingTask {
  id: string;
  title: string;
  reason?: string | null;
  completed: boolean;
  requiresVerification: boolean;
  assignedTo: string;
}

export interface BailCaseRecord {
  id: string;
  caseNumber: string;
  caseReference?: string;
  caseTitle: string;
  accusedName: string;
  courtName: string;
  bailGrantedDate: string;
  bailType: string;
  bailDecision?: string;
  currentStage: BailStage;
  isDelayed: boolean;
  delayReason: DelayReason | string | null;
  delayNotes: string | null;
  daysElapsed: number;
  suretySummary: string;
  bailConditions: string[];
  documentsRequired: string[];
  complianceReportingDates?: string | null;
  nextHearingDate?: string | null;
  pendingTasks: PendingTask[];
  stageHistory: StageHistoryEntry[];
  sourceAnalysisId?: string;
  sourcePdfId?: string | null;
  sourcePdfName?: string | null;
  sourcePdfSizeBytes?: number | null;
  origin?: 'bail-order-analyzer' | 'manual-registration' | 'sample';
  humanVerifiedAt?: string;
  humanVerifiedBy?: string;
  userEditedFields?: string[];
  lastEditedAt?: string;
  lastEditedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerifiedBailOrderPayload {
  caseNumber: string;
  caseReference: string;
  accusedName: string;
  courtName: string;
  bailGrantedDate: string;
  bailType: string;
  bailDecision: string;
  currentStage: BailStage;
  suretySummary: string;
  bailConditions: string[];
  documentsRequired: string[];
  additionalSteps: string[];
  complianceReportingDates: string | null;
  nextHearingDate: string | null;
  isDelayed: boolean;
  delayReason?: string;
  delayNotes?: string;
  sourceAnalysisFile: string;
  stagedPdfId?: string | null;
  sourcePdfSizeBytes?: number | null;
  verificationNote: string;
}

export interface DashboardMetrics {
  totalCases: number;
  completedReleases: number;
  pendingCases: number;
  delayedCases: number;
  rejectedCases?: number;
  delayThresholdDays: number;
  avgTurnaroundDays: number;
  avgReleaseDays: number | null;
  releaseDurationSampleCount: number;
  stageCounts: { stage: BailStage; count: number }[];
  delayReasonCounts: { reason: string; count: number; percentage: number }[];
}

export type NotificationCategory = 'Urgent' | 'Upcoming' | 'Pending' | 'Completed';

export type NotificationSourceType =
  | 'compliance_deadline'
  | 'reporting_requirement'
  | 'hearing_date'
  | 'pending_task'
  | 'delayed_release';

export interface NotificationResolution {
  id: string;
  resolvedAt: string;
  resolvedBy: string;
}

export interface SmartNotification {
  id: string;
  caseId: string;
  caseNumber: string;
  caseTitle: string;
  courtName: string;
  sourceType: NotificationSourceType;
  category: NotificationCategory;
  title: string;
  reason: string;
  dueDate: string | null;
  daysUntilDue: number | null;
  taskId?: string;
  resolved: boolean;
  resolvedAt: string | null;
  resolvedBy: string | null;
  autoCompletedReason: string | null;
}

