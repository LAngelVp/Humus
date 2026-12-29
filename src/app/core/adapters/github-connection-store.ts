import { Injectable } from '@angular/core';
import { z } from 'zod';
import { destinationKey, githubConfig, githubProfile, GitHubSyncConfig } from '../models/github-sync';

export const GITHUB_KEY = 'crimson-vault:github:v1';
const link = z.strictObject({ config: githubConfig, vaultId: z.uuid() });
const profile = z.strictObject({ config: githubProfile, vaultId: z.uuid() });
export const GITHUB_PROFILE_KEY = 'crimson-vault:github-form:v1';

@Injectable({ providedIn: 'root' })
export class GitHubConnectionStore {
  private records<Schema extends z.ZodType>(key: string, schema: Schema) {
    const records: { remember: boolean; value: z.output<Schema> }[] = [];
    for (const remember of [true, false]) {
      try {
        const raw = (remember ? localStorage : sessionStorage).getItem(key);
        if (!raw) continue;
        const result = schema.safeParse(JSON.parse(raw));
        if (result.success) records.push({ remember, value: result.data });
      } catch {
        continue;
      }
    }
    return records;
  }
  candidates() {
    return this.records(GITHUB_KEY, link)
      .filter(({ remember, value }) => value.config.rememberToken === remember && value.config.branch)
      .map(({ value }) => value);
  }
  read(vaultId?: string, target?: string) {
    return (
      this.candidates().find(
        (record) =>
          (!vaultId || record.vaultId === vaultId) && (!target || target === destinationKey(record.config)),
      ) ?? null
    );
  }
  form(vaultId: string): GitHubSyncConfig | null {
    const saved = this.records(GITHUB_PROFILE_KEY, profile).find(
      ({ value, remember }) => value.vaultId === vaultId && value.config.rememberToken === remember,
    );
    const config = saved?.value.config ?? this.read(vaultId)?.config;
    return config ? { ...config, token: '' } : null;
  }
  private write(key: string, data: string, remember: boolean) {
    if (remember) {
      localStorage.setItem(key, data);
      sessionStorage.removeItem(key);
    } else {
      localStorage.removeItem(key);
      sessionStorage.setItem(key, data);
    }
  }
  saveProfile(config: GitHubSyncConfig, vaultId: string) {
    const { owner, repo, branch, basePath, rememberToken } = githubConfig.parse(config);
    this.write(
      GITHUB_PROFILE_KEY,
      JSON.stringify(profile.parse({ config: { owner, repo, branch, basePath, rememberToken }, vaultId })),
      rememberToken,
    );
  }
  forgetProfile() {
    sessionStorage.removeItem(GITHUB_PROFILE_KEY);
    localStorage.removeItem(GITHUB_PROFILE_KEY);
  }
  clear() {
    sessionStorage.removeItem(GITHUB_KEY);
    localStorage.removeItem(GITHUB_KEY);
    this.forgetProfile();
  }
  save(config: GitHubSyncConfig, vaultId: string): void {
    const record = link.parse({ config, vaultId });
    this.write(GITHUB_KEY, JSON.stringify(record), config.rememberToken);
    this.forgetProfile();
  }
}
