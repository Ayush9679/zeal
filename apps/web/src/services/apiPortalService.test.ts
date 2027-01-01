import { describe, expect, it } from 'vitest';
import { paymentAmountFromDisplay } from './apiPortalService';

describe('display pricing conversion', () => {
  it.each([
    ['₹100', 10000],
    ['₹100 per team', 10000],
    ['Early bird: ₹99', 9900],
    ['Free', 0],
    ['Registration included', 0],
    ['Contact the coordinator', null],
    ['', null],
  ])('converts %s to numeric payable paise %s', (label, expected) => {
    expect(paymentAmountFromDisplay(label)).toBe(expected);
  });
});
