import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { GlobalTools } from './core/state/global-tools';
import { ToolDialog } from './features/productivity/tool-dialog';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet,ToolDialog],
  template: '<router-outlet /> @defer (on immediate) { <cv-tool-dialog/> }',
  host:{'(document:keydown)':'shortcut($event)'},
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {private readonly tools=inject(GlobalTools);protected shortcut(event:KeyboardEvent){if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();if(!event.repeat)this.tools.open('palette',document.activeElement as HTMLElement|null);}}}
