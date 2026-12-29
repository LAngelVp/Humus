import { CdkDrag, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, DOCUMENT, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { MotionLevel, PRESETS, SECTION_INFO, SectionId } from '../../core/models/shell';
import { SmoothScrollService } from '../../core/services/smooth-scroll.service';
import { ThemeService } from '../../core/services/theme.service';
import { ShellConfigStore } from '../../core/state/shell-config.store';
import { IconComponent } from '../../shared/ui/icon';
import { SyncPanel } from './sync-panel';
import { GitHubSyncPanel } from './github-sync-panel';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';

@Component({ selector: 'cv-settings', imports: [CdkDrag, CdkDragHandle, CdkDropList, IconComponent, SyncPanel, GitHubSyncPanel, ConfirmAction],
  templateUrl: './settings-panel.html', styleUrl: './settings-panel.css', changeDetection: ChangeDetectionStrategy.OnPush })
export class SettingsPanel {
  private readonly feedback=inject(ActionFeedback);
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
  protected move(from:number,to:number){const sections=this.store.sections(),item=sections[from];if(from===to||!item||!sections[to])return;this.feedback.ask({title:'Mover sección',detail:`${this.info[item.id].title}: posición ${to+1}.`,valid:()=>this.store.sections()===sections},()=>this.store.move(from,to));}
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
    this.theme.confirmGlassOpacity();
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