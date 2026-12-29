import { toast } from '@sckyzo/cosmos-react';

/** What a viewer is told on a click on a host of the cluster map. */
export function warnOperatorNeeded() {
  toast.warning('Operator level needed', {
    description:
      'Viewers see the overview and the map. Host pages need the operator level, as in the BlueBanquise packs.',
  });
}
