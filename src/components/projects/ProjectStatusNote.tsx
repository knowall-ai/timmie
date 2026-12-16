'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { format, isValid, parseISO } from 'date-fns';
import {
  ChatBubbleLeftEllipsisIcon,
  PencilIcon,
  PencilSquareIcon,
} from '@heroicons/react/24/outline';
import { Button, Modal } from '@/components/ui';
import { bcClient } from '@/services/bc';
import { useCompanyStore } from '@/hooks';
import { cn, explainBcError } from '@/utils';
import { MAX_PROJECT_NOTE_LENGTH } from '@/utils/projectNotes';
import { bcErrorText } from '@/utils/projectSourceLinks';
import type { BCProjectNote } from '@/types';

// Who wrote it and when; just who, if Business Central sent no usable date
const byline = (note: BCProjectNote) => {
  const who = note.createdByName || note.createdBy;
  const at = note.createdAt ? parseISO(note.createdAt) : null;
  return at && isValid(at) ? `${who} · ${format(at, 'd MMM yyyy, HH:mm')}` : who;
};

/**
 * The project's status: its latest Note in Business Central (the Notes factbox on the
 * Project card), with who wrote it and when, a way to post a new one, and the earlier
 * notes a click away. Your own notes can be corrected (Timmie BC Extension 1.30+). Nothing on Timmie BC Extensions before 1.25, which can't read notes.
 */
export function ProjectStatusNote({ jobNo }: { jobNo: string }) {
  const companyVersion = useCompanyStore((state) => state.companyVersion);
  // A fresh start for each project and company: a save finishing after a switch updates the
  // one it was made in, not the notes or editor now showing
  return <ProjectNotes key={`${companyVersion}:${jobNo}`} jobNo={jobNo} />;
}

