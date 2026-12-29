import { randomUUID } from 'node:crypto';
import type { CreditQuote, PaymentCreditsService } from './extensions';
import { decimal } from './totals';

/**
 * Payment credits (1.30): codes of an add-on (`shop.payment-credits`, e.g.
 * gift cards) that pay part or all of an order. They are a way to pay, not a
 * discount: the order's taxes and `total` stay as they are, the credits are
 * kept beside them (`credits`, `creditsTotal`) and the gateway collects only
 * what is left (`dueOf`). Pure helpers here; the cart, the checkout and the
 * pages use them.
 */

/** A credit applied to a cart or an order, in cents. */
export interface AppliedCredit {
  code: string;
  label: string;
  amount: number;
}

/** A code as shown to people: its last four characters (`····AB12`). */
export const maskCode = (code: string): string =>
  code.length <= 4 ? code : `····${code.slice(-4)}`;

/** The cents of an amount kept as a decimal string. */
const cents = (value: string | number | null | undefined) =>
  Math.round(Number(value ?? 0) * 100) || 0;

/**
 * What is left to collect of an order once its credits are taken (1.30), as
 * a decimal string like `total`: what the gateways charge, what a bank
 * transfer or cash on delivery asks. Never below 0.
 */
export const dueOf = (order: {
  total: string | number;
  creditsTotal?: string | number | null;
}): string => decimal(Math.max(0, cents(order.total) - cents(order.creditsTotal)));

/**
 * The credits a quote keeps from the add-on's answer (the most each code can
 * pay): only the codes asked, once each, in the cart's order, whole cents,
 * one after the other and together never more than what they may pay
 * (`coverable`); a code that may not pay the shipping (`shipping: false`)
 * not more than what is left of it without the shipping (`shipping`, with
 * its tax). Codes answered with a message and nothing to pay are dropped
 * from the cart with that message.
 */
export function creditsOf(
  codes: string[],
  answer: CreditQuote[],
  coverable: number,
  shipping = 0,
): { credits: AppliedCredit[]; rejected: { code: string; message: string }[] } {
  const credits: AppliedCredit[] = [];
  const rejected: { code: string; message: string }[] = [];
  const all = Math.max(0, coverable);
  let taken = 0;
  for (const code of codes) {
    const found = answer.find(
      (a) => a && typeof a.code === 'string' && a.code.toLowerCase() === code.toLowerCase(),
    );
    if (!found) continue;
    const amount = Math.max(0, Math.round(Number(found.amount) || 0));
    if (amount === 0 && typeof found.message === 'string' && found.message) {
      rejected.push({ code, message: found.message.slice(0, 300) });
      continue;
    }
    const limit = found.shipping === false ? Math.max(0, all - Math.max(0, shipping)) : all;
    const amountTaken = Math.min(amount, Math.max(0, limit - taken));
    taken += amountTaken;
    credits.push({ code, label: String(found.label ?? '').slice(0, 100), amount: amountTaken });
  }
  return { credits, rejected };
}

/** The credits as an order keeps them: masked codes, decimal amounts. */
export const orderCredits = (credits: AppliedCredit[]) =>
  credits
    .filter((c) => c.amount > 0)
    .map((c) => ({ code: maskCode(c.code), label: c.label, amount: decimal(c.amount) }));

/**
 * Places an order paid in part by credits (1.30), with the add-on's calls
 * outside the shop's transactions: `redeem` spends the planned credits for
 * the order's id (chosen here) first, then `place` saves the order in its
 * own transaction. When `place` throws or does not place it (`placed` says
 * no: products changed, another problem), the add-on is asked to `release`
 * them. A `redeem` that throws (a `CreditRedeemError`) places nothing.
 * Without credits to spend only `place` runs.
 */
export async function placeWithCredits<T>(
  service: PaymentCreditsService | null,
  siteId: string,
  plan: {
    credits: AppliedCredit[];
    number: number;
    email: string;
    currency: string;
    locale: string;
  } | null,
  place: (orderId: string) => Promise<T>,
  placed: (result: T) => boolean,
): Promise<T> {
  const orderId = randomUUID();
  const spending = (plan?.credits ?? []).filter((c) => c.amount > 0);
  if (!service || !plan || !spending.length) return place(orderId);
  await service.redeem(siteId, {
    orderId,
    number: plan.number,
    email: plan.email,
    currency: plan.currency,
    locale: plan.locale,
    credits: spending.map((c) => ({ code: c.code, amount: c.amount })),
  });
  let result: T;
  try {
    result = await place(orderId);
  } catch (error) {
    await service.release(siteId, { orderId });
    throw error;
  }
  if (!placed(result)) await service.release(siteId, { orderId });
  return result;
}

/** Whether two plans of credits spend the same on the same codes. */
export const sameCredits = (a: AppliedCredit[], b: AppliedCredit[]) => {
  const spent = (list: AppliedCredit[]) =>
    list
      .filter((c) => c.amount > 0)
      .map((c) => `${c.code.toLowerCase()}=${c.amount}`)
      .join('|');
  return spent(a) === spent(b);
};

/**
 * What a gateway refund may give back (1.30): what the gateway took (the
 * order's total less its credits) less what it gave back already, in cents.
 * Credits go back to the add-on, never to the card.
 */
export const gatewayRefundable = (
  order: { total: string | number; creditsTotal?: string | number | null },
  gatewayRefunded: number,
): number => Math.max(0, cents(dueOf(order)) - gatewayRefunded);
