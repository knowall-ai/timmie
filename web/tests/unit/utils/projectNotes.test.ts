import { describe, it, expect } from 'vitest';
import { MAX_PROJECT_NOTE_LENGTH, requireProjectNoteText } from '@/utils/projectNotes';

describe('requireProjectNoteText', () => {
  it('passes text up to the limit', () => {
    const longest = 'x'.repeat(MAX_PROJECT_NOTE_LENGTH);
    expect(requireProjectNoteText(longest)).toBe(longest);
  });

  it('refuses blank text, and text over the limit', () => {
    expect(() => requireProjectNoteText('  ')).toThrow('needs some text');
    expect(() => requireProjectNoteText('x'.repeat(MAX_PROJECT_NOTE_LENGTH + 1))).toThrow(
      'up to 2048 characters'
    );
  });
});
