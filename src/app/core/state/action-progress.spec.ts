import { createEnvironmentInjector, DestroyRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActionProgress } from './action-progress';

describe('progreso de acciones explícitas', () => {
  afterEach(() => vi.useRealTimers());
  it('conserva una sola etiqueta mientras haya trabajo y libera las claves tras fallar', async () => {
    vi.useFakeTimers();
    const progress = TestBed.inject(ActionProgress);
    let resolve!: () => void, reject!: (reason: Error) => void;
    const first = progress.run('Copiando…', () => new Promise<void>((done) => (resolve = done)), 'copy:1');
    const duplicate = vi.fn();
    expect(progress.run('Copiando…', duplicate, 'copy:1')).toBe(first);
    expect(duplicate).not.toHaveBeenCalled();
    const second = progress.run('Moviendo…', () => new Promise<void>((_, fail) => (reject = fail)), 'move:2');
    expect(progress.label()).toBe('Moviendo…');
    reject(Error('Sin permiso'));
    await expect(second).rejects.toThrow('Sin permiso');
    expect(progress.label()).toBe('Copiando…');
    vi.advanceTimersByTime(250);
    expect(progress.label()).toBe('Copiando…');
    resolve();
    await first;
    expect(progress.label()).toBe('');
    await progress.run('Moviendo…', duplicate, 'move:2');
    expect(duplicate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(250);
    expect(progress.label()).toBe('');
  });
  it('inicia trabajo síncrono sin perder el gesto y no deja activa una operación breve o que lanza', async () => {
    vi.useFakeTimers();
    const progress = TestBed.inject(ActionProgress),
      job = vi.fn(() => 42);
    const result = progress.run('Editando…', job);
    expect(job).toHaveBeenCalledOnce();
    expect(await result).toBe(42);
    expect(progress.label()).toBe('Editando…');
    await expect(
      progress.run('Copiando…', () => {
        throw Error('No disponible');
      }),
    ).rejects.toThrow('No disponible');
    vi.advanceTimersByTime(250);
    expect(progress.label()).toBe('');
  });
  it('retira solo la acción de la vista destruida aunque el proveedor responda después', () => {
    vi.useFakeTimers();
    const progress = TestBed.inject(ActionProgress);
    const scope = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const finishSave = progress.begin('Guardando…');
    const finishPreview = progress.begin('Cargando…', scope.get(DestroyRef));
    vi.advanceTimersByTime(250);
    scope.destroy();
    expect(progress.label()).toBe('Guardando…');
    finishPreview();
    expect(progress.label()).toBe('Guardando…');
    finishSave();
    expect(progress.label()).toBe('');
  });
});
