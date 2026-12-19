import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PurpleTeamPolicy } from '@/components/projects/PurpleTeamPolicy';

const client = vi.hoisted(() => ({ getPurplePolicy: vi.fn(), savePurplePolicy: vi.fn() }));
vi.mock('@/services/bc/bcClient', () => ({ bcClient: client }));
const project = {
  purpleTeamEnabled: true,
  purpleTeamPolicy: 'Off',
  canEditPurpleTeamPolicy: true,
  '@odata.etag': 'v1',
};
beforeEach(() => {
  vi.resetAllMocks();
  client.getPurplePolicy.mockResolvedValue(project);
});
describe('Purple Team project setting', () => {
  it('saves only the displayed project version', async () => {
    client.savePurplePolicy.mockResolvedValue({
      ...project,
      purpleTeamPolicy: 'Investigate',
      '@odata.etag': 'v2',
    });
    render(<PurpleTeamPolicy projectId="p1" />);
    const control = await screen.findByRole('combobox', { name: 'Purple Team' });
    expect(screen.getAllByRole('option')).toHaveLength(3);
    fireEvent.change(control, { target: { value: 'Investigate' } });
    expect(client.savePurplePolicy).toHaveBeenCalledWith('p1', 'Investigate', 'v1');
    await screen.findByRole('option', { selected: true, name: 'Investigate' });
  });
  it('shows only the value without editing rights', async () => {
    client.getPurplePolicy.mockResolvedValue({ ...project, canEditPurpleTeamPolicy: false });
    render(<PurpleTeamPolicy projectId="p1" />);
    await screen.findByText('Off');
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  it('does not indicate success after a conflicting edit', async () => {
    client.savePurplePolicy.mockRejectedValue(new Error('412'));
    render(<PurpleTeamPolicy projectId="p1" />);
    fireEvent.change(await screen.findByRole('combobox'), {
      target: { value: 'InvestigateAndFix' },
    });
    await screen.findByRole('alert');
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
it('hides the policy and the chart when the integration is off', async () => {
  client.getPurplePolicy.mockResolvedValue({ ...project, purpleTeamEnabled: false });
  const { act } = await import('@testing-library/react');
  await act(async () => {
    render(<PurpleTeamPolicy projectId="p2" />);
  });
  expect(screen.queryByText('Purple Team')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
});
