import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList,CdkDropListGroup } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy,Component,computed,inject,signal } from '@angular/core';
import { ActivatedRoute,RouterLink } from '@angular/router';
import { parseISO } from 'date-fns';
import { Id,PipelineItem,Stage,stages,uid } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { PageHead } from '../../shared/ui/feature-page';
import { IconComponent } from '../../shared/ui/icon';
import { civil,daysFor,EditorialService,progress,stageNames,stepDate,validDay } from './editorial.service';

@Component({
  imports: [RouterLink, PageHead, IconComponent, CdkDrag, CdkDragHandle, CdkDropList, CdkDropListGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './editorial.html',
  styleUrl: './editorial.css',
})
export class Editorial {
  protected readonly sync = inject(VaultSyncService);
  protected readonly service = inject(EditorialService);
  private readonly route = inject(ActivatedRoute);
  protected readonly calendar = this.route.snapshot.data['calendar'] === true;
  protected readonly stages = stages;
  protected readonly names = stageNames;
  protected readonly progress = progress;
  private readonly queryDate = this.route.snapshot.queryParamMap.get('fecha') ?? '';
  protected readonly cursor = signal(validDay(this.queryDate) ? this.queryDate : civil(new Date()));
  protected readonly selectedId = signal<string | null>(this.route.snapshot.queryParamMap.get('pieza'));
  protected readonly selection = computed(() =>
    this.sync.snapshot().pipeline.filter((item) => item.id === this.selectedId()),
  );
  protected readonly message = signal('');
  protected readonly view = computed(() => this.sync.snapshot().config.calendarView);
  protected readonly days = computed(() => daysFor(this.cursor(), this.view()));
  protected readonly period = computed(() =>
    new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' }).format(parseISO(this.cursor())),
  );
  protected readonly columns = computed(() =>
    this.stages.map((stage) => ({
      stage,
      items: this.sync
        .snapshot()
        .pipeline.filter((item) => item.stage === stage)
        .sort((left, right) => left.position - right.position),
    })),
  );
  protected readonly byDay = computed(() => {
    const days = new Map<string, PipelineItem[]>();
    for (const item of this.sync.snapshot().pipeline)
      if (item.scheduledFor) {
        const list = days.get(item.scheduledFor) ?? [];
        list.push(item);
        days.set(item.scheduledFor, list);
      }
    return days;
  });
  protected readonly weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  protected async create(input: HTMLInputElement) {
    const id = await this.service.add(input.value);
    if (id) {
      input.value = '';
      this.selectedId.set(id);
    }
  }
  protected async remove(item: PipelineItem) {
    if (
      !window.confirm(
        `¿Eliminar «${item.title}» del tablero y del calendario, junto con sus tareas? La nota y el enlace vinculados se conservarán.`,
      )
    )
      return;
    const result = await this.service.remove(item.id);
    if (result.ok && this.selectedId() === item.id) this.selectedId.set(null);
    this.message.set(result.ok ? 'Pieza eliminada.' : 'No se pudo eliminar la pieza.');
  }
  protected setDate(value: string) {
    if (validDay(value)) this.cursor.set(value);
  }
  protected step(delta: number) {
    this.cursor.set(stepDate(this.cursor(), this.view(), delta));
  }
  protected setView(calendarView: 'month' | 'week') {
    void this.sync.edit((v) => ({ ...v, config: { ...v.config, calendarView } }));
  }
  protected drop(event: CdkDragDrop<Stage, Stage, Id<'piece'>>) {
    void this.service.move(event.item.data, event.container.data, event.currentIndex);
  }
  protected async save(
    item: PipelineItem,
    title: string,
    description: string,
    date: string,
    note: string,
    link: string,
    stage: string,
  ) {
    if (!title.trim() || (date && !validDay(date)) || !stages.some((value) => value === stage)) return;
    const vault = this.sync.snapshot(),
      noteId = vault.notes.find((record) => record.id === note)?.id ?? null,
      inspirationId = vault.links.find((record) => record.id === link)?.id ?? null;
    const res = await this.service.patch(item.id, {
      title: title.trim(),
      description,
      scheduledFor: date || null,
      noteId,
      inspirationId,
    });
    if (res.ok && stage !== item.stage) await this.service.move(item.id, stage as Stage);
    if (res.ok && date && this.calendar) this.setDate(date);
    this.message.set(res.ok ? 'Pieza guardada.' : 'No guardado.');
  }
  protected check(item: PipelineItem, id: Id<'check'>) {
    void this.service.patch(item.id, {
      checklist: item.checklist.map((task) => (task.id === id ? { ...task, done: !task.done } : task)),
    });
  }
  protected taskText(item: PipelineItem, id: Id<'check'>, value: string) {
    if (value.trim())
      void this.service.patch(item.id, {
        checklist: item.checklist.map((task) => (task.id === id ? { ...task, text: value.trim() } : task)),
      });
  }
  protected addTask(item: PipelineItem, input: HTMLInputElement) {
    if (input.value.trim()) {
      void this.service.patch(item.id, {
        checklist: [...item.checklist, { id: uid<'check'>(), text: input.value.trim(), done: false }],
      });
      input.value = '';
    }
  }
  protected removeTask(item: PipelineItem, id: Id<'check'>) {
    void this.service.patch(item.id, { checklist: item.checklist.filter((task) => task.id !== id) });
  }
}