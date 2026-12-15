import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api';
import { Outbox } from '../core/outbox';
import { ChantierPage } from './chantier';
import { Rejoindre } from './rejoindre';

function enter(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('Formats de saisie', () => {
  it('montre le format du code et accepte un code collé avec espaces et minuscules', async () => {
    const join = vi.fn().mockResolvedValue({ projectId: 'test' });
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'chantiers/:id', component: ChantierPage }]), { provide: Api, useValue: { join } }],
    });
    const fixture = TestBed.createComponent(Rejoindre);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const field = root.querySelector('input')!;
    enter(field, 'bat-a27');
    await fixture.componentInstance.join();
    expect(join).not.toHaveBeenCalled();
    enter(field, ' bat-a27- k4p9qx ');
    expect(root.querySelector('#' + field.getAttribute('aria-describedby'))?.textContent).toContain('BAT-A27-K4P9QX');
    await fixture.componentInstance.join();
    expect(join).toHaveBeenCalledExactlyOnceWith('BAT-A27-K4P9QX');
  });

  it('explique les formats et protège le montant et le mois avant enregistrement', async () => {
    const api = {
      project: async () => ({
        id: 'p', role: 'owner', members: [],
        steps: [{ id: 's', position: 1, name: 'Fondations', amountCents: 50000, status: 'todo' }],
      }),
      proofs: async () => [], challenges: async () => [], documents: async () => [], issues: async () => [],
      updateStep: vi.fn().mockResolvedValue(undefined),
    };
    const outbox = { delivered: signal(0), pending: signal([]), items: signal([]), failed: signal([]), refresh: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: Api, useValue: api }, { provide: Outbox, useValue: outbox }],
    });
    const fixture = TestBed.createComponent(ChantierPage);
    fixture.componentRef.setInput('id', 'p');
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('.timeline .btn.link')!.click();
    await fixture.whenStable();
    const amount = root.querySelector<HTMLInputElement>('#amt-s')!;
    const month = root.querySelector<HTMLInputElement>('#mon-s')!;
    const submit = root.querySelector<HTMLButtonElement>('.edit button[type=submit]')!;
    expect(root.querySelector('#amt-hint-s')?.textContent).toContain('3500');
    expect(root.querySelector('#mon-s-hint')?.textContent).toContain('mars 2027');
    for (const invalid of ['', '-1', '12.5', '1000001']) {
      enter(amount, invalid);
      await fixture.whenStable();
      expect(submit.disabled).toBe(true);
    }
    enter(amount, '3500');
    await fixture.whenStable();
    expect(submit.disabled).toBe(false);
    // Simulate a browser that falls back to a plain text field.
    month.type = 'text';
    enter(month, '2027-13');
    await fixture.whenStable();
    expect(root.querySelector('#mon-s-hint')?.textContent).toContain('AAAA-MM');
    expect(submit.disabled).toBe(true);
    expect(api.updateStep).not.toHaveBeenCalled();
    enter(month, '2027-03');
    await fixture.whenStable();
    submit.click();
    await fixture.whenStable();
    expect(api.updateStep).toHaveBeenCalledExactlyOnceWith('p', 's', { amountCents: 350000, plannedFor: '2027-03' });
  });
});
