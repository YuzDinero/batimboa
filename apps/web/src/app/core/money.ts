const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
export const FCFA_PER_EUR = 655.957;
/** 1234500 cents → "12 345 €" with non-breaking spaces. */
export const eur = (cents: number) => nf.format(Math.round(cents / 100)).replace(/\s/g, ' ') + ' €';
export const eurRounded = (cents: number) => eur(Math.round(cents / 10000) * 10000);
export const mFcfa = (fcfa: number) => (fcfa / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M FCFA';
export const CITY_LABEL = { douala: 'Douala', yaounde: 'Yaoundé', bafoussam: 'Bafoussam', autre: 'Autre ville' } as const;
export const FINISH_LABEL = { eco: 'Économique', std: 'Standard', moy: 'Moyen standing' } as const;

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** "2027-03" → "mars 2027". */
export const monthLabel = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
/** The current month as "YYYY-MM", local time. */
export const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
/** Exact price with cents, e.g. "19,99 €" (whole amounts stay "5 €"). */
export const eurExact = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).replace(/\s/g, ' ') + ' €';
