const { installGasMocks } = require('./mocks/gasGlobals');

let Security;

beforeAll(() => {
  installGasMocks();
  Security = require('../src/Security.js');
});

beforeEach(() => {
  installGasMocks();
});

describe('Security tokens', () => {
  const secret = 'test-secret';

  test('a freshly created token verifies as valid with the same payload', () => {
    const token = Security.createToken({ requestId: 'abc', stage: 'first', action: 'approve' }, secret, 3600);
    const result = Security.verifyToken(token, secret);

    expect(result.valid).toBe(true);
    expect(result.payload.requestId).toBe('abc');
    expect(result.payload.stage).toBe('first');
    expect(result.payload.action).toBe('approve');
  });

  test('rejects a token signed with a different secret', () => {
    const token = Security.createToken({ requestId: 'abc' }, secret, 3600);
    const result = Security.verifyToken(token, 'wrong-secret');
    expect(result.valid).toBe(false);
    expect(result.error).toBe('BAD_SIGNATURE');
  });

  test('rejects a tampered payload (e.g. flipping reject -> approve)', () => {
    const token = Security.createToken({ requestId: 'abc', action: 'reject' }, secret, 3600);
    const [payloadB64, signature] = token.split('.');
    const decoded = JSON.parse(
      Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    );
    decoded.action = 'approve';
    const tamperedPayloadB64 = Buffer.from(JSON.stringify(decoded))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const tamperedToken = tamperedPayloadB64 + '.' + signature;

    const result = Security.verifyToken(tamperedToken, secret);
    expect(result.valid).toBe(false);
    expect(result.error).toBe('BAD_SIGNATURE');
  });

  test('rejects an expired token', () => {
    const token = Security.createToken({ requestId: 'abc' }, secret, -10);
    const result = Security.verifyToken(token, secret);
    expect(result.valid).toBe(false);
    expect(result.error).toBe('EXPIRED');
  });

  test('rejects a malformed token', () => {
    expect(Security.verifyToken('not-a-token', secret).valid).toBe(false);
    expect(Security.verifyToken('', secret).valid).toBe(false);
    expect(Security.verifyToken(null, secret).valid).toBe(false);
  });
});
