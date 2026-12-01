import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export type SamplePdfId = 'complete' | 'ambiguous';

export async function generateSampleBailOrderPdf(sampleId: SamplePdfId): Promise<{
  buffer: Uint8Array;
  fileName: string;
}> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const fontRegular = await doc.embedFont(StandardFonts.TimesRoman);
  const fontBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const fontItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);

  const navy = rgb(0.06, 0.14, 0.28);
  const darkText = rgb(0.1, 0.12, 0.16);
  const mutedText = rgb(0.38, 0.42, 0.48);

  let y = 785;

  const drawLine = (
    text: string,
    opts?: {
      font?: typeof fontRegular;
      size?: number;
      color?: typeof darkText;
      x?: number;
      lineGap?: number;
    }
  ) => {
    const font = opts?.font ?? fontRegular;
    const size = opts?.size ?? 11;
    const color = opts?.color ?? darkText;
    const x = opts?.x ?? 56;
    const lineGap = opts?.lineGap ?? 16;

    // Simple word wrap within 483pt width
    const maxWidth = 595.28 - x - 56;
    const words = text.split(' ');
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      const width = font.widthOfTextAtSize(candidate, size);
      if (width > maxWidth && current) {
        page.drawText(current, { x, y, size, font, color });
        y -= lineGap;
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) {
      page.drawText(current, { x, y, size, font, color });
      y -= lineGap;
    }
  };

  if (sampleId === 'complete') {
    drawLine('FICTIONAL PROTOTYPE DOCUMENT — FOR DEMONSTRATION ONLY', {
      font: fontBold,
      size: 9,
      color: mutedText,
      lineGap: 20,
    });
    drawLine('IN THE COURT OF THE ADDITIONAL SESSIONS JUDGE, CENTRAL DISTRICT (FICTIONAL BENCH)', {
      font: fontBold,
      size: 13,
      color: navy,
      lineGap: 20,
    });
    drawLine('BAIL APPLICATION NO. BAIL-APP/2026/0892', {
      font: fontBold,
      size: 11,
      color: darkText,
      lineGap: 18,
    });
    drawLine('Case Title: State vs. Arjun Malhotra (Fictional)', {
      font: fontBold,
      size: 11,
      color: darkText,
      lineGap: 16,
    });
    drawLine('Date of Order: 18 November 2026', {
      font: fontRegular,
      size: 11,
      color: darkText,
      lineGap: 22,
    });

    page.drawLine({
      start: { x: 56, y: y + 8 },
      end: { x: 539, y: y + 8 },
      thickness: 0.75,
      color: mutedText,
    });
    y -= 10;

    drawLine('ORDER ON REGULAR BAIL APPLICATION', {
      font: fontBold,
      size: 12,
      color: navy,
      lineGap: 20,
    });

    drawLine(
      '1. Heard learned counsel for the Applicant/Accused Arjun Malhotra (Fictional) and the learned Public Prosecutor on this application for Regular Bail.',
      { lineGap: 16 }
    );
    y -= 6;
    drawLine(
      '2. Considering that the investigation has concluded and the charge-sheet has been filed, the Applicant is ordered to be released on Regular Bail upon furnishing a Personal Bond of INR 30,000/- with two (2) local solvent sureties of the like amount (INR 30,000/- each) to the satisfaction of the Trial Court.',
      { lineGap: 16 }
    );
    y -= 8;

    drawLine('BAIL CONDITIONS:', { font: fontBold, size: 11, color: navy, lineGap: 18 });
    drawLine('a) The Applicant shall appear before the Trial Court on every scheduled date of hearing without fail.', {
      x: 68,
      lineGap: 16,
    });
    drawLine('b) The Applicant shall not directly or indirectly threaten, influence, or contact any prosecution witness.', {
      x: 68,
      lineGap: 16,
    });
    drawLine('c) The Applicant shall deposit his valid passport before the Trial Court within 7 days of release, or file an affidavit if not holding a passport.', {
      x: 68,
      lineGap: 16,
    });
    drawLine('d) The Applicant shall furnish his verified current residential address and active mobile contact number to the Investigating Officer.', {
      x: 68,
      lineGap: 20,
    });

    drawLine('DOCUMENTS REQUIRED FOR SURETY VERIFICATION:', {
      font: fontBold,
      size: 11,
      color: navy,
      lineGap: 18,
    });
    drawLine('1. Government-issued Photo Identity Card (Aadhaar Card or Voter ID) of each surety.', {
      x: 68,
      lineGap: 16,
    });
    drawLine('2. Proof of local residence (utility bill or municipal tax receipt not older than 3 months).', {
      x: 68,
      lineGap: 16,
    });
    drawLine('3. Solvency Certificate or attested Salary Certificate showing capacity of INR 30,000/- per surety.', {
      x: 68,
      lineGap: 16,
    });
    drawLine('4. Two recent passport-size photographs of the accused and each surety.', {
      x: 68,
      lineGap: 26,
    });

    drawLine('Pronounced in open court on 18 November 2026.', {
      font: fontItalic,
      size: 11,
      color: darkText,
      lineGap: 24,
    });
    drawLine('(Sd/- Fictional Presiding Judge)', { font: fontBold, size: 11, color: navy });
    drawLine('Additional Sessions Judge, Central District (Fictional Bench)', {
      font: fontRegular,
      size: 10,
      color: mutedText,
    });

    const buffer = await doc.save();
    return { buffer, fileName: 'sample-bail-order-complete.pdf' };
  }

  // Ambiguous / incomplete order demonstrating manual verification highlighting & non-hallucination
  drawLine('FICTIONAL PROTOTYPE DOCUMENT — INCOMPLETE / AMBIGUOUS SAMPLE', {
    font: fontBold,
    size: 9,
    color: mutedText,
    lineGap: 20,
  });
  drawLine('COURT OF THE JUDICIAL MAGISTRATE FIRST CLASS, SOUTH ZONE (FICTIONAL)', {
    font: fontBold,
    size: 13,
    color: navy,
    lineGap: 20,
  });
  drawLine('Criminal Misc. Bail Application No.: CR-BAIL/2026/0417', {
    font: fontBold,
    size: 11,
    color: darkText,
    lineGap: 16,
  });
  drawLine('Case Title: State vs. Vikramjit Singh (Fictional)', {
    font: fontBold,
    size: 11,
    color: darkText,
    lineGap: 16,
  });
  drawLine('Date of Order: [DATE PARTIALLY STAMPED — 21 Nov ____ ]', {
    font: fontRegular,
    size: 11,
    color: darkText,
    lineGap: 22,
  });

  page.drawLine({
    start: { x: 56, y: y + 8 },
    end: { x: 539, y: y + 8 },
    thickness: 0.75,
    color: mutedText,
  });
  y -= 10;

  drawLine('SHORT BAIL ORDER (EXTRACTED COPY)', {
    font: fontBold,
    size: 12,
    color: navy,
    lineGap: 20,
  });

  drawLine(
    'Accused Vikramjit Singh (Fictional) is directed to be enlarged on bail upon furnishing personal bond and surety to the satisfaction of the concerned Court. Exact surety count and monetary bond amount are NOT specified in this short order and must be confirmed from the main judicial file.',
    { lineGap: 16 }
  );
  y -= 8;

  drawLine('CONDITIONS NOTED:', { font: fontBold, size: 11, color: navy, lineGap: 18 });
  drawLine('1. Accused shall attend the police station periodically as directed (frequency/days left blank in copy).', {
    x: 68,
    lineGap: 16,
  });
  drawLine('2. Accused shall surrender travel document, if any, within [____] days.', {
    x: 68,
    lineGap: 16,
  });
  drawLine('3. Accused shall not leave the State without prior leave of the Court.', {
    x: 68,
    lineGap: 20,
  });

  drawLine('DOCUMENTS & VERIFICATION NOTES:', {
    font: fontBold,
    size: 11,
    color: navy,
    lineGap: 18,
  });
  drawLine(
    'No explicit list of surety identity or solvency documents is printed in this short order. Counsel must verify local court rules and confirm whether local surety is mandatory.',
    { x: 68, lineGap: 26 }
  );

  drawLine('[SIGNATURE / COURT SEAL: PARTIALLY ILLEGIBLE IN SCANNED COPY]', {
    font: fontItalic,
    size: 10,
    color: mutedText,
    lineGap: 16,
  });

  const buffer = await doc.save();
  return { buffer, fileName: 'sample-bail-order-incomplete.pdf' };
}
