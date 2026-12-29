import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { parseISO } from 'date-fns';
import { Id, PipelineItem, Stage, stages, uid } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { PageHead } from '../../shared/ui/feature-page';
import { IconComponent } from '../../shared/ui/icon';
import {
  civil,
  daysFor,
  EditorialService,
  progress,
  stageNames,
  stepDate,
  validDay,
} from './editorial.service';

@Component({
  imports: [
    RouterLink,
    PageHead,
    IconComponent,
    CdkDrag,
    CdkDragHandle,
    CdkDropList,
    CdkDropListGroup,
    ConfirmAction,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './editorial.html',
  styleUrl: './editorial.css',
})
export class Editorial {
  private readonly actions = inject(ActionProgress);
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
  private readonly feedback = inject(ActionFeedback);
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
    const title = input.value;
    if (!title.trim()) return;
    const id = await this.actions.run(
      'Creando pieza…',
      () => this.service.add(title),
      'piece:new:' + title.trim(),
    );
    if (id) {
      input.value = '';
      this.selectedId.set(id);
    }
  }
  protected async remove(item: PipelineItem) {
    const key = 'piece:delete:' + item.id;
    if (this.actions.isPending(key)) return;
    const result = await this.actions.run('Eliminando pieza…', () => this.service.remove(item.id), key);
    if (result.ok && this.selectedId() === item.id) this.selectedId.set(null);
    this.feedback.notify(result.ok ? 'Pieza eliminada.' : 'No se pudo eliminar la pieza.');
  }
  protected setDate(value: string) {
    if (validDay(value)) this.cursor.set(value);
  }
  protected step(delta: number) {
    this.cursor.set(stepDate(this.cursor(), this.view(), delta));
  }
  protected setView(calendarView: 'month' | 'week') {
    void this.actions.run(
      'Cambiando vista…',
      () => this.sync.edit((v) => ({ ...v, config: { ...v.config, calendarView } })),
      'calendar:view:' + calendarView,
    );
  }
  protected edit(item: PipelineItem) {
    void this.actions.run('Editando pieza…', () => this.selectedId.set(item.id));
  }
  protected move(id: Id<'piece'>, stage: Stage, position: number) {
    const piece = this.sync.snapshot().pipeline.find((item) => item.id === id),
      revision = this.sync.state().revision;
    if (!piece) return;
    this.feedback.ask(
      {
        title: 'Mover pieza',
        detail: `«${piece.title}» → ${stageNames[stage]}, posición ${position + 1}.`,
        valid: () => this.sync.state().revision === revision,
      },
      () =>
        void this.actions.run(
          'Moviendo pieza…',
          () => this.service.move(id, stage, position),
          `piece:move:${id}:${stage}:${position}`,
        ),
    );
  }
  protected drop(event: CdkDragDrop<Stage, Stage, Id<'piece'>>) {
    void this.move(event.item.data, event.container.data, event.currentIndex);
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
    return this.actions.run(
      'Guardando pieza…',
      async () => {
        let res = await this.service.patch(item.id, {
          title: title.trim(),
          description,
          scheduledFor: date || null,
          noteId,
          inspirationId,
        });
        if (res.ok && stage !== item.stage) res = await this.service.move(item.id, stage as Stage);
        if (res.ok && date && this.calendar) this.setDate(date);
        this.feedback.notify(res.ok ? 'Pieza guardada.' : 'No guardado.');
      },
      'piece:save:' + item.id,
    );
  }
  protected check(item: PipelineItem, id: Id<'check'>) {
    void this.actions.run(
      'Actualizando tarea…',
      () =>
        this.service.patch(item.id, {
          checklist: item.checklist.map((task) => (task.id === id ? { ...task, done: !task.done } : task)),
        }),
      'task:check:' + id,
    );
  }
  protected taskText(item: PipelineItem, id: Id<'check'>, value: string) {
    if (value.trim())
      void this.actions.run(
        'Editando tarea…',
        () =>
          this.service.patch(item.id, {
            checklist: item.checklist.map((task) =>
              task.id === id ? { ...task, text: value.trim() } : task,
            ),
          }),
        'task:text:' + id + ':' + value,
      );
  }
  protected async addTask(item: PipelineItem, input: HTMLInputElement) {
    const text = input.value.trim();
    if (text) {
      const result = await this.actions.run(
        'Añadiendo tarea…',
        () =>
          this.service.patch(item.id, {
            checklist: [...item.checklist, { id: uid<'check'>(), text, done: false }],
          }),
        'task:new:' + item.id + ':' + text,
      );
      if (result.ok && input.value.trim() === text) input.value = '';
    }
  }
  protected removeTask(item: PipelineItem, id: Id<'check'>) {
    void this.actions.run(
      'Eliminando tarea…',
      () => this.service.patch(item.id, { checklist: item.checklist.filter((task) => task.id !== id) }),
      'task:delete:' + id,
    );
  }
}
