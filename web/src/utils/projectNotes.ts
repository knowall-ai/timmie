/** Notes are free text in Business Central; the extension's API takes up to this many characters */
export const MAX_PROJECT_NOTE_LENGTH = 2048;

/** Throws when the text is blank or longer than the API takes, so it never reaches Business Central */
export function requireProjectNoteText(note: string): string {
  if (typeof note !== 'string' || !note.trim()) throw new Error('A project note needs some text');
  if (note.length > MAX_PROJECT_NOTE_LENGTH) {
    throw new Error(`A project note can be up to ${MAX_PROJECT_NOTE_LENGTH} characters`);
  }
  return note;
}
