import PDFDocument from 'pdfkit';
import type { Response } from 'express';

export interface ReceiptPayload {
  referenceNumber: string;
  submittedAt: string;
  academicYear: string;
  studentNameEn: string;
  universityStudentId: string;
  nationalId: string;
  collegeEn: string;
  departmentEn: string;
  studyType: string;
  academicStage: number;
  policyCategoryEn: string;
  policyVersion: number;
  status: string;
  estimatedOrApprovedDiscountIqd: number;
  baseTuitionIqd: number;
  documents: Array<{ doc_code: string; original_filename: string; file_size_bytes: number }>;
}

export function streamApplicationPdfReceipt(res: Response, data: ReceiptPayload): void {
  const doc = new PDFDocument({ size: 'A4', margin: 48 });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="UniFees-Receipt-${data.referenceNumber || 'DRAFT'}.pdf"`
  );

  doc.pipe(res);

  // Header Banner
  doc.rect(48, 44, 499, 70).fill('#0f2744');
  doc.fillColor('#ffffff').fontSize(17).text('University of Warith Al-Anbiyaa', 64, 58);
  doc.fontSize(11).fillColor('#cbd5e1').text('UniFees Electronic Tuition Discount & Financial Aid Receipt', 64, 82);

  // Metadata Box
  doc.fillColor('#0f172a').fontSize(12).text('Official Application Receipt', 48, 134);
  doc.moveTo(48, 152).lineTo(547, 152).strokeColor('#cbd5e1').lineWidth(1).stroke();

  const rows: Array<[string, string]> = [
    ['Reference Number', data.referenceNumber || 'DRAFT'],
    ['Submission Timestamp', data.submittedAt || new Date().toISOString()],
    ['Academic Year', data.academicYear],
    ['University Student ID', data.universityStudentId],
    ['National ID', data.nationalId || 'N/A'],
    ['College / Department', `${data.collegeEn} — ${data.departmentEn}`],
    ['Study Type / Stage', `${data.studyType.toUpperCase()} · Stage ${data.academicStage}`],
    ['Discount Category', `${data.policyCategoryEn} (Policy v${data.policyVersion})`],
    ['Application Status', data.status.toUpperCase()],
    ['Annual Base Tuition', `${data.baseTuitionIqd.toLocaleString('en-US')} IQD`],
    ['Estimated / Approved Discount', `${data.estimatedOrApprovedDiscountIqd.toLocaleString('en-US')} IQD`],
  ];

  let y = 166;
  for (const [label, value] of rows) {
    doc.fontSize(10).fillColor('#475569').text(label, 48, y, { width: 185 });
    doc.fontSize(10).fillColor('#0f172a').text(value, 240, y, { width: 305 });
    y += 22;
  }

  y += 12;
  doc.fontSize(12).fillColor('#0f172a').text('Uploaded Supporting Documents', 48, y);
  y += 18;
  doc.moveTo(48, y).lineTo(547, y).strokeColor('#cbd5e1').stroke();
  y += 10;

  if (data.documents.length === 0) {
    doc.fontSize(10).fillColor('#64748b').text('No supporting documents attached.', 48, y);
    y += 20;
  } else {
    for (const d of data.documents) {
      const kb = Math.max(1, Math.round(d.file_size_bytes / 1024));
      doc.fontSize(9.5).fillColor('#1e293b').text(`• [${d.doc_code}] ${d.original_filename} (${kb} KB)`, 54, y);
      y += 18;
    }
  }

  y += 20;
  doc.rect(48, y, 499, 64).fill('#f8fafc').stroke('#cbd5e1');
  doc
    .fillColor('#334155')
    .fontSize(9)
    .text(
      'Declaration & Notice: The applicant declared all submitted data and uploaded documents are accurate. Final approval is issued solely by authorized University of Warith Al-Anbiyaa committees. Verify status inside the UniFees portal.',
      60,
      y + 14,
      { width: 475 }
    );

  doc.end();
}
