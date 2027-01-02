// The icon of every action: one action, one icon, the same in a header, a card, a row, a menu, a
// window and a foot. A button takes its icon here and not from lucide-react, and a button without
// one has its line in `actionIcons.test.ts`, which reads the code of the app.
import {
  ArrowRightLeft,
  Bell,
  BellOff,
  Bookmark,
  CalendarX,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleOff,
  CirclePause,
  CirclePlay,
  CircleStop,
  Clock,
  Download,
  Ellipsis,
  ExternalLink,
  FunnelX,
  Hand,
  HardDrive,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  List,
  LogIn,
  LogOut,
  type LucideIcon,
  MessageSquare,
  Network,
  NotebookPen,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Send,
  Settings,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  UserMinus,
  Wrench,
  X,
} from 'lucide-react';
import type { NodeActionKey } from './actionAsks';

/** The actions of the Power and Actions menus. */
const NODE_ICONS = {
  powerOn: Power,
  powerOff: CircleOff,
  powerReset: RotateCw,
  bootPxe: Network,
  bootDisk: HardDrive,
  bootBios: Settings,
  takeOut: LogOut,
  silence: BellOff,
  expireSilence: Bell,
  ack: Check,
  maintStart: Wrench,
  maintStop: Wrench,
  note: MessageSquare,
  drain: CirclePause,
  resume: CirclePlay,
  editInventory: Layers,
} satisfies Record<NodeActionKey, LucideIcon>;

export const ACTION_ICONS = {
  ...NODE_ICONS,

  // The menus of a node, and its probes.
  power: Power,
  actions: Ellipsis,
  probe: RefreshCw,
  /** Run one probe or one query, to see what it says. */
  tryOut: Play,

  // Who handles an issue.
  assign: Hand,
  unassign: UserMinus,
  reassign: ArrowRightLeft,

  // Back to production, and the planned maintenances.
  runSteps: SkipForward,
  stop: Square,
  plan: Wrench,
  cancelPlan: CalendarX,

  // What is written, kept and removed.
  logbook: NotebookPen,
  add: Plus,
  newLine: LayoutGrid,
  savedFilters: Bookmark,
  save: Save,
  rename: Pencil,
  remove: Trash2,
  /** Gives up what was changed and not saved. */
  discard: Undo2,
  /** Back to the values of the site, or of a preset. */
  reset: RotateCcw,
  clearFilters: FunnelX,
  download: Download,
  sendTest: Send,
  markSeen: CheckCheck,

  // The result of an action.
  stopSending: CircleStop,
  sendRest: Play,
  leaveRest: X,
  retry: RefreshCw,
  openNodes: List,
  showMore: ChevronDown,

  // What is read again, and how it is shown.
  /** The arrow of Cosmos's ErrorState. */
  readAgain: RotateCw,
  pause: Pause,
  unpause: Play,
  previous: ChevronUp,
  next: ChevronDown,
  timeRange: Clock,
  display: SlidersHorizontal,
  widgets: LayoutDashboard,

  // Where a button leads.
  openTool: ExternalLink,
  logIn: LogIn,
} satisfies Record<string, LucideIcon>;
