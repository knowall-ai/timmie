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

it.each([
  ['Off', 'Monitoring only. No agent audits'],
  ['Investigate', 'Fixes require approval.'],
  ['InvestigateAndFix', 'Pull requests still require review.'],
])('explains %s alongside the control', async (policy, text) => {
  client.getPurplePolicy.mockResolvedValue({ ...project, purpleTeamPolicy: policy });
  render(<PurpleTeamPolicy projectId="p1" />);
  const select = await screen.findByRole('combobox', { name: 'Purple Team' });
  expect(document.getElementById(select.getAttribute('aria-describedby')!)?.textContent).toContain(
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
  await screen.findByLabelText('Purple Team');
  expect(screen.queryByLabelText('Minimum severity for automatic fixes')).toBeNull();
});
it('saves only the final slider position with the displayed project version', async () => {
  client.savePurplePolicy.mockResolvedValue({ ...project, purpleTeamPolicy: 'InvestigateAndFix' });
  render(<PurpleTeamPolicy projectId="p1" />);
  const slider = await screen.findByRole('slider');
  fireEvent.change(slider, { target: { value: '1' } });
  fireEvent.change(slider, { target: { value: '2' } });
  expect(client.savePurplePolicy).not.toHaveBeenCalled();
  fireEvent.pointerUp(slider);
  await screen.findByRole('option', { selected: true, name: 'Investigate and fix' });
  expect(client.savePurplePolicy).toHaveBeenCalledTimes(1);
  expect(client.savePurplePolicy).toHaveBeenCalledWith('p1', 'InvestigateAndFix', 'v1');
});
