import { useState } from 'react';
import { PencilIcon, ChatBubbleLeftRightIcon, EnvelopeIcon } from '@heroicons/react/24/outline';
import type { Contact, ContactFields } from '@/services/bc/projectContacts';
import { Button } from '@/components/ui/Button';

const fields = [
  ['displayName', 'Name', 100],
  ['jobTitle', 'Job title', 30],
  ['email', 'Email', 80],
  ['phoneNumber', 'Phone', 30],
  ['mobilePhoneNumber', 'Mobile', 30],
  ['website', 'Website or LinkedIn', 255],
  ['addressLine1', 'Address', 100],
  ['addressLine2', 'Address line 2', 50],
  ['city', 'City', 30],
  ['state', 'County / state', 30],
  ['postalCode', 'Postcode', 20],
  ['country', 'Country code', 10],
] as const;

export const inputClass =
  'mt-1 w-full rounded-lg border border-dark-600 bg-dark-900 px-3 py-2 text-base text-white focus:border-brand';

export function ContactActions({ email, name }: { email: string; name: string }) {
  if (!email || !/^[^\s@,;]+@[^\s@,;]+$/.test(email)) return null;
  const recipient = encodeURIComponent(email).replace('%40', '@');
  return (
    <div className="flex min-w-0 items-center gap-3 text-xs">
      <a
        className="hover:text-brand flex min-w-0 items-center gap-1.5 text-gray-300"
        href={'mailto:' + recipient}
        title={email}
      >
        <EnvelopeIcon className="size-4 shrink-0" />
        <span className="truncate">{email}</span>
      </a>
      <a
        className="ml-auto flex shrink-0 items-center gap-1 text-indigo-300 hover:underline"
        href={'https://teams.microsoft.com/l/chat/0/0?users=' + encodeURIComponent(email)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={'Chat with ' + name + ' in Teams'}
      >
        <ChatBubbleLeftRightIcon className="size-4" />
        Teams
      </a>
    </div>
  );
}

function siteUrl(value: string) {
  try {
    const url = new URL(value.includes(':') ? value : 'https://' + value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {
    /* Leave unrecognised values as text. */
  }
}

export function ContactCard({
  contact,
  onEdit,
}: {
  contact: Contact;
  onEdit?: (field: keyof ContactFields) => void;
}) {
  const site = siteUrl(contact.website);
  const company = contact.type === 'Company';
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xl font-semibold wrap-anywhere text-white">{contact.displayName}</h3>
          <p className="text-sm wrap-anywhere text-gray-400">
            {[contact.companyName && !company && contact.companyName, 'Contact ' + contact.number]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {onEdit && (
          <Button variant="secondary" size="sm" onClick={() => onEdit('displayName')}>
            <PencilIcon className="mr-1 size-4" />
            Edit
          </Button>
        )}
      </div>
      <dl className="divide-dark-700 my-4 divide-y text-sm">
        {fields.map(([key, label]) => {
          if (key === 'displayName' || (company && key === 'jobTitle')) return null;
          const value = contact[key];
          if (!value && company && key === 'mobilePhoneNumber') return null;
          const title =
            key === 'website'
              ? company
                ? 'Website'
                : site && /(^|\.)linkedin\.com$/.test(site.hostname)
                  ? 'LinkedIn'
                  : value
                    ? 'Website'
                    : label
              : label;
          return (
            <div className="grid grid-cols-[40%_1fr] gap-3 py-2" key={key}>
              <dt className="text-gray-400">{title}</dt>
              <dd className="min-w-0 wrap-anywhere">
                {!value ? (
                  onEdit ? (
                    <button
                      className="hover:text-brand cursor-pointer border-b border-dotted text-gray-400"
                      type="button"
                      aria-label={'Edit ' + title}
                      onClick={() => onEdit(key)}
                    >
                      Not set
                    </button>
                  ) : (
                    'Not set'
                  )
                ) : key === 'email' ? (
                  <a
                    className="hover:text-brand"
                    href={'mailto:' + encodeURIComponent(value).replace('%40', '@')}
                  >
                    {value}
                  </a>
                ) : key === 'website' && site ? (
                  <a
                    href={site.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand hover:underline"
                  >
                    {value}
                  </a>
                ) : key === 'phoneNumber' || key === 'mobilePhoneNumber' ? (
                  <a className="hover:text-brand" href={'tel:' + value.replace(/[^+\d]/g, '')}>
                    {value}
                  </a>
                ) : (
                  value
                )}
              </dd>
            </div>
          );
        })}
        <div className="grid grid-cols-[40%_1fr] gap-3 py-2">
          <dt className="text-gray-400">Last BC interaction</dt>
          <dd>
            {!contact.lastInteractionDate || contact.lastInteractionDate.startsWith('0001')
              ? 'None recorded'
              : new Date(contact.lastInteractionDate).toLocaleDateString('en-GB', {
                  dateStyle: 'medium',
                  timeZone: 'UTC',
                })}
          </dd>
        </div>
      </dl>
    </>
  );
}

export function ContactForm({
  contact,
  focus,
  busy,
  onCancel,
  onSave,
}: {
  contact?: Contact;
  focus?: keyof ContactFields;
  busy: boolean;
  onCancel: () => void;
  onSave: (changes: Partial<ContactFields>) => void;
}) {
  const [error, setError] = useState('');
  const company = contact?.type === 'Company';
  const visible = fields.filter(([key]) => !company || key !== 'jobTitle');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setError('');
        const data = new FormData(event.currentTarget);
        const changes: Partial<ContactFields> = {};
        for (const [key] of visible) {
          const value = String(data.get(key) ?? '').trim();
          if (value !== (contact?.[key] || '')) changes[key] = value;
        }
        if (!String(data.get('displayName') ?? '').trim()) return setError('Enter a name.');
        if (changes.website && !siteUrl(changes.website))
          return setError('Enter a valid website or LinkedIn URL.');
        if (!Object.keys(changes).length) return onCancel();
        onSave(changes);
      }}
    >
      <p className="mb-4 text-sm text-gray-400">
        {contact
          ? 'Changes apply everywhere this contact is used in Business Central.'
          : 'Creates a person in Business Central and assigns them to this project.'}
      </p>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        {visible.map(([key, label, max]) => (
          <label key={key} className="min-w-0 text-sm text-gray-300">
            {company && key === 'website' ? 'Website' : label}
            <input
              className={inputClass}
              name={key}
              defaultValue={contact?.[key] || ''}
              maxLength={max}
              autoFocus={key === (focus || 'displayName')}
              required={key === 'displayName'}
              type={
                key === 'email'
                  ? 'email'
                  : key === 'phoneNumber' || key === 'mobilePhoneNumber'
                    ? 'tel'
                    : 'text'
              }
            />
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-red-300">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" disabled={busy} variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" isLoading={busy}>
          {contact ? 'Save changes' : 'Create and assign'}
        </Button>
      </div>
    </form>
  );
}
