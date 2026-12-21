import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ProjectContacts } from '@/components/projects/contacts/ProjectContacts';
import { bcClient } from '@/services/bc/bcClient';

vi.mock('@/services/auth', () => ({ getBCAccessToken: async () => 'token' }));
vi.mock('@/components/projects/ProjectHeader', () => ({
  ProjectHeader: ({ onCompany }: { onCompany: () => void }) => (
    <button onClick={onCompany}>Contoso Ltd</button>
  ),
}));

const id = '00000000-0000-0000-0000-00000000c001';
const companyId = '00000000-0000-0000-0000-00000000c002';
const job = {
  id,
  '@odata.etag': 'W/"job"',
  sellToCustomerNo: 'C1',
  billToCustomerNo: 'C2',
  sellToCompanyNo: "CT'1",
  billToCompanyNo: 'CT2',
  sellToContactNo: '',
  billToContactNo: '',
  projectManager: '',
  managerEmail: '',
  managerName: '',
  sellToContactName: '',
  billToContactName: '',
  canEditContacts: true,
  canEditManager: true,
};
const person = {
  id: '00000000-0000-0000-0000-00000000c003',
  type: 'Person',
  number: 'P1',
  companyNumber: "CT'1",
  companyName: 'Contoso Ltd',
  displayName: 'Alex Morgan',
  email: 'alex+demo@contoso.example',
  '@odata.etag': 'W/"person"',
};
const company = {
  id: '00000000-0000-0000-0000-00000000c004',
  type: 'Company',
  displayName: 'Contoso Ltd',
  number: "CT'1",
  '@odata.etag': 'W/"company"',
};
function response(body: unknown, status = 200) {
  return {
    ok: status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}
function fixture(initial = {}, patchStatus = 200, postStatus = 201) {
  const record = { ...job, ...initial };
  const contacts: Record<string, string>[] = [
    { ...person },
    { ...company },
    {
      ...company,
      id: '00000000-0000-0000-0000-00000000c005',
      number: 'CT2',
      displayName: 'Billing company',
    },
    {
      ...person,
      id: '00000000-0000-0000-0000-00000000c006',
      number: 'P2',
      companyNumber: 'CT2',
      displayName: 'Billing person',
    },
    {
      ...person,
      id: '00000000-0000-0000-0000-00000000c007',
      number: 'P3',
      displayName: 'Private',
      privacyBlocked: 'true',
    },
  ];
  const writes: { path: string; body: Record<string, string>; etag: string | undefined }[] = [];
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(String(options.body || '{}'));
    if (options.method)
      writes.push({ path, body, etag: (options.headers as Record<string, string>)['If-Match'] });
    if (path.endsWith('/projectContacts(' + id + ')')) {
      if (options.method === 'PATCH') {
        if (patchStatus !== 200) return response({}, patchStatus);
        Object.assign(record, body);
      }
      return response({ ...record });
    }
    if (path.endsWith('/projectManagers'))
      return response({
        value: [{ userId: 'SAM', displayName: 'Sam Taylor', email: 'sam@cronus.example' }],
      });
    if (path.endsWith('/contacts')) {
      if (options.method === 'POST') {
        if (postStatus !== 201) return response({}, postStatus);
        const created = {
          ...person,
          id: '00000000-0000-0000-0000-00000000c008',
          number: 'NEW',
          ...body,
        };
        contacts.push(created);
        return response(created, 201);
      }
      const filter = new URL(url).searchParams.get('$filter');
      return response({
        value: contacts.filter((c) =>
          ['number', 'companyNumber'].some(
            (field) => filter === field + " eq '" + c[field]?.replace(/'/g, "''") + "'"
          )
        ),
      });
    }
    const contact = contacts.find((c) => path.endsWith('/contacts(' + c.id + ')'));
    if (options.method === 'PATCH' && contact) return response(Object.assign(contact, body));
    return response({}, 404);
  });
  vi.stubGlobal('fetch', fetch);
  return { writes, fetch };
}
const mount = () => render(<ProjectContacts customerNo="C1" projectId={id} />);
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (name: string | RegExp) => fireEvent.click(await button(name));
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Project contacts with the BC client', () => {
  beforeEach(() => bcClient.setCompany(companyId, 'sandbox'));
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('keeps three empty roles, searches the linked customer and saves one assignment with the displayed ETag', async () => {
    const { writes } = fixture();
    const view = mount();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await click('Assign client contact');
    await screen.findByRole('searchbox');
    expect(screen.queryByText('Billing person')).toBeNull();
    expect(screen.queryByText('Private')).toBeNull();
    fill('Search people', 'Alex');
    await click(/Alex Morgan/);
    await button('View Alex Morgan');
    expect(writes).toEqual([
      {
        path: expect.stringContaining(
          '/knowall/thyme/v1.0/companies(' + companyId + ')/projectContacts(' + id + ')'
        ),
        body: { sellToContactNo: 'P1' },
        etag: 'W/"job"',
      },
    ]);
    view.unmount();
    mount();
    await button('View Alex Morgan');
    expect(screen.getByRole('link', { name: /Chat with Alex/ })).toHaveAttribute(
      'href',
      'https://teams.microsoft.com/l/chat/0/0?users=alex%2Bdemo%40contoso.example'
    );
    expect(screen.getByText(person.email).closest('a')).toHaveAttribute(
      'href',
      'mailto:alex%2Bdemo@contoso.example'
    );
    await click('View Alex Morgan');
    await click('Clear role');
    await button('Assign client contact');
    expect(writes[1].body).toEqual({ sellToContactNo: '' });
  });
  it('creates a Person under the billing company and assigns the returned number', async () => {
    const { writes } = fixture();
    mount();
    await click('Assign billing contact');
    await click('Add new person');
    fill('Name', 'Nina Shah');
    await click('Create and assign');
    await button('View Nina Shah');
    expect(writes[0].path).toContain('/api/v2.0/companies(' + companyId + ')/contacts');
    expect(writes.map((w) => w.body)).toEqual([
      { type: 'Person', companyNumber: 'CT2', displayName: 'Nina Shah' },
      { billToContactNo: 'NEW' },
    ]);
  });
  it('returns to search after a successful creation and failed assignment', async () => {
    const { writes } = fixture({}, 412);
    mount();
    await click('Assign billing contact');
    await click('Add new person');
    fill('Name', 'Nina Shah');
    await click('Create and assign');
    await screen.findByText(/Person created/);
    await click('Assign billing contact');
    await button(/Nina Shah/);
    expect(writes).toHaveLength(2);
  });
  it('reloads a stale assignment and shows the conflict', async () => {
    const { fetch } = fixture({}, 412);
    mount();
    await click('Assign client contact');
    await click(/Alex Morgan/);
    await screen.findByText(/reports a conflict/);
    await button('Assign client contact');
    expect(
      fetch.mock.calls.filter(
        ([url, options]) => url.includes('/projectContacts(') && !options.method
      )
    ).toHaveLength(2);
  });
  it('retains the input when BC rejects a new contact', async () => {
    fixture({}, 200, 400);
    mount();
    await click('Assign billing contact');
    await click('Add new person');
    fill('Name', 'Nina Shah');
    await click('Create and assign');
    await screen.findByText(/rejected the new contact/);
    expect(screen.getByLabelText('Name')).toHaveValue('Nina Shah');
  });
  it('uses the standard website field on the card and only sends changed contact fields', async () => {
    const { writes } = fixture({ sellToContactNo: 'P1' });
    mount();
    await click('View Alex Morgan');
    await click('Edit Website or LinkedIn');
    fill('Website or LinkedIn', 'https://linkedin.com/in/timmie-demo');
    await click('Save changes');
    await button('View Alex Morgan');
    expect(writes).toEqual([
      {
        path: expect.stringContaining('/contacts(' + person.id + ')'),
        body: { website: 'https://linkedin.com/in/timmie-demo' },
        etag: 'W/"person"',
      },
    ]);
    await click('View Alex Morgan');
    expect(within(screen.getByRole('dialog')).getByText('LinkedIn')).toBeVisible();
  });
  it('opens the company contact and saves edits against its own id', async () => {
    const { writes } = fixture();
    mount();
    await button('Assign client contact');
    await click('Contoso Ltd');
    await screen.findByText(/Customer C1 · 1 linked/);
    await click('Edit');
    fill('City', 'London');
    await click('Save changes');
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      path: expect.stringContaining('/contacts(' + company.id + ')'),
      body: { city: 'London' },
      etag: 'W/"company"',
    });
  });
  it('uses User Setup for managers and never creates a CRM person', async () => {
    const { writes } = fixture();
    mount();
    await click('Assign project manager');
    await button(/Sam Taylor/);
    expect(screen.queryByText('Add new person')).toBeNull();
    await click(/Sam Taylor/);
    await button('View SAM');
    expect(writes.map((w) => w.body)).toEqual([{ projectManager: 'SAM' }]);
  });
  it('keeps roles visible on an older API and recovers on retry', async () => {
    const { fetch } = fixture();
    fetch.mockResolvedValueOnce(response({}, 404));
    mount();
    await button('Retry');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await click('Retry');
    await button('Assign project manager');
  });
  it('respects assignment permissions and hides blocked contact details', async () => {
    fixture({ canEditContacts: false, canEditManager: false, sellToContactNo: 'P3' });
    mount();
    await screen.findByText('Contact details unavailable');
    expect(screen.queryByRole('button', { name: /Assign/ })).toBeNull();
    expect(screen.queryByText('Private')).toBeNull();
  });
  it('rejects a missing ETag and a next link leaving the company', async () => {
    const { fetch } = fixture();
    await expect(
      bcClient.assignProjectContact({ ...job, '@odata.etag': undefined }, 'projectManager', 'SAM')
    ).rejects.toThrow(/ETag/);
    fetch.mockResolvedValueOnce(
      response({ value: [], '@odata.nextLink': 'https://example.com/contacts' })
    );
    await expect(bcClient.getContactsBy('companyNumber', 'CT2')).rejects.toThrow(/next link/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
