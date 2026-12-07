/**
 * Security.js
 *
 * Signed, tamper-proof, expiring tokens used in approval links.
 *
 * A token never exposes a raw row number or lets a client choose the
 * request/action/stage freely: the payload is signed server-side with an
 * HMAC-SHA256 secret kept in Script Properties (never in Git), so a link
 * cannot be forged or edited by hand. Signature validity alone does not
 * authorize an action - callers must ALSO check that the authenticated
 * caller (Session.getActiveUser().getEmail()) is the expected approver for
 * that stage. See Approvals.js.
 */

var Security = (function () {
  function base64UrlEncode_(bytes) {
    return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
  }

  function base64UrlDecodeToString_(str) {
    var padded = str + '='.repeat((4 - (str.length % 4)) % 4);
    var bytes = Utilities.base64DecodeWebSafe(padded);
    return Utilities.newBlob(bytes).getDataAsString();
  }

  function sign_(payloadString, secret) {
    var signatureBytes = Utilities.computeHmacSha256Signature(payloadString, secret);
    return base64UrlEncode_(signatureBytes);
  }

  /**
   * @param {Object} payload plain object, e.g. {requestId, action, stage}
   * @param {string} secret HMAC secret
   * @param {number} ttlSeconds token lifetime
   * @returns {string} opaque token safe to place in a URL query string
   */
  function createToken(payload, secret, ttlSeconds) {
    var fullPayload = Object.assign({}, payload, {
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      nonce: Utilities.getUuid(),
    });
    var payloadJson = JSON.stringify(fullPayload);
    var payloadB64 = base64UrlEncode_(Utilities.newBlob(payloadJson).getBytes());
    var signature = sign_(payloadB64, secret);
    return payloadB64 + '.' + signature;
  }

  /**
   * Verifies signature and expiration. Never trust a token's fields until
   * this returns { valid: true }.
   *
   * @returns {{valid: boolean, payload: (Object|null), error: (string|null)}}
   */
  function verifyToken(token, secret) {
    if (!token || typeof token !== 'string' || token.indexOf('.') === -1) {
      return { valid: false, payload: null, error: 'MALFORMED_TOKEN' };
    }

    var parts = token.split('.');
    if (parts.length !== 2) {
      return { valid: false, payload: null, error: 'MALFORMED_TOKEN' };
    }

    var payloadB64 = parts[0];
    var signature = parts[1];
    var expectedSignature = sign_(payloadB64, secret);

    if (!constantTimeEquals_(signature, expectedSignature)) {
      return { valid: false, payload: null, error: 'BAD_SIGNATURE' };
    }

    var payload;
    try {
      payload = JSON.parse(base64UrlDecodeToString_(payloadB64));
    } catch (err) {
      return { valid: false, payload: null, error: 'MALFORMED_PAYLOAD' };
    }

    if (!payload.exp || Math.floor(Date.now() / 1000) > payload.exp) {
      return { valid: false, payload: payload, error: 'EXPIRED' };
    }

    return { valid: true, payload: payload, error: null };
  }

  /** Avoids leaking timing information while comparing signatures. */
  function constantTimeEquals_(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
      return false;
    }
    var mismatch = 0;
    for (var i = 0; i < a.length; i++) {
      mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return mismatch === 0;
  }

  return {
    createToken: createToken,
    verifyToken: verifyToken,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Security;
}
