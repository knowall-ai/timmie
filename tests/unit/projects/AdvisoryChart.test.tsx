import { purpleOrigins } from '@/services/purple';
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
    render(<AdvisoryChart portal={purpleOrigins[0]} projectId="demo-id" />);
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
  it('stacks severity counts in legend order and announces the breakdown', async () => {
    const months = Array.from({ length: 6 }, (_, i) => ({
      month: '2026-0' + (i + 1),
      advisories: ['low', 'critical', 'high', 'high'].map((severity, j) => ({
        id: 'CVE-2026-' + (9000 + j),
        severity,
      })),
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => months }));
    render(<AdvisoryChart portal={purpleOrigins[0]} projectId="demo-id" />);
    const bar = await screen.findByRole('button', {
      name: /Jan 26, 4 new CVEs, 1 Critical, 2 High, 1 Low/,
    });
    const segments = Array.from(bar.querySelectorAll('span > span'));
    expect(segments.map((s) => s.className)).toEqual(['bg-red-400', 'bg-orange-400', 'bg-sky-400']);
    expect(segments.map((s) => (s as HTMLElement).style.flexGrow)).toEqual(['1', '2', '1']);
    expect(screen.getAllByRole('listitem').map((el) => el.textContent)).toEqual([
      'Critical',
      'High',
      'Medium',
      'Low',
      'Unscored',
    ]);
  });
  it('keeps unavailable results separate from zero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    render(<AdvisoryChart portal={purpleOrigins[0]} projectId="demo-id" />);
    await screen.findByText(/history unavailable.*reporting access for this project/);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

it('shows current cases once, changes grouping and requests publication dates', async () => {
  const entry = {
    id: 'CVE-2026-1234',
    severity: 'high',
    cases: [
      {
        ref: 'CASE-ABCDEF',
        link: 'abcdefghijklmnopqrstuv',
        repo: 'demo-web',
        status: 'AwaitingApproval',
      },
    ],
  };
  const get = vi.fn().mockImplementation(async (url: URL) => ({
    ok: true,
    json: async () => ({
      version: 2,
      basis: url.searchParams.get('basis'),
      start: null,
      end: null,
      months: [{ month: '2026-01', complete: true, future: false, entries: [entry] }],
      priority: [entry],
      missingDates: 0,
      outsideRange: 2,
      summary: { text: 'Demo summary', at: '2026-01-20' },
      forecast: null,
    }),
  }));
  vi.stubGlobal('fetch', get);
  render(<AdvisoryChart portal={purpleOrigins[0]} projectId="demo-id" />);
  await screen.findByText('CASE-ABCDEF');
  expect(get.mock.calls[0][0].searchParams.get('basis')).toBe('published');
  expect(screen.getByRole('link', { name: 'CASE-ABCDEF' })).toHaveAttribute(
    'href',
    purpleOrigins[0] + '/r/abcdefghijklmnopqrstuv'
  );
  expect(screen.getByRole('link', { name: 'CVE-2026-1234' })).toHaveAttribute(
    'href',
    purpleOrigins[0] + '/advisories/CVE-2026-1234'
  );
  expect(screen.getByText(/outside the displayed/)).toBeDefined();
  fireEvent.click(screen.getByText('By repository'));
  expect(screen.getByText(/demo-web/)).toBeDefined();
  fireEvent.click(screen.getByText('By status'));
  expect(screen.getAllByText(/Awaiting Approval/).length).toBeGreaterThan(1);
  const select = screen.getByLabelText('Group dates by');
  select.focus();
  fireEvent.change(select, { target: { value: 'matched' } });
  await screen.findByText(/First recorded match/);
  expect(document.activeElement).toBe(select);
  expect(screen.getByText('By status').getAttribute('aria-pressed')).toBe('true');
  expect(get.mock.calls[1][0].searchParams.get('basis')).toBe('matched');
});

it('keeps all contract months on a compact axis with exact projections on tap', async () => {
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: '2026-' + String(i + 1).padStart(2, '0'),
    future: i >= 9,
    complete: i < 9,
    entries: [],
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: (entries: unknown[]) => void) {}
      observe() {
        this.callback([{ contentRect: { width: 216 } }]);
      }
      disconnect() {}
    }
  );
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: 2,
        basis: 'published',
        start: '2026-01-01',
        end: '2026-12-31',
        months,
        priority: [],
        missingDates: 0,
        summary: { text: 'Demo', at: '2026-09-30' },
        forecast: {
          offset: 0,
          pooled: true,
          points: months.map(() => ({ expected: 12.3, linear: 15, exponential: 18 })),
        },
      }),
    })
  );
  render(<AdvisoryChart portal={purpleOrigins[0]} projectId="demo-id" />);
  const last = await screen.findByRole('button', { name: /December 2026 · Expected 12.3/ });
  expect(screen.getAllByRole('button', { name: /2026 ·/ })).toHaveLength(12);
  expect(last.textContent).toBe('D');
  fireEvent.click(screen.getByRole('button', { name: /Linear/ }));
  fireEvent.click(last);
  fireEvent.mouseLeave(last);
  expect(screen.getByRole('region', { name: 'Month details' }).textContent).toContain(
    'December 2026 · Expected 12.3'
  );
  expect(screen.getByRole('region', { name: 'Month details' }).textContent).toContain(
    'Linear · 15'
  );

  fireEvent.click(last);
  expect(screen.queryByRole('region', { name: 'Month details' })).toBeNull();
  fireEvent.click(last);
  fireEvent.click(screen.getByText('Close'));
  expect(screen.queryByRole('region', { name: 'Month details' })).toBeNull();
});
it.each([403, 503])(
  'recovers from match request failure %i without keeping stale data',
  async (status) => {
    const get = vi.fn(async (url: URL) =>
      url.searchParams.get('basis') === 'matched'
        ? { ok: false, status }
        : {
            ok: true,
            json: async () => ({
              version: 2,
              basis: 'published',
              start: null,
              end: null,
              months: [
                { month: '2026-12', complete: true, future: false, entries: [] },
                { month: '2027-01', complete: false, future: true, entries: [] },
              ],
              priority: [],
              missingDates: 0,
              summary: { text: 'Demo history', at: '2026-12-31' },
              forecast: {
                offset: 0,
                pooled: true,
                points: [1, 2].map(() => ({ expected: 2, linear: 2, exponential: 2 })),
              },
            }),
          }
    );
    vi.stubGlobal('fetch', get);
    render(<AdvisoryChart portal={purpleOrigins[0]} projectId="demo-id" />);
    fireEvent.click(await screen.findByText('By repository'));
    fireEvent.click(screen.getByText(/Linear/));
    expect(screen.getByRole('button', { name: /January 2027/ }).textContent).toContain('’27');
    fireEvent.change(screen.getByLabelText('Group dates by'), { target: { value: 'matched' } });
    const back = await screen.findByText(/Show advisory publication/);
    expect(screen.queryByText('Demo history')).toBeNull();
    fireEvent.click(back);
    await screen.findByText('Demo history');
    for (const name of [/Linear/, /By repository/])
      expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
  }
);
