import { describe, expect, test } from 'vitest';
import { redact, type GuardianPlayer } from './index';

const players: GuardianPlayer[] = [
  {
    playerId: 'alex',
    displayName: 'Alexandra Testington',
    nicknames: ['Alex'],
    handle: '+447700900001',
  },
  {
    playerId: 'maya',
    displayName: 'Maya Exampleton',
    nicknames: ['May'],
    handle: '+447700900002',
  },
];

const wishes = [{ playerId: 'maya', details: ['climbing'] }];

describe('redact', () => {
  test('masks known names, handles and wish details', () => {
    const output = redact(
      'Alexandra Testington +44 7700 900001 likes climbing.',
      { players, wishes },
    );
    expect(output).not.toContain('Alexandra');
    expect(output).not.toContain('Reyes');
    expect(output).not.toContain('447700900001');
    expect(output).not.toContain('climbing');
    expect(output).toContain('[name]');
    expect(output).toContain('[contact]');
    expect(output).toContain('[wish]');
  });

  test('masks nicknames and conservative misspellings', () => {
    const output = redact('Alex or Alexandro was named.', { players });
    expect(output).not.toContain('Alex ');
    expect(output).not.toContain('Alexandro');
    expect(output).toContain('[name]');
  });

  test('masks email addresses without player context', () => {
    const output = redact('Write to santa@example.com soon.');
    expect(output).not.toContain('santa@example.com');
    expect(output).toContain('[contact]');
  });

  test('masks phone-shaped digits without player context', () => {
    const output = redact('Call +44 7700 900001 soon.');
    expect(output).not.toContain('7700');
    expect(output).toContain('[contact]');
  });

  test('truncates long redacted output', () => {
    const output = redact(`hello ${'x'.repeat(300)}`, {}, 40);
    expect([...output].length).toBeLessThanOrEqual(40);
    expect(output.endsWith('…')).toBe(true);
  });

  test('returns empty text unchanged', () => {
    expect(redact('')).toBe('');
  });

  test('never throws for malformed optional context', () => {
    const output = redact('hello', { players: undefined, wishes: undefined });
    expect(output).toBe('hello');
  });
});
