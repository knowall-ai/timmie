'use client';

import { useEffect, useRef, useState } from 'react';
import { UsersIcon } from '@heroicons/react/24/outline';
import { Modal } from '@/components/ui/Modal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { activeCompanyKey } from '@/hooks/companyScope';
import { bcClient, BCResponseError } from '@/services/bc/bcClient';
import type {
  Assignment,
  Contact,
  ContactFields,
  ProjectContactsRecord,
} from '@/services/bc/projectContacts';
import { ProjectHeader } from '../ProjectHeader';
import { RoleBox, roles } from './RoleBox';
import { ContactActions, ContactCard, ContactForm } from './ContactCard';
import { ContactPicker, type Choice } from './ContactPicker';

type Client = ReturnType<typeof bcClient.forCurrentCompany>;
type Details = { record: ProjectContactsRecord; people: Contact[] };
type Dialog = {
  role: Assignment;
  mode: 'view' | 'loading' | 'choose' | 'edit' | 'create' | 'error';
  contact?: Contact;
  choices?: Choice[];
  focus?: keyof ContactFields;
  customerNo?: string;
  companyCard?: boolean;
};

async function loadDetails(client: Client, projectId: string): Promise<Details> {
  const record = await client.getProjectContacts(projectId);
  if (record.id.toLowerCase() !== projectId.toLowerCase()) throw new Error('Unexpected project');
  const numbers = [...new Set([record.sellToContactNo, record.billToContactNo])].filter(Boolean);
  const people = await Promise.all(
    numbers.map((number) => client.getContactsBy('number', number).catch(() => []))
  );
  return { record, people: people.flat() };
}

function companyNumber(record: ProjectContactsRecord, role: Assignment) {
  return role === 'sellToContactNo' ? record.sellToCompanyNo : record.billToCompanyNo;
}

