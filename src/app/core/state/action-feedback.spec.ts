import { TestBed } from '@angular/core/testing';
import { ActionFeedback } from './action-feedback';

describe('ActionFeedback', () => {
  afterEach(() => vi.useRealTimers());

  it('solo ejecuta la decisión vigente y lo hace dentro del gesto de aceptación', () => {
    const feedback = TestBed.inject(ActionFeedback),
      first = { title: 'Copiar', cancel: vi.fn() },
      next = { title: 'Guardar' };
    const copy = vi.fn(),
      save = vi.fn();
    feedback.ask(first, copy);
    feedback.ask(next, save);
    expect(feedback.pending()).toBe(first);
    feedback.decide(first, false);
    expect(first.cancel).toHaveBeenCalledOnce();
    feedback.ask(next, save);
    feedback.decide(first, true);
    expect(copy).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    feedback.decide(next, true);
    expect(save).toHaveBeenCalledOnce();
    feedback.decide(next, true);
    expect(save).toHaveBeenCalledOnce();
    expect(feedback.pending()).toBeNull();
  });

  it('no actúa sobre un destino cambiado y libera el toast al cerrar o vencer', () => {
    vi.useFakeTimers();
    const feedback = TestBed.inject(ActionFeedback),
      execute = vi.fn(),
      cancel = vi.fn();
    const request = { title: 'Eliminar nota', valid: () => false, cancel };
    feedback.ask(request, execute);
    feedback.decide(request, true);
    expect(execute).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(feedback.toast()?.text).toContain('La acción cambió');
    feedback.pause();
    vi.advanceTimersByTime(9000);
    expect(feedback.toast()).not.toBeNull();
    feedback.resume();
    vi.advanceTimersByTime(6500);
    expect(feedback.toast()).toBeNull();
    feedback.notify('Guardado.');
    feedback.dismiss();
    expect(feedback.toast()).toBeNull();
  });
});
