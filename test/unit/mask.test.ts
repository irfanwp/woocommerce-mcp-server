import { describe, expect, it } from 'vitest';
import { formatAddress, maskEmail, maskName, maskPhone } from '../../src/privacy/mask.js';

describe('masking', () => {
  it('masks emails but keeps the domain', () => {
    expect(maskEmail('ava.turner@example.com')).toBe('a***@example.com');
    expect(maskEmail('')).toBeUndefined();
    expect(maskEmail('not-an-email')).toBe('***');
  });

  it('keeps only the last four digits of a phone number', () => {
    expect(maskPhone('+1-555-0110')).toBe('***-0110');
    expect(maskPhone('12')).toBe('***');
    expect(maskPhone(undefined)).toBeUndefined();
  });

  it('shortens surnames to an initial', () => {
    expect(maskName('Ava', 'Turner')).toBe('Ava T.');
    expect(maskName('Ava', '')).toBe('Ava');
    expect(maskName('', '')).toBeUndefined();
  });
});

describe('formatAddress', () => {
  const billing = {
    first_name: 'Ava',
    last_name: 'Turner',
    company: '',
    address_1: '100 Example Street',
    address_2: '',
    city: 'Portland',
    state: 'OR',
    postcode: '97201',
    country: 'US',
    email: 'ava.turner@example.com',
    phone: '+1-555-0110',
  };

  it('hides street, postcode and contact details by default', () => {
    expect(formatAddress(billing, false)).toEqual({
      name: 'Ava T.',
      city: 'Portland',
      state: 'OR',
      country: 'US',
      email: 'a***@example.com',
      phone: '***-0110',
    });
  });

  it('shows everything when PII is switched on', () => {
    expect(formatAddress(billing, true)).toEqual({
      name: 'Ava Turner',
      address: '100 Example Street',
      city: 'Portland',
      state: 'OR',
      postcode: '97201',
      country: 'US',
      email: 'ava.turner@example.com',
      phone: '+1-555-0110',
    });
  });

  it('returns undefined for an empty address', () => {
    expect(formatAddress({ first_name: '', city: '' }, false)).toBeUndefined();
    expect(formatAddress(undefined, false)).toBeUndefined();
  });
});
