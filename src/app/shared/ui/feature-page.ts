import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ThemeService } from '../../core/services/theme.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { RouterLink } from '@angular/router';
import { ToolButtons } from './tool-buttons';
@Component({selector:'cv-page-head',imports:[RouterLink,ToolButtons],changeDetection:ChangeDetectionStrategy.OnPush,template:`<header class="feature-head"><a routerLink="/" class="feature-brand"><img src="vault.svg" alt="" width="28" height="28">Humus Inspiration</a><span>{{section()}}</span><a routerLink="/">Centro de mando</a><cv-tool-buttons/>@if(sync.state().phase==='saving'){<i class="action-spinner header-progress" role="progressbar" aria-label="Guardando cambios"></i>}</header>`,styles:`.feature-head{position:relative}.header-progress{position:absolute;inset:auto 2px -.5em auto;color:var(--accent-secondary)}`})
export class PageHead { readonly section=input.required<string>();protected readonly sync=inject(VaultSyncService);constructor(){inject(ThemeService);} }
@Component({imports:[PageHead,RouterLink],changeDetection:ChangeDetectionStrategy.OnPush,template:`<main class="feature-page"><cv-page-head section="Espacio personal"/><h1>Destino no disponible</h1><p>El elemento no existe o su módulo está oculto.</p><a class="secondary" routerLink="/">Volver al dashboard</a></main>`})
export class UnavailablePage {}