// Currency-safe revenue aggregation helpers for the Earn-First Pilot Hub
import type { EarnFirstOrder } from '../../types';

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  INR: '₹',
  EUR: '€',
  GBP: '£',
};

export function formatCurrencyAmount(amount: number, currency: string): string {
  const code = (currency || 'USD').toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code] || `${code} `;
  return `${symbol}${amount.toLocaleString('en-US')}`;
}

export function groupRevenueByCurrency(orders: EarnFirstOrder[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const order of orders) {
    if (order.status !== 'payment_confirmed' && order.status !== 'drafting' && order.status !== 'reviewed' && order.status !== 'delivered') {
      continue;
    }
    const code = (order.currency || 'USD').toUpperCase();
    totals[code] = (totals[code] || 0) + (Number.isFinite(order.price) ? order.price : 0);
  }
  return totals;
}
