import { describe, expect, it } from 'vitest';
import { fromMinor, paypalFees, stripeFees } from './gateways';

/** Fees and nets as the providers give them (1.32): signed like the movement. */
describe('transaction fees', () => {
  it('read Stripe balance transactions, added up for a dispute', () => {
    expect(
      stripeFees([{ id: 'txn_1', amount: 2550, fee: 100, net: 2450, currency: 'eur' }]),
    ).toEqual({ fee: '1.00', net: '24.50', gross: '25.50', currency: 'EUR', balanceRef: 'txn_1' });
    expect(
      stripeFees([
        { id: 'txn_d', amount: -1000, fee: 1500, net: -2500, currency: 'eur' },
        { id: 'txn_r', amount: 1000, fee: -1500, net: 2500, currency: 'eur' },
      ]),
    ).toMatchObject({ fee: '0.00', net: '0.00', balanceRef: 'txn_d' });
    expect(fromMinor(1200, 'JPY')).toBe('1200');
  });

  it('read PayPal breakdowns: a refund gives the fee back and takes the net', () => {
    const capture = {
      gross_amount: { value: '25.50', currency_code: 'EUR' },
      paypal_fee: { value: '1.22', currency_code: 'EUR' },
      net_amount: { value: '24.28', currency_code: 'EUR' },
    };
    expect(paypalFees(capture, 1)).toEqual({
      fee: '1.22',
      net: '24.28',
      gross: '25.50',
      currency: 'EUR',
    });
    expect(paypalFees({ ...capture, gross_amount: { value: '10.00' } }, -1)).toEqual({
      fee: '-1.22',
      net: '-24.28',
      gross: '-10.00',
      currency: 'EUR',
    });
    // No breakdown: not known, never 0.
    expect(paypalFees(undefined, 1)).toBeNull();
  });
});
