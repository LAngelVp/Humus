import { z } from 'zod';
import { validPath } from './vault';

export interface GitHubSyncConfig {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly basePath: string;
  readonly token: string;
  readonly rememberToken: boolean;
}

export const gitSha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
export const gitBranch = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) =>
      !name.startsWith('-') &&
      name !== '@' &&
      name !== 'HEAD' &&
      !name.includes('..') &&
      !name.includes('@{') &&
      !/[\s\x00-\x1f\x7f~^:?*\[\\]/u.test(name) &&
      name
        .split('/')
        .every((part) => !!part && !part.startsWith('.') && !part.endsWith('.') && !part.endsWith('.lock')),
  );

export const githubProfile = z.strictObject({
  owner: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/),
  repo: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]{1,100}$/)
    .refine((name) => name !== '.' && name !== '..'),
  branch: z
    .string()
    .trim()
    .pipe(z.union([z.literal(''), gitBranch])),
  basePath: z
    .string()
    .trim()
    .refine((path) => !path.startsWith('/'))
    .transform((path) => path.replace(/\/+$/u, ''))
    .refine((path) => !path || validPath(`${path}/note.md`)),
  rememberToken: z.boolean(),
});
export const githubConfig = githubProfile
  .extend({
    token: z
      .string()
      .min(1)
      .regex(/^[\x21-\x7e]+$/),
  })
  .refine(
    (value) =>
      ![value.owner, value.repo, value.branch, value.basePath].some((field) => field.includes(value.token)),
  );

export type GitHubCode =
  | 'github-config'
  | 'github-401'
  | 'github-403'
  | 'github-404'
  | 'github-409'
  | 'github-429'
  | 'github-offline'
  | 'github-data'
  | 'github-policy'
  | 'github-path'
  | 'github-io'
  | 'github-secret';

export class GitHubFault extends Error {
  constructor(readonly code: GitHubCode) {
    super(code);
  }
}

export function destinationKey(config: GitHubSyncConfig): string {
  return JSON.stringify([
    config.owner.toLowerCase(),
    config.repo.toLowerCase(),
    config.branch,
    config.basePath,
  ]);
}

export interface GitHubAccess {
  readonly branch: string;
  readonly protectedBranch: boolean;
  readonly unborn: boolean;
  readonly publicRepository?: boolean;
}

export const githubMessages: Record<GitHubCode, string> = {
  'github-config': 'Revisa usuario, repositorio, rama, carpeta base y token.',
  'github-401': '401: token inválido o caducado.',
  'github-403':
    '403: acceso denegado o límite de API. Revisa Contents: lectura y escritura y las reglas de la rama.',
  'github-404': '404: repositorio o rama inexistente o sin acceso.',
  'github-409': '409: conflicto con la versión de GitHub.',
  'github-429': '429: límite de solicitudes. Espera antes de volver a sincronizar.',
  'github-offline': 'Sin conexión con GitHub; los cambios locales se conservan.',
  'github-data': 'GitHub devolvió datos incompletos o no válidos.',
  'github-policy': 'GitHub rechazó el cambio. Revisa las reglas de la rama y el archivo.',
  'github-path': 'La ruta colisiona con un archivo no administrado o no es válida.',
  'github-io': 'GitHub no pudo completar la operación. Reintenta más tarde.',
  'github-secret': 'El contenido incluye la credencial activa. Retírala antes de sincronizar o exportar.',
};
