export interface DateParts { Y: number; M: number; D: number; h: number; m: number; s: number }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TOKENS = /YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|HH|H|mm|ss/g;

function check(p: DateParts, text: string): DateParts {
  const d = new Date(Date.UTC(p.Y, p.M - 1, p.D));
  d.setUTCFullYear(p.Y);
  if (d.getUTCMonth() !== p.M - 1 || d.getUTCDate() !== p.D || p.h > 23 || p.m > 59 || p.s > 59) throw new Error(`"${text}" is not a real date`);
  return p;
}

/** Reads ISO dates, or the given pattern. Never guesses between day-first and month-first. */
export function parseDate(v: unknown, pattern?: string): DateParts {
  const text = String(v).trim();
  if (!pattern) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
    if (!m) throw new Error(`"${text}" is not in the form 2026-12-31. Set how the date is written, for example DD-MM-YYYY`);
    return check({ Y: +m[1], M: +m[2], D: +m[3], h: +(m[4] ?? 0), m: +(m[5] ?? 0), s: +(m[6] ?? 0) }, text);
  }
  const names: string[] = [];
  let re = '', last = 0;
  const lit = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  for (const t of pattern.matchAll(TOKENS)) {
    re += lit(pattern.slice(last, t.index));
    last = t.index + t[0].length;
    names.push(t[0]);
    re += t[0] === 'YYYY' ? '(\\d{4})' : t[0] === 'MMMM' || t[0] === 'MMM' || t[0] === 'dddd' ? '([A-Za-z]+)' : t[0].length === 1 ? '(\\d{1,2})' : '(\\d{2})';
  }
  const m = new RegExp(`^${re}${lit(pattern.slice(last))}$`).exec(text);
  if (!m) throw new Error(`"${text}" does not match ${pattern}`);
  const p: DateParts = { Y: 1970, M: 1, D: 1, h: 0, m: 0, s: 0 };
  names.forEach((t, i) => {
    const x = m[i + 1];
    if (t === 'YYYY') p.Y = +x;
    else if (t === 'YY') p.Y = +x + (+x < 70 ? 2000 : 1900);
    else if (t === 'MMMM' || t === 'MMM') {
      p.M = MONTHS.findIndex((n) => (t === 'MMMM' ? n : n.slice(0, 3)).toLowerCase() === x.toLowerCase()) + 1;
      if (!p.M) throw new Error(`"${x}" is not an English month name`);
    } else if (t[0] === 'M') p.M = +x;
    else if (t[0] === 'D') p.D = +x;
    else if (t[0] === 'H') p.h = +x;
    else if (t === 'mm') p.m = +x;
    else if (t === 'ss') p.s = +x;
  });
  return check(p, text);
}

const two = (n: number) => String(n).padStart(2, '0');
export function formatDate(p: DateParts, pattern = 'YYYY-MM-DD'): string {
  return pattern.replace(TOKENS, (t) => {
    switch (t) {
      case 'YYYY': return String(p.Y).padStart(4, '0');
      case 'YY': return two(p.Y % 100);
      case 'MMMM': return MONTHS[p.M - 1];
      case 'MMM': return MONTHS[p.M - 1].slice(0, 3);
      case 'MM': return two(p.M);
      case 'M': return String(p.M);
      case 'DD': return two(p.D);
      case 'D': return String(p.D);
      case 'dddd': return DAYS[new Date(Date.UTC(p.Y, p.M - 1, p.D)).getUTCDay()];
      case 'HH': return two(p.h);
      case 'H': return String(p.h);
      case 'mm': return two(p.m);
      default: return two(p.s);
    }
  });
}
