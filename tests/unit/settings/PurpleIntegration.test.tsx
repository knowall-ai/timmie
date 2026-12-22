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
  await screen.findByText('Connected to Purple Team');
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
  const link = screen.getByRole('link', { name: 'Sign in to Purple Team' });
  expect(link).toHaveAttribute('target', '_blank');
  expect(link.nextElementSibling).toBe(screen.getByText('Test connection'));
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

it('shows the result beside Test connection and pulses only while checking', async () => {
  client.getTimmieSetup.mockResolvedValue({
    ...setup,
    purpleTeamEnabled: true,
    purpleTeamUrl: portal,
  });
  const success = { ok: true, json: async () => ({ ...response, enabled: true }) };
  const retry = Promise.withResolvers<typeof success>();
  request.mockResolvedValueOnce(success).mockReturnValueOnce(retry.promise);
  render(<PurpleIntegration />);
  const status = await screen.findByRole('status');
  await waitFor(() => expect(status).toHaveTextContent('Connected to Purple Team'));
  const button = screen.getByRole('button', { name: 'Test connection' });
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(button.nextElementSibling).toBe(status);
  expect(status.firstElementChild).toHaveClass('bg-green-500');
  fireEvent.click(button);
  expect(button).toBeDisabled();
  expect(status).toHaveTextContent('Testing connection…');
  expect(status.firstElementChild).toHaveClass('motion-safe:animate-pulse');
  retry.resolve(success);
  await waitFor(() => expect(status).toHaveTextContent('Connected to Purple Team'));
  expect(status.firstElementChild).not.toHaveClass('motion-safe:animate-pulse');
  expect(button).toBeEnabled();
  request.mockResolvedValueOnce({ status: 403 });
  fireEvent.click(button);
  const alert = await screen.findByRole('alert');
  expect(button.parentElement?.nextElementSibling).toBe(alert);
  expect(status.firstElementChild).toHaveClass('bg-amber-400');
  expect(status).toHaveTextContent('Needs attention');
});
