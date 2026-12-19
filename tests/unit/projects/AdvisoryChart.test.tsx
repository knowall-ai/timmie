import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AdvisoryChart } from '@/components/projects/AdvisoryChart';
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: { companyId: 'demo', environment: 'sandbox' },
}));
afterEach(() => {
  vi.unstubAllGlobals();
});
describe('project CVE report', () => {
  it('shows six columns, distinguishing no history, zero and severity details', async () => {
    const months = Array.from({ length: 6 }, (_, i) => ({
      month: '2026-0' + (i + 1),
      advisories: i === 0 ? null : i === 1 ? [{ id: 'CVE-2026-9999', severity: 'high' }] : [],
    }));
    const get = vi.fn().mockResolvedValue({ ok: true, json: async () => months });
    vi.stubGlobal('fetch', get);
    render(<AdvisoryChart projectId="demo-id" />);
    const bars = await screen.findAllByRole('button');
    expect(bars).toHaveLength(6);
    expect(get.mock.calls[0][0].searchParams.get('project')).toBe('demo-id');
    expect(bars[0].textContent).toContain('—');
    expect(bars[2].textContent).toContain('0');
    fireEvent.focus(bars[1]);
    expect(screen.getByRole('tooltip').textContent).toContain('CVE-2026-9999');
    expect(screen.getByRole('tooltip').textContent).toContain('High');
    fireEvent.keyDown(bars[1], { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
  it('keeps unavailable results separate from zero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    render(<AdvisoryChart projectId="demo-id" />);
    await screen.findByText(/history unavailable/);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
