const paymentStatusLabels: Record<string, string> = {
  pending: 'Payment submitted — awaiting administrator verification',
  approved: 'Payment verified by an administrator',
  rejected: 'Payment not verified — contact the ZEAL team',
  'not required': 'Payment not required',
  'no proof': 'Payment details not submitted',
};

export function paymentStatusLabel(status?: string) {
  return status ? paymentStatusLabels[status] ?? status : 'Unavailable';
}
