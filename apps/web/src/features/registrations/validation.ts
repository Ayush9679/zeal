import { z } from 'zod';

export const studentDetailsSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name'),
  email: z.email('Enter a valid email'),
  phone: z.string().regex(/^\+?[0-9]{10,15}$/, 'Enter a valid phone number'),
  eventId: z.string().min(1, 'Select an event'),
  teamName: z.string().trim().optional(),
  teamMembers: z.array(z.string().trim().min(2)).optional(),
});

export const paymentDetailsSchema = z
  .object({
    utr: z.string(),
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

export type StudentDetailsForm = z.infer<typeof studentDetailsSchema>;
export type PaymentDetailsForm = z.infer<typeof paymentDetailsSchema>;
