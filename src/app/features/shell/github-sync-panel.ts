import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  output,
  signal,
  untracked,
} from '@angular/core';
import { GitHubAccess, GitHubSyncConfig } from '../../core/models/github-sync';
import { Id } from '../../core/models/vault';
import { GitHubPreview, SyncResult, VaultSyncService } from '../../core/services/vault-sync.service';
import { IconComponent } from '../../shared/ui/icon';
import { syncMessages } from './sync-panel';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';

const initial: GitHubSyncConfig = {
  owner: '',
  repo: '',
  branch: 'main',
  basePath: '',
  token: '',
  rememberToken: true,
};

@Component({
  selector: 'cv-github-sync',
  imports: [IconComponent, ConfirmAction],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './github-sync-panel.html',
  styleUrl: './github-sync-panel.css',
})
export class GitHubSyncPanel {
  private readonly feedback = inject(ActionFeedback);
  private readonly actions = inject(ActionProgress);
  protected readonly sync = inject(VaultSyncService);
  readonly backupRequested = output<void>();
  protected readonly form = signal<GitHubSyncConfig>(this.sync.githubFormSettings() ?? initial);
  protected readonly connected = computed(() => this.sync.state().backend === 'github');
  protected readonly valid = computed(() => {
    const form = this.form();
    return !!(form.owner.trim() && form.repo.trim() && form.token);
  });
  protected readonly preview = signal<GitHubPreview | null>(null);
  protected readonly showToken = signal(false);
  protected readonly action = signal('');
  protected readonly busy = computed(() => !!this.action());
  protected readonly message = signal('');
  protected readonly error = signal(false);
  protected readonly messages = syncMessages;
  private live = true;

  constructor() {
    let active = this.connected();
    effect(() => {
      const connected = this.connected();
      if (!active && connected)
        untracked(() => {
          const form = this.sync.githubSettings();
          if (form) this.form.set(form);
        });
      if (active && !connected) untracked(() => this.reset());
      active = connected;
    });
    inject(DestroyRef).onDestroy(() => {
      this.live = false;
      this.reset();
    });
  }
  private reset() {
    this.cancel();
    this.form.set(initial);
    this.showToken.set(false);
    this.message.set('');
    this.error.set(false);
  }
  protected change<Key extends keyof GitHubSyncConfig>(key: Key, value: GitHubSyncConfig[Key]) {
    this.cancel();
    this.form.update((previous) => ({ ...previous, [key]: value }));
    this.message.set('');
    this.error.set(false);
  }
  protected remember(checked: boolean) {
    void this.actions.run('Guardando preferencia…', () => this.setRetention(checked));
  }
  private setRetention(checked: boolean) {
    const active = this.sync.githubSettings(),
      form = this.form();
    if (
      active &&
      active.token === form.token &&
      active.owner === form.owner &&
      active.repo === form.repo &&
      active.branch === form.branch &&
      active.basePath === form.basePath
    ) {
      const result = this.sync.rememberGitHub(checked);
      if (!result.ok) {
        this.report(result, '');
        return;
      }
    } else if (!checked && !active) this.sync.forgetTestedDestination();
    this.change('rememberToken', checked);
  }
  private report(result: SyncResult<unknown>, ok: string) {
    this.error.set(!result.ok);
    if (result.ok) this.feedback.notify(ok);
    this.message.set(result.ok ? '' : syncMessages[result.error.code]);
  }
  protected describe(access: GitHubAccess) {
    return (
      (access.unborn
        ? `Repositorio sin commits. La escritura en ${access.branch} se verificará al inicializarlo.`
        : `Lectura y permiso de escritura verificados en ${access.branch}.`) +
      (access.protectedBranch ? ' Rama protegida: sus reglas pueden impedir un commit.' : '') +
      (access.publicRepository ? ' Repositorio público: su contenido será visible para otras personas.' : '')
    );
  }
  private async run(action: string, label: string, task: () => Promise<void>) {
    if (this.busy()) return;
    this.action.set(action);
    try {
      await this.actions.run(label, task);
    } finally {
      this.action.set('');
    }
  }
  protected test() {
    void this.run('test', 'Probando conexión…', async () => {
      this.cancel();
      const result = await this.sync.testGitHub(this.form());
      if (!this.live) return;
      if (result.ok) {
        this.form.update((form) => ({ ...form, branch: result.value.branch }));
        const remembered = this.sync.rememberTestedDestination(this.form());
        if (!remembered.ok) {
          this.report(remembered, '');
          return;
        }
      }
      this.report(result, result.ok ? this.describe(result.value) : '');
    });
  }
  protected prepare() {
    void this.run('prepare', 'Consultando el destino…', async () => {
      this.cancel();
      const result = await this.sync.previewGitHub(this.form());
      if (!this.live) {
        if (result.ok) this.sync.cancelPreview(result.value.token);
        return;
      }
      if (result.ok) {
        this.form.update((form) => ({ ...form, branch: result.value.access.branch }));
        this.preview.set(result.value);
      }
      this.report(result, result.ok ? this.describe(result.value.access) : '');
    });
  }
  protected confirm(item: GitHubPreview) {
    void this.run('confirm', 'Conectando la bóveda…', async () => {
      this.showToken.set(false);
      const result = await this.sync.connectGitHub(item.token);
      if (this.live) {
        this.preview.set(null);
        const active = this.sync.githubSettings();
        if (result.ok && active) this.form.set(active);
        this.report(result, 'Destino conectado y sincronizado.');
      }
    });
  }
  protected cancel() {
    const preview = this.preview();
    if (preview) this.sync.cancelPreview(preview.token);
    this.preview.set(null);
  }
  protected refresh() {
    void this.run('refresh', 'Sincronizando con GitHub…', async () => {
      this.report(await this.sync.refresh(), 'Sincronización completada.');
    });
  }
  protected resolve(id: Id<'conflict'>, choice: 'use-folder' | 'keep-local') {
    void this.run(id + choice, 'Resolviendo conflicto…', async () => {
      this.report(await this.sync.resolveConflict(id, choice), 'Conflicto resuelto.');
    });
  }
  protected disconnect() {
    void this.run('disconnect', 'Desconectando GitHub…', async () => {
      const result = await this.sync.disconnectGitHub();
      if (result.ok) this.reset();
      this.report(result, 'GitHub desconectado. Se conserva la bóveda local.');
    });
  }
}
