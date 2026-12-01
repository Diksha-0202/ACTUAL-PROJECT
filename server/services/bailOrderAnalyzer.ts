import { ApiError, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import path from 'path';
import { pathToFileURL } from 'url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { BailOrderAnalysis } from '../../src/types/bail.ts';

export const GEMINI_MODEL = 'gemini-4-hydrogen';

const PDFJS_CMAP_URL = `${pathToFileURL(path.resolve(process.cwd(), 'node_modules/pdfjs-dist/cmaps')).href}/`;
const PDFJS_STANDARD_FONTS_URL = `${pathToFileURL(path.resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')).href}/`;
const MAX_PDF_TEXT_PAGES = 25;
const PDF_TEXT_TIMEOUT_MS = 15000;

export type BailAnalysisErrorCode =
  | 'MISSING_API_KEY'
  | 'AUTH_INVALID'
  | 'PERMISSION_DENIED'
  | 'MODEL_NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'UPSTREAM_SERVER_ERROR'
  | 'INVALID_DOCUMENT'
  | 'INVALID_MODEL_JSON'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export class BailAnalysisError extends Error {
  readonly httpStatus: number;
  readonly code: BailAnalysisErrorCode;
  readonly upstreamStatus: number | null;
  readonly model: string;
  readonly retryable: boolean;

  constructor(options: {
    message: string;
    httpStatus: number;
    code: BailAnalysisErrorCode;
    upstreamStatus?: number | null;
    retryable?: boolean;
  }) {
    super(options.message);
    this.name = 'BailAnalysisError';
    this.httpStatus = options.httpStatus;
    this.code = options.code;
    this.upstreamStatus = options.upstreamStatus ?? null;
    this.model = GEMINI_MODEL;
    this.retryable = Boolean(options.retryable);
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new BailAnalysisError({
      message:
        'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets and restart the server.',
      httpStatus: 500,
      code: 'MISSING_API_KEY',
      upstreamStatus: null,
      retryable: false,
    });
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function extractPdfText(pdfBuffer: Buffer): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    cMapUrl: PDFJS_CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: PDFJS_STANDARD_FONTS_URL,
    useWorkerFetch: false,
    disableFontFace: true,
    useWasm: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    verbosity: 0,
  });

  const extractionPromise = (async () => {
    const pdfDoc = await loadingTask.promise;
    const pageTexts: string[] = [];
    const totalPagesToRead = Math.min(pdfDoc.numPages, MAX_PDF_TEXT_PAGES);

    for (let pageNum = 1; pageNum <= totalPagesToRead; pageNum++) {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const strings = textContent.items
          .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
          .filter(Boolean);
        const cleanedPageText = strings
          .join(' ')
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanedPageText) {
          pageTexts.push(cleanedPageText);
        }
      } catch (pageErr) {
        console.warn(`[bailOrderAnalyzer] Skipping text extraction on page ${pageNum}:`, pageErr);
      }
    }

    return pageTexts.join('\n\n').trim();
  })();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error(`PDF text extraction timed out after ${PDF_TEXT_TIMEOUT_MS}ms`));
    }, PDF_TEXT_TIMEOUT_MS);
  });

  try {
    return await Promise.race([extractionPromise, timeoutPromise]);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    await loadingTask.destroy().catch(() => undefined);
  }
}

function cleanAndParseModelJson<T>(rawText: string): T {
  let cleaned = rawText.trim();
  if (!cleaned) {
    throw new Error('Empty response returned from Gemini bail order analyzer.');
  }

  // Strip optional markdown code fences if present
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = cleaned.slice(firstBrace, lastBrace + 1);
      return JSON.parse(candidate) as T;
    }
    throw new Error('Model response did not contain valid JSON.');
  }
}

interface ParsedGeminiErrorBody {
  code?: number;
  status?: string;
  message?: string;
  retryDelayMs?: number | null;
}

function parseRetryDelayMs(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)s$/i);
  if (!match) return null;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null;
}

