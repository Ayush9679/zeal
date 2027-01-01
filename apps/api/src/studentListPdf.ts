import PDFDocument from 'pdfkit';
import type { Response } from 'express';

export type StudentListRow = {
  reference: string; applicantName: string; applicantEmail: string; phone: string;
  teamName: string | null; teamMembers: unknown; utr: string | null; status: string;
  participantDetails?: unknown; participantCount?: number | null;
  college: { name: string };
};

const columns = [
  { label: 'Reference', width: 84 }, { label: 'Name', width: 73 },
  { label: 'Email / Phone', width: 118 }, { label: 'College', width: 80 },
  { label: 'Team / Members', width: 86 }, { label: 'UTR / Status', width: 80 },
];

export function streamStudentListPdf(response: Response, department: string, event: string, rows: StudentListRow[]) {
  const pdf = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
  response.type('application/pdf');
  response.setHeader('Content-Disposition', 'attachment; filename="zeal-student-list.pdf"');
  response.setHeader('Cache-Control', 'no-store');
  pdf.pipe(response);
  const x0 = 36;
  const header = () => {
    pdf.font('Helvetica-Bold').fontSize(15).text('ZEAL 25.0 — Student registrations', x0, 34, { width: 520 });
    pdf.font('Helvetica').fontSize(9).text(`Department: ${department}   Event: ${event}`, x0, 59, { width: 520 });
    pdf.text(`Generated: ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date())} IST`, x0, 73);
    let x = x0;
    for (const column of columns) { pdf.font('Helvetica-Bold').fontSize(8).text(column.label, x + 3, 100, { width: column.width - 6 }); x += column.width; }
    pdf.moveTo(x0, 116).lineTo(557, 116).strokeColor('#911e75').stroke();
    return 124;
  };
  let y = header();
  if (!rows.length) pdf.font('Helvetica').fontSize(10).text('No registrations have been submitted for this event.', x0, y + 10);
  for (const row of rows) {
    const members = Array.isArray(row.participantDetails) ? row.participantDetails.map((value) => { const p = value as Record<string, unknown>; return [p.fullName, p.email, p.phone, p.collegeName ?? p.otherCollegeName, p.course, p.branch, p.year].filter(Boolean).join(' · '); }).join('\n') : (Array.isArray(row.teamMembers) ? row.teamMembers.filter((x): x is string => typeof x === 'string').join(', ') : '');
    const cells = [row.reference, row.applicantName, `${row.applicantEmail}\n${row.phone}`, row.college.name, [row.teamName, row.participantCount ? `${row.participantCount} participants` : '', members].filter(Boolean).join('\n') || '—', [row.utr, row.status].filter(Boolean).join('\n')];
    const height = Math.max(42, ...cells.map((cell, index) => pdf.font('Helvetica').fontSize(8).heightOfString(cell, { width: columns[index]!.width - 6 }) + 10));
    if (y + height > 786) { pdf.addPage(); y = header(); }
    let x = x0;
    for (let index = 0; index < columns.length; index++) { pdf.font('Helvetica').fontSize(8).fillColor('#241c24').text(cells[index]!, x + 3, y + 5, { width: columns[index]!.width - 6, height: height - 10, ellipsis: true }); x += columns[index]!.width; }
    y += height;
    pdf.moveTo(x0, y).lineTo(557, y).strokeColor('#e9dce7').stroke();
  }
  const pages = pdf.bufferedPageRange();
  for (let index = 0; index < pages.count; index++) { pdf.switchToPage(index); pdf.font('Helvetica').fontSize(8).fillColor('#666').text(`Page ${index + 1} of ${pages.count}`, 450, 807, { width: 105, align: 'right' }); }
  pdf.end();
}
