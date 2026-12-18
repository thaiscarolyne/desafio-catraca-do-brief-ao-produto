export function isValidEmail(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidCardNumber(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{16}$/.test(raw);
}

export function isPositiveInteger(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1 ? raw : null;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const n = Number.parseInt(raw.trim(), 10);
    return Number.isSafeInteger(n) && n >= 1 ? n : null;
  }
  return null;
}

export const TICKET_STATUS_LABEL: Record<string, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado'
};

export const EVENT_STATUS_LABEL: Record<string, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado'
};
