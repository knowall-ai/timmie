import { describe, it, expect } from 'vitest';
import { bcErrorText } from '@/utils/projectSourceLinks';

describe('bcErrorText', () => {
  it.each(['BC API Error', 'BC Custom API Error'])("shows BC's own message from a %s", (kind) => {
    const body = JSON.stringify({
      error: { message: 'The time is already posted.  CorrelationId:  abc.' },
    });
    expect(bcErrorText(new Error(`${kind} (400): ${body}`))).toBe('The time is already posted.');
  });
});
