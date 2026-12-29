import { Routes } from '@angular/router';

export const routes: Routes = [
	{ path: '', loadComponent: () => import('./features/shell/workspace').then(module => module.Workspace) },
	{ path: '**', redirectTo: '' },
];
