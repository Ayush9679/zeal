import { describe, expect, it, vi } from 'vitest';
import { createMockPortalService } from './mockPortalService';

describe('mock portal service', () => {
  it('searches and filters events', async () => {
    const service = createMockPortalService();
    expect(
      (await service.listEvents({ search: 'Robo' })).map((item) => item.name),
    ).toEqual(['Robo Race']);
    expect(
      (await service.listEvents({ departmentId: 'cultural' })).map(
        (item) => item.name,
      ),
    ).toEqual(['Dance Competition']);
  });

  it('requires payment proof for paid events and updates review status', async () => {
    const service = createMockPortalService();
    const student = {
      fullName: 'Sample Student',
      email: 'sample@example.test',
      phone: '9999999999',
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
    expect((await service.listPaymentReviews()).length).toBe(1);
    await expect(
      service.reviewPayment(application.reference, 'rejected', ''),
    ).rejects.toThrow('A rejection reason is required');
    expect(
      (
        await service.reviewPayment(
          application.reference,
          'rejected',
          'Invalid proof',
        )
      ).status,
    ).toBe('rejected');
    expect(
      (await service.reviewPayment(application.reference, 'approved')).status,
    ).toBe('approved');
    objectUrl.mockRestore();
  });

  it('saves event edits in memory', async () => {
    const service = createMockPortalService();
    const item = (await service.getEvent('inno-quest'))!;
    await service.saveEvent({ ...item, venue: 'Hall A' });
    expect((await service.getEvent('inno-quest'))?.venue).toBe('Hall A');
  });
});
