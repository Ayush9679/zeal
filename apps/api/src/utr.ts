export const DUPLICATE_UTR_MESSAGE = 'This transaction reference number has already been submitted. Please verify your UTR and enter a unique transaction reference.';

export function normalizeUtr(value: string | undefined): string | undefined {
  const normalized = value?.trim().toUpperCase();
  return normalized || undefined;
}
