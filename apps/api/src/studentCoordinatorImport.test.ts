import { describe, expect, it } from 'vitest';
import { matchWorkbookEvent, normalizeIndianMobile, parseStudentCoordinators } from './studentCoordinatorImport.js';

describe('student coordinator workbook parsing', () => {
  it('parses multiple entries and keeps hyphenated names intact', () => {
    expect(parseStudentCoordinators('Krishna-Yadav-751835487 & Vanshika-9953527805')).toEqual([
      { name: 'Krishna-Yadav', phoneRaw: '751835487', phoneNormalized: null, contactStatus: 'pending_verification' },
      { name: 'Vanshika', phoneRaw: '9953527805', phoneNormalized: '+919953527805', contactStatus: 'verified' },
    ]);
  });
  it('keeps names before colon separators and parses every MBA contact', () => {
    expect(parseStudentCoordinators('Ms. Samriddhi: 9810310956\nMr. PrithviRaj : 9793023839').map(row => row.name)).toEqual(['Ms. Samriddhi', 'Mr. PrithviRaj']);
  });
  it('normalizes spaced mobile numbers without changing their digits', () => {
    expect(parseStudentCoordinators('Priyanshu  98114 87350, Vivek 81145 29107')).toEqual([
      { name: 'Priyanshu', phoneRaw: '9811487350', phoneNormalized: '+919811487350', contactStatus: 'verified' },
      { name: 'Vivek', phoneRaw: '8114529107', phoneNormalized: '+918114529107', contactStatus: 'verified' },
    ]);
  });
  it('accepts a source number that already includes the Indian country code', () => {
    expect(parseStudentCoordinators('Coordinator: +91 98103 10956')[0]).toMatchObject({ name: 'Coordinator', phoneRaw: '919810310956', phoneNormalized: '+919810310956', contactStatus: 'verified' });
  });
  it('supports consecutive whitespace-separated coordinator entries', () => {
    expect(parseStudentCoordinators('Ms Yamini 8178356884                        Ms Anuska 9457880487').map(row => row.name)).toEqual(['Ms Yamini', 'Ms Anuska']);
  });
  it('avoids duplicate country codes and rejects non-mobile or incomplete values', () => {
    expect(normalizeIndianMobile('+91 98103 10956')).toBe('+919810310956');
    expect(normalizeIndianMobile('919810310956')).toBe('+919810310956');
    expect(normalizeIndianMobile('751835487')).toBeNull();
    expect(normalizeIndianMobile('1234567890')).toBeNull();
  });
});

describe('department-scoped event matching', () => {
  const events = [
    { id: 'one', name: 'Coding', festivalName: 'CODE STORM', departmentName: 'B.Tech' },
    { id: 'two', name: 'Digital Poster Making', festivalName: 'PIXEL PERFECT', departmentName: 'B.Tech' },
    { id: 'three', name: 'Coding', festivalName: 'Different event', departmentName: 'BCA' },
  ];
  it('matches exact unique or original names inside the worksheet department', () => {
    expect(matchWorkbookEvent({ departmentName: 'B. Tech', eventName: 'coding', uniqueName: 'code-storm' }, events)?.id).toBe('one');
    expect(matchWorkbookEvent({ departmentName: 'B. Tech', eventName: 'Digital Poaster Making', uniqueName: 'unknown' }, events)?.id).toBe('two');
  });
  it('rejects ambiguous department-scoped matches', () => {
    const duplicate = [...events, { id: 'four', name: 'Coding', festivalName: 'CODE STORM', departmentName: 'B.Tech' }];
    expect(matchWorkbookEvent({ departmentName: 'B.Tech', eventName: 'Coding', uniqueName: 'CODE STORM' }, duplicate)).toBeNull();
  });
});
