import { FormRow, IconPicker, Input, Repeater, Toggle } from '@sckyzo/cosmos-react';
import { useEffect, useRef, type FocusEvent, type Ref } from 'react';
import { DEFAULT_LINK_ICON, LINK_ICONS, loadAllIcons, useIconName } from '../../../app/linkIcons';
import { CUSTOM_LINKS_MAX, type CustomLink } from '../../../config';
import type { SettingsFields } from '../fields';
import { SERVICES } from '../labels';
import { SettingsSection } from '../SettingsSection';
import {
  CLUSTER_NAME,
  CUSTOM_LINKS,
  customLinkField,
  customLinksText,
  linkField,
  parseCustomLinks,
} from '../useConfigDraft';

/**
 * A row's icon. Named by the row; Cosmos adds the picked icon's name: "Icon, Wiki book-open". A
 * stored alias shows as its lucide name, so its icon draws and is pressed in the grid; the draft
 * keeps the alias until another icon is picked.
 */
function LinkIconPicker({
  label,
  icon,
  onChange,
}: {
  label: string;
  icon: string;
  onChange: (icon: string) => void;
}) {
  return (
    <IconPicker
      aria-label={`Icon, ${label}`}
      value={useIconName(icon)}
      icons={LINK_ICONS}
      loadMore={loadAllIcons}
      onChange={onChange}
    />
  );
}

/**
 * Runs what it is given once no button of the mouse is down and the click is over: an error that
 * shows as a field is left moves what is under it, and the press that left the field would miss.
 */
function useAfterPress() {
  const pressed = useRef(false);
  const waiting = useRef<(() => void)[]>([]);
  useEffect(() => {
    const down = () => {
      pressed.current = true;
    };
    const up = () => {
      pressed.current = false;
      for (const run of waiting.current.splice(0)) setTimeout(run);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  return (run: () => void) => {
    if (pressed.current) waiting.current.push(run);
    else setTimeout(run);
  };
}

/** The cluster's name, the services the UI links to, and the custom links of the sidebar. */
export function GeneralTab({
  fields,
  headingRef,
}: {
  fields: SettingsFields;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { text, draft, errors, pick, leave } = fields;
  const links = parseCustomLinks(draft[CUSTOM_LINKS]);
  const afterPress = useAfterPress();
  // A typed field keeps the focus through Save and Discard, as the other fields do.
  const edit = (index: number, part: 'name' | 'url', value: string) =>
    pick(
      CUSTOM_LINKS,
      customLinksText(links.map((link, i) => (i === index ? { ...link, [part]: value } : link))),
      `${CUSTOM_LINKS}-${index}-${part}`
    );
  // Another window that takes the focus leaves the field the active element: it is not left.
  const onLeave = (index: number, part: 'name' | 'url') => (e: FocusEvent) => {
    if (document.activeElement === e.currentTarget) return;
    afterPress(() => leave(customLinkField(index, part)));
  };
  return (
    <>
      <SettingsSection id="cluster" title="Cluster" help="cluster" headingRef={headingRef}>
        <FormRow label="Cluster name" description="Shown in the sidebar">
          {text(CLUSTER_NAME)}
        </FormRow>
      </SettingsSection>
      <SettingsSection
        id="links"
        title="Services"
        help="links"
        description="The tools the UI links to, alerts and queries included"
      >
        {SERVICES.map(({ key, label }) => (
          <FormRow key={key} label={label}>
            {text(linkField(key))}
          </FormRow>
        ))}
      </SettingsSection>
      <SettingsSection
        id="custom-links"
        title="Custom links"
        help="custom-links"
        description="More links for the Tools of the sidebar: a wiki, a ticketing tool. http and https only."
      >
        <Repeater<CustomLink>
          value={links}
          onChange={(links) => pick(CUSTOM_LINKS, customLinksText(links))}
          create={() => ({ name: '', url: 'https://', icon: 'link' })}
          rowLabel={(link, i) => link.name.trim() || `Link ${i + 1}`}
          max={CUSTOM_LINKS_MAX}
          labels={{
            add: 'Add a link',
            empty: 'No custom link. The sidebar shows the services only.',
          }}
        >
          {(link, { index, label, update }) => (
            <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2 border-b border-gray-100 pb-3 sm:border-b-0 sm:pb-0 dark:border-white/5">
              <div className="flex w-full items-start gap-2 sm:w-auto">
                <LinkIconPicker
                  label={label}
                  icon={link.icon ?? DEFAULT_LINK_ICON}
                  onChange={(icon) => update({ ...link, icon })}
                />
                <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                  <Input
                    id={`config-${CUSTOM_LINKS}-${index}-name`}
                    aria-label={`Name, ${label}`}
                    placeholder="Name"
                    value={link.name}
                    error={errors[customLinkField(index, 'name')]}
                    onBlur={onLeave(index, 'name')}
                    onChange={(e) => edit(index, 'name', e.target.value)}
                  />
                </div>
              </div>
              <div className="min-w-0 flex-1 basis-full sm:basis-64">
                <Input
                  id={`config-${CUSTOM_LINKS}-${index}-url`}
                  aria-label={`URL, ${label}`}
                  value={link.url}
                  error={errors[customLinkField(index, 'url')]}
                  onBlur={onLeave(index, 'url')}
                  onChange={(e) => edit(index, 'url', e.target.value)}
                />
              </div>
              <div className="flex h-9 items-center">
                <Toggle
                  size="sm"
                  label="Operators only"
                  aria-label={`Operators only, ${label}`}
                  checked={link.operatorsOnly ?? false}
                  onChange={(operatorsOnly) => update({ ...link, operatorsOnly })}
                />
              </div>
            </div>
          )}
        </Repeater>
      </SettingsSection>
    </>
  );
}
