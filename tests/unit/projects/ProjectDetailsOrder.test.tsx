import { render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { ProjectDetails } from '@/components/projects/ProjectDetails';
vi.mock('@/components/ui', () => ({ BcErrorCard: () => null }));
vi.mock('@/hooks/useCompanyStore', () => ({
  useCompanyStore: () => ({ selectedCompany: { environment: 'sandbox', id: 'demo' } }),
}));
vi.mock('@/hooks/useProjectDetailsStore', () => ({
  useProjectDetailsStore: () => ({ project: { id: 'demo-id' }, fetchProjectDetails: vi.fn() }),
}));
vi.mock('@/components/projects/contacts/ProjectContacts', () => ({
  ProjectContacts: () => <h2>Contacts</h2>,
}));
vi.mock('@/components/projects/ProjectKPICards', () => ({
  ProjectKPICards: () => <h2>Metrics</h2>,
}));
vi.mock('@/components/projects/ProjectCharts', () => ({ ProjectCharts: () => <h2>Time</h2> }));
vi.mock('@/components/projects/PurpleTeamPolicy', () => ({
  PurpleTeamPolicy: ({ projectId }: { projectId: string }) => <h2>Purple Team {projectId}</h2>,
}));
vi.mock('@/components/projects/ProjectTasksTable', () => ({
  ProjectTasksTable: () => <h2>Breakdown</h2>,
}));
vi.mock('@/components/projects/ProjectSourceLinksCard', () => ({
  ProjectSourceLinksCard: () => <h2>Linked sources</h2>,
}));
it('puts the current project report between time and breakdown with linked sources last', () => {
  render(<ProjectDetails params={{ projectNumber: 'DEMO' }} />);
  expect(screen.getAllByRole('heading').map((el) => el.textContent)).toEqual([
    'Contacts',
    'Metrics',
    'Time',
    'Purple Team demo-id',
    'Breakdown',
    'Linked sources',
  ]);
});
