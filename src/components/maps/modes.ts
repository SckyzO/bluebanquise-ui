// Which views of the cluster map a size offers, and which one it starts with.
import { MAPS_RANGES, type Config } from '../../config';
import { sizeClass } from '../../data/clusterSize';

export type MapMode = 'hosts' | 'marks' | 'racks' | 'bars' | 'dots';

export const MODE_LABELS: Record<MapMode, string> = {
  hosts: 'Hosts',
  marks: 'Marks',
  racks: 'Racks',
  bars: 'Bars',
  dots: 'Dots',
};

type Place = 'overview' | 'slurm';

/** `hasLines`: there is a line of racks or of slices to draw, without which no view by rack. */
export function offeredModes(
  hosts: number,
  hasRacks: boolean,
  hasLines: boolean,
  maps: Config['maps'],
  place: Place
): MapMode[] {
  const size = sizeClass(hosts, maps);
  const offered: Record<MapMode, boolean> = {
    // As many tiles as a site may ask to start with.
    hosts: place === 'overview' && hosts <= MAPS_RANGES.hostsMax.max,
    marks: true,
    // Without racks, a large cluster is still read by slices of names.
    racks: hasLines && (size === 'large' || (size === 'medium' && hasRacks)),
    bars: hasLines && size !== 'small',
    dots: hasLines && size === 'large',
  };
  return (Object.keys(MODE_LABELS) as MapMode[]).filter((mode) => offered[mode]);
}

/** The site's layout where this size offers it, or else the one of the size. */
export function startMode(
  hosts: number,
  hasRacks: boolean,
  hasLines: boolean,
  maps: Config['maps'],
  place: Place
): MapMode {
  const offered = offeredModes(hosts, hasRacks, hasLines, maps, place);
  const asked = offered.find((mode) => mode === maps.layout);
  if (asked !== undefined) return asked;
  const size = sizeClass(hosts, maps);
  if (size === 'large' && offered.includes('racks')) return 'racks';
  return size === 'small' && offered.includes('hosts') ? 'hosts' : 'marks';
}

/** What the site setting looks like; a kept choice is only valid for the setting it was made on. */
export const mapsSiteKey = ({ layout, hostsMax, marksMax }: Config['maps']): string =>
  `${layout}/${hostsMax}/${marksMax}`;