function parseGeminiApiErrorDetails(err: unknown): ParsedGeminiErrorBody {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const statusFromErr =
    err instanceof ApiError && typeof err.status === 'number'
      ? err.status
      : typeof (err as { status?: unknown })?.status === 'number'
      ? ((err as { status: number }).status)
      : undefined;

  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: {
        code?: number;
        status?: string;
        message?: string;
        details?: Array<{ retryDelay?: string }>;
      };
    };
    if (parsed?.error) {
      let retryDelayMs: number | null = null;
      if (Array.isArray(parsed.error.details)) {
        for (const d of parsed.error.details) {
          const parsedDelay = parseRetryDelayMs(d?.retryDelay);
          if (parsedDelay !== null) {
            retryDelayMs = parsedDelay;
            break;
          }
        }
      }
      return {
        code: parsed.error.code ?? statusFromErr,
        status: parsed.error.status,
        message: parsed.error.message,
        retryDelayMs,
      };
    }
  } catch {
    // Raw message is plain text rather than JSON
  }

  return {
    code: statusFromErr,
    message: rawMessage,
    retryDelayMs: null,
  };
}

function classifyGeminiError(
  err: unknown,
  attempt: number,
  maxAttempts: number
): { bailError: BailAnalysisError; retryDelayMs: number | null } {
  if (err instanceof BailAnalysisError) {
    return { bailError: err, retryDelayMs: null };
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  if (
    err instanceof SyntaxError ||
    rawMsg.includes('Model response did not contain valid JSON') ||
    rawMsg.includes('Empty response returned')
  ) {
    return {
      bailError: new BailAnalysisError({
        message:
          'Gemini returned an empty or malformed JSON response for this PDF. Please verify the document is legible and try again.',
        httpStatus: 500,
        code: 'INVALID_MODEL_JSON',
        upstreamStatus: 200,
        retryable: true,
      }),
      retryDelayMs: null,
    };
  }

  const details = parseGeminiApiErrorDetails(err);
  const upstreamCode = details.code ?? null;
  const apiStatus = (details.status ?? '').toUpperCase();
  const detailMsg = (details.message ?? rawMsg).replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]');

  // 401 Authentication errors
  if (
    upstreamCode === 401 ||
    apiStatus === 'UNAUTHENTICATED' ||
    detailMsg.includes('API_KEY_INVALID') ||
    detailMsg.toLowerCase().includes('api key not valid')
  ) {
    return {
      bailError: new BailAnalysisError({
        message: `Gemini API authentication failed (HTTP ${upstreamCode ?? 401} ${apiStatus || 'UNAUTHENTICATED'}): verify that GEMINI_API_KEY is valid and active in Settings > Secrets.`,
        httpStatus: 401,
        code: 'AUTH_INVALID',
        upstreamStatus: upstreamCode ?? 401,
        retryable: false,
      }),
      retryDelayMs: null,
    };
  }

  // 403 Permission errors
  if (upstreamCode === 403 || apiStatus === 'PERMISSION_DENIED') {
    return {
      bailError: new BailAnalysisError({
        message: `Gemini API access was denied (HTTP 403 ${apiStatus || 'PERMISSION_DENIED'}): ${detailMsg}`,
        httpStatus: 422,
        code: 'PERMISSION_DENIED',
        upstreamStatus: 403,
        retryable: false,
      }),
      retryDelayMs: null,
    };
  }

  // 404 Unavailable / unrecognized model
  if (upstreamCode === 404 || apiStatus === 'NOT_FOUND') {
    return {
      bailError: new BailAnalysisError({
        message: `Gemini model "${GEMINI_MODEL}" was not found or is unavailable for this API key (HTTP 404 NOT_FOUND): ${detailMsg}`,
        httpStatus: 422,
        code: 'MODEL_NOT_FOUND',
        upstreamStatus: 404,
        retryable: false,
      }),
      retryDelayMs: null,
    };
  }

  // 429 Rate limit / quota exhausted
  if (
    upstreamCode === 429 ||
    apiStatus === 'RESOURCE_EXHAUSTED' ||
    detailMsg.toLowerCase().includes('quota') ||
    detailMsg.toLowerCase().includes('rate limit')
  ) {
    const lowerDetail = detailMsg.toLowerCase();
    const isDailyQuotaExhausted =
      lowerDetail.includes('per day') ||
      lowerDetail.includes('free_tier_requests') ||
      (details.retryDelayMs ?? 0) > 60000;

    return {
      bailError: new BailAnalysisError({
        message: isDailyQuotaExhausted
          ? `Gemini API quota exhausted for model "${GEMINI_MODEL}" (HTTP 429 ${apiStatus || 'RESOURCE_EXHAUSTED'}): ${detailMsg}`
          : `Gemini API rate limit exceeded (HTTP 429 ${apiStatus || 'RESOURCE_EXHAUSTED'}) after ${attempt}/${maxAttempts} attempt(s): ${detailMsg}`,
        httpStatus: 429,
        code: 'RATE_LIMITED',
        upstreamStatus: 429,
        retryable: !isDailyQuotaExhausted,
      }),
      retryDelayMs: isDailyQuotaExhausted ? null : (details.retryDelayMs ?? null),
    };
  }

  // 400 Invalid document / request argument
  if (
    upstreamCode === 400 ||
    apiStatus === 'INVALID_ARGUMENT' ||
    detailMsg.includes('Unable to process input')
  ) {
    return {
      bailError: new BailAnalysisError({
        message: `Gemini could not process the uploaded PDF (HTTP 400 ${apiStatus || 'INVALID_ARGUMENT'}): ${detailMsg}`,
        httpStatus: 400,
        code: 'INVALID_DOCUMENT',
        upstreamStatus: 400,
        retryable: false,
      }),
      retryDelayMs: null,
    };
  }

  // 503 Upstream Service Unavailable
  if (upstreamCode === 503 || apiStatus === 'UNAVAILABLE') {
    return {
      bailError: new BailAnalysisError({
        message: `Gemini API model "${GEMINI_MODEL}" returned HTTP 503 UNAVAILABLE after ${attempt}/${maxAttempts} attempt(s): ${detailMsg}`,
        httpStatus: 500,
        code: 'SERVICE_UNAVAILABLE',
        upstreamStatus: 503,
        retryable: true,
      }),
      retryDelayMs: details.retryDelayMs ?? null,
    };
  }

  // Other 5xx upstream server errors (500, 502, 504)
  if ((upstreamCode !== null && upstreamCode >= 500) || apiStatus === 'INTERNAL') {
    return {
      bailError: new BailAnalysisError({
        message: `Gemini API upstream server error (HTTP ${upstreamCode ?? 500} ${apiStatus || 'INTERNAL'}) after ${attempt}/${maxAttempts} attempt(s): ${detailMsg}`,
        httpStatus: 500,
        code: 'UPSTREAM_SERVER_ERROR',
        upstreamStatus: upstreamCode ?? 500,
        retryable: true,
      }),
      retryDelayMs: details.retryDelayMs ?? null,
    };
  }

  // Network transport errors
  if (
    detailMsg.includes('fetch failed') ||
    detailMsg.includes('ECONNRESET') ||
    detailMsg.includes('ETIMEDOUT') ||
    detailMsg.includes('ENOTFOUND')
  ) {
    return {
      bailError: new BailAnalysisError({
        message: `Network error communicating with Gemini API from the server: ${detailMsg}`,
        httpStatus: 500,
        code: 'NETWORK_ERROR',
        upstreamStatus: null,
        retryable: true,
      }),
      retryDelayMs: null,
    };
  }

  return {
    bailError: new BailAnalysisError({
      message: `Gemini bail order analysis failed${upstreamCode ? ` (HTTP ${upstreamCode})` : ''}: ${detailMsg}`,
      httpStatus: 500,
      code: 'UNKNOWN_ERROR',
      upstreamStatus: upstreamCode,
      retryable: false,
    }),
    retryDelayMs: null,
  };
}

