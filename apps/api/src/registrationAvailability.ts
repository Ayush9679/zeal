export type RegistrationAvailability = {
  open: boolean;
  status: 'open' | 'closed' | 'upcoming';
  message: string;
};

/** Interpret datetime-local strings as Asia/Kolkata wall-clock times, independent of server timezone. */
export function kolkataDateTime(value: string): Date | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const utc = Date.UTC(year, month - 1, day, hour, minute) - 330 * 60_000;
  const date = new Date(utc);
  const check = new Date(utc + 330 * 60_000);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || check.getUTCHours() !== hour || check.getUTCMinutes() !== minute) return undefined;
  return date;
}

export function validRegistrationWindow(opensAt: string, closesAt: string): boolean {
  if (opensAt && !kolkataDateTime(opensAt)) return false;
  if (closesAt && !kolkataDateTime(closesAt)) return false;
  const open = opensAt ? kolkataDateTime(opensAt)!.getTime() : undefined;
  const close = closesAt ? kolkataDateTime(closesAt)!.getTime() : undefined;
  return open === undefined || close === undefined || open < close;
}

export function registrationAvailability(input: {
  environmentEnabled: boolean;
  globalEnabled: boolean;
  eventEnabled: boolean;
  opensAt?: string | null;
  closesAt?: string | null;
}, now = new Date()): RegistrationAvailability {
  if (!input.environmentEnabled) return { open: false, status: 'closed', message: 'Registration is temporarily unavailable.' };
  if (!input.globalEnabled || !input.eventEnabled) return { open: false, status: 'closed', message: 'Registration is closed for this event.' };
  const opens = input.opensAt ? kolkataDateTime(input.opensAt) : undefined;
  const closes = input.closesAt ? kolkataDateTime(input.closesAt) : undefined;
  if (opens && now < opens) return { open: false, status: 'upcoming', message: `Registration opens ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(opens)} IST.` };
  if (closes && now >= closes) return { open: false, status: 'closed', message: 'The registration window has closed.' };
  return { open: true, status: 'open', message: 'Registration is open.' };
}
