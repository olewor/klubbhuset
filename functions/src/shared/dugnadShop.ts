// Salgsdugnad med bestillingsside: produkter, bestillinger og oppsummering. Ren logikk.

import type { Dugnad, DugnadOrder, DugnadShop, OrderStatus } from './model';

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = { new: 'Ny', paid: 'Betalt', delivered: 'Levert' };
export const MAX_PRODUCTS = 20;
export const MAX_QTY = 99;

/** Feil i oppsettet av bestillingssiden, for skjemaet. */
export function validateShop(shop: DugnadShop, opts: { today?: string; originalClosesDay?: string } = {}): string[] {
  const e: string[] = [];
  if (!shop.products.length) e.push('Legg inn minst ett produkt.');
  if (shop.products.length > MAX_PRODUCTS) e.push(`Høyst ${MAX_PRODUCTS} produkter.`);
  for (const p of shop.products) {
    if (!p.name.trim()) e.push('Alle produkter må ha et navn.');
    if (!Number.isInteger(p.price) || p.price < 1 || p.price > 100000) e.push(`Prisen for «${p.name || 'produkt'}» må være et helt antall kroner.`);
  }
  if (!shop.payment.trim()) e.push('Skriv hvordan kjøperne betaler, f.eks. Vipps-nummeret til laget.');
  if (shop.closesDay && !/^\d{4}-\d{2}-\d{2}$/.test(shop.closesDay)) e.push('Velg en gyldig siste dag for bestilling.');
  else if (shop.closesDay && opts.today && shop.closesDay < opts.today && shop.closesDay !== opts.originalClosesDay) {
    e.push('Siste dag for bestilling har passert. Da vil ingen kunne bestille. Velg en dag fra i dag og fremover.');
  }
  return [...new Set(e)];
}

/** Siste dag kjøpere kan bestille. */
export const shopClosesDay = (d: Pick<Dugnad, 'day' | 'shop'>) => d.shop?.closesDay || d.day;

/** Om bestillingssiden tar imot bestillinger i dag. */
export function shopIsOpen(d: Pick<Dugnad, 'kind' | 'day' | 'shop'>, today: string): boolean {
  return d.kind === 'sale' && !!d.shop?.open && d.shop.products.length > 0 && today <= shopClosesDay(d);
}

export interface OrderInput {
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string;
  comment: string;
  lines: DugnadOrder['lines'];
  total: number;
}

/** Telefonnummer: 8–15 sifre (med eller uten landkode), ikke bare like sifre som 00000000. */
export function validPhone(phone: string): boolean {
  const v = phone.trim().replace(/[\s-]/g, '');
  if (!/^(\+|00)?\d{8,15}$/.test(v)) return false;
  const digits = v.replace(/^(\+|00)/, '');
  return !/^(\d)\1+$/.test(digits);
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Sjekker en bestilling mot produktene i dugnaden. Prisene hentes fra dugnaden, ikke fra kjøperen. */
export function parseOrder(body: unknown, shop: DugnadShop): { ok: true; value: OrderInput } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const buyerName = text(b.buyerName, 100);
  const buyerPhone = text(b.buyerPhone, 30);
  const buyerEmail = text(b.buyerEmail, 200).toLowerCase();
  if (!buyerName) return { ok: false, error: 'Skriv navnet ditt.' };
  if (buyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) return { ok: false, error: 'E-postadressen ser ikke riktig ut.' };
  if (buyerPhone && !validPhone(buyerPhone)) return { ok: false, error: 'Telefonnummeret ser ikke riktig ut. Skriv minst 8 sifre, f.eks. 912 34 567.' };
  if (!buyerPhone && !buyerEmail) return { ok: false, error: 'Skriv telefonnummer eller e-post, så laget kan nå deg om bestillingen.' };
  const qty = (b.qty && typeof b.qty === 'object' ? b.qty : {}) as Record<string, unknown>;
  const lines: OrderInput['lines'] = [];
  for (const p of shop.products) {
    const n = Number(qty[p.id] ?? 0);
    if (!Number.isFinite(n) || n === 0) continue;
    if (!Number.isInteger(n) || n < 0 || n > MAX_QTY) return { ok: false, error: `Antall må være et helt tall fra 0 til ${MAX_QTY}.` };
    lines.push({ productId: p.id, name: p.name, price: p.price, qty: n });
  }
  if (!lines.length) return { ok: false, error: 'Velg minst ett produkt.' };
  const total = lines.reduce((a, l) => a + l.price * l.qty, 0);
  return { ok: true, value: { buyerName, buyerPhone, buyerEmail, comment: text(b.comment, 500), lines, total } };
}

export interface SalesSummary {
  orders: number;
  total: number;
  byProduct: { productId: string; name: string; qty: number; total: number }[];
  bySeller: { sellerId: string | null; name: string; qty: number; total: number }[];
  unpaid: number;
}

/** Oppsummering for laget: per produkt (til innkjøp) og per selger. */
export function summarizeOrders(orders: Pick<DugnadOrder, 'sellerId' | 'sellerName' | 'lines' | 'total' | 'status'>[]): SalesSummary {
  const prod = new Map<string, SalesSummary['byProduct'][number]>();
  const sell = new Map<string, SalesSummary['bySeller'][number]>();
  let total = 0, unpaid = 0;
  for (const o of orders) {
    total += o.total;
    if (o.status === 'new') unpaid += o.total;
    const key = o.sellerId ?? '';
    const s = sell.get(key) ?? { sellerId: o.sellerId, name: o.sellerName || 'Uten selger', qty: 0, total: 0 };
    for (const l of o.lines) {
      const p = prod.get(l.productId) ?? { productId: l.productId, name: l.name, qty: 0, total: 0 };
      p.qty += l.qty; p.total += l.qty * l.price;
      prod.set(l.productId, p);
      s.qty += l.qty;
    }
    s.total += o.total;
    sell.set(key, s);
  }
  return {
    orders: orders.length, total, unpaid,
    byProduct: [...prod.values()],
    bySeller: [...sell.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'nb')),
  };
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Bestillingene som CSV (semikolon, for norsk Excel). */
export function ordersCsv(orders: Pick<DugnadOrder, 'createdAt' | 'sellerName' | 'buyerName' | 'buyerPhone' | 'buyerEmail' | 'comment' | 'lines' | 'total' | 'status'>[], products: { id: string; name: string }[]): string {
  const head = ['Tidspunkt', 'Selger', 'Kjøper', 'Telefon', 'E-post', ...products.map((p) => p.name), 'Sum kr', 'Status', 'Kommentar'];
  const rows = orders.map((o) => [
    new Date(o.createdAt).toLocaleString('nb-NO', { timeZone: 'Europe/Oslo' }),
    o.sellerName, o.buyerName, o.buyerPhone, o.buyerEmail,
    ...products.map((p) => o.lines.filter((l) => l.productId === p.id).reduce((a, l) => a + l.qty, 0)),
    o.total, ORDER_STATUS_LABEL[o.status], o.comment,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
