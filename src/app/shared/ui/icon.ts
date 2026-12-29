import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideCloud, LucideCloudOff, LucideEye, LucideEyeOff, LucideRefreshCw, LucideTriangleAlert } from '@lucide/angular';
import { LucideDynamicIcon, LucideActivity, LucideArrowDown, LucideArrowUp, LucideArrowUpRight, LucideBookOpen, LucideCheck, LucideChevronDown, LucideColumns3, LucideGem, LucideGripVertical, LucideImages, LucideLayoutDashboard, LucideLayoutGrid, LucideMenu, LucideMonitor, LucidePalette, LucidePlus, LucideSearch, LucideSettings2, LucideSlidersHorizontal, LucideTimer, LucideX, LucideZap } from '@lucide/angular';

const icons = { hero: LucideLayoutDashboard, vault: LucideBookOpen, inspiration: LucideImages, resources: LucideZap,
  pipeline: LucideColumns3, mark: LucideGem, settings: LucideSettings2, organize: LucideSlidersHorizontal,
  down: LucideArrowDown, up: LucideArrowUp, external: LucideArrowUpRight, close: LucideX, drag: LucideGripVertical,
  menu: LucideMenu, chevron: LucideChevronDown, search: LucideSearch, timer: LucideTimer, plus: LucidePlus,
  grid: LucideLayoutGrid, theme: LucidePalette, motion: LucideActivity, session: LucideMonitor, check: LucideCheck,
  cloud: LucideCloud, offline: LucideCloudOff, warning: LucideTriangleAlert, refresh: LucideRefreshCw, reveal: LucideEye, mask: LucideEyeOff };

@Component({ selector: 'cv-icon', imports: [LucideDynamicIcon], changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', 'class': 'inline-flex shrink-0 items-center justify-center' },
  template: `<svg [lucideIcon]="icons[name()]" [size]="size()" [strokeWidth]="1.7"></svg>` })
export class IconComponent {
  protected readonly icons = icons;
  readonly name = input.required<keyof typeof icons>();
  readonly size = input(18);
}