import { AvatarUploader, Badge, FormRow, SegmentedControl, toast } from '@sckyzo/cosmos-react';
import { saveAvatar, useAvatar } from '../../app/avatar';
import { useDirector } from '../../app/directorContext';
import { usePortraitOf } from '../../app/portraits';
import { useRole, type Role } from '../../app/role';
import { SettingsSection } from '../settings/SettingsSection';

const ROLES: { value: Role; label: string }[] = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'operator', label: 'Operator' },
  { value: 'admin', label: 'Admin' },
];

export function AccountTab() {
  const avatar = useAvatar();
  const portraitOf = usePortraitOf();
  const { user, role, setRole } = useRole();
  const isDemo = useDirector() !== null;
  const withLogin = isDemo
    ? 'Each account of the demo has its own.'
    : "Set in the site's users file.";
  const label = ROLES.find((r) => r.value === role)?.label;
  return (
    <SettingsSection id="account" title="Account" description="Your name, your photo and your role">
      <div className="flex flex-col gap-4">
        <AvatarUploader
          src={avatar ?? portraitOf(user)}
          name={user}
          cropTo={128}
          maxSizeMB={2}
          helperText="JPG, PNG or GIF, up to 2 MB. Cropped to 128 × 128 px, kept in this browser."
          onCropped={(url) => {
            if (!saveAvatar(url)) toast.error('The photo could not be saved in this browser');
          }}
          // A portrait of the demo is no photo: there is nothing to remove.
          onRemove={
            avatar === null
              ? undefined
              : () => {
                  if (!saveAvatar(null))
                    toast.error('The photo could not be removed in this browser');
                }
          }
        />
        <div className="divide-y divide-(--color-border) border-t border-(--color-border) [&>*]:py-3 [&>:last-child]:pb-0">
          <FormRow
            label="Username"
            description="Shown in the top bar and in the audit of the actions"
          >
            <span className="font-mono text-sm">{user}</span>
          </FormRow>
          <FormRow
            label="Role"
            description={
              setRole === null
                ? withLogin
                : 'Set by an admin. Demo only: switch it here to see what each role sees.'
            }
          >
            {setRole === null ? (
              <span className="text-sm">{label}</span>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Badge intent="warning" size="sm">
                  {label}
                </Badge>
                <SegmentedControl size="sm" options={ROLES} value={role} onChange={setRole} />
              </div>
            )}
          </FormRow>
        </div>
      </div>
    </SettingsSection>
  );
}
