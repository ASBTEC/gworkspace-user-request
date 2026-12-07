/**
 * EmailAddress.js
 *
 * Derives the institutional email local-part from a person's given name(s)
 * and first surname, following the convention:
 *
 *   initials of every given name + first surname
 *   "Jose Angel" + "Morena Garcia" -> "jamorena"
 *
 * Pure logic only (no Workspace/network calls) so it stays trivially unit
 * testable. Collision resolution is injected via a lookup callback so this
 * module never needs to know about AdminDirectory.
 */

var EmailAddress = (function () {
  var ACCENT_MAP = {
    á: 'a',
    à: 'a',
    ä: 'a',
    â: 'a',
    ã: 'a',
    é: 'e',
    è: 'e',
    ë: 'e',
    ê: 'e',
    í: 'i',
    ì: 'i',
    ï: 'i',
    î: 'i',
    ó: 'o',
    ò: 'o',
    ö: 'o',
    ô: 'o',
    õ: 'o',
    ú: 'u',
    ù: 'u',
    ü: 'u',
    û: 'u',
    ñ: 'n',
    ç: 'c',
  };

  function stripAccents_(text) {
    return text
      .split('')
      .map(function (ch) {
        var lower = ch.toLowerCase();
        return ACCENT_MAP[lower] || ch;
      })
      .join('');
  }

  /** Lowercases, strips accents, and removes everything but a-z. */
  function normalize_(text) {
    return stripAccents_(String(text || '').toLowerCase()).replace(/[^a-z]/g, '');
  }

  /**
   * @param {string} givenNames e.g. "Jose Angel" (one or more names, space separated)
   * @param {string} surname e.g. "Morena Garcia" (only the first token is used)
   * @returns {string} local part, e.g. "jamorena"
   */
  function buildLocalPart(givenNames, surname) {
    var names = String(givenNames || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    var firstSurname =
      String(surname || '')
        .trim()
        .split(/\s+/)[0] || '';

    var initials = names
      .map(function (name) {
        var normalized = normalize_(name);
        return normalized.charAt(0);
      })
      .join('');

    var normalizedSurname = normalize_(firstSurname);

    var localPart = initials + normalizedSurname;
    if (!localPart) {
      throw new Error('Cannot derive an email local-part from the given name/surname.');
    }
    return localPart;
  }

  /**
   * Appends a numeric suffix (2, 3, 4, ...) until an unused address is found.
   * This mirrors the common institutional convention for handling
   * duplicate-name collisions (jamorena@, jamorena2@, jamorena3@, ...).
   *
   * @param {string} localPart base local part, e.g. "jamorena"
   * @param {string} domain e.g. "asbtec.cat"
   * @param {function(string): boolean} existsFn returns true if the email is already taken
   * @param {number} [maxAttempts]
   * @returns {string} first available full email address
   */
  function resolveAvailableEmail(localPart, domain, existsFn, maxAttempts) {
    var limit = maxAttempts || 50;
    for (var suffix = 1; suffix <= limit; suffix++) {
      var candidateLocalPart = suffix === 1 ? localPart : localPart + suffix;
      var candidate = candidateLocalPart + '@' + domain;
      if (!existsFn(candidate)) {
        return candidate;
      }
    }
    throw new Error('Exhausted ' + limit + ' attempts trying to find a free email address for ' + localPart);
  }

  return {
    buildLocalPart: buildLocalPart,
    resolveAvailableEmail: resolveAvailableEmail,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = EmailAddress;
}
