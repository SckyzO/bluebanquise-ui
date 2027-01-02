// What the "?" of each section of Settings says, its keys in config.json, and its place in the wiki.
// Each address is whole, on one line: make test-docs checks that its anchor is there.

export type Help = { text: string; keys: readonly string[]; wiki: string };

export const HELP = {
  cluster: {
    text: 'The name under the logo, and at the top of the Overview and of Operations.',
    keys: ['clusterName'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#cluster',
  },
  links: {
    text: 'Where the links of BBUI lead. Your browser opens them: on a live site, BBUI reads its data at other addresses. Leave one empty to have no link.',
    keys: ['links'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#services',
  },
  'custom-links': {
    text: 'Your own links, after the Tools of the sidebar, 20 at most. "Operators only" hides a link from viewers and protects nothing.',
    keys: ['customLinks'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#custom-links',
  },
  overview: {
    text: 'When the tile of the compute nodes turns red, and how the Overview starts. Each person can change how it starts for themselves, with Display and Add widget, until the site changes the same setting.',
    keys: ['overview'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#overview',
  },
  maps: {
    text: 'With Auto, a small cluster has a tile per host, a larger one a mark per host, then a tile per rack. The two numbers say where it changes.',
    keys: ['maps'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#cluster-map',
  },
  slurm: {
    text: 'How the Slurm page starts. On a cluster with more hosts than "A mark per host up to", the partitions are always a table.',
    keys: ['slurm'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#slurm',
  },
  alerts: {
    text: 'By name, a group per alert. By cause, a group per issue: a rack that is down is one line. Each person can switch on the page.',
    keys: ['alerts.groupBy'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#alerts',
  },
  'host-page': {
    text: 'The color of the verdict beside the name of a host that is out of production.',
    keys: ['hosts.verdictColor'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#host-page',
  },
  'node-map': {
    text: 'The color, the fill and the shape of each state, on the maps, the bars and the badges. A style sets them all, and a state can have a look of its own.',
    keys: ['nodeMapStyle'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#node-map',
  },
  grouping: {
    text: 'Nodes that fail for the same cause within this time are one line. "A rack counts as whole past" is for every page that names a whole rack.',
    keys: ['operations.stormWindowMin', 'operations.stormRackPercent'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#grouping',
  },
  ages: {
    text: 'How old an open item is when its dot turns amber, then red, and when an item that someone took is flagged for having no update.',
    keys: ['operations.ageAmberMin', 'operations.ageRedMin', 'operations.noUpdateMin'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#age-colors',
  },
  'tile-expressions': {
    text: 'What BBUI asks Prometheus, in PromQL. Change one when your exporter has other names.',
    keys: ['kpis'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#metrics',
  },
  'config-file': {
    text: 'Every value in use, in the shape of the template that a live site mounts.',
    keys: [],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#configjson',
  },
  general: {
    text: 'The name of the cluster, and where the links of BBUI lead. BBUI reads its data at other addresses.',
    keys: ['clusterName', 'links', 'customLinks', 'wikiUrl'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#general',
  },
  operations: {
    text: 'When several nodes are one line, and how old an item is when its dot changes color.',
    keys: ['operations'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#operations',
  },
  'alerts-and-hosts': {
    text: 'How BBUI finds the host, the rack and the island of an alert, and which alerts it leaves out.',
    keys: ['alerts', 'hosts'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#alerts-and-hosts',
  },
  logs: {
    text: 'Which lines BBUI reads in Loki, and the labels they have there.',
    keys: ['logs'],
    wiki: 'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#logs',
  },
} satisfies Record<string, Help>;

export type HelpId = keyof typeof HELP;
