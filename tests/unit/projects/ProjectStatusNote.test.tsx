import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import type { BCProjectNote } from '@/types';

const getProjectNotes = vi.fn();
const addProjectNote = vi.fn();
const updateProjectNote = vi.fn();
vi.mock('@/services/bc', () => ({
  bcClient: {
    getProjectNotes: (...args: unknown[]) => getProjectNotes(...args),
    addProjectNote: (...args: unknown[]) => addProjectNote(...args),
    updateProjectNote: (...args: unknown[]) => updateProjectNote(...args),
  },
}));

import { ProjectStatusNote } from '@/components/projects/ProjectStatusNote';

const note = (id: number, text: string, createdAt: string): BCProjectNote => ({
  id,
  jobNo: 'PR00060',
  note: text,
  createdAt,
  createdBy: 'KATHERINE',
  createdByName: 'Katherine Hull',
});

beforeEach(() => {
  getProjectNotes.mockReset();
  addProjectNote.mockReset();
  updateProjectNote.mockReset();
});

describe('ProjectStatusNote', () => {
  it('shows the latest note as the status, with who and when, and the earlier ones on request', async () => {
    getProjectNotes.mockResolvedValue([
      note(2, 'Blocked on the Azure database', '2026-10-15T15:20:00Z'),
      note(1, 'Design signed off', '2026-10-01T09:00:00Z'),
    ]);
    render(<ProjectStatusNote jobNo="PR00060" />);
    expect(await screen.findByText('Blocked on the Azure database')).toBeInTheDocument();
    expect(screen.getByText(/Katherine Hull · 15 Oct 2026/)).toBeInTheDocument();
    expect(screen.queryByText('Design signed off')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Earlier notes (1)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Design signed off')).toBeInTheDocument();
    expect(within(dialog).getByText(/current status/)).toBeInTheDocument();
  });

  it('posts a new status, which becomes the latest', async () => {
    getProjectNotes.mockResolvedValue([note(1, 'Design signed off', '2026-10-01T09:00:00Z')]);
    addProjectNote.mockResolvedValue(note(2, 'Live on Friday', '2026-10-15T16:00:00Z'));
    render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update status' }));
    fireEvent.change(screen.getByLabelText(/Where things stand/), {
      target: { value: '  Live on Friday ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(addProjectNote).toHaveBeenCalledWith('PR00060', 'Live on Friday'));
    expect(await screen.findByText('Live on Friday')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Earlier notes (1)' })).toBeInTheDocument();
  });

  it("can't be closed while a note is posting", async () => {
    getProjectNotes.mockResolvedValue([note(1, 'Design signed off', '2026-10-01T09:00:00Z')]);
    let finish: (value: BCProjectNote) => void = () => {};
    addProjectNote.mockReturnValue(new Promise<BCProjectNote>((resolve) => (finish = resolve)));
    render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update status' }));
    const editor = screen.getByRole('dialog', { name: 'Update project status' });
    fireEvent.change(within(editor).getByLabelText(/Where things stand/), {
      target: { value: 'Live on Friday' },
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Post' }));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Update project status' })).toBeInTheDocument();

    finish(note(2, 'Live on Friday', '2026-10-15T16:00:00Z'));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Update project status' })
      ).not.toBeInTheDocument()
    );
  });

  it('updates the status from the earlier notes list too', async () => {
    getProjectNotes.mockResolvedValue([
      note(2, 'Blocked on the Azure database', '2026-10-15T15:20:00Z'),
      note(1, 'Design signed off', '2026-10-01T09:00:00Z'),
    ]);
    addProjectNote.mockResolvedValue(note(3, 'Unblocked', '2026-10-16T09:00:00Z'));
    render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Earlier notes (1)' }));
    const list = await screen.findByRole('dialog', { name: 'Project notes' });
    fireEvent.click(within(list).getByRole('button', { name: 'Update status' }));

    const editor = await screen.findByRole('dialog', { name: 'Update project status' });
    expect(screen.queryByRole('dialog', { name: 'Project notes' })).not.toBeInTheDocument();
    fireEvent.change(within(editor).getByLabelText(/Where things stand/), {
      target: { value: 'Unblocked' },
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(addProjectNote).toHaveBeenCalledWith('PR00060', 'Unblocked'));
    expect(await screen.findByRole('button', { name: 'Earlier notes (2)' })).toBeInTheDocument();
  });

  it("shows who wrote a note without the date when it can't be read", async () => {
    getProjectNotes.mockResolvedValue([{ ...note(1, 'Design signed off', 'not a date') }]);
    render(<ProjectStatusNote jobNo="PR00060" />);
    expect(await screen.findByText('Design signed off')).toBeInTheDocument();
    expect(screen.getByText('Katherine Hull')).toBeInTheDocument();
  });

  it('reads the notes back when a post returns no note', async () => {
    getProjectNotes.mockResolvedValueOnce([note(1, 'Design signed off', '2026-10-01T09:00:00Z')]);
    getProjectNotes.mockResolvedValueOnce([
      note(2, 'Live on Friday', '2026-10-15T16:00:00Z'),
      note(1, 'Design signed off', '2026-10-01T09:00:00Z'),
    ]);
    addProjectNote.mockResolvedValue({});
    render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update status' }));
    fireEvent.change(screen.getByLabelText(/Where things stand/), {
      target: { value: 'Live on Friday' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(getProjectNotes).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Live on Friday', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Earlier notes (1)' })).toBeInTheDocument();
  });

  const correct = async (text: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this note' }));
    fireEvent.change(screen.getByLabelText(/Correct your note/), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit status note' })).not.toBeInTheDocument()
    );
  };
  const mine = (text: string) => ({ ...note(1, text, '2026-10-01T09:00:00Z'), isMine: true });

  it('offers a Retry when the notes cannot be read back after a save', async () => {
    getProjectNotes
      .mockResolvedValueOnce([mine('Old text')])
      .mockRejectedValueOnce(new Error('BC API Error (500)'))
      .mockResolvedValueOnce([mine('New text')]);
    updateProjectNote.mockResolvedValue(undefined);
    render(<ProjectStatusNote jobNo="PR00060" />);
    await correct('New text');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('New text')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('keeps a saved correction when the note is edited again before it is read back', async () => {
    getProjectNotes
      .mockResolvedValueOnce([mine('Teh release is Friday')])
      .mockReturnValueOnce(new Promise<BCProjectNote[]>(() => {}));
    // An empty reply, as for a 204
    updateProjectNote.mockResolvedValue({});
    render(<ProjectStatusNote jobNo="PR00060" />);
    await correct('The release is Friday');
    expect(screen.getByText('The release is Friday')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit this note' }));
    expect(screen.getByLabelText(/Correct your note/)).toHaveValue('The release is Friday');
  });

  it('replaces a read started before a later save with a new one', async () => {
    let finishRead: (value: BCProjectNote[]) => void = () => {};
    getProjectNotes
      .mockResolvedValueOnce([mine('Old text')])
      .mockReturnValueOnce(new Promise<BCProjectNote[]>((resolve) => (finishRead = resolve)))
      // Also has a note the first read would have brought
      .mockResolvedValueOnce([
        mine('Second fix'),
        note(0, 'Saved earlier', '2026-09-30T09:00:00Z'),
      ]);
    updateProjectNote.mockResolvedValueOnce(undefined).mockResolvedValueOnce(mine('Second fix'));
    render(<ProjectStatusNote jobNo="PR00060" />);
    await correct('First fix');
    await correct('Second fix');
    await act(async () => finishRead([mine('First fix')]));
    expect(screen.getByText('Second fix')).toBeInTheDocument();
    expect(screen.queryByText('First fix')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Earlier notes (1)' })).toBeInTheDocument();
  });

  it('shows a new note once when a read brings it before its own reply', async () => {
    const posted = note(2, 'Live on Friday', '2026-10-15T16:00:00Z');
    let finishRead: (value: BCProjectNote[]) => void = () => {};
    let finishPost: (value: BCProjectNote) => void = () => {};
    getProjectNotes
      .mockResolvedValueOnce([mine('Old text')])
      .mockReturnValueOnce(new Promise<BCProjectNote[]>((resolve) => (finishRead = resolve)));
    updateProjectNote.mockResolvedValueOnce(undefined);
    addProjectNote.mockReturnValue(new Promise<BCProjectNote>((resolve) => (finishPost = resolve)));
    render(<ProjectStatusNote jobNo="PR00060" />);
    await correct('New text');
    fireEvent.click(screen.getByRole('button', { name: 'Update status' }));
    fireEvent.change(screen.getByLabelText(/Where things stand/), {
      target: { value: 'Live on Friday' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await act(async () => finishRead([posted, mine('New text')]));
    await act(async () => finishPost(posted));
    expect(screen.getByRole('button', { name: 'Earlier notes (1)' })).toBeInTheDocument();
  });

  it("ignores a Retry's reply once the project has changed", async () => {
    let finishRetry: (value: BCProjectNote[]) => void = () => {};
    getProjectNotes
      .mockRejectedValueOnce(new Error('BC API Error (500)'))
      // The Retry's reply is held back until after the switch to another project
      .mockReturnValueOnce(new Promise<BCProjectNote[]>((resolve) => (finishRetry = resolve)))
      .mockResolvedValueOnce([note(9, 'Other project note', '2026-10-15T16:00:00Z')]);
    const { rerender } = render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    rerender(<ProjectStatusNote jobNo="PR00070" />);
    expect(await screen.findByText('Other project note')).toBeInTheDocument();

    await act(async () => finishRetry([note(1, 'Stale note', '2026-10-01T09:00:00Z')]));
    expect(screen.queryByText('Stale note')).not.toBeInTheDocument();
    expect(screen.getByText('Other project note')).toBeInTheDocument();
  });

  it('leaves the next project alone when a save finishes after the switch', async () => {
    getProjectNotes
      .mockResolvedValueOnce([note(1, 'Design signed off', '2026-10-01T09:00:00Z')])
      .mockResolvedValueOnce([note(9, 'Other project note', '2026-10-15T16:00:00Z')]);
    let finish: (value: BCProjectNote) => void = () => {};
    addProjectNote.mockReturnValue(new Promise<BCProjectNote>((resolve) => (finish = resolve)));
    const { rerender } = render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update status' }));
    fireEvent.change(screen.getByLabelText(/Where things stand/), {
      target: { value: 'Live on Friday' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));

    rerender(<ProjectStatusNote jobNo="PR00070" />);
    expect(await screen.findByText('Other project note')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update status' }));

    await act(async () => finish(note(2, 'Live on Friday', '2026-10-15T16:00:00Z')));
    expect(screen.queryByText('Live on Friday')).not.toBeInTheDocument();
    expect(screen.getByText('Other project note')).toBeInTheDocument();
    // The editor opened for this project stays open
    expect(screen.getByRole('dialog', { name: 'Update project status' })).toBeInTheDocument();
  });

  it('offers to add one when there are none, and shows nothing on an older extension', async () => {
    getProjectNotes.mockResolvedValue([]);
    const { unmount } = render(<ProjectStatusNote jobNo="PR00060" />);
    expect(await screen.findByRole('button', { name: /Add a status note/ })).toBeInTheDocument();
    unmount();

    getProjectNotes.mockResolvedValue(undefined);
    const { container } = render(<ProjectStatusNote jobNo="PR00060" />);
    await waitFor(() => expect(getProjectNotes).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });

  it('corrects your own note in place, keeping its date', async () => {
    getProjectNotes.mockResolvedValue([
      { ...note(2, 'This shoul dbe for bugs', '2026-10-15T15:20:00Z'), isMine: true },
      note(1, 'Design signed off', '2026-10-01T09:00:00Z'),
    ]);
    updateProjectNote.mockResolvedValue({
      ...note(2, 'This should be for bugs', '2026-10-15T15:20:00Z'),
      isMine: true,
    });
    render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this note' }));
    const editor = screen.getByRole('dialog', { name: 'Edit status note' });
    const box = within(editor).getByLabelText(/Correct your note/) as HTMLTextAreaElement;
    expect(box.value).toBe('This shoul dbe for bugs');
    // Unchanged: nothing to save
    expect(within(editor).getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(box, { target: { value: 'This should be for bugs' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateProjectNote).toHaveBeenCalledWith(2, 'This should be for bugs')
    );
    expect(await screen.findByText('This should be for bugs')).toBeInTheDocument();
    expect(addProjectNote).not.toHaveBeenCalled();
    // Corrected, not added: still one earlier note
    expect(screen.getByRole('button', { name: 'Earlier notes (1)' })).toBeInTheDocument();
  });

  it("offers no edit on someone else's note, or on an older extension", async () => {
    getProjectNotes.mockResolvedValue([
      { ...note(2, 'Blocked on the Azure database', '2026-10-15T15:20:00Z'), isMine: false },
      note(1, 'Design signed off', '2026-10-01T09:00:00Z'),
    ]);
    render(<ProjectStatusNote jobNo="PR00060" />);
    await screen.findByText('Blocked on the Azure database');
    expect(screen.queryByRole('button', { name: 'Edit this note' })).not.toBeInTheDocument();
  });

  it("shows Business Central's reason when it refuses an edit", async () => {
    getProjectNotes.mockResolvedValue([
      { ...note(2, 'Long note', '2026-10-15T15:20:00Z'), isMine: true },
    ]);
    updateProjectNote.mockRejectedValue(
      new Error(
        'BC API Error (400): {"error":{"code":"Application_DialogException","message":"This note is longer than 2048 characters, so change it in Business Central.  CorrelationId:  0000"}}'
      )
    );
    render(<ProjectStatusNote jobNo="PR00060" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this note' }));
    fireEvent.change(screen.getByLabelText(/Correct your note/), { target: { value: 'Shorter' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'This note is longer than 2048 characters, so change it in Business Central.'
      )
    ).toBeInTheDocument();
  });
});
