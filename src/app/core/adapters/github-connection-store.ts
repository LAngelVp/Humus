import { Injectable } from '@angular/core';
import { z } from 'zod';
import { githubConfig, GitHubSyncConfig } from '../models/github-sync';

export const GITHUB_KEY = 'crimson-vault:github:v1';
const link = z.strictObject({ config: githubConfig, vaultId: z.uuid() });

@Injectable({ providedIn: 'root' })
export class GitHubConnectionStore {
  read(): { config: GitHubSyncConfig; vaultId: string } | null {
    for (const remember of [false, true]) {
      const raw = (remember ? localStorage : sessionStorage).getItem(GITHUB_KEY);
      if (!raw) continue;
      const value = link.parse(JSON.parse(raw));
      if (value.config.rememberToken === remember && value.config.branch) return value;
    }
    return null;
  }
  save(config: GitHubSyncConfig, vaultId: string): void {
    const { rememberToken } = config;
    const data = JSON.stringify({ config, vaultId });
    if (rememberToken) {
      localStorage.setItem(GITHUB_KEY, data);
      sessionStorage.removeItem(GITHUB_KEY);
    } else {
      localStorage.removeItem(GITHUB_KEY);
      sessionStorage.setItem(GITHUB_KEY, data);
    }
  }
  clear(): void {
    sessionStorage.removeItem(GITHUB_KEY);
    localStorage.removeItem(GITHUB_KEY);
  }
}
