import { AvatarUploader, Badge, FormRow, SegmentedControl, toast } from '@sckyzo/cosmos-react';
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
    <SettingsSection id="account" title="Account" description="Your name, your photo and your role">
      <div className="flex flex-col gap-4">
        <AvatarUploader
          src={avatar}
          name={USER}
          cropTo={128}
          maxSizeMB={2}
          helperText="JPG, PNG or GIF, up to 2 MB. Cropped to 128 × 128 px, kept in this browser."
          onCropped={(url) => {
            if (!saveAvatar(url)) toast.error('The photo could not be saved in this browser');
          }}
          onRemove={() => {
            if (!saveAvatar(null)) toast.error('The photo could not be removed in this browser');
          }}
        />
        <div className="divide-y divide-(--color-border) border-t border-(--color-border) [&>*]:py-3 [&>:last-child]:pb-0">
          <FormRow
            label="Username"
            description="Shown in the top bar and in the audit of the actions"
          >
            <span className="font-mono text-sm">{USER}</span>
          </FormRow>
          <FormRow
            label="Role"
            description="Set by an admin. Demo only: switch it here to see what each role sees."
          >
            <div className="flex flex-wrap items-center gap-3">
              <Badge intent="warning" size="sm">
                {ROLES.find((r) => r.value === role)?.label}
              </Badge>
              <SegmentedControl size="sm" options={ROLES} value={role} onChange={setRole} />
            </div>
          </FormRow>
        </div>
      </div>
    </SettingsSection>
  );
}
