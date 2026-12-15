import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Api, type ProjectDocument } from '../core/api';
import { DocumentsPanel } from './documents-panel';

async function setup(projectId?: string) {
  const documents = vi.fn<() => Promise<ProjectDocument[]>>().mockResolvedValue([]);
  const addDocument = vi.fn().mockResolvedValue({});
  const removeDocument = vi.fn().mockResolvedValue(undefined);
  const documentUrl = (pid: string, id: string) => '/api/projects/' + pid + '/documents/' + id;
  TestBed.configureTestingModule({
    providers: [{ provide: Api, useValue: { documents, addDocument, removeDocument, documentUrl } }],
  });
  const fixture = TestBed.createComponent(DocumentsPanel);
  if (projectId) fixture.componentRef.setInput('projectId', projectId);
  await fixture.whenStable();
  const root: HTMLElement = fixture.nativeElement;
  async function select(index: number, file: File) {
    const picker = root.querySelectorAll('input')[index];
    Object.defineProperty(picker, 'files', { configurable: true, value: [file] });
    picker.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }
  return { fixture, root, select, documents, addDocument, removeDocument };
}

const pdf = new File(['%PDF-1.4'], 'titre.pdf', { type: 'application/pdf' });
const image = new File(['image'], 'permis.png', { type: 'image/png' });

describe('Documents du chantier', () => {
  it('garde les pièces facultatives en attente jusqu’à la création et permet de les retirer', async () => {
    const { fixture, root, select, documents, addDocument } = await setup();
    expect(root.textContent).toContain('sans les vérifier');
    expect(root.textContent).toContain('Facultatifs');
    expect(await fixture.componentInstance.uploadPending('projet')).toBe(true);
    await select(0, pdf);
    await select(1, image);
    expect(documents).not.toHaveBeenCalled();
    expect(addDocument).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('[aria-label="Retirer titre.pdf"]')!.click();
    expect(await fixture.componentInstance.uploadPending('projet')).toBe(true);
    expect(addDocument).toHaveBeenCalledExactlyOnceWith('projet', 'permis-de-construire', image);
  });

  it('continue les envois après une erreur et signale le dépôt incomplet', async () => {
    const { fixture, select, addDocument } = await setup();
    await select(0, pdf);
    await select(1, image);
    addDocument.mockRejectedValueOnce(new Error('Hors ligne'));
    expect(await fixture.componentInstance.uploadPending('projet')).toBe(false);
    expect(addDocument).toHaveBeenLastCalledWith('projet', 'permis-de-construire', image);
    expect(await fixture.componentInstance.uploadPending('projet')).toBe(true);
    expect(addDocument).toHaveBeenCalledTimes(3);
    expect(addDocument).toHaveBeenLastCalledWith('projet', 'titre-foncier', pdf);
  });

  it('ajoute au dossier existant, propose le téléchargement et demande confirmation avant suppression', async () => {
    const { fixture, root, select, documents, addDocument, removeDocument } = await setup('projet');
    await select(0, new File(['texte'], 'texte.txt', { type: 'text/plain' }));
    expect(root.querySelector('[role=alert]')?.textContent).toContain('PDF');
    expect(addDocument).not.toHaveBeenCalled();
    documents.mockResolvedValueOnce([{ id: 'pièce', kind: 'titre-foncier', name: pdf.name, bytes: 8, createdAt: '2026-01-01' }]);
    await select(0, pdf);
    expect(addDocument).toHaveBeenCalledExactlyOnceWith('projet', 'titre-foncier', pdf);
    expect(root.querySelector('a[download]')?.getAttribute('href')).toBe('/api/projects/projet/documents/pièce');
    root.querySelector<HTMLButtonElement>('[aria-label="Supprimer titre.pdf"]')!.click();
    await fixture.whenStable();
    expect(removeDocument).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('.file .danger')!.click();
    await fixture.whenStable();
    expect(removeDocument).toHaveBeenCalledExactlyOnceWith('projet', 'pièce');
    expect(root.querySelector('a[download]')).toBeNull();
  });
});
