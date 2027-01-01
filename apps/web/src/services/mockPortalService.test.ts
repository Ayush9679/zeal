import { describe, expect, it, vi } from 'vitest';
import { createMockPortalService } from './mockPortalService';

describe('mock portal service', () => {
  it('searches and filters events', async () => {
    const service = createMockPortalService();
    expect(
      (await service.listEvents({ search: 'Robo' })).map((item) => item.name),
    ).toEqual(['Robo Race']);
    expect(
      (await service.listEvents({ departmentId: 'ba-bed' })).map(
        (item) => item.name,
      ),
    ).toEqual([
      'Stand-Up Comedy',
      'Nail Art Competition',
      'Fashion Show',
      'Face-Painting Competition',
      'Dance Competition',
    ]);
  });

  it('requires payment proof for paid events and updates review status', async () => {
    const service = createMockPortalService();
    const student = {
      fullName: 'Sample Student',
      email: 'sample@example.test',
      phone: '9999999999',
      collegeId: 'amity-university',
    };
    await expect(
      service.submitRegistration('coding', student, {
        utr: '',
        screenshot: null,
      }),
    ).rejects.toThrow('UTR and screenshot are required');
    const objectUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-proof');
    const screenshot = new File(['sample'], 'sample.png', {
      type: 'image/png',
    });
    const application = await service.submitRegistration('coding', student, {
      utr: 'TEST123',
      screenshot,
    });
    expect(application.status).toBe('pending');
    expect(application.utr).toBe('TEST123');
    expect(application.proofPreviewUrl).toBe('blob:mock-proof');
    expect((await service.listPaymentReviews()).length).toBe(1);
    expect(
      (await service.reviewPayment(application.reference, 'rejected')).status,
    ).toBe('rejected');
    await expect(service.reviewPayment(application.reference, 'approved')).rejects.toThrow('Payment review already decided');
    const second = await service.submitRegistration('coding', student, { utr: 'TEST124', screenshot });
    expect((await service.reviewPayment(second.reference, 'approved')).status).toBe('approved');
    objectUrl.mockRestore();
  });

  it('saves event edits in memory', async () => {
    const service = createMockPortalService();
    const item = (await service.getEvent('inno-quest'))!;
    await service.saveEvent({ ...item, venue: 'Hall A' });
    expect((await service.getEvent('inno-quest'))?.venue).toBe('Hall A');
  });
  it('verifies a fictional ID and snapshots the discounted fee before later event edits', async () => {
    const service = createMockPortalService();
    const objectUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-proof');
    const payment = {
      utr: 'TEST456',
      screenshot: new File(['sample'], 'sample.png', { type: 'image/png' }),
    };
    const student = {
      fullName: 'Demo Student',
      email: 'demo@example.test',
      phone: '9999999999',
      collegeId: 'mangalmay-group-of-institutions',
      mangalmayId: 'MGI-TEST-1001',
    };
    const registration = await service.submitRegistration(
      'turbo-ai-challenge',
      student,
      payment,
    );
    expect(registration.idVerified).toBe(true);
    expect(registration.originalFeePaise).toBe(20000);
    expect(registration.discountPaise).toBe(10000);
    expect(registration.payablePaise).toBe(10000);
    const event = (await service.getEvent('turbo-ai-challenge'))!;
    await service.saveEvent({
      ...event,
      fee: 400,
      rules: ['Updated rule'],
      venue: 'Hall A',
      startTime: '10:00',
      coordinatorIds: ['Coordinator A'],
    });
    expect((await service.getEvent('turbo-ai-challenge'))?.rules).toEqual([
      'Updated rule',
    ]);
    expect((await service.getEvent('turbo-ai-challenge'))?.venue).toBe(
      'Hall A',
    );
    expect((await service.getEvent('turbo-ai-challenge'))?.startTime).toBe(
      '10:00',
    );
    expect(
      (await service.getEvent('turbo-ai-challenge'))?.coordinatorIds,
    ).toEqual(['Coordinator A']);
    expect(
      (await service.getRegistration(registration.reference))?.payablePaise,
    ).toBe(10000);
    const invalid = await service.submitRegistration(
      'turbo-ai-challenge',
      { ...student, mangalmayId: 'NOPE' },
      payment,
    );
    expect(invalid.idVerified).toBe(false);
    expect(invalid.payablePaise).toBe(40000);
    objectUrl.mockRestore();
  });
});
