const { installGasMocks } = require('./mocks/gasGlobals');
const { loadSystem } = require('./helpers/loadSystem');

let Sheet;

beforeAll(() => {
  installGasMocks();
  loadSystem();
  Sheet = global.Sheet;
});

beforeEach(() => {
  installGasMocks();
  global.PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', 'sheet-1');
});

describe('Sheet requests', () => {
  test('adds columns missing from an older existing header instead of dropping their values', () => {
    const legacy = global.SpreadsheetApp.openById('sheet-1').insertSheet(
      global.Config.getSheetNames().REQUESTS
    );
    legacy.appendRow(['id', 'status']);

    Sheet.appendRequest({
      id: 'req-legacy',
      status: 'PENDING_FIRST_APPROVAL',
      department: 'Delegació de la URV',
    });

    expect(legacy.rows[0]).toEqual(expect.arrayContaining(['id', 'status', 'department', 'employeeType']));
    expect(legacy.rows[0].slice(0, 2)).toEqual(['id', 'status']);
    expect(Sheet.findRequestById('req-legacy').record.department).toBe('Delegació de la URV');
  });

  test('appendRequest + findRequestById round-trips all fields by header name', () => {
    Sheet.appendRequest({
      id: 'req-1',
      givenNames: 'Jose',
      surname: 'Morena',
      status: 'PENDING_FIRST_APPROVAL',
    });

    const found = Sheet.findRequestById('req-1');
    expect(found).not.toBeNull();
    expect(found.record.givenNames).toBe('Jose');
    expect(found.record.surname).toBe('Morena');
    expect(found.record.status).toBe('PENDING_FIRST_APPROVAL');
  });

  test('returns null for an unknown request id', () => {
    expect(Sheet.findRequestById('does-not-exist')).toBeNull();
  });

  test('updateRequest patches only the given fields and bumps updatedAt', () => {
    Sheet.appendRequest({ id: 'req-2', status: 'PENDING_FIRST_APPROVAL', givenNames: 'Anna' });

    const updated = Sheet.updateRequest('req-2', { status: 'PENDING_FINAL_APPROVAL' });
    expect(updated.status).toBe('PENDING_FINAL_APPROVAL');
    expect(updated.givenNames).toBe('Anna');
    expect(updated.updatedAt).toBeTruthy();

    const found = Sheet.findRequestById('req-2');
    expect(found.record.status).toBe('PENDING_FINAL_APPROVAL');
  });

  test('updateRequest throws for an unknown request id', () => {
    expect(() => Sheet.updateRequest('nope', { status: 'X' })).toThrow();
  });

  test('listRequestsByStatus only returns matching rows', () => {
    Sheet.appendRequest({ id: 'a', status: 'PENDING_PROVISIONING' });
    Sheet.appendRequest({ id: 'b', status: 'WELCOME_SENT' });
    Sheet.appendRequest({ id: 'c', status: 'PENDING_PROVISIONING' });

    const pending = Sheet.listRequestsByStatus('PENDING_PROVISIONING');
    expect(pending.map((r) => r.id).sort()).toEqual(['a', 'c']);
  });
});

describe('Sheet audit log', () => {
  test('appendAuditLog writes a readable entry', () => {
    Sheet.appendAuditLog({
      requestId: 'req-1',
      actor: 'maria@asbtec.cat',
      action: 'APPROVE_FIRST',
      result: 'OK',
      details: '',
    });

    const sheet = global.SpreadsheetApp.openById('sheet-1').getSheetByName('AuditLog');
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
    expect(rows[0]).toContain('req-1');
    expect(rows[0]).toContain('maria@asbtec.cat');
    expect(rows[0]).toContain('APPROVE_FIRST');
  });
});
