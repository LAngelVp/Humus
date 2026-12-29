import { computed, DestroyRef, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { uid, VaultSnapshot } from '../models/vault';
import { VaultSyncService } from './vault-sync.service';

export const CLOCK = new InjectionToken<() => number>('wall clock', {
  providedIn: 'root',
  factory: () => () => Date.now(),
});
type Timer = VaultSnapshot['pomodoro'];
const lengthOf = (period: Timer['period']) => (period === 'focus' ? 1500 : 300);
const remaining = (timer: Timer, time: number) =>
  timer.clock.status === 'running'
    ? Math.max(0, Math.ceil((Date.parse(timer.clock.endsAt) - time) / 1000))
    : timer.clock.remainingSeconds;
export function settleTimer(timer: Timer, time: number): Timer {
  if (timer.clock.status !== 'running' || remaining(timer, time) > 0) return timer;
  const period = timer.period === 'focus' ? 'break' : 'focus';
  return {
    ...timer,
    period,
    intervalId: uid<'interval'>(),
    clock: { status: 'paused', remainingSeconds: lengthOf(period) },
    ...(timer.period==='focus'?{completedFocusAt:{...timer.completedFocusAt,[timer.intervalId]:timer.completedFocusAt?.[timer.intervalId]??timer.clock.endsAt}}:{}),
    completedFocusIds:
      timer.period === 'focus'
        ? [...new Set([...timer.completedFocusIds, timer.intervalId])]
        : timer.completedFocusIds,
  };
}
@Injectable({ providedIn: 'root' })
export class PomodoroService {
  private readonly sync = inject(VaultSyncService);
  private readonly clock = inject(CLOCK);
  private readonly time = signal(this.clock());
  readonly timer = computed(() => this.sync.snapshot().pomodoro);
  readonly seconds = computed(() => remaining(this.timer(), this.time()));
  readonly display = computed(
    () =>
      `${String(Math.floor(this.seconds() / 60)).padStart(2, '0')}:${String(this.seconds() % 60).padStart(2, '0')}`,
  );
  private settling = false;
  constructor() {
    const tick = () => {
      void this.reconcile();
    };
    void this.reconcile();
    const handle = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(handle);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    });
  }
  async reconcile() {
    const time = this.clock();
    this.time.set(time);
    if (this.settling || this.timer().clock.status !== 'running' || remaining(this.timer(), time) > 0) return;
    this.settling = true;
    try {
      await this.sync.edit((v) => ({ ...v, pomodoro: settleTimer(v.pomodoro, time) }));
    } finally {
      this.settling = false;
    }
  }
  async start() {
    await this.reconcile();
    const time = this.clock();
    this.time.set(time);
    await this.sync.edit((v) =>
      v.pomodoro.clock.status === 'running'
        ? v
        : {
            ...v,
            pomodoro: {
              ...v.pomodoro,
              clock: {
                status: 'running',
                endsAt: new Date(time + remaining(v.pomodoro, time) * 1000).toISOString(),
              },
            },
          },
    );
  }
  async pause() {
    await this.reconcile();
    const time = this.clock();
    this.time.set(time);
    await this.sync.edit((v) =>
      v.pomodoro.clock.status !== 'running'
        ? v
        : {
            ...v,
            pomodoro: {
              ...v.pomodoro,
              clock: { status: 'paused', remainingSeconds: remaining(v.pomodoro, time) },
            },
          },
    );
  }
  async reset() {
    await this.reconcile();
    await this.sync.edit((v) => ({
      ...v,
      pomodoro: {
        ...v.pomodoro,
        intervalId: uid<'interval'>(),
        clock: { status: 'idle', remainingSeconds: lengthOf(v.pomodoro.period) },
      },
    }));
  }
}
