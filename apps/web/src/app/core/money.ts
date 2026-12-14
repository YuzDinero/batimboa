const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
export const FCFA_PER_EUR = 655.957;
/** 1234500 cents → "12 345 €" with non-breaking spaces. */
export const eur = (cents: number) => nf.format(Math.round(cents / 100)).replace(/\s/g, ' ') + ' €';
export const eurRounded = (cents: number) => eur(Math.round(cents / 10000) * 10000);
export const mFcfa = (fcfa: number) => (fcfa / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M FCFA';
export const CITY_LABEL = { douala: 'Douala', yaounde: 'Yaoundé', bafoussam: 'Bafoussam', autre: 'Autre ville' } as const;
export const FINISH_LABEL = { eco: 'Économique', std: 'Standard', moy: 'Moyen standing' } as const;
