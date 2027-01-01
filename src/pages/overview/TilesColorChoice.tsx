import { OVERVIEW, TILES_COLOR_OPTIONS, TILES_COLOR_WORDS } from '../settings/labels';
import { DisplayChoice } from './DisplayChoice';
import { useOverviewChoices } from './overviewChoices';
import { useTilePreset } from './useTilePreset';

/** Which tiles take the color of their state. */
export function TilesColorChoice() {
  const { tilesColor, set } = useOverviewChoices();
  const preset = useTilePreset();
  return (
    <DisplayChoice
      label={OVERVIEW.tilesColor}
      words={TILES_COLOR_WORDS[preset]}
      options={TILES_COLOR_OPTIONS}
      value={tilesColor}
      onChange={(next) => set({ tilesColor: next })}
    />
  );
}
