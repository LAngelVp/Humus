import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { LOCAL_KEY } from '../../core/adapters/vault-io';
import { emptyVault, newNote } from '../../core/models/vault';
import { commands } from './commands';
import { ToolDialog } from './tool-dialog';
import { GlobalTools } from '../../core/state/global-tools';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ThemeService } from '../../core/services/theme.service';
import { CLOCK, PomodoroService } from '../../core/services/pomodoro.service';
import {
  appendSpeech,
  Recognizer,
  SPEECH_FACTORY,
  SpeechCaptureService,
} from '../../core/services/speech-capture.service';

describe('productividad', () => {
  it('dicta finales una vez, separa hipótesis y descarta callbacks de la sesión cancelada', async () => {
    const active: Recognizer = {
      lang: '',
      continuous: false,
      interimResults: false,
      onstart: null,
      onend: null,
      onerror: null,
      onresult: null,
      start() {
        this.onstart?.();
      },
      stop() {
        this.onend?.();
      },
      abort: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: SPEECH_FACTORY, useValue: () => active }] });
    const speech = TestBed.inject(SpeechCaptureService);
    expect(await speech.start('es')).toBe('listening');
    expect(await speech.start('es')).toBe('busy');
    const deliver = active.onresult!;
    const event = (text: string, final: boolean) => ({
      resultIndex: 0,
      results: [{ 0: { transcript: text }, length: 1, isFinal: final }],
    });
    deliver(event('prue', false));
    expect(speech.interimText()).toBe('prue');
    deliver(event('prueba', true));
    deliver(event('prueba', true));
    expect(appendSpeech('Manual', speech.finalText())).toBe('Manual prueba');
    speech.stop();
    expect(speech.finalText()).toBe('prueba');
    speech.cancel();
    deliver(event('tarde', true));
    expect(speech.finalText()).toBe('');
  });
  it('distingue falta de API y permiso denegado sin abrir una segunda sesión', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: SPEECH_FACTORY, useValue: null }] });
    expect(await TestBed.inject(SpeechCaptureService).start('es')).toBe('unsupported');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SPEECH_FACTORY,
          useValue: () => ({
            start() {
              this.onerror({ error: 'not-allowed' });
            },
            onerror: (_: { error: string }) => {},
            abort() {},
          }),
        },
      ],
    });
    const speech = TestBed.inject(SpeechCaptureService);
    expect(await speech.start('es')).toBe('denied');
    expect(speech.status()).toBe('denied');
  });
  it('busca comandos, enlaces y notas sin reactivar la sección oculta', () => {
    const vault = emptyVault(),
      note = newNote('Inbox/Serie.md', 'Serie 01'),
      hidden = {
        ...vault,
        notes: [note],
        config: {
          ...vault.config,
          sections: vault.config.sections.map((item) => ({ ...item, enabled: false })),
        },
      };
    expect(commands(hidden, 'serie')[0]).toMatchObject({ key: note.id, section: 'vault', group: 'Nota' });
    expect(commands(hidden, 'tema')).toHaveLength(1);
    expect(hidden.config.sections.every((item) => !item.enabled)).toBe(true);
  });
  it('ejecuta el comando elegido exactamente una vez desde la lista renderizada', async () => {
    localStorage.removeItem(LOCAL_KEY);
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ToolDialog),
      theme = TestBed.inject(ThemeService);
    fixture.detectChanges();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    Object.assign(dialog, {
      showModal: () => {
        dialog.open = true;
      },
      close: () => {
        dialog.open = false;
      },
    });
    const setTheme = vi.spyOn(theme, 'setTheme');
    TestBed.inject(GlobalTools).open('palette', null);
    fixture.detectChanges();
    await fixture.whenStable();
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=option]'),
    );
    buttons.find((option) => option.textContent?.includes('Cambiar tema'))!.click();
    const feedback = TestBed.inject(ActionFeedback), request = feedback.pending();
    expect(request?.title).toBe('Cambiar tema');
    expect(setTheme).not.toHaveBeenCalled();
    feedback.decide(request, true);
    feedback.decide(request, true);
    await fixture.whenStable();
    expect(setTheme).toHaveBeenCalledExactlyOnceWith('violet');
    expect(theme.theme()).toBe('violet');
  });
  it('pausa, reanuda y reconcilia una sola concentración tras dos reaperturas', async () => {
    localStorage.removeItem(LOCAL_KEY);
    let time = Date.now();
    const boot = () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [{ provide: CLOCK, useValue: () => time }] });
      return TestBed.inject(PomodoroService);
    };
    let timer = boot();
    expect(timer.display()).toBe('25:00');
    await timer.start();
    time += 60000;
    await timer.pause();
    expect(timer.display()).toBe('24:00');
    time += 5000;
    await timer.start();
    time += 24 * 60000;
    await timer.reconcile();
    expect(timer.display()).toBe('05:00');
    expect(timer.timer().completedFocusIds).toHaveLength(1);
    timer = boot();
    timer = boot();
    expect(timer.timer().completedFocusIds).toHaveLength(1);
    await timer.start();
    time += 300000;
    await timer.reconcile();
    expect(timer.display()).toBe('25:00');
    await timer.reset();
    expect(timer.timer().completedFocusIds).toHaveLength(1);
  });
});
