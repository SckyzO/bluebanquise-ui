import { AvatarUploader, FormRow, SegmentedControl, toast } from '@sckyzo/cosmos-react';
import { saveAvatar, useAvatar } from '../../app/avatar';
import { USER, useRole, type Role } from '../../app/role';
import { SettingsSection } from '../settings/SettingsSection';

const ROLES: { value: Role; label: string }[] = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'operator', label: 'Operator' },
  { value: 'admin', label: 'Admin' },
];

export function AccountTab() {
  const avatar = useAvatar();
  const { role, setRole } = useRole();
  return (
    <SettingsSection
      id="account"
      title="Account"
      description="Who you are in this browser, and the role the demo runs as"
    >
      <FormRow label="Photo" description="Cropped to a square and kept in this browser only">
        <AvatarUploader
          src={avatar}
          name={USER}
          cropTo={128}
          maxSizeMB={2}
          onCropped={(url) => {
            if (!saveAvatar(url)) toast.error('The photo could not be saved in this browser');
          }}
          onRemove={() => void saveAvatar(null)}
        />
      </FormRow>
      <FormRow label="Username" description="Named in the audit trail of every action">
        <span className="font-mono text-sm">{USER}</span>
      </FormRow>
      <FormRow
        label="Role"
        description="Set by an admin. Demo only: switch it here to see what each role sees."
      >
        <SegmentedControl options={ROLES} value={role} onChange={setRole} />
      </FormRow>
    </SettingsSection>
  );
}
