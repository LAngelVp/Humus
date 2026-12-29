import { DestroyRef, Directive, inject, input, OnInit } from '@angular/core';
import { ActionProgress } from '../../core/state/action-progress';

@Directive({ selector: '[cvPendingAction]' })
export class PendingAction implements OnInit {
  readonly label = input.required<string>({ alias: 'cvPendingAction' });
  private readonly actions = inject(ActionProgress);
  private readonly lifetime = inject(DestroyRef);
  ngOnInit() {
    this.actions.begin(this.label(), this.lifetime);
  }
}
