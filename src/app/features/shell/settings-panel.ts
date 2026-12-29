import { CdkDrag, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, DOCUMENT, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { MotionLevel, PRESETS, SECTION_INFO, SectionId } from '../../core/models/shell';
import { SmoothScrollService } from '../../core/services/smooth-scroll.service';
import { ThemeService } from '../../core/services/theme.service';
import { ShellConfigStore } from '../../core/state/shell-config.store';
import { IconComponent } from '../../shared/ui/icon';
import { SyncPanel } from './sync-panel';
import { GitHubSyncPanel } from './github-sync-panel';

@Component({ selector: 'cv-settings', imports: [CdkDrag, CdkDragHandle, CdkDropList, IconComponent, SyncPanel, GitHubSyncPanel],
  templateUrl: './settings-panel.html', styleUrl: './settings-panel.css', changeDetection: ChangeDetectionStrategy.OnPush })
export class SettingsPanel {
  protected readonly store = inject(ShellConfigStore);
  protected readonly theme = inject(ThemeService);
  protected readonly scroll = inject(SmoothScrollService);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly element = viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  private release?: () => void;
  private trigger?: HTMLElement;
  protected readonly openPanel=signal(false);
  protected readonly presets = PRESETS;
  protected readonly info = SECTION_INFO;
  protected readonly levels: readonly { value: MotionLevel; label: string }[] = [
    { value: 'off', label: 'Sin movimiento' }, { value: 'reduced', label: 'Reducido' }, { value: 'full', label: 'Completo' },
  ];
  constructor() { inject(DestroyRef).onDestroy(() => this.unlock()); }
  open(trigger: HTMLElement, section?: SectionId): void {
    const dialog = this.element().nativeElement;
    if (dialog.open) return;
    this.unlock(); this.trigger = trigger; this.openPanel.set(true); dialog.showModal(); this.release = this.scroll.suspend();
    this.doc.documentElement.classList.add('panel-open');
    if (section) dialog.querySelector<HTMLButtonElement>(`[data-toggle="${section}"]`)?.focus();
    if(trigger.dataset['sync'])afterNextRender(()=>{if(dialog.open)dialog.querySelector<HTMLElement>(trigger.dataset['sync']==='github'?'#github-sync-heading':'#local-sync-heading')?.focus();},{injector:this.injector});
  }
  private unlock(): void {
    this.release?.(); this.release = undefined; this.doc.documentElement.classList.remove('panel-open');
  }
  protected close(event?: Event): void {
    event?.preventDefault(); event?.stopPropagation(); this.element().nativeElement.close(); this.onClosed();
  }
  protected onClosed(): void {
    const dialog = this.element().nativeElement, trigger = this.trigger;
    if (dialog.open || !trigger) return;
    this.theme.commitGlassOpacity();
    this.openPanel.set(false);
    this.unlock();
    this.trigger = undefined;
    afterNextRender(() => {
      if (!dialog.open) (trigger.isConnected ? trigger : this.doc.getElementById('settings-button'))?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  protected backdrop(event: MouseEvent): void {
    const dialog = this.element().nativeElement;
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) this.close();
  }
}