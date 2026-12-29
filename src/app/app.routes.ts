import { inject, Injector } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import type { SectionId } from './core/models/shell';
import type { Editor } from './features/vault/editor';

const sectionGuard=(id:SectionId):CanActivateFn=>async()=>{
	const injector=inject(Injector),router=inject(Router);
	const {ShellConfigStore}=await import('./core/state/shell-config.store');
	return injector.get(ShellConfigStore).visible().includes(id)||router.createUrlTree(['/no-disponible']);
};

export const routes: Routes = [
	{ path: '', loadComponent: () => import('./features/shell/workspace').then(module => module.Workspace) },
	{ path:'share',loadComponent:()=>import('./features/inspiration/share').then(module=>module.SharePage) },
	{ path:'boveda',canActivate:[sectionGuard('vault')],loadComponent:()=>import('./features/vault/explorer').then(module=>module.Explorer) },
	{ path:'notas/:id',canActivate:[sectionGuard('vault')],canDeactivate:[(editor:Editor)=>editor.flush()],loadComponent:()=>import('./features/vault/editor').then(module=>module.Editor) },
	{ path:'grafo',canActivate:[sectionGuard('vault')],loadComponent:()=>import('./features/vault/graph').then(module=>module.Graph) },
	{ path:'inspiracion',canActivate:[sectionGuard('inspiration')],loadComponent:()=>import('./features/inspiration/hub').then(module=>module.Hub) },
	{ path:'recursos',canActivate:[sectionGuard('resources')],loadComponent:()=>import('./features/resources/resources').then(module=>module.Resources) },
	{ path:'pipeline',canActivate:[sectionGuard('pipeline')],loadComponent:()=>import('./features/editorial/editorial').then(module=>module.Editorial) },
	{ path:'calendario',data:{calendar:true},canActivate:[sectionGuard('pipeline')],loadComponent:()=>import('./features/editorial/editorial').then(module=>module.Editorial) },
	{ path:'**',loadComponent:()=>import('./shared/ui/feature-page').then(module=>module.UnavailablePage) },
];