export async function analyzeBailOrderPdf(
  pdfBuffer: Buffer,
  fileName: string
): Promise<BailOrderAnalysis> {
  const startMs = Date.now();
  const ai = getGeminiClient();

  let extractedText = '';
  try {
    extractedText = await extractPdfText(pdfBuffer);
  } catch (err) {
    console.warn('[bailOrderAnalyzer] PDF text extraction fell back to multimodal PDF input:', err);
    extractedText = '';
  }

  const hasExtractableText = extractedText.length >= 30;
  const extractionMethod: 'pdf-text' | 'multimodal-pdf' = hasExtractableText
    ? 'pdf-text'
    : 'multimodal-pdf';

  const systemInstruction = [
    'You are a legal compliance extraction assistant for FreedomFlow AI, a post-bail release monitoring prototype.',
    'Analyze the uploaded bail order text (or PDF document) and extract structured facts ONLY from what is explicitly present.',
    'STRICT NON-HALLUCINATION RULES:',
    '1. Extract ONLY information explicitly stated in the uploaded order.',
    '2. NEVER create, infer, assume, or fabricate legal conditions, court names, case numbers, dates, compliance/reporting schedules, next hearing dates, personal bond amounts, surety terms, documents, or pre-release steps that are not present in the document.',
    '3. If any required field is absent, blank, redacted, partially stamped, or illegible, set that field to null (or empty array [] for list fields) and list the missing field name in `missingFields` and add an entry to `manualVerificationItems`.',
    '4. Flag any conditional, ambiguous, blank, or partially illegible item with `needsVerification: true` and provide a concise `verificationReason`.',
    '5. Distinguish clearly between Personal Bond requirements (accused personal bond amount/terms) and Surety requirements (number of sureties, surety amount, local/solvency rules).',
  ].join('\n');

  const prompt = hasExtractableText
    ? [
        'Analyze the following extracted text from an uploaded PDF bail order and return the structured JSON matching the schema.',
        'Do NOT create legal conditions or requirements that are not present in this text. If any item is absent, return null (or [] for lists).',
        '',
        '--- BEGIN EXTRACTED PDF TEXT ---',
        extractedText.slice(0, 60000),
        '--- END EXTRACTED PDF TEXT ---',
      ].join('\n')
    : 'Analyze this scanned PDF bail order and return the structured JSON matching the schema. Do NOT create legal conditions or requirements not present in the document. If any item is absent, return null (or [] for lists).';

  const base64Pdf = hasExtractableText ? null : pdfBuffer.toString('base64');
  const contents = hasExtractableText
    ? prompt
    : [
        {
          role: 'user' as const,
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: base64Pdf!,
              },
            },
            { text: prompt },
          ],
        },
      ];

  console.info(
    `[bailOrderAnalyzer] Request prepared model="${GEMINI_MODEL}" method=${extractionMethod} pdfBytes=${pdfBuffer.length} extractedChars=${extractedText.length} base64Bytes=${base64Pdf ? base64Pdf.length : 0}`
  );

  type ParsedAnalysis = Omit<
    BailOrderAnalysis,
    'fileName' | 'analyzedAt' | 'extractionMethod' | 'extractedTextCharCount' | 'extractedTextPreview'
  >;

  let parsed: ParsedAnalysis | null = null;
  let lastClassifiedError: BailAnalysisError | null = null;
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const attemptStartMs = Date.now();
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              caseTitle: {
                type: Type.STRING,
                nullable: true,
                description: 'Exact case title as written in the order, or null if missing.',
              },
              accusedName: {
                type: Type.STRING,
                nullable: true,
                description: 'Name of the accused/applicant if stated, or null if missing.',
              },
              courtName: {
                type: Type.STRING,
                nullable: true,
                description: '1. Full court name stated in the order, or null if missing.',
              },
              caseNumber: {
                type: Type.STRING,
                nullable: true,
                description: '2. Case or bail application number as stated, or null if missing.',
              },
              orderDate: {
                type: Type.STRING,
                nullable: true,
                description: '3. Date of order as stated, or null if missing or incomplete.',
              },
              bailType: {
                type: Type.STRING,
                nullable: true,
                description: 'Type of bail (e.g., Regular Bail, Interim Bail) if stated, else null.',
              },
              bailGranted: {
                type: Type.STRING,
                nullable: true,
                description:
                  '4. Whether bail has been granted (e.g., "Yes — Regular Bail Granted", "No — Denied", or null if not stated).',
              },
              bailConditions: {
                type: Type.ARRAY,
                description: '5. Bail conditions explicitly stated in the document.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    condition: { type: Type.STRING },
                    needsVerification: { type: Type.BOOLEAN },
                    verificationReason: { type: Type.STRING, nullable: true },
                  },
                  required: ['condition', 'needsVerification'],
                },
              },
              personalBondRequirements: {
                type: Type.OBJECT,
                description: '6. Personal bond requirements stated for the accused.',
                properties: {
                  summary: { type: Type.STRING, nullable: true },
                  amount: { type: Type.STRING, nullable: true },
                  needsVerification: { type: Type.BOOLEAN },
                  verificationReason: { type: Type.STRING, nullable: true },
                },
                required: ['needsVerification'],
              },
              suretyRequirements: {
                type: Type.OBJECT,
                description: '7. Surety requirements stated in the order.',
                properties: {
                  summary: { type: Type.STRING, nullable: true },
                  suretyCount: { type: Type.STRING, nullable: true },
                  bondAmount: { type: Type.STRING, nullable: true },
                  localSuretyRequired: { type: Type.STRING, nullable: true },
                  needsVerification: { type: Type.BOOLEAN },
                  verificationReason: { type: Type.STRING, nullable: true },
                },
                required: ['needsVerification'],
              },
              documentsRequired: {
                type: Type.ARRAY,
                description: '8. Documents required as explicitly listed in the order.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    document: { type: Type.STRING },
                    details: { type: Type.STRING, nullable: true },
                    needsVerification: { type: Type.BOOLEAN },
                    verificationReason: { type: Type.STRING, nullable: true },
                  },
                  required: ['document', 'needsVerification'],
                },
              },
              additionalStepsBeforeRelease: {
                type: Type.ARRAY,
                description:
                  '9. Any additional steps before release explicitly mentioned in the order (e.g. passport deposit, address furnishing, court satisfaction/verification steps). Empty array if none.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    step: { type: Type.STRING },
                    needsVerification: { type: Type.BOOLEAN },
                    verificationReason: { type: Type.STRING, nullable: true },
                  },
                  required: ['step', 'needsVerification'],
                },
              },
              complianceReportingDates: {
                type: Type.STRING,
                nullable: true,
                description:
                  'Required compliance deadlines or police/court reporting dates or schedules explicitly specified in the order (e.g., "Within 7 days of release", "Every Monday at 10 AM"), or null if not specified.',
              },
              nextHearingDate: {
                type: Type.STRING,
                nullable: true,
                description:
                  'Next court hearing date explicitly stated in the uploaded order, or null if not specified.',
              },
              manualVerificationItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    field: { type: Type.STRING },
                    issue: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    severity: { type: Type.STRING, enum: ['high', 'medium'] },
                  },
                  required: ['field', 'issue', 'reason', 'severity'],
                },
              },
              missingFields: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              rawExtractionNotes: {
                type: Type.STRING,
                nullable: true,
              },
            },
            required: [
              'bailConditions',
              'personalBondRequirements',
              'suretyRequirements',
              'documentsRequired',
              'additionalStepsBeforeRelease',
              'manualVerificationItems',
              'missingFields',
            ],
          },
        },
      });

      parsed = cleanAndParseModelJson<ParsedAnalysis>(response.text ?? '');
      console.info(
        `[bailOrderAnalyzer] Success model="${GEMINI_MODEL}" method=${extractionMethod} attempt=${attempt}/${maxAttempts} attemptMs=${Date.now() - attemptStartMs} totalMs=${Date.now() - startMs}`
      );
      break;
    } catch (err) {
      const { bailError, retryDelayMs } = classifyGeminiError(err, attempt, maxAttempts);
      lastClassifiedError = bailError;

      console.error(
        `[bailOrderAnalyzer] Gemini error model="${GEMINI_MODEL}" attempt=${attempt}/${maxAttempts} code=${bailError.code} upstreamStatus=${bailError.upstreamStatus ?? 'none'} retryable=${bailError.retryable} detail="${bailError.message}"`
      );

      if (bailError.retryable && attempt < maxAttempts) {
        const expDelayMs = 1200 * Math.pow(2, attempt - 1);
        const jitterMs = Math.round(Math.random() * 400);
        const waitMs = Math.min(12000, Math.max(retryDelayMs ?? 0, expDelayMs + jitterMs));
        console.info(
          `[bailOrderAnalyzer] Retrying after ${waitMs}ms (attempt ${attempt + 1}/${maxAttempts})`
        );
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }

      throw bailError;
    }
  }

  if (!parsed) {
    throw (
      lastClassifiedError ??
      new BailAnalysisError({
        message: 'Unable to complete bail order analysis.',
        httpStatus: 500,
        code: 'UNKNOWN_ERROR',
      })
    );
  }

  return {
    fileName,
    analyzedAt: new Date().toISOString(),
    extractionMethod,
    extractedTextCharCount: extractedText.length,
    extractedTextPreview: extractedText ? extractedText.slice(0, 4000) : null,
    caseTitle: parsed.caseTitle ?? null,
    accusedName: parsed.accusedName ?? null,
    courtName: parsed.courtName ?? null,
    caseNumber: parsed.caseNumber ?? null,
    orderDate: parsed.orderDate ?? null,
    bailType: parsed.bailType ?? null,
    bailGranted: parsed.bailGranted ?? null,
    bailConditions: Array.isArray(parsed.bailConditions) ? parsed.bailConditions : [],
    personalBondRequirements: {
      summary: parsed.personalBondRequirements?.summary ?? null,
      amount: parsed.personalBondRequirements?.amount ?? null,
      needsVerification: Boolean(parsed.personalBondRequirements?.needsVerification),
      verificationReason: parsed.personalBondRequirements?.verificationReason ?? null,
    },
    suretyRequirements: {
      summary: parsed.suretyRequirements?.summary ?? null,
      suretyCount: parsed.suretyRequirements?.suretyCount ?? null,
      bondAmount: parsed.suretyRequirements?.bondAmount ?? null,
      localSuretyRequired: parsed.suretyRequirements?.localSuretyRequired ?? null,
      needsVerification: Boolean(parsed.suretyRequirements?.needsVerification),
      verificationReason: parsed.suretyRequirements?.verificationReason ?? null,
    },
    documentsRequired: Array.isArray(parsed.documentsRequired) ? parsed.documentsRequired : [],
    additionalStepsBeforeRelease: Array.isArray(parsed.additionalStepsBeforeRelease)
      ? parsed.additionalStepsBeforeRelease
      : [],
    complianceReportingDates: parsed.complianceReportingDates ?? null,
    nextHearingDate: parsed.nextHearingDate ?? null,
    manualVerificationItems: Array.isArray(parsed.manualVerificationItems)
      ? parsed.manualVerificationItems
      : [],
    missingFields: Array.isArray(parsed.missingFields) ? parsed.missingFields : [],
    rawExtractionNotes: parsed.rawExtractionNotes ?? null,
  };
}
