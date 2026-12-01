import {
  BAIL_STAGES,
  type BailCaseRecord,
  type BailStage,
  type StageHistoryEntry,
} from '../../src/types/bail.ts';

export function buildStageHistory(
  currentStage: BailStage,
  timestamps: Partial<Record<BailStage, { at: string; by: string; note: string }>>
): StageHistoryEntry[] {
  const currentIndex = BAIL_STAGES.indexOf(currentStage);
  return BAIL_STAGES.map((stage, idx) => {
    const info = timestamps[stage];
    if (idx < currentIndex || (currentStage === 'Release Confirmed' && idx === currentIndex)) {
      return {
        stage,
        status: 'completed',
        updatedAt: info?.at ?? null,
        updatedByRole: info?.by ?? 'Legal Aid Counsel (Demo)',
        note: info?.note ?? null,
      };
    }
    if (idx === currentIndex) {
      return {
        stage,
        status: 'current',
        updatedAt: info?.at ?? null,
        updatedByRole: info?.by ?? 'Legal Aid Counsel (Demo)',
        note: info?.note ?? null,
      };
    }
    return {
      stage,
      status: 'pending',
      updatedAt: null,
      updatedByRole: null,
      note: null,
    };
  });
}

export function createInitialSeedCases(): BailCaseRecord[] {
  return [
    {
      id: 'case-1041',
      origin: 'sample',
      caseNumber: 'FF-2026-1041',
      caseReference: 'Sessions Bail App. 1041/2026 — State vs. Rohan Deshmukh (Fictional)',
      caseTitle: 'State vs. Rohan Deshmukh (Fictional)',
      accusedName: 'Rohan Deshmukh (Fictional)',
      courtName: 'Sessions Court, District North (Fictional Bench)',
      bailGrantedDate: '2026-11-17',
      bailType: 'Regular Bail',
      currentStage: 'Surety Verification Pending',
      isDelayed: true,
      delayReason: 'Surety Address / Solvency Verification Delay',
      delayNotes:
        'Local surety land revenue record awaiting tehsil counter-signature. Legal aid follow-up reminder logged.',
      daysElapsed: 9,
      suretySummary: '2 local sureties of INR 30,000 each with verified immovable property solvency.',
      bailConditions: [
        'Execute personal bond of INR 30,000 with two local solvent sureties.',
        'Appear before the Trial Court on all scheduled hearing dates.',
        'Do not leave the district jurisdiction without prior written permission.',
      ],
      documentsRequired: [
        'Certified copy of Bail Order dated 17 Nov 2026',
        'Government photo ID and address proof for both sureties',
        'Solvency certificate / land revenue extract (Form 7/12)',
        'Two passport photographs of each surety',
      ],
      pendingTasks: [
        {
          id: 't-1041-1',
          title: 'Obtain tehsil solvency endorsement for Surety #1',
          reason: 'Tehsil revenue office requested updated land extract verification.',
          completed: false,
          requiresVerification: true,
          assignedTo: 'Surety Verifier (Demo)',
        },
        {
          id: 't-1041-2',
          title: 'Verify updated utility bill address match for Surety #2',
          reason: 'Completed during document intake.',
          completed: true,
          requiresVerification: false,
          assignedTo: 'Legal Aid Counsel (Demo)',
        },
        {
          id: 't-1041-3',
          title: 'Prepare release warrant forwarding memo for clerk desk',
          reason: 'Blocked until Surety #1 solvency verification finishes.',
          completed: false,
          requiresVerification: false,
          assignedTo: 'Court Clerk Liaison (Demo)',
        },
      ],
      stageHistory: buildStageHistory('Surety Verification Pending', {
        'Bail Granted': {
          at: '2026-11-17 14:30',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Regular bail granted subject to two local solvent sureties.',
        },
        'Order Received': {
          at: '2026-11-18 11:15',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Certified bail order obtained from court copying branch.',
        },
        'Documents Submitted': {
          at: '2026-11-19 16:00',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Bail bonds and surety ID packets filed before Magistrate clerk.',
        },
        'Surety Verification Pending': {
          at: '2026-11-20 10:45',
          by: 'Surety Verifier (Demo)',
          note: 'Surety #2 cleared; Surety #1 solvency verification delayed at tehsil office.',
        },
      }),
      createdAt: '2026-11-17T09:00:00Z',
      updatedAt: '2026-11-25T11:20:00Z',
    },
    {
      id: 'case-1038',
      origin: 'sample',
      caseNumber: 'FF-2026-1038',
      caseReference: 'CJM Misc. Bail 1038/2026 — State vs. Kavita Nair (Fictional)',
      caseTitle: 'State vs. Kavita Nair (Fictional)',
      accusedName: 'Kavita Nair (Fictional)',
      courtName: 'Chief Judicial Magistrate Court, Metro West (Fictional Bench)',
      bailGrantedDate: '2026-11-20',
      bailType: 'Regular Bail',
      currentStage: 'Order Received',
      isDelayed: true,
      delayReason: 'Incomplete Identity / Tax Documents',
      delayNotes:
        'Order specifies two sureties of INR 25,000 each; family lacks attested property tax receipt for the second surety.',
      daysElapsed: 6,
      suretySummary: '2 sureties of INR 25,000 each; personal bond of INR 25,000.',
      bailConditions: [
        'Furnish personal bond of INR 25,000 and two sureties in like amount.',
        'Cooperate with investigating officer as and when directed.',
      ],
      documentsRequired: [
        'Certified bail order copy',
        'Aadhaar / Voter ID of both sureties',
        'Latest municipal property tax receipt or salary slip',
      ],
      pendingTasks: [
        {
          id: 't-1038-1',
          title: 'Collect attested municipal tax receipt from second surety',
          reason: 'Family member traveling from neighboring ward with original receipt.',
          completed: false,
          requiresVerification: true,
          assignedTo: 'Legal Aid Counsel (Demo)',
        },
        {
          id: 't-1038-2',
          title: 'Check if salary certificate can substitute property tax receipt',
          reason: 'Pending clarification from Magistrate clerk.',
          completed: false,
          requiresVerification: true,
          assignedTo: 'Court Clerk Liaison (Demo)',
        },
      ],
      stageHistory: buildStageHistory('Order Received', {
        'Bail Granted': {
          at: '2026-11-20 15:10',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Bail order pronounced in open court.',
        },
        'Order Received': {
          at: '2026-11-21 10:05',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Order uploaded to legal aid tracker; waiting on surety tax documents.',
        },
      }),
      createdAt: '2026-11-20T09:45:00Z',
      updatedAt: '2026-11-25T15:30:00Z',
    },
    {
      id: 'case-1044',
      origin: 'sample',
      caseNumber: 'FF-2026-1044',
      caseTitle: 'State vs. Imran Qureshi (Fictional)',
      accusedName: 'Imran Qureshi (Fictional)',
      courtName: 'High Court Criminal Bench (Fictional Bench)',
      bailGrantedDate: '2026-11-24',
      bailType: 'Regular Bail',
      currentStage: 'Documents Submitted',
      isDelayed: false,
      delayReason: null,
      delayNotes: null,
      daysElapsed: 2,
      suretySummary: '1 local surety of INR 20,000 with Aadhaar & employer verification.',
      bailConditions: [
        'Execute personal bond of INR 20,000 with one local surety.',
        'Surrender passport, if held, before the Trial Court.',
      ],
      documentsRequired: [
        'High Court certified order copy',
        'Surety government ID & employer verification letter',
        'Passport declaration affidavit',
      ],
      pendingTasks: [
        {
          id: 't-1044-1',
          title: 'Confirm passport non-possession affidavit is annexed',
          completed: true,
          requiresVerification: false,
          assignedTo: 'Legal Aid Counsel (Demo)',
        },
        {
          id: 't-1044-2',
          title: 'Route surety file to Trial Court verification officer',
          completed: false,
          requiresVerification: false,
          assignedTo: 'Surety Verifier (Demo)',
        },
      ],
      stageHistory: buildStageHistory('Documents Submitted', {
        'Bail Granted': {
          at: '2026-11-24 12:00',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Bail granted by High Court Criminal Bench.',
        },
        'Order Received': {
          at: '2026-11-24 17:20',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Signed order downloaded and verified.',
        },
        'Documents Submitted': {
          at: '2026-11-25 11:40',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Complete surety dossier submitted within 24 hours.',
        },
      }),
      createdAt: '2026-11-24T06:30:00Z',
      updatedAt: '2026-11-25T11:40:00Z',
    },
    {
      id: 'case-1029',
      origin: 'sample',
      caseNumber: 'FF-2026-1029',
      caseTitle: 'State vs. Deepak Verma (Fictional)',
      accusedName: 'Deepak Verma (Fictional)',
      courtName: 'Additional Sessions Judge Court II (Fictional Bench)',
      bailGrantedDate: '2026-11-21',
      bailType: 'Regular Bail',
      currentStage: 'Surety Verified',
      isDelayed: true,
      delayReason: 'Prison Warrant Transmission Lag',
      delayNotes:
        'Surety bonds verified and accepted on 24 Nov, but release warrant physical dispatch to facility is pending courier roster.',
      daysElapsed: 5,
      suretySummary: '2 solvent sureties of INR 15,000 each verified and accepted.',
      bailConditions: [
        'Two sureties of INR 15,000 each.',
        'Weekly attendance at local station for 4 weeks.',
      ],
      documentsRequired: [
        'Signed release warrant (Form 45)',
        'Verified surety bond receipts',
      ],
      pendingTasks: [
        {
          id: 't-1029-1',
          title: 'Confirm release warrant dispatch log with court dispatch clerk',
          reason: 'Physical warrant packet awaiting afternoon courier roster.',
          completed: false,
          requiresVerification: true,
          assignedTo: 'Court Clerk Liaison (Demo)',
        },
      ],
      stageHistory: buildStageHistory('Surety Verified', {
        'Bail Granted': {
          at: '2026-11-21 14:00',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Bail granted with two local sureties.',
        },
        'Order Received': {
          at: '2026-11-22 10:30',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Certified copy obtained.',
        },
        'Documents Submitted': {
          at: '2026-11-22 15:45',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Surety papers filed.',
        },
        'Surety Verification Pending': {
          at: '2026-11-23 11:00',
          by: 'Surety Verifier (Demo)',
          note: 'Sent for address check.',
        },
        'Surety Verified': {
          at: '2026-11-24 16:20',
          by: 'Surety Verifier (Demo)',
          note: 'Sureties accepted; release warrant awaiting dispatch.',
        },
      }),
      createdAt: '2026-11-21T08:30:00Z',
      updatedAt: '2026-11-25T17:10:00Z',
    },
    {
      id: 'case-1015',
      origin: 'sample',
      caseNumber: 'FF-2026-1015',
      caseTitle: 'State vs. Meena Kumari (Fictional)',
      accusedName: 'Meena Kumari (Fictional)',
      courtName: 'Judicial Magistrate First Class, East Division (Fictional Bench)',
      bailGrantedDate: '2026-11-19',
      bailType: 'Regular Bail',
      currentStage: 'Release Confirmed',
      isDelayed: false,
      delayReason: null,
      delayNotes: null,
      daysElapsed: 2,
      suretySummary: '1 local surety of INR 10,000 verified and accepted.',
      bailConditions: [
        'Personal bond of INR 10,000 with one local surety.',
        'Do not tamper with prosecution witnesses.',
      ],
      documentsRequired: [
        'Certified bail order',
        'Surety Aadhaar & ration card copy',
        'Release warrant receipt',
      ],
      pendingTasks: [
        {
          id: 't-1015-1',
          title: 'Archive release confirmation memo with legal aid desk',
          completed: true,
          requiresVerification: false,
          assignedTo: 'Legal Aid Counsel (Demo)',
        },
      ],
      stageHistory: buildStageHistory('Release Confirmed', {
        'Bail Granted': {
          at: '2026-11-19 11:30',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Bail granted on personal bond and one surety.',
        },
        'Order Received': {
          at: '2026-11-19 16:00',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Order received same day.',
        },
        'Documents Submitted': {
          at: '2026-11-20 10:30',
          by: 'Legal Aid Counsel (Demo)',
          note: 'Documents filed.',
        },
        'Surety Verification Pending': {
          at: '2026-11-20 12:15',
          by: 'Surety Verifier (Demo)',
          note: 'Quick ID check initiated.',
        },
        'Surety Verified': {
          at: '2026-11-20 16:40',
          by: 'Surety Verifier (Demo)',
          note: 'Surety accepted by Magistrate.',
        },
        'Release Confirmed': {
          at: '2026-11-21 10:15',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Simulated release confirmation recorded within 48 hours.',
        },
      }),
      createdAt: '2026-11-19T06:00:00Z',
      updatedAt: '2026-11-21T10:15:00Z',
    },
    {
      id: 'case-1033',
      origin: 'sample',
      caseNumber: 'FF-2026-1033',
      caseTitle: 'State vs. Sanjay Kulkarni (Fictional)',
      accusedName: 'Sanjay Kulkarni (Fictional)',
      courtName: 'Special Court, Central Zone (Fictional Bench)',
      bailGrantedDate: '2026-11-22',
      bailType: 'Interim Bail',
      currentStage: 'Bail Granted',
      isDelayed: true,
      delayReason: 'Certified Order Copy Awaited',
      delayNotes:
        'Oral bail order pronounced on 22 Nov; signed certified copy not yet released by court copying section.',
      daysElapsed: 4,
      suretySummary: 'Requires manual confirmation once signed order copy is issued.',
      bailConditions: [
        'Subject to final signed bail order terms from Special Court.',
      ],
      documentsRequired: [
        'Signed certified copy of Bail Order (pending issuance)',
      ],
      pendingTasks: [
        {
          id: 't-1033-1',
          title: 'Follow up with court copying branch for signed order',
          reason: 'Typed certified order awaiting presiding officer signature.',
          completed: false,
          requiresVerification: true,
          assignedTo: 'Court Clerk Liaison (Demo)',
        },
      ],
      stageHistory: buildStageHistory('Bail Granted', {
        'Bail Granted': {
          at: '2026-11-22 16:30',
          by: 'Court Clerk Liaison (Demo)',
          note: 'Bail pronounced; awaiting typed and signed order copy.',
        },
      }),
      createdAt: '2026-11-22T11:00:00Z',
      updatedAt: '2026-11-25T14:00:00Z',
    },
  ];
}
