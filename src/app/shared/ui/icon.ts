import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideBold, LucideItalic, LucideListOrdered, LucideRedo2, LucideUndo2 } from '@lucide/angular';
import { LucideCodeXml, LucideLink, LucideListChecks, LucideMessageSquare, LucidePaperclip, LucideQuote, LucideTable, LucideTags, LucideWorkflow } from '@lucide/angular';
import { LucideArchive, LucideCamera, LucideChevronRight, LucideClapperboard, LucideEllipsis, LucideFileText, LucideFolder, LucideFolderInput, LucideFolderPlus, LucideLightbulb, LucideList, LucidePencil, LucidePin, LucidePinOff, LucideTrash, LucideVideo } from '@lucide/angular';
import { LucideCloud, LucideCloudOff, LucideEye, LucideEyeOff, LucideRefreshCw, LucideTriangleAlert } from '@lucide/angular';
import { LucideDynamicIcon, LucideActivity, LucideArrowDown, LucideArrowUp, LucideArrowUpRight, LucideBookOpen, LucideCheck, LucideChevronDown, LucideColumns3, LucideGem, LucideGripVertical, LucideImages, LucideLayoutDashboard, LucideLayoutGrid, LucideMenu, LucideMonitor, LucidePalette, LucidePlus, LucideSearch, LucideSettings2, LucideSlidersHorizontal, LucideTimer, LucideX, LucideZap } from '@lucide/angular';

const icons = { hero: LucideLayoutDashboard, vault: LucideBookOpen, inspiration: LucideImages, resources: LucideZap,
  bold:LucideBold, italic:LucideItalic, ordered:LucideListOrdered, undo:LucideUndo2, redo:LucideRedo2,
  outline:LucideBookOpen, tags:LucideTags, table: LucideTable, diagram: LucideWorkflow, task: LucideListChecks, quote: LucideQuote, callout: LucideMessageSquare, code: LucideCodeXml, wiki: LucideLink, attachment: LucidePaperclip,
  pipeline: LucideColumns3, mark: LucideGem, settings: LucideSettings2, organize: LucideSlidersHorizontal,
  down: LucideArrowDown, up: LucideArrowUp, external: LucideArrowUpRight, close: LucideX, drag: LucideGripVertical,
  menu: LucideMenu, chevron: LucideChevronDown, search: LucideSearch, timer: LucideTimer, plus: LucidePlus,
  grid: LucideLayoutGrid, theme: LucidePalette, motion: LucideActivity, session: LucideMonitor, check: LucideCheck,
  cloud: LucideCloud, offline: LucideCloudOff, warning: LucideTriangleAlert, refresh: LucideRefreshCw, reveal: LucideEye, mask: LucideEyeOff,
  folder:LucideFolder, 'folder-plus':LucideFolderPlus, move:LucideFolderInput, file:LucideFileText, next:LucideChevronRight,
  more:LucideEllipsis, pin:LucidePin, unpin:LucidePinOff, rename:LucidePencil, remove:LucideTrash, list:LucideList,
  video:LucideVideo, camera:LucideCamera, lightbulb:LucideLightbulb, clapperboard:LucideClapperboard, archive:LucideArchive, 'book-open':LucideBookOpen };

@Component({ selector: 'cv-icon', imports: [LucideDynamicIcon], changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', 'class': 'inline-flex shrink-0 items-center justify-center' },
  template: `<svg [lucideIcon]="icons[name()]" [size]="size()" [strokeWidth]="1.7"></svg>` })
export class IconComponent {
  protected readonly icons = icons;
  readonly name = input.required<keyof typeof icons>();
  readonly size = input(18);
}