/**
 * Customer-data masking. By default the AI sees enough to help ("Ava T. in Portland, US, email
 * a***@example.com") but not enough to identify or contact the person.
 */

export function maskEmail(email: string | undefined | null): string | undefined {
  if (!email) return undefined;
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

export function maskPhone(phone: string | undefined | null): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `***-${digits.slice(-4)}`;
}

/** First name plus surname initial: "Ava Turner" becomes "Ava T.". */
export function maskName(
  first: string | undefined | null,
  last: string | undefined | null,
): string | undefined {
  const firstName = (first ?? '').trim();
  const lastName = (last ?? '').trim();
  if (!firstName && !lastName) return undefined;
  if (!lastName) return firstName;
  return `${firstName} ${lastName[0]}.`.trim();
}

const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/gi;
const PHONE_IN_TEXT = /\+?\d[\d\s().-]{6,}\d/g;

/**
 * Masks email addresses and phone-like numbers inside free text such as order notes. Best effort:
 * names and street addresses written in free text are not detected.
 */
export function scrubText(text: string): string {
  return text
    .replace(EMAIL_IN_TEXT, (match) => maskEmail(match) ?? '***')
    .replace(PHONE_IN_TEXT, (match) => maskPhone(match) ?? '***');
}

export interface AddressInput {
  first_name?: string;
  last_name?: string;
  company?: string;
  address_1?: string;
  address_2?: string;
  city?: string;
  state?: string;
  postcode?: string;
  country?: string;
  email?: string;
  phone?: string;
}

export interface PublicAddress {
  name?: string;
  company?: string;
  address?: string;
  city?: string;
  state?: string;
  postcode?: string;
  country?: string;
  email?: string;
  phone?: string;
}

const blankToUndefined = (value: string | undefined): string | undefined =>
  value && value.trim() ? value.trim() : undefined;

/**
 * Formats a WooCommerce billing or shipping address. Masked: name as "Ava T.", city/state/country
 * only, email and phone partly hidden. Unmasked: everything.
 */
export function formatAddress(
  input: AddressInput | undefined | null,
  showPii: boolean,
): PublicAddress | undefined {
  if (!input) return undefined;
  const result: PublicAddress = showPii
    ? {
        name: blankToUndefined(`${input.first_name ?? ''} ${input.last_name ?? ''}`),
        company: blankToUndefined(input.company),
        address: blankToUndefined([input.address_1, input.address_2].filter(Boolean).join(', ')),
        city: blankToUndefined(input.city),
        state: blankToUndefined(input.state),
        postcode: blankToUndefined(input.postcode),
        country: blankToUndefined(input.country),
        email: blankToUndefined(input.email),
        phone: blankToUndefined(input.phone),
      }
    : {
        name: maskName(input.first_name, input.last_name),
        city: blankToUndefined(input.city),
        state: blankToUndefined(input.state),
        country: blankToUndefined(input.country),
        email: maskEmail(input.email),
        phone: maskPhone(input.phone),
      };
  const entries = Object.entries(result).filter(([, value]) => value !== undefined);
  return entries.length > 0 ? (Object.fromEntries(entries) as PublicAddress) : undefined;
}
