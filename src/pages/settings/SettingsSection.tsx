import { SectionCard } from '@sckyzo/cosmos-react';
import {
  Bell,
  Clock,
  FileJson,
  Filter,
  Gauge,
  HardDrive,
  Hourglass,
  Keyboard,
  LayoutDashboard,
  LayoutGrid,
  Link,
  ListPlus,
  Map as MapIcon,
  Palette,
  RotateCcw,
  ScrollText,
  Server,
  Settings2,
  Sigma,
  Sparkles,
  SquareStack,
  TriangleAlert,
  UserRound,
  Workflow,
} from 'lucide-react';
import type { ComponentType, ReactNode, Ref } from 'react';
import type { HelpId } from './help';
import { SectionHelp } from './SectionHelp';

type CardIcon = ComponentType<{ className?: string }>;
type CardTone = NonNullable<Parameters<typeof SectionCard>[0]['iconTone']>;

/** The icon and tone of each card, by section id. A card with no entry has no icon. */
const SECTION_ICONS: Record<string, [CardIcon, CardTone]> = {
  time: [Clock, 'blue'],
  notifications: [Bell, 'amber'],
  news: [Sparkles, 'brand'],
  keyboard: [Keyboard, 'violet'],
  'saved-filters': [Filter, 'gray'],
  'node-map-style': [LayoutGrid, 'green'],
  appearance: [Palette, 'violet'],
  cluster: [Settings2, 'brand'],
  overview: [LayoutDashboard, 'green'],
  maps: [MapIcon, 'violet'],
  slurm: [SquareStack, 'blue'],
  alerts: [TriangleAlert, 'amber'],
  'host-page': [Server, 'red'],
  grouping: [Workflow, 'amber'],
  ages: [Hourglass, 'amber'],
  links: [Link, 'blue'],
  'custom-links': [ListPlus, 'blue'],
  'tile-expressions': [Sigma, 'violet'],
  'config-file': [FileJson, 'gray'],
  reset: [RotateCcw, 'red'],
  account: [UserRound, 'brand'],
  'browser-data': [HardDrive, 'gray'],
  general: [Settings2, 'brand'],
  'node-map': [LayoutGrid, 'green'],
  operations: [Gauge, 'amber'],
  'alerts-and-hosts': [TriangleAlert, 'red'],
  logs: [ScrollText, 'gray'],
};

/** What a tab says once about a section: its card takes the `id` and the title. */
export type SectionIdentity = { id: string; title: string };

/**
 * One section of Settings or Profile: a Cosmos `SectionCard` with its title, and an `id` that names
 * it (it picks the icon, and is the id of the card). A line separates its children.
 */
export function SettingsSection({
  id,
  title,
  description,
  help,
  action,
  headingRef,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  /** Its "?", in Settings: Profile, which shares this card, has none. */
  help?: HelpId;
  /** A control in the card header, at the right of the title. */
  action?: ReactNode;
  /** The title, for a page that moves the focus to it. Cosmos gives it `tabIndex={-1}`. */
  headingRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  const [icon, iconTone] = SECTION_ICONS[id] ?? [];
  return (
    <SectionCard
      id={id}
      as="h2"
      title={title}
      titleRef={headingRef}
      desc={description}
      badge={help && <SectionHelp id={help} title={title} />}
      action={action}
      icon={icon}
      iconTone={iconTone}
    >
      <div className="divide-y divide-(--color-border) [&>*]:py-3 [&>:first-child]:pt-0 [&>:last-child]:pb-0">
        {children}
      </div>
    </SectionCard>
  );
}
