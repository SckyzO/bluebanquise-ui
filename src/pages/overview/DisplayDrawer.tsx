import { DisplayLook } from './DisplayLook';
import { useDrawerVoice } from './drawerVoice';
import { OverviewDrawer, type DrawerProps } from './OverviewDrawer';
import { useOverviewChoices } from './overviewChoices';

/** What "Display" opens: the look of the page. */
export function DisplayDrawer(props: DrawerProps) {
  const { ofLook } = useOverviewChoices();
  return (
    <OverviewDrawer
      title="Display"
      description="The page changes as you choose. Kept in this browser, for you alone."
      width="w-[32.5rem]"
      voice={useDrawerVoice()}
      reset="Back to the site's look"
      of={ofLook}
      {...props}
    >
      <DisplayLook />
    </OverviewDrawer>
  );
}
