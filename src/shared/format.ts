export function formatCurrencyBRL(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = Math.floor(abs / 100);
  const centavos = String(abs % 100).padStart(2, '0');
  const reaisFormatted = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${reaisFormatted},${centavos}`;
}

export function formatPriceInput(cents: number): string {
  const reais = Math.floor(cents / 100);
  const centavos = String(cents % 100).padStart(2, '0');
  return `${reais},${centavos}`;
}

export function parsePriceBRLToCents(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  let str = String(raw).trim().replace(/^R\$\s*/i, '').trim();
  if (!str) return null;

  // Handle pt-BR (1.234,56 or 100,00) and plain dot decimal (100.00)
  if (str.includes(',')) {
    str = str.replace(/\./g, '').replace(',', '.');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    return null;
  }

  const [whole, frac = ''] = str.split('.');
  const cents =
    Number.parseInt(whole!, 10) * 100 +
    Number.parseInt(frac.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    return null;
  }
  return cents;
}

export function formatDateTimeDisplay(date: Date, timeZone = 'America/Sao_Paulo'): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone
  }).format(date);
}

export function formatDateTimeInputValue(date: Date, timeZone = 'America/Sao_Paulo'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

export function formatIsoWithOffset(date: Date, timeZone = 'America/Sao_Paulo'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset'
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  const rawOffset = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  let offset = '+00:00';
  if (rawOffset !== 'GMT' && rawOffset !== 'UTC') {
    const match = rawOffset.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (match) {
      offset = `${match[1]}${match[2]!.padStart(2, '0')}:${match[3] ?? '00'}`;
    }
  }
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}${offset}`;
}

export function parseDateTimeInZone(raw: unknown, timeZone = 'America/Sao_Paulo'): Date | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // If explicit timezone offset / Z is included, parse directly
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Otherwise interpret YYYY-MM-DDTHH:mm(:ss) in the configured timeZone
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) {
    const fallback = new Date(trimmed);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  }

  const [, y, mo, d, h, mi, s = '00'] = m;
  const tzOffset = timeZone === 'America/Sao_Paulo' ? '-03:00' : 'Z';
  const parsed = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${tzOffset}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