// ProjectDetails keys this component by environment, company and project.
export function ProjectContacts({
  projectId,
  customerNo,
}: {
  projectId: string;
  customerNo?: string;
}) {
  const [client] = useState(() => bcClient.forCurrentCompany());
  const [scope] = useState(activeCompanyKey);
  const [data, setData] = useState<Details>();
  const [failed, setFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [dialog, setDialog] = useState<Dialog>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const generation = useRef<symbol | undefined>(undefined);
  const current = (id: symbol) => generation.current === id && scope === activeCompanyKey();

  useEffect(() => {
    const load = Symbol();
    generation.current = load;
    loadDetails(client, projectId).then(
      (result) => {
        if (load === generation.current && scope === activeCompanyKey()) setData(result);
      },
      () => {
        if (load === generation.current && scope === activeCompanyKey()) setFailed(true);
      }
    );
    return () => {
      generation.current = undefined;
    };
  }, [client, projectId, scope, revision]);

  function close() {
    generation.current = undefined;
    setDialog(undefined);
    setError('');
  }
  function refresh(message = '') {
    close();
    setNotice(message);
    setFailed(false);
    setData(undefined);
    reload((n) => n + 1);
  }

  const record = data?.record;
  async function openDirectory(role: Assignment, company = false) {
    if (!record || busy || scope !== activeCompanyKey()) return;
    const request = Symbol();
    generation.current = request;
    setError('');
    setNotice('');
    setDialog({ role, mode: 'loading', companyCard: company });
    try {
      if (role === 'projectManager') {
        const managers = await client.getProjectManagers();
        if (current(request))
          setDialog({
            role,
            mode: 'choose',
            choices: managers.map((m) => ({
              value: m.userId,
              name: m.displayName || m.userId,
              email: m.email,
              subtitle: '',
            })),
          });
        return;
      }
      const number = companyNumber(record, role);
      if (!number) throw new Error('No company');
      const [linked, companies] = await Promise.all([
        client.getContactsBy('companyNumber', number),
        client.getContactsBy('number', number),
      ]);
      if (!current(request)) return;
      const contact = companies.find((c) => c.type === 'Company');
      if (!contact) throw new Error('No company');
      const choices = linked
        .filter((c) => c.type === 'Person')
        .map((c) => ({
          value: c.number,
          name: c.displayName,
          email: c.email,
          subtitle: c.jobTitle,
        }));
      setDialog({
        role,
        mode: company ? 'view' : 'choose',
        companyCard: company,
        choices,
        contact,
        customerNo: role === 'sellToContactNo' ? record.sellToCustomerNo : record.billToCustomerNo,
      });
    } catch {
      if (current(request)) setDialog({ role, mode: 'error', companyCard: company });
    }
  }

  async function save(value: string | Partial<ContactFields>) {
    if (!dialog || !record || busy || scope !== activeCompanyKey()) return;
    const { role, mode, contact } = dialog;
    const request = Symbol();
    generation.current = request;
    setBusy(true);
    setError('');
    let created = false;
    try {
      if (typeof value === 'string') {
        await client.assignProjectContact(record, role, value);
      } else if (mode === 'create') {
        const number = companyNumber(record, role);
        const person = await client.createContactPerson(number, value);
        created = true;
        if (!current(request)) return;
        if (!person.number || person.type !== 'Person' || person.companyNumber !== number)
          throw new Error('Verify new person');
        await client.assignProjectContact(record, role, person.number);
      } else if (contact) {
        await client.updateContact(contact, value);
      }
      if (current(request)) refresh();
    } catch (reason) {
      if (!current(request)) return;
      if (created)
        refresh(
          'Person created. Assignment could not be confirmed. Check the role, then search for the new person if needed.'
        );
      else if (
        mode === 'create' &&
        reason instanceof BCResponseError &&
        reason.status >= 400 &&
        reason.status < 500
      )
        setError(
          'Business Central rejected the new contact. Check the fields and your permissions.'
        );
      else if (mode === 'create')
        refresh('Could not confirm creation. Check the directory before adding this person again.');
      else if (reason instanceof BCResponseError && [409, 412].includes(reason.status))
        refresh('Business Central reports a conflict. Review the latest details and try again.');
      else setError('Could not save. Check the details and your Business Central permissions.');
    } finally {
      setBusy(false);
    }
  }

  function roleBox(role: Assignment) {
    if (!record)
      return <RoleBox key={role} field={role} message={failed ? 'Unavailable' : 'Loading…'} />;
    const manager = role === 'projectManager';
    const number = record[role];
    const person = manager ? undefined : data?.people.find((c) => c.number === number);
    const name = manager
      ? record.managerName || number
      : person?.type === 'Person'
        ? person.displayName || number
        : undefined;
    const canAssign = manager
      ? record.canEditManager
      : record.canEditContacts && !!companyNumber(record, role);
    const select = () => openDirectory(role);
    if (name) {
      const view = () => setDialog({ role, mode: 'view', contact: person });
      const edit = () => setDialog({ role, mode: 'edit', contact: person });
      return (
        <RoleBox
          key={role}
          field={role}
          name={name}
          subtitle={manager ? record.projectManager : person?.companyName}
          email={manager ? record.managerEmail : person?.email}
          onOpen={view}
          onEdit={
            manager ? (canAssign ? select : undefined) : person?.['@odata.etag'] ? edit : undefined
          }
        />
      );
    }
    const stored = role === 'sellToContactNo' ? record.sellToContactName : record.billToContactName;
    const message =
      number && !person
        ? 'Contact details unavailable'
        : person?.type === 'Company'
          ? 'Company assigned · No individual contact'
          : !manager && !companyNumber(record, role)
            ? 'Check the customer and company contact in BC'
            : !canAssign
              ? 'Unassigned · Read only'
              : undefined;
    return (
      <RoleBox
        key={role}
        field={role}
        message={message}
        name={!manager && !number ? stored : undefined}
        onAssign={canAssign ? select : undefined}
      />
    );
  }

  const companyRole =
    customerNo && record?.sellToCustomerNo === customerNo
      ? 'sellToContactNo'
      : customerNo && record?.billToCustomerNo === customerNo
        ? 'billToContactNo'
        : undefined;
  const card = dialog?.contact;
  const manager = dialog?.role === 'projectManager';
  const companyCard = dialog?.companyCard;
  const canChange = manager ? record?.canEditManager : record?.canEditContacts;
  const unavailable =
    data &&
    [data.record.sellToContactNo, data.record.billToContactNo].some(
      (number) => number && !data.people.some((p) => p.number === number)
    );
  return (
    <>
      <ProjectHeader onCompany={companyRole ? () => openDirectory(companyRole, true) : undefined} />
      <Card variant="bordered" className="p-4 sm:px-5">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
          <UsersIcon className="text-brand size-5" />
          Project contacts
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {(Object.keys(roles) as Assignment[]).map(roleBox)}
        </div>
        {(failed || unavailable) && (
          <p className="mt-3 text-sm text-amber-300" role="alert">
            {failed
              ? 'Could not load contacts. Check BC permissions and Timmie BC extension 1.35 or later.'
              : 'Some contact details could not be read.'}
            <button
              type="button"
              className="ml-2 cursor-pointer underline"
              onClick={() => refresh()}
            >
              Retry
            </button>
          </p>
        )}
        {notice && (
          <p role="status" className="mt-3 text-sm text-amber-300">
            {notice}
          </p>
        )}
      </Card>
      <Modal
        isOpen={!!dialog}
        onClose={() => {
          if (!busy) close();
        }}
        title={
          companyCard
            ? 'Company card'
            : dialog?.mode === 'create'
              ? 'Add new person'
              : dialog
                ? roles[dialog.role].title
                : 'Project contacts'
        }
        size="lg"
      >
        {dialog && record && (
          <>
            {dialog.mode === 'loading' && <p>Loading…</p>}
            {dialog.mode === 'error' && (
              <p role="alert">
                Could not open this directory. Check the company link and your permissions in
                Business Central.
              </p>
            )}
            {dialog.mode === 'choose' && (
              <>
                {card && <p className="mb-2 text-gray-300">{card.displayName}</p>}
                <ContactPicker
                  choices={dialog.choices || []}
                  busy={busy}
                  onSelect={save}
                  onCreate={manager ? undefined : () => setDialog({ ...dialog, mode: 'create' })}
                />
              </>
            )}
            {(dialog.mode === 'create' || dialog.mode === 'edit') && (
              <>
                {dialog.mode === 'create' && <p className="mb-2">{card?.displayName}</p>}
                <ContactForm
                  busy={busy}
                  focus={dialog.focus}
                  contact={dialog.mode === 'edit' ? card : undefined}
                  onCancel={() => {
                    setError('');
                    setDialog({ ...dialog, mode: dialog.mode === 'create' ? 'choose' : 'view' });
                  }}
                  onSave={save}
                />
              </>
            )}
            {dialog.mode === 'view' && (
              <>
                {companyCard && (
                  <p className="mb-3 text-sm text-gray-400">
                    Customer {dialog.customerNo} · {dialog.choices?.length} linked{' '}
                    {dialog.choices?.length === 1 ? 'contact' : 'contacts'}
                  </p>
                )}
                {card && (
                  <ContactCard
                    contact={card}
                    onEdit={
                      card['@odata.etag']
                        ? (focus) => setDialog({ ...dialog, focus, mode: 'edit' })
                        : undefined
                    }
                  />
                )}
                {manager && (
                  <div className="mb-5 space-y-3">
                    <h3 className="font-semibold">{record.managerName || record.projectManager}</h3>
                    <p className="text-sm text-gray-400">User ID · {record.projectManager}</p>
                    <ContactActions
                      name={record.managerName || record.projectManager}
                      email={record.managerEmail}
                    />
                  </div>
                )}
                {canChange && !companyCard && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <Button
                      variant="secondary"
                      disabled={busy || (!manager && !companyNumber(record, dialog.role))}
                      onClick={() => openDirectory(dialog.role)}
                    >
                      {manager ? 'Change project manager' : 'Change contact'}
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => save('')}>
                      Clear role
                    </Button>
                  </div>
                )}
              </>
            )}
            {error && (
              <p className="mt-4 text-sm text-red-300" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
