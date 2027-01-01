import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { registrationExportScope, registrationWorkbook, type ExportRegistration } from './registrationExport.js';

const row = (reference: string, department: string, event: string, status: ExportRegistration['status'], decision: 'approved' | 'rejected' | null): ExportRegistration => ({
  reference, applicantName: `Student ${reference}`, applicantEmail: `${reference}@example.test`, phone: '9999999999',
  eventNameSnapshot: event, utr: `UTR-${reference}`, idVerified: false, pricingMode: 'team', rejectionReason: null,
  submittedAt: new Date('2026-12-24T09:00:00Z'), status,
  originalFeePaise: 20000, discountPaise: 10000, payablePaise: 10000,
  teamName: 'Team Alpha', teamMembers: ['Member Two'],
  event: { department: { name: department } }, college: { name: 'Mangalmay Group of Institutions' },
  paymentProof: { review: { decision } },
});

describe('registration export', () => {
  it('scopes HOD data to assignments while Admin can include every department', () => {
    expect(registrationExportScope('ADMIN', [])).toEqual({});
    expect(registrationExportScope('HOD', ['btech', 'mba'])).toEqual({ event: { departmentId: { in: ['btech', 'mba'] } } });
    expect(registrationExportScope('HOD', [])).toEqual({ event: { departmentId: { in: [] } } });
  });

  it('exports every supplied registration across events with accurate payment states', async () => {
    const rows = [row('ONE', 'B.Tech', 'Turbo AI Challenge', 'pending', null), row('TWO', 'MBA', 'Caselet', 'approved', 'approved'), row('THREE', 'BCA', 'Coding', 'rejected', 'rejected')];
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await registrationWorkbook(rows));
    const sheet = workbook.getWorksheet('All Registrations')!;
    expect(sheet.rowCount).toBe(4);
    expect(sheet.getRow(2).getCell('A').value).toBe('ONE');
    expect(sheet.getRow(3).getCell('F').value).toBe('MBA');
    expect(sheet.getRow(4).getCell('G').value).toBe('Coding');
    expect([2, 3, 4].map((index) => sheet.getRow(index).getCell('J').value)).toEqual(['pending', 'approved', 'rejected']);
    expect(sheet.getRow(2).getCell('K').value).toBe(200);
    expect(sheet.getRow(2).getCell('L').value).toBe(100);
    expect(sheet.getRow(2).getCell('M').value).toBe(100);
    expect(sheet.getRow(2).getCell('O').value).toBe(2);
    expect(sheet.getRow(2).getCell('P').value).toBe('Member Two');
    expect(sheet.getRow(2).getCell('T').value).toBe('UTR-ONE');
  });

  it('does not cap the export at a visible page size and handles no rows', async () => {
    const many = Array.from({ length: 105 }, (_, index) => row(`R${index}`, 'B.Tech', 'Coding', 'pending', null));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await registrationWorkbook(many));
    expect(workbook.getWorksheet('All Registrations')?.rowCount).toBe(106);
    const empty = new ExcelJS.Workbook();
    await empty.xlsx.load(await registrationWorkbook([]));
    expect(empty.getWorksheet('All Registrations')?.rowCount).toBe(1);
  });
});
