import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Preview, SyncCode, SyncResult, VaultSyncService } from '../../core/services/vault-sync.service';
import { githubMessages } from '../../core/models/github-sync';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';

export const syncMessages: Record<SyncCode, string> = {
  ...githubMessages,
  cancelled: 'Operación cancelada.',
  'not-ready': 'Bóveda no disponible.',
  unavailable: 'Esta operación necesita una carpeta vinculada y un navegador compatible.',
  permission: 'No hay permiso. Puedes editar en local y volver a vincular la carpeta.',
  quota: 'No hay espacio en el navegador. Exporta una copia del borrador.',
  'invalid-data': 'El archivo o sus referencias no son válidos.',
  'unsupported-version': 'Versión de bóveda no compatible.',
  'stale-revision': 'La bóveda cambió. Actualiza y revisa antes de guardar.',
  conflict: 'Hay versiones distintas. Revisa antes de reemplazar.',
  io: 'No se pudo completar la escritura o lectura.',
};

@Component({
  selector: 'cv-sync-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sync-panel.html',
  styles: `
    h3 {
      font: 550 17px var(--font-display);
    }
    p {
      font-size: 13px;
      color: var(--text-secondary);
      margin: 7px 0;
    }
    fieldset {
      border: 0;
      min-width: 0;
      padding: 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .actions button,
    label {
      border: 1px solid var(--line);
      border-radius: 5px;
      padding: 8px;
      font-size: 13px;
      min-height: 44px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    label {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
      width: 100%;
    }
    input {
      min-width: 0;
      width: 100%;
      max-width: 100%;
    }
    .remember {
      display: flex;
      border: 0;
      padding-inline: 0;
    }
    .remember input {
      width: 18px;
      height: 18px;
      accent-color: var(--accent-secondary);
    }
    button:disabled {
      opacity: 0.55;
    }
    .review {
      margin-top: 12px;
      border-left: 2px solid var(--accent-secondary);
      padding-left: 12px;
      overflow-wrap: anywhere;
    }
  `,
})
export class SyncPanel {
  private readonly feedback = inject(ActionFeedback);
  private readonly actions = inject(ActionProgress);
  private readonly labels = {
    'Vincular carpeta': 'Abriendo carpeta…',
    'Importar JSON': 'Leyendo respaldo…',
    'Actualizar carpeta': 'Actualizando carpeta…',
    'Reautorizar carpeta': 'Reautorizando carpeta…',
    'Resolver conflicto': 'Resolviendo conflicto…',
    Confirmar: 'Vinculando carpeta…',
    Desvincular: 'Desvinculando carpeta…',
  } as const;
  protected readonly sync = inject(VaultSyncService);
  protected readonly preview = signal<Preview | null>(null);
  protected readonly message = signal('');
  protected readonly bytes = signal(0);
  protected readonly messages = syncMessages;
  protected readonly busy = signal('');
  protected readonly remember = signal(true);
  private run(label: keyof typeof this.labels, work: () => Promise<void>, detail = '') {
    if (this.busy()) return;
    if (label === 'Confirmar') return this.perform(label, work);
    const revision = this.sync.state().revision,
      vaultId = this.sync.snapshot().vaultId;
    return this.feedback.ask(
      {
        title: label === 'Desvincular' ? 'Desvincular carpeta' : label,
        detail,
        danger: label === 'Desvincular' || label === 'Resolver conflicto',
        valid: () => this.sync.snapshot().vaultId === vaultId && this.sync.state().revision === revision,
      },
      () => void this.perform(label, work),
    );
  }
  private async perform(label: keyof typeof this.labels, work: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(label);
    this.message.set('');
    try {
      await this.actions.run(
        label === 'Confirmar' && this.preview()?.kind === 'backup'
          ? 'Restaurando respaldo…'
          : this.labels[label],
        work,
      );
    } catch {
      this.message.set(syncMessages.io);
    } finally {
      this.busy.set('');
    }
  }
  protected choose() {
    return this.run('Vincular carpeta', async () => {
      this.bytes.set(0);
      this.show(await this.sync.previewFolder());
    });
  }
  protected importFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (file)
      return this.run(
        'Importar JSON',
        async () => {
          this.bytes.set(file.size);
          this.show(await this.sync.previewImport(file));
        },
        file.name,
      );
    return;
  }
  private show(result: SyncResult<Preview>) {
    this.preview.set(result.ok ? result.value : null);
    this.message.set(result.ok ? '' : syncMessages[result.error.code]);
  }
  private report(result: SyncResult) {
    if (result.ok) this.feedback.notify('Operación completada.');
    this.message.set(result.ok ? '' : syncMessages[result.error.code]);
  }
  protected refresh() {
    return this.run('Actualizar carpeta', async () => this.report(await this.sync.refresh()));
  }
  protected authorize() {
    return this.run('Reautorizar carpeta', async () => this.report(await this.sync.authorizeFolder()));
  }
  protected resolve(
    id: Parameters<VaultSyncService['resolveConflict']>[0],
    choice: 'use-folder' | 'keep-local',
  ) {
    const path = this.sync.state().conflicts.find((item) => item.id === id)?.path;
    return this.run(
      'Resolver conflicto',
      async () => this.report(await this.sync.resolveConflict(id, choice)),
      `${path ?? ''}: ${choice === 'keep-local' ? 'conservar la versión local' : 'usar la versión de la carpeta'}.`,
    );
  }
  protected confirm(item: Preview) {
    return this.run('Confirmar', async () => {
      const result =
        item.kind === 'backup'
          ? await this.sync.confirmImport(item.token)
          : await this.sync.connectFolder(
              item.token,
              item.kind === 'empty-folder' ? 'seed-empty' : 'open',
              this.remember(),
            );
      this.preview.set(null);
      this.report(result);
    });
  }
  protected cancel() {
    this.preview.set(null);
    this.sync.cancelPreview();
    this.message.set('');
    this.feedback.notify('Operación cancelada.');
  }
  protected disconnect() {
    void this.run(
      'Desvincular',
      async () => this.report(await this.sync.disconnectFolder()),
      this.sync.state().pendingPaths.length
        ? 'Quedan archivos pendientes. Se conservará la copia local sin enviarlos.'
        : 'Se olvidará el acceso. No se borrarán los archivos de la carpeta.',
    );
  }
  download() {
    const vault = this.sync.snapshot().vaultId;
    this.feedback.ask(
      {
        title: 'Exportar respaldo',
        detail: 'Se descargará una copia JSON de la bóveda local.',
        valid: () => this.sync.snapshot().vaultId === vault,
      },
      () => void this.actions.run('Preparando respaldo…', () => this.exportFile(), 'backup:export'),
    );
  }
  private exportFile() {
    const backup = this.sync.exportBackup();
    if (!backup.ok) {
      this.message.set(syncMessages[backup.error.code]);
      return;
    }
    const url = URL.createObjectURL(backup.value),
      anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'humus-inspiration.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
