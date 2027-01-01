export type ParsedStudentCoordinator = {
  name: string;
  phoneRaw: string;
  phoneNormalized: string | null;
  contactStatus: 'verified' | 'pending_verification';
};

export function normalizeIndianMobile(phone: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

export function parseStudentCoordinators(value: string): ParsedStudentCoordinator[] {
  const found: ParsedStudentCoordinator[] = [];
  const phonePattern = /(?<!\d)(?:\+?91[ \t-]*)?[6-9]\d(?:[ \t-]*\d){7,8}(?!\d)/g;
  let previousEnd = 0;
  for (const match of value.matchAll(phonePattern)) {
    const phoneText = match[0];
    const start = match.index ?? 0;
    const rawName = value.slice(previousEnd, start)
      .split(/[\n,&]/).at(-1) ?? '';
    const name = rawName.trim().split(/[ \t]{2,}/).at(-1)?.trim().replace(/^[-:–—\s]+|[-:–—\s]+$/g, '') ?? '';
    const phoneRaw = phoneText.replace(/\D/g, '');
    if (name) {
      const phoneNormalized = normalizeIndianMobile(phoneText);
      found.push({ name, phoneRaw, phoneNormalized, contactStatus: phoneNormalized ? 'verified' : 'pending_verification' });
    }
    previousEnd = start + phoneText.length;
  }
  return found;
}

export function normalizeEventText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export type MatchableEvent = { id: string; name: string; festivalName: string; departmentName: string };
export type WorkbookEvent = { departmentName: string; eventName: string; uniqueName: string };

const departmentAliases: Record<string, string> = {
  'b tech': 'btech', 'btech': 'btech', 'mba': 'mba', 'bca': 'bca',
  'bba and b com': 'bbabcom', 'bba b com': 'bbabcom', 'bbabcom': 'bbabcom',
  'b ab ed': 'babed', 'b a b ed': 'babed', 'babed': 'babed',
};
export function normalizeDepartment(value: string): string {
  const key = normalizeEventText(value).replace(/\b(com|tech|ed)\b/g, '$1');
  return departmentAliases[key.replace(/ /g, '')] ?? departmentAliases[key] ?? key.replace(/ /g, '');
}

const explicitAliases: Record<string, string> = {
  'btech|digital poaster making': 'digital poster making',
};

export function matchWorkbookEvent(source: WorkbookEvent, events: MatchableEvent[]): MatchableEvent | null {
  const department = normalizeDepartment(source.departmentName);
  const candidates = events.filter(event => normalizeDepartment(event.departmentName) === department);
  const unique = normalizeEventText(source.uniqueName);
  const original = normalizeEventText(source.eventName);
  const alias = explicitAliases[`${department}|${original}`];
  for (const target of [unique, original, alias].filter((x): x is string => Boolean(x))) {
    const matches = candidates.filter(event => [event.name, event.festivalName].some(value => normalizeEventText(value) === target));
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) return null;
  }
  return null;
}
