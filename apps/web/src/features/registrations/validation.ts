import { z } from 'zod';

export const studentDetailsSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name'),
    email: z.email('Enter a valid email'),
    phone: z.string().regex(/^\+?[0-9]{10,15}$/, 'Enter a valid phone number'),
    collegeId: z.string().min(1, 'Select a college'),
    mangalmayId: z.string().trim().optional(),
    otherCollegeName: z.string().trim().max(200).optional(),
    idVerified: z.boolean(),
    collegeStudent: z.boolean().optional(),
    eventId: z.string().min(1, 'Select an event'),
    teamName: z.string().trim().optional(),
    teamMembers: z.array(z.string().trim().min(2)).optional(),
    participationMode: z.enum(['individual', 'team']).default('individual'),
    participantCount: z.number().int().min(1).default(1),
    participantDetails: z.array(z.object({ fullName: z.string().trim().min(2, 'Enter full name'), email: z.email('Enter a valid email'), phone: z.string().regex(/^\+?[0-9]{10,15}$/, 'Enter a valid phone number'), collegeId: z.string().min(1, 'Select a college'), otherCollegeName: z.string().trim().max(200).optional(), mangalmayId: z.string().trim().optional(), collegeStudent: z.boolean().optional(), idVerified: z.boolean().optional() })).default([]),
  })
  .superRefine((value, context) => {
    if (value.participationMode === 'team') {
      if (!value.teamName) context.addIssue({ code: 'custom', path: ['teamName'], message: 'Enter a team name' });
      if (value.participantCount < 2 || value.participantDetails.length !== value.participantCount - 1) context.addIssue({ code: 'custom', path: ['participantCount'], message: 'Enter details for every group member' });
    }
    if (value.collegeId === 'others' && !value.otherCollegeName) context.addIssue({ code: 'custom', path: ['otherCollegeName'], message: 'Enter your institution name' });
    if (value.collegeStudent && (!value.mangalmayId || !value.idVerified)) context.addIssue({ code: 'custom', path: ['mangalmayId'], message: 'Verify your college barcode' });
    value.participantDetails.forEach((member, index) => {
      if (member.collegeId === 'others' && !member.otherCollegeName) context.addIssue({ code: 'custom', path: ['participantDetails', index, 'otherCollegeName'], message: 'Enter the institution name' });
      if (member.collegeStudent && (!member.mangalmayId || !member.idVerified)) context.addIssue({ code: 'custom', path: ['participantDetails', index, 'mangalmayId'], message: 'Verify this college barcode' });
    });
    const barcodes = [value.collegeStudent ? value.mangalmayId : undefined, ...value.participantDetails.map(member => member.collegeStudent ? member.mangalmayId : undefined)].filter(Boolean);
    if (new Set(barcodes).size !== barcodes.length) context.addIssue({ code: 'custom', path: ['teamName'], message: 'Each participant must use a different barcode' });
  });

export const paymentDetailsSchema = z
  .object({
    utr: z.string().transform((value) => value.trim()),
    screenshot: z.instanceof(File).nullable(),
  })
  .superRefine((value, context) => {
    if (!value.utr.trim())
      context.addIssue({
        code: 'custom',
        path: ['utr'],
        message: 'Enter the UTR',
      });
    if (!value.screenshot)
      context.addIssue({
        code: 'custom',
        path: ['screenshot'],
        message: 'Upload a payment screenshot',
      });
    if (
      value.screenshot &&
      !['image/png', 'image/jpeg', 'image/webp'].includes(value.screenshot.type)
    )
      context.addIssue({
        code: 'custom',
        path: ['screenshot'],
        message: 'Use a PNG, JPEG, or WebP image',
      });
  });

export function paymentDetailsSchemaFor(paidEvent: boolean, maxBytes?: number, acceptedMimeTypes = ['image/jpeg', 'image/png', 'image/webp']) {
  return z.object({
    utr: z.string().transform((value) => value.trim()),
    screenshot: z.instanceof(File).nullable(),
  }).superRefine((value, context) => {
    if (!paidEvent) return;
    if (!value.utr.trim()) context.addIssue({ code: 'custom', path: ['utr'], message: 'Enter the UTR' });
    if (!value.screenshot) context.addIssue({ code: 'custom', path: ['screenshot'], message: 'Upload a payment screenshot' });
    if (value.screenshot && !acceptedMimeTypes.includes(value.screenshot.type)) context.addIssue({ code: 'custom', path: ['screenshot'], message: 'Use a PNG, JPEG, or WebP image' });
    if (value.screenshot && maxBytes !== undefined && value.screenshot.size > maxBytes) context.addIssue({ code: 'custom', path: ['screenshot'], message: `Payment screenshot must be ${maxBytes / (1024 * 1024)} MiB or smaller` });
  });
}

export type StudentDetailsForm = z.infer<typeof studentDetailsSchema>;
export type PaymentDetailsForm = z.infer<typeof paymentDetailsSchema>;
