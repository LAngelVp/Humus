import { TestBed } from '@angular/core/testing';
import { ShellConfigStore } from '../../core/state/shell-config.store';
import { Workspace } from './workspace';
import { provideRouter } from '@angular/router';

describe('Dashboard de Fase 1', () => {
  it('proyecta el mismo orden y visibilidad en cápsula y secciones sin perder ajustes', async () => {
    TestBed.configureTestingModule({providers:[provideRouter([])]});
    const fixture = TestBed.createComponent(Workspace), store = TestBed.inject(ShellConfigStore);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('h1')?.textContent).toContain('Humus Inspiration');
    store.applyPreset('production'); await fixture.whenStable();
    expect([...root.querySelectorAll('.desktop-nav a')].map(link => link.getAttribute('href'))).toEqual(['#pipeline','#vault','#resources']);
    expect([...root.querySelectorAll('.destination')].map(section => section.id)).toEqual(['pipeline','vault','resources']);
    for (const id of [...store.visible()]) store.toggle(id);
    await fixture.whenStable(); expect(root.querySelectorAll('.destination')).toHaveLength(0);
    expect(root.querySelector('.empty-state button')).toBeTruthy(); expect(root.querySelector('#settings-button')).toBeTruthy();
  });
});