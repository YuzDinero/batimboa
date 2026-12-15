import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api';
import { BudgetPage } from './budget';
import { Nouveau } from './nouveau';

async function setup(url: string) {
  const estimate = vi.fn().mockResolvedValue({
    lowFcfa: 10_680_000, highFcfa: 16_020_000, lowEurCents: 1_628_156, highEurCents: 2_442_233, steps: [],
  });
  const createProject = vi.fn().mockResolvedValue({ id: 'test' });
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'budget', component: BudgetPage },
        { path: 'chantiers/nouveau', component: Nouveau },
        { path: 'chantiers/:id', component: BudgetPage },
      ]),
      { provide: Api, useValue: { estimate, createProject } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const settled = () => harness.fixture.whenStable();
  await settled();
  const page = () => harness.routeNativeElement!;
  const fill = async (selector: string, value: string) => {
    const field = page().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await settled();
  };
  return { harness, page, fill, settled, estimate, createProject };
}

describe('Estimation du budget', () => {
  it('initialise la surface depuis un lien vers une estimation', async () => {
    const { page, estimate } = await setup('/budget?surfaceM2=89&city=yaounde&finish=std');
    expect(page().querySelector<HTMLInputElement>('#surface')?.value).toBe('89');
    expect(estimate).toHaveBeenLastCalledWith(89, 'yaounde', 'std');
  });

  it('calcule la surface saisie et synchronise les raccourcis', async () => {
    const { page, fill, settled, estimate } = await setup('/budget');
    await fill('#surface', '89');
    expect(estimate).toHaveBeenLastCalledWith(89, 'yaounde', 'std');
    expect(page().querySelector('.total')?.textContent?.replace(/\s/g, ' ')).toContain('Environ 16 300 € à 24 400 €');
    const presets = page().querySelector('.seg')!;
    expect(presets.querySelector('[aria-pressed=true]')).toBeNull();
    presets.querySelector('button')!.click();
    await settled();
    expect(page().querySelector<HTMLInputElement>('#surface')?.value).toBe('80');
    expect(estimate).toHaveBeenLastCalledWith(80, 'yaounde', 'std');
  });

  it('masque les anciens montants et bloque la création si la surface est invalide', async () => {
    const { page, fill, estimate } = await setup('/chantiers/nouveau');
    estimate.mockClear();
    for (const value of ['', '9', '89.5', '5001']) {
      await fill('#surface', value);
      expect(page().querySelector('.total')).toBeNull();
      expect(page().querySelector<HTMLButtonElement>('main > button.btn')?.disabled).toBe(true);
    }
    expect(estimate).not.toHaveBeenCalled();
    for (const value of ['10', '5000']) {
      await fill('#surface', value);
      expect(estimate).toHaveBeenLastCalledWith(Number(value), 'yaounde', 'std');
    }
  });

  it('conserve les choix du simulateur jusqu’à la création du chantier', async () => {
    const { harness, page, fill, estimate, createProject } = await setup('/budget');
    await fill('#surface', '89');
    page().querySelector<HTMLButtonElement>('[aria-labelledby="l-city"] button')!.click();
    page().querySelector<HTMLButtonElement>('[aria-labelledby="l-fin"] button')!.click();
    await harness.fixture.whenStable();
    const link = page().querySelector('a.btn')!;
    await harness.navigateByUrl(link.getAttribute('href')!, Nouveau);
    await fill('#name', 'Maison test');
    expect(estimate).toHaveBeenLastCalledWith(89, 'douala', 'eco');
    page().querySelector<HTMLButtonElement>('main > button.btn')!.click();
    await harness.fixture.whenStable();
    expect(createProject).toHaveBeenCalledWith({ name: 'Maison test', surfaceM2: 89, city: 'douala', finish: 'eco' });
  });
});
