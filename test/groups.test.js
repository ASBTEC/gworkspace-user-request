const Groups = require('../src/Groups.js');

const ALLOWED = {
  urv: 'urv@asbtec.cat',
  tothom: 'tothom@asbtec.cat',
};

describe('Groups.resolveGroupEmails', () => {
  test('resolves known identifiers to their group email', () => {
    const result = Groups.resolveGroupEmails(['urv', 'tothom'], ALLOWED);
    expect(result.groupEmails).toEqual(['urv@asbtec.cat', 'tothom@asbtec.cat']);
    expect(result.unknownIdentifiers).toEqual([]);
  });

  test('flags unknown identifiers instead of guessing a group address', () => {
    const result = Groups.resolveGroupEmails(['urv', 'some-random-group'], ALLOWED);
    expect(result.groupEmails).toEqual(['urv@asbtec.cat']);
    expect(result.unknownIdentifiers).toEqual(['some-random-group']);
  });

  test('de-duplicates repeated identifiers', () => {
    const result = Groups.resolveGroupEmails(['urv', 'urv'], ALLOWED);
    expect(result.groupEmails).toEqual(['urv@asbtec.cat']);
  });

  test('handles an empty/undefined identifier list', () => {
    expect(Groups.resolveGroupEmails([], ALLOWED).groupEmails).toEqual([]);
    expect(Groups.resolveGroupEmails(undefined, ALLOWED).groupEmails).toEqual([]);
  });
});

describe('Groups.addUserToGroups', () => {
  beforeEach(() => {
    global.DirectoryClient = { addMember: jest.fn() };
  });

  test('reports OK when the insert succeeds', () => {
    const results = Groups.addUserToGroups('john@asbtec.cat', ['urv@asbtec.cat']);
    expect(results).toEqual([{ group: 'urv@asbtec.cat', status: 'OK', error: null }]);
    expect(global.DirectoryClient.addMember).toHaveBeenCalledWith('urv@asbtec.cat', 'john@asbtec.cat');
  });

  test('reports ALREADY_MEMBER without throwing', () => {
    global.DirectoryClient.addMember.mockImplementation(() => {
      throw new Error('Member already exists.');
    });
    const results = Groups.addUserToGroups('john@asbtec.cat', ['urv@asbtec.cat']);
    expect(results).toEqual([{ group: 'urv@asbtec.cat', status: 'ALREADY_MEMBER', error: null }]);
  });

  test('reports ERROR for any other failure without throwing', () => {
    global.DirectoryClient.addMember.mockImplementation(() => {
      throw new Error('boom');
    });
    const results = Groups.addUserToGroups('john@asbtec.cat', ['urv@asbtec.cat']);
    expect(results).toEqual([{ group: 'urv@asbtec.cat', status: 'ERROR', error: 'boom' }]);
  });

  test('processes multiple groups independently', () => {
    global.DirectoryClient.addMember
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw new Error('boom');
      });
    const results = Groups.addUserToGroups('john@asbtec.cat', ['urv@asbtec.cat', 'tothom@asbtec.cat']);
    expect(results[0].status).toBe('OK');
    expect(results[1].status).toBe('ERROR');
  });
});
