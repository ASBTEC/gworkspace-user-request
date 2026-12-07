/**
 * Loads every src/*.js module onto the global object, mirroring how Apps
 * Script concatenates same-project files into one shared global scope.
 * Call once per test file (e.g. in beforeAll); pair with
 * installGasMocks() in beforeEach to reset fake GAS service state between
 * individual tests.
 */
function loadSystem() {
  global.Config = require('../../src/Config.js');
  global.Security = require('../../src/Security.js');
  global.EmailAddress = require('../../src/EmailAddress.js');
  global.DirectoryClient = require('../../src/DirectoryClient.js');
  global.Groups = require('../../src/Groups.js');
  global.RequestState = require('../../src/RequestState.js');
  global.Sheet = require('../../src/Sheet.js');
  global.Notifications = require('../../src/Notifications.js');
  global.Approvals = require('../../src/Approvals.js');
  global.Provisioning = require('../../src/Provisioning.js');
}

module.exports = { loadSystem };
