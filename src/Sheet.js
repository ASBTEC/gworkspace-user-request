/**
 * Sheet.js
 *
 * Thin data-access layer over the two Google Sheets tabs used as the
 * system's datastore ("Requests" and "AuditLog") and readable audit trail.
 *
 * Columns are resolved by header name (row 1), never by hardcoded index.
 * This means adding a new form field/feature is just "add a header column
 * + a key in the record object" - no other code in this module changes.
 */

var Sheet = (function () {
  var REQUEST_COLUMNS = [
    'id',
    'createdAt',
    'updatedAt',
    'requesterEmail',
    'givenNames',
    'surname',
    'personalEmail',
    'phone',
    'jobTitle',
    'employeeType',
    'department',
    'notes',
    'photoDriveLink',
    'requestedGroupIds',
    'firstApproverEmail',
    'generatedEmail',
    'status',
    'lastError',
  ];

  var AUDIT_COLUMNS = ['timestamp', 'requestId', 'actor', 'action', 'result', 'details'];

  function getSpreadsheet_() {
    return SpreadsheetApp.openById(Config.getSpreadsheetId());
  }

  function getOrCreateSheet_(name, headerColumns) {
    var spreadsheet = getSpreadsheet_();
    var sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      sheet = spreadsheet.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headerColumns);
      return sheet;
    }
    // A sheet created before a column was added to REQUEST_COLUMNS lacks
    // that header, and recordToRow_ would silently drop the value. Append
    // any missing headers at the end so new fields are actually stored.
    var existing = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var missing = headerColumns.filter(function (column) {
      return existing.indexOf(column) === -1;
    });
    if (missing.length > 0) {
      sheet.getRange(1, sheet.getLastColumn() + 1, 1, missing.length).setValues([missing]);
    }
    return sheet;
  }

  function getHeaderIndexMap_(sheet) {
    var headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var map = {};
    headerRow.forEach(function (columnName, index) {
      if (columnName) {
        map[columnName] = index;
      }
    });
    return map;
  }

  function rowToRecord_(row, headerIndexMap) {
    var record = {};
    Object.keys(headerIndexMap).forEach(function (columnName) {
      record[columnName] = row[headerIndexMap[columnName]];
    });
    return record;
  }

  function recordToRow_(record, headerIndexMap) {
    var row = new Array(Object.keys(headerIndexMap).length).fill('');
    Object.keys(headerIndexMap).forEach(function (columnName) {
      if (Object.prototype.hasOwnProperty.call(record, columnName)) {
        row[headerIndexMap[columnName]] = record[columnName];
      }
    });
    return row;
  }

  function getRequestsSheet_() {
    var names = Config.getSheetNames();
    return getOrCreateSheet_(names.REQUESTS, REQUEST_COLUMNS);
  }

  function getAuditSheet_() {
    var names = Config.getSheetNames();
    return getOrCreateSheet_(names.AUDIT_LOG, AUDIT_COLUMNS);
  }

  function appendRequest(record) {
    var sheet = getRequestsSheet_();
    var headerIndexMap = getHeaderIndexMap_(sheet);
    sheet.appendRow(recordToRow_(record, headerIndexMap));
  }

  /**
   * @param {string} requestId
   * @returns {{record: Object, rowNumber: number}|null} rowNumber is 1-based sheet row
   */
  function findRequestById(requestId) {
    var sheet = getRequestsSheet_();
    var headerIndexMap = getHeaderIndexMap_(sheet);
    var idColumn = headerIndexMap.id;
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      return null;
    }
    var values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
    for (var i = 0; i < values.length; i++) {
      if (values[i][idColumn] === requestId) {
        return { record: rowToRecord_(values[i], headerIndexMap), rowNumber: i + 2 };
      }
    }
    return null;
  }

  /**
   * Patches only the given fields on a request row, and always refreshes
   * updatedAt.
   */
  function updateRequest(requestId, fieldsToUpdate) {
    var sheet = getRequestsSheet_();
    var headerIndexMap = getHeaderIndexMap_(sheet);
    var found = findRequestById(requestId);
    if (!found) {
      throw new Error('Request not found: ' + requestId);
    }

    var merged = Object.assign({}, found.record, fieldsToUpdate, {
      updatedAt: new Date().toISOString(),
    });
    var row = recordToRow_(merged, headerIndexMap);
    sheet.getRange(found.rowNumber, 1, 1, row.length).setValues([row]);
    return merged;
  }

  function listRequestsByStatus(status) {
    var sheet = getRequestsSheet_();
    var headerIndexMap = getHeaderIndexMap_(sheet);
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      return [];
    }
    var values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
    return values
      .map(function (row) {
        return rowToRecord_(row, headerIndexMap);
      })
      .filter(function (record) {
        return record.status === status;
      });
  }

  function appendAuditLog(entry) {
    var sheet = getAuditSheet_();
    var headerIndexMap = getHeaderIndexMap_(sheet);
    var record = Object.assign({ timestamp: new Date().toISOString() }, entry);
    sheet.appendRow(recordToRow_(record, headerIndexMap));
  }

  return {
    REQUEST_COLUMNS: REQUEST_COLUMNS,
    AUDIT_COLUMNS: AUDIT_COLUMNS,
    appendRequest: appendRequest,
    findRequestById: findRequestById,
    updateRequest: updateRequest,
    listRequestsByStatus: listRequestsByStatus,
    appendAuditLog: appendAuditLog,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Sheet;
}
