import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PurpleIntegration } from '@/components/settings/PurpleIntegration';
import { purpleOrigins, trustedPortal } from '@/services/purple';
const client = vi.hoisted(() => ({
  companyId: 'company',
  environment: 'sandbox',
  getTimmieSetup: vi.fn(),
  setPurpleIntegration: vi.fn(),
}));
vi.mock('@/services/bc/bcClient', () => ({ bcClient: client }));
const portal = purpleOrigins[0];
const setup = { canEditPurpleTeam: true, purpleTeamEnabled: false, purpleTeamUrl: '' };
const response = {
  service: 'purple-team',
  portal,
  company: 'company',
  environment: 'sandbox',
  enabled: false,
};
const request = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  client.getTimmieSetup.mockResolvedValue(setup);
  vi.stubGlobal('fetch', request);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
async function open() {
  render(<PurpleIntegration />);
  fireEvent.click(await screen.findByText('Connect'));
  fireEvent.click(screen.getByText('Test connection'));
}
it('tests before saving and verifies the saved binding', async () => {
  request.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ ...response, enabled: client.setPurpleIntegration.mock.calls.length > 0 }),
  }));
  client.setPurpleIntegration
    .mockResolvedValueOnce({ ...setup, purpleTeamUrl: portal, purpleTeamEnabled: true })
    .mockResolvedValueOnce(setup);
  await open();
  await screen.findByText('Test passed');
  expect(client.setPurpleIntegration).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Connect'));
  await screen.findByText('Connected');
  expect(client.setPurpleIntegration).toHaveBeenCalledWith(setup, true, portal);
  expect(request).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByText('Disconnect'));
  await screen.findByText('Disconnected');
  expect(request).toHaveBeenCalledTimes(3);
});
it('refuses a successful response for another company', async () => {
  request.mockResolvedValue({ ok: true, json: async () => ({ ...response, company: 'other' }) });
  await open();
  await screen.findByRole('alert');
  expect((screen.getByText('Connect') as HTMLButtonElement).disabled).toBe(true);
  expect(client.setPurpleIntegration).not.toHaveBeenCalled();
});
it('allows disconnect when session has expired', async () => {
  client.getTimmieSetup.mockResolvedValue({
    ...setup,
    purpleTeamEnabled: true,
    purpleTeamUrl: portal,
  });
  request.mockResolvedValue({ status: 401 });
  client.setPurpleIntegration.mockResolvedValue(setup);
  render(<PurpleIntegration />);
  await screen.findByText('Needs attention');
  fireEvent.click(screen.getByText('Disconnect'));
  await waitFor(() => expect(client.setPurpleIntegration).toHaveBeenCalledTimes(1));
});
it('does not send company identifiers to untrusted locations', () => {
  for (const value of [
    'http://purple.knowall.ai',
    portal + '.example',
    portal + '/path',
    'https://user@purple.knowall.ai',
    portal + '?token=x',
  ])
    expect(trustedPortal(value)).toBeNull();
});

it.each([
  [401, 'Sign in to Purple Team'],
  [403, 'Access denied'],
  [404, 'company and environment'],
  [409, 'saved Portal URL'],
  [503, 'Business Central setup'],
] as const)('explains a %s during initial verification and on retry', async (status, reason) => {
  client.getTimmieSetup.mockResolvedValue({
    ...setup,
    purpleTeamEnabled: true,
    purpleTeamUrl: portal,
  });
  request.mockResolvedValue({ status });
  render(<PurpleIntegration />);
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  const link = screen.getByRole('link', { name: 'Sign in with Microsoft Entra ID' });
  expect(link).toHaveAttribute('target', '_blank');
  expect(link.querySelector('svg')).toBeTruthy();
  fireEvent.click(screen.getByText('Test connection'));
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(client.setPurpleIntegration).not.toHaveBeenCalled();
});
it.each([
  [new TypeError('private details'), 'browser could not reach'],
  [new DOMException('private details', 'TimeoutError'), '15 seconds'],
] as const)('allows a retry after %s', async (error, reason) => {
  request
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce({ ok: true, json: async () => response });
  await open();
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(screen.queryByText(/private details/)).toBeNull();
  fireEvent.click(screen.getByText('Test connection'));
  await screen.findByText('Test passed');
});
