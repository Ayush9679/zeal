import ExcelJS from 'exceljs';

export type ExportRegistration = {
  reference: string;
  applicantName: string;
  applicantEmail: string;
  phone: string;
  eventNameSnapshot: string;
  utr: string | null;
  idVerified: boolean;
  pricingMode: 'individual' | 'team';
  rejectionReason: string | null;
  submittedAt: Date;
  status: 'pending' | 'approved' | 'rejected';
  originalFeePaise: number | null;
  discountPaise: number | null;
  payablePaise: number | null;
  teamName: string | null;
  teamMembers: unknown;
  participantDetails?: unknown;
  participantCount?: number | null;
  participationMode?: 'individual' | 'team' | null;
  event: { department: { name: string } };
  college: { name: string };
  paymentProof: { review: { decision: 'approved' | 'rejected' | null } | null } | null;
};

export function registrationExportScope(role: 'ADMIN' | 'HOD', departmentIds: string[]) {
  return role === 'ADMIN' ? {} : { event: { departmentId: { in: departmentIds } } };
}

export async function registrationWorkbook(rows: ExportRegistration[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ZEAL 25.0';
  const sheet = workbook.addWorksheet('All Registrations', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Registration Reference', key: 'reference', width: 27 },
    { header: 'Student Name', key: 'student', width: 26 },
    { header: 'Email', key: 'email', width: 32 },
    { header: 'Phone Number', key: 'phone', width: 19 },
    { header: 'College / University', key: 'college', width: 34 },
    { header: 'Department', key: 'department', width: 21 },
    { header: 'Event Name', key: 'event', width: 31 },
    { header: 'Registration Date', key: 'date', width: 23 },
    { header: 'Registration Status', key: 'status', width: 22 },
    { header: 'Payment Status', key: 'paymentStatus', width: 21 },
    { header: 'Regular Fee (INR)', key: 'regularFee', width: 20 },
    { header: 'Discount (INR)', key: 'discount', width: 20 },
    { header: 'Final Payable Amount (INR)', key: 'payable', width: 29 },
    { header: 'Team Name', key: 'teamName', width: 25 },
    { header: 'Team Size', key: 'teamSize', width: 15 },
    { header: 'Team Members', key: 'teamMembers', width: 38 },
    { header: 'Participation Mode', key: 'participationMode', width: 20 },
    { header: 'Participant Count', key: 'participantCount', width: 18 },
    { header: 'Additional Participant Details', key: 'participantDetails', width: 70 },
    { header: 'UTR / Transaction Reference', key: 'utr', width: 31 },
    { header: 'Pricing Mode', key: 'pricingMode', width: 19 },
    { header: 'Student ID Verified', key: 'idVerified', width: 21 },
    { header: 'Rejection Reason', key: 'rejectionReason', width: 40 },
  ];
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF911E75' } };
  sheet.autoFilter = { from: 'A1', to: 'T1' };
  for (const row of rows) {
    const paymentStatus = row.paymentProof?.review?.decision
      ?? (row.paymentProof ? 'pending' : row.payablePaise === 0 ? 'not required' : 'no proof');
    sheet.addRow({
      reference: row.reference, student: row.applicantName, email: row.applicantEmail,
      phone: row.phone, college: row.college.name, department: row.event.department.name,
      event: row.eventNameSnapshot, date: row.submittedAt, status: row.status,
      paymentStatus, regularFee: row.originalFeePaise === null ? null : row.originalFeePaise / 100,
      discount: row.discountPaise === null ? null : row.discountPaise / 100,
      payable: row.payablePaise === null ? null : row.payablePaise / 100,
      teamName: row.teamName ?? '',
      teamSize: row.participantCount ?? (row.teamName || Array.isArray(row.teamMembers) ? 1 + (Array.isArray(row.teamMembers) ? row.teamMembers.length : 0) : null),
      teamMembers: Array.isArray(row.teamMembers) ? row.teamMembers.filter((name): name is string => typeof name === 'string').join(', ') : '',
      participationMode: row.participationMode ?? row.pricingMode,
      participantCount: row.participantCount ?? 1,
      participantDetails: Array.isArray(row.participantDetails) ? row.participantDetails.map((person) => { const p = person as Record<string, unknown>; return [p.fullName, p.email, p.phone, p.collegeName ?? p.otherCollegeName, p.course, p.branch, p.year].filter(Boolean).join(' · '); }).join('\n') : '',
      utr: row.utr ?? '', pricingMode: row.pricingMode,
      idVerified: row.idVerified ? 'Yes' : 'No', rejectionReason: row.rejectionReason ?? '',
    });
  }
  sheet.getColumn('date').numFmt = 'dd mmm yyyy hh:mm';
  for (const key of ['regularFee', 'discount', 'payable']) sheet.getColumn(key).numFmt = '#,##0.00';
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
