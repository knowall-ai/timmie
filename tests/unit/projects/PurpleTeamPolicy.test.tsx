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
    const group = await screen.findByRole('group', { name: 'Project activity' });
    expect(group.querySelectorAll('button')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Monitoring only', pressed: true }));
    expect(client.savePurplePolicy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Automatic investigation' }));
    expect(client.savePurplePolicy).toHaveBeenCalledWith('p1', 'Investigate', 'v1');
    await screen.findByRole('button', { pressed: true, name: 'Automatic investigation' });
  });
  it('shows only the value without editing rights', async () => {
    client.getPurplePolicy.mockResolvedValue({ ...project, canEditPurpleTeamPolicy: false });
    render(<PurpleTeamPolicy projectId="p1" />);
    await screen.findByText('Monitoring only');
    expect(screen.queryByRole('group', { name: 'Project activity' })).toBeNull();
  });
  it('does not indicate success after a conflicting edit', async () => {
    client.savePurplePolicy.mockRejectedValue(new Error('412'));
    render(<PurpleTeamPolicy projectId="p1" />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Automatic investigation and fixes' })
    );
    await screen.findByRole('alert');
    expect(screen.queryByRole('group', { name: 'Project activity' })).toBeNull();
  });
});
it('hides the policy and the chart when the integration is off', async () => {
  client.getPurplePolicy.mockResolvedValue({ ...project, purpleTeamEnabled: false });
  const { act } = await import('@testing-library/react');
  await act(async () => {
    render(<PurpleTeamPolicy projectId="p2" />);
  });
  expect(screen.queryByText('Purple Team')).toBeNull();
  expect(screen.queryByRole('group', { name: 'Project activity' })).toBeNull();
});

it.each([
  ['Off', 'Monitoring only. No agent audits'],
  ['Investigate', 'Fixes require manual approval.'],
  ['InvestigateAndFix', 'Pull requests still require review.'],
])('explains %s alongside the control', async (policy, text) => {
  client.getPurplePolicy.mockResolvedValue({ ...project, purpleTeamPolicy: policy });
  render(<PurpleTeamPolicy projectId="p1" />);
  const group = await screen.findByRole('group', { name: 'Project activity' });
  expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toContain(
    text
  );
});

it('changes the automatic fix threshold against the current project version', async () => {
  const fix = {
    ...project,
    purpleTeamPolicy: 'InvestigateAndFix',
    purpleTeamFixSeverity: 'Inherit',
  };
  client.getPurplePolicy.mockResolvedValue(fix);
  client.savePurplePolicy.mockResolvedValue({
    ...fix,
    purpleTeamFixSeverity: 'High',
    '@odata.etag': 'v2',
  });
  render(<PurpleTeamPolicy projectId="p1" />);
  fireEvent.change(await screen.findByLabelText('Minimum severity for automatic fixes'), {
    target: { value: 'High' },
  });
  expect(client.savePurplePolicy).toHaveBeenCalledWith('p1', 'InvestigateAndFix', 'v1', 'High');
  await screen.findByRole('option', { selected: true, name: 'High and above' });
});
it('keeps automatic thresholds hidden for investigation only', async () => {
  client.getPurplePolicy.mockResolvedValue({
    ...project,
    purpleTeamPolicy: 'Investigate',
    purpleTeamFixSeverity: 'Low',
  });
  render(<PurpleTeamPolicy projectId="p1" />);
  await screen.findByRole('button', { name: 'Automatic investigation', pressed: true });
  expect(screen.queryByLabelText('Minimum severity for automatic fixes')).toBeNull();
});
it('keeps one selection while saving and shows the threshold only in fix mode', async () => {
  client.savePurplePolicy.mockResolvedValue({
    ...project,
    purpleTeamPolicy: 'InvestigateAndFix',
    purpleTeamFixSeverity: 'High',
  });
  render(<PurpleTeamPolicy projectId="p1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Automatic investigation and fixes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Automatic investigation' }));
  await screen.findByRole('button', { name: 'Automatic investigation and fixes', pressed: true });
  expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
  expect(
    screen.getByRole('combobox', { name: 'Minimum severity for automatic fixes' })
  ).toBeDefined();
  expect(client.savePurplePolicy).toHaveBeenCalledTimes(1);
  expect(client.savePurplePolicy).toHaveBeenCalledWith('p1', 'InvestigateAndFix', 'v1');
});
