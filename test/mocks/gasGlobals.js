/**
 * Minimal, self-contained fakes for the Google Apps Script global services
 * used by src/*.js. These are NOT meant to be byte-for-byte faithful to the
 * real GAS runtime (e.g. HMAC byte encoding) - they only need to behave
 * *consistently* so the business logic in src/ can be exercised the same
 * way it would run for real (sign -> verify round trips, sheet read/write
 * round trips, etc).
 */
const crypto = require('crypto');

class MockSheet {
  constructor(name) {
    this.name = name;
    this.rows = [];
  }

  appendRow(row) {
    this.rows.push(row.slice());
  }

  getLastRow() {
    return this.rows.length;
  }

  getLastColumn() {
    return this.rows.reduce((max, row) => Math.max(max, row.length), 0);
  }

  getRange(row, col, numRows, numCols) {
    const self = this;
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < (numRows || 1); r++) {
          const sourceRow = self.rows[row - 1 + r] || [];
          const line = [];
          for (let c = 0; c < (numCols || self.getLastColumn()); c++) {
            line.push(sourceRow[col - 1 + c] !== undefined ? sourceRow[col - 1 + c] : '');
          }
          out.push(line);
        }
        return out;
      },
      setValues(values) {
        values.forEach((line, r) => {
          const targetRowIndex = row - 1 + r;
          while (self.rows.length <= targetRowIndex) {
            self.rows.push([]);
          }
          line.forEach((value, c) => {
            self.rows[targetRowIndex][col - 1 + c] = value;
          });
        });
      },
    };
  }
}

class MockSpreadsheet {
  constructor() {
    this.sheets = {};
  }

  getSheetByName(name) {
    return this.sheets[name] || null;
  }

  insertSheet(name) {
    const sheet = new MockSheet(name);
    this.sheets[name] = sheet;
    return sheet;
  }
}

function installGasMocks() {
  const properties = {};
  const spreadsheets = {};
  let activeUserEmail = 'someone@asbtec.cat';

  global.PropertiesService = {
    getScriptProperties() {
      return {
        getProperty: (key) =>
          Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : null,
        setProperty: (key, value) => {
          properties[key] = value;
        },
        setProperties: (map) => {
          Object.assign(properties, map);
        },
      };
    },
    __store: properties,
  };

  global.Utilities = {
    getUuid: () => crypto.randomUUID(),
    computeHmacSha256Signature: (value, secret) => {
      const hmac = crypto.createHmac('sha256', secret).update(value).digest();
      return Array.from(hmac).map((b) => (b > 127 ? b - 256 : b));
    },
    base64EncodeWebSafe: (bytes) => {
      const buffer = Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));
      return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
    },
    base64DecodeWebSafe: (str) => {
      const normal = str.replace(/-/g, '+').replace(/_/g, '/');
      const buffer = Buffer.from(normal, 'base64');
      return Array.from(buffer).map((b) => (b > 127 ? b - 256 : b));
    },
    base64Encode: (bytes) => Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b))).toString('base64'),
    newBlob: (bytesOrString) => {
      const buffer =
        typeof bytesOrString === 'string'
          ? Buffer.from(bytesOrString, 'utf8')
          : Buffer.from(bytesOrString.map((b) => (b < 0 ? b + 256 : b)));
      return {
        getBytes: () => Array.from(buffer).map((b) => (b > 127 ? b - 256 : b)),
        getDataAsString: () => buffer.toString('utf8'),
      };
    },
  };

  global.Session = {
    getActiveUser: () => ({ getEmail: () => activeUserEmail }),
    __setActiveUser: (email) => {
      activeUserEmail = email;
    },
  };

  global.HtmlService = {
    createHtmlOutput: (html) => ({ getContent: () => html }),
  };

  global.ContentService = {
    createTextOutput: (text) => ({ getContent: () => text }),
  };

  global.ScriptApp = {
    getProjectTriggers: jest.fn(() => []),
    deleteTrigger: jest.fn(),
    newTrigger: jest.fn(() => {
      const builder = {
        forForm: () => builder,
        onFormSubmit: () => builder,
        timeBased: () => builder,
        everyMinutes: () => builder,
        create: () => builder,
      };
      return builder;
    }),
    getIdentityToken: jest.fn(() => 'fake-identity-token'),
  };

  global.DriveApp = {
    getFileById: jest.fn(() => ({
      getBlob: () => ({ getBytes: () => [1, 2, 3] }),
    })),
  };

  global.FormApp = {
    openById: jest.fn(() => ({})),
  };

  global.GmailApp = {
    sendEmail: jest.fn(),
  };

  global.Logger = {
    log: jest.fn(),
  };

  global.UrlFetchApp = {
    fetch: jest.fn(() => ({
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({ ok: true, data: {} }),
    })),
  };

  global.SpreadsheetApp = {
    openById: (id) => {
      if (!spreadsheets[id]) {
        spreadsheets[id] = new MockSpreadsheet();
      }
      return spreadsheets[id];
    },
  };

  return { properties, spreadsheets };
}

module.exports = { installGasMocks, MockSheet, MockSpreadsheet };