function ProjectNotes({ jobNo }: { jobNo: string }) {
  // Undefined while loading, or when the extension can't read notes
  const [notes, setNotes] = useState<BCProjectNote[] | undefined>();
  const [loadError, setLoadError] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  // The note being corrected; undefined when posting a new one
  const [editingNote, setEditingNote] = useState<BCProjectNote | undefined>();
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  // The latest load, first or a Retry: an earlier one finishing late changes nothing
  const latestLoad = useRef(0);
  const isReading = useRef(false);
  const load = useCallback(async () => {
    const thisLoad = ++latestLoad.current;
    isReading.current = true;
    setLoadError(false);
    try {
      const loaded = await bcClient.getProjectNotes(jobNo);
      if (thisLoad === latestLoad.current) setNotes(loaded);
    } catch {
      if (thisLoad === latestLoad.current) setLoadError(true);
    } finally {
      if (thisLoad === latestLoad.current) isReading.current = false;
    }
  }, [jobNo]);

  useEffect(() => {
    void load();
    return () => {
      latestLoad.current++;
    };
  }, [load]);

  // An older extension, or still loading: show nothing rather than an empty box
  const retry = loadError ? (
    <p className="mt-3 text-sm text-gray-500">
      Couldn&apos;t load the project&apos;s {notes ? 'latest status' : 'status'}.{' '}
      <button type="button" onClick={() => void load()} className="text-timmie-400 underline">
        Retry
      </button>
    </p>
  ) : null;
  if (!notes) return retry;

  const [latest, ...earlier] = notes;

  const startNew = () => {
    setEditingNote(undefined);
    setIsEditing(true);
  };
  const startEdit = (note: BCProjectNote) => {
    setIsHistoryOpen(false);
    setEditingNote(note);
    setIsEditing(true);
  };

  // A pencil on the user's own notes, to fix a typo
  const editButton = (note: BCProjectNote) =>
    note.isMine ? (
      <button
        type="button"
        onClick={() => startEdit(note)}
        title="Edit this note"
        aria-label="Edit this note"
        className="hover:text-timmie-400 shrink-0 text-gray-500 print:hidden"
      >
        <PencilIcon className="h-3.5 w-3.5" />
      </button>
    ) : null;

  return (
    <div className="mt-3 max-w-3xl">
      {latest ? (
        <div className="border-timmie-500/60 bg-dark-800/60 rounded-r-lg border-l-2 py-2 pr-3 pl-3">
          <div className="flex items-start gap-2">
            <p className="flex-1 text-sm whitespace-pre-line text-gray-200">{latest.note}</p>
            {editButton(latest)}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
            <span>{byline(latest)}</span>
            <span className="flex items-center gap-3 print:hidden">
              <button
                type="button"
                onClick={startNew}
                className="text-timmie-400 hover:text-timmie-300"
              >
                Update status
              </button>
              {earlier.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsHistoryOpen(true)}
                  className="hover:text-gray-300"
                >
                  Earlier notes ({earlier.length})
                </button>
              )}
            </span>
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={startNew}
          className="hover:text-timmie-400 flex items-center gap-1.5 text-sm text-gray-500 print:hidden"
        >
          <PencilSquareIcon className="h-4 w-4" />
          Add a status note
        </button>
      )}

      {/* Saved, but reading the notes back failed: those above are from before */}
      {retry}

      <NoteModal
        isOpen={isEditing}
        jobNo={jobNo}
        editing={editingNote}
        onClose={() => setIsEditing(false)}
        onSaved={(note, text) => {
          if (note?.id) {
            setNotes((current) =>
              // A read may have brought the new note already
              editingNote || current?.some((n) => n.id === note.id)
                ? current?.map((n) => (n.id === note.id ? note : n))
                : [note, ...(current ?? [])]
            );
          } else if (editingNote) {
            // Show the saved text until it's read back, so editing again starts from it
            setNotes((current) =>
              current?.map((n) => (n.id === editingNote.id ? { ...n, note: text } : n))
            );
          }
          // An empty reply carries no note to show: read them back instead. A read still going
          // may have missed this save, so a new one replaces it.
          if (!note?.id || isReading.current) void load();
          setIsEditing(false);
        }}
      />

      <Modal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        title="Project notes"
        size="lg"
      >
        <ol className="space-y-4">
          {notes.map((note, i) => (
            <li
              key={note.id}
              className={cn(
                'rounded-lg border p-3',
                i === 0 ? 'border-timmie-500/40 bg-timmie-500/5' : 'border-dark-600'
              )}
            >
              <div className="flex items-start gap-2">
                <p className="flex-1 text-sm whitespace-pre-line text-gray-200">{note.note}</p>
                {editButton(note)}
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {byline(note)}
                {i === 0 && ' · current status'}
              </p>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex items-center justify-between gap-4">
          <p className="text-xs text-gray-500">
            These are the project&apos;s Notes in Business Central, so they also show on the Project
            card there.
          </p>
          {/* One dialog at a time: the list closes and the new note opens */}
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setIsHistoryOpen(false);
              startNew();
            }}
            className="shrink-0"
          >
            <PencilSquareIcon className="h-4 w-4" />
            Update status
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// Posts a new note, or corrects one the user wrote (editing)
function NoteModal({
  isOpen,
  jobNo,
  editing,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  jobNo: string;
  editing?: BCProjectNote;
  onClose: () => void;
  // The note as saved (no id if Business Central's reply was empty), and the text sent
  onSaved: (note: BCProjectNote | undefined, text: string) => void;
}) {
  const [text, setText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A fresh note each time it opens, or the one being corrected
  useEffect(() => {
    if (isOpen) {
      setText(editing?.note ?? '');
      setError(null);
    }
  }, [isOpen, editing]);

  const save = async () => {
    const note = text.trim();
    if (!note) return;
    setIsSaving(true);
    setError(null);
    try {
      onSaved(
        editing
          ? await bcClient.updateProjectNote(editing.id, note)
          : await bcClient.addProjectNote(jobNo, note),
        note
      );
    } catch (err) {
      // A refusal (400) carries Business Central's reason, e.g. "Only the person who wrote a
      // note can change it": show that, not a generic error
      const explained = explainBcError(err).message;
      setError(
        err instanceof Error && err.message.startsWith('BC API Error (400)')
          ? bcErrorText(err, explained)
          : explained
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    // Not closed while posting: a reopened editor would be closed, and its draft lost, when
    // the earlier post finished
    <Modal
      isOpen={isOpen}
      onClose={isSaving ? () => {} : onClose}
      title={editing ? 'Edit status note' : 'Update project status'}
      size="md"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-3"
      >
        <label htmlFor="project-status-note" className="block text-sm text-gray-400">
          {editing ? (
            <>
              Correct your note, e.g. a typo. It keeps its date, and changes in the project&apos;s
              Notes in Business Central too.
            </>
          ) : (
            <>
              Where things stand, e.g. &ldquo;Blocked on the Azure database&rdquo;. It&apos;s added
              to the project&apos;s Notes in Business Central; earlier notes are kept.
            </>
          )}
        </label>
        <textarea
          id="project-status-note"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_PROJECT_NOTE_LENGTH}
          rows={4}
          autoFocus
          className="border-dark-600 bg-dark-700 focus:border-timmie-500 focus:ring-timmie-500 w-full rounded-lg border px-3 py-2 text-sm text-white placeholder-gray-500 focus:ring-1 focus:outline-none"
          placeholder="One line, or a short paragraph"
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1 text-xs text-gray-500">
            <ChatBubbleLeftEllipsisIcon className="h-4 w-4" />
            {editing ? byline(editing) : <>Posted as you, with today&apos;s date</>}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={isSaving}
              disabled={!text.trim() || (!!editing && text.trim() === editing.note.trim())}
            >
              {editing ? 'Save' : 'Post'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
