const EmailAddress = require('../src/EmailAddress.js');

describe('EmailAddress.buildLocalPart', () => {
  test('builds initials + first surname for a two given-name person', () => {
    expect(EmailAddress.buildLocalPart('Jose Angel', 'Morena Garcia')).toBe('jamorena');
  });

  test('builds initials + first surname for a single given name', () => {
    expect(EmailAddress.buildLocalPart('Anna', 'Puig')).toBe('apuig');
  });

  test('strips accents and non-letters', () => {
    expect(EmailAddress.buildLocalPart('Núria', 'Serra Àlvarez')).toBe('nserra');
  });

  test('ignores extra whitespace', () => {
    expect(EmailAddress.buildLocalPart('  Jose   Angel  ', ' Morena  Garcia ')).toBe('jamorena');
  });

  test('throws when nothing usable is provided', () => {
    expect(() => EmailAddress.buildLocalPart('', '')).toThrow();
  });
});

describe('EmailAddress.resolveAvailableEmail', () => {
  test('returns the base address when free', () => {
    const email = EmailAddress.resolveAvailableEmail('jamorena', 'asbtec.cat', () => false);
    expect(email).toBe('jamorena@asbtec.cat');
  });

  test('appends an incrementing numeric suffix on collision', () => {
    const taken = new Set(['jamorena@asbtec.cat', 'jamorena2@asbtec.cat']);
    const email = EmailAddress.resolveAvailableEmail('jamorena', 'asbtec.cat', (candidate) =>
      taken.has(candidate)
    );
    expect(email).toBe('jamorena3@asbtec.cat');
  });

  test('throws after exhausting attempts', () => {
    expect(() => EmailAddress.resolveAvailableEmail('x', 'asbtec.cat', () => true, 3)).toThrow();
  });
});
