import {
  PencilIcon,
  UserPlusIcon,
  UserCircleIcon,
  BanknotesIcon,
  BriefcaseIcon,
} from '@heroicons/react/24/outline';
import type { Assignment } from '@/services/bc/projectContacts';
import { ContactActions } from './ContactCard';

export const roles = {
  sellToContactNo: {
    title: 'Client contact',
    Icon: UserCircleIcon,
    color: 'text-sky-300 bg-sky-400/10',
  },
  billToContactNo: {
    title: 'Billing contact',
    Icon: BanknotesIcon,
    color: 'text-amber-300 bg-amber-400/10',
  },
  projectManager: {
    title: 'Project manager',
    Icon: BriefcaseIcon,
    color: 'text-brand bg-brand/10',
  },
};

export function RoleBox({
  field,
  name,
  subtitle,
  email,
  message,
  onOpen,
  onAssign,
  onEdit,
}: {
  field: Assignment;
  name?: string;
  subtitle?: string;
  email?: string;
  message?: string;
  onOpen?: () => void;
  onAssign?: () => void;
  onEdit?: () => void;
}) {
  const { title, Icon, color } = roles[field];
  return (
    <article
      aria-label={title}
      className="border-dark-600 bg-dark-900/60 flex min-w-0 flex-col gap-2 rounded-lg border px-4 py-3"
    >
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-gray-300">
        <Icon className="size-4" />
        {title}
      </h3>
      {name && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!onOpen}
            onClick={onOpen}
            className="group flex min-w-0 items-center gap-2.5 text-left enabled:cursor-pointer"
            aria-label={'View ' + name}
          >
            <span
              aria-hidden
              className={
                'flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-medium ' +
                color
              }
            >
              {name
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((s) => s[0])
                .join('')
                .toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="group-enabled:group-hover:text-brand block truncate text-sm font-semibold text-white">
                {name}
              </span>
              {subtitle && <span className="block truncate text-xs text-gray-400">{subtitle}</span>}
            </span>
          </button>
          {onEdit && (
            <button
              type="button"
              className="hover:bg-dark-700 ml-auto cursor-pointer rounded-lg p-2 text-gray-400 hover:text-white"
              aria-label={field === 'projectManager' ? 'Change project manager' : 'Edit ' + name}
              onClick={onEdit}
            >
              <PencilIcon className="size-4" />
            </button>
          )}
        </div>
      )}
      {email && <ContactActions name={name || title} email={email} />}
      {message && <span className="text-xs text-gray-400">{message}</span>}
      {onAssign && (
        <button
          type="button"
          aria-label={'Assign ' + title.toLowerCase()}
          onClick={onAssign}
          className="border-dark-500 text-brand hover:border-brand hover:bg-brand/5 flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-2 py-2 text-sm"
        >
          <UserPlusIcon className="size-4" />
          {field === 'projectManager' ? 'Assign manager' : 'Assign contact'}
        </button>
      )}
    </article>
  );
}
