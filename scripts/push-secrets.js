#!/usr/bin/env node
/**
 * Loads secrets/script-properties.json into the Apps Script project's
 * Script Properties via `clasp run setScriptProperties`, so nobody has to
 * paste secrets into the Apps Script editor by hand.
 *
 * Requires:
 *   - `clasp push` and `clasp deploy` already run at least once
 *   - the Apps Script API enabled for the account running this (see
 *     https://script.google.com/home/usersettings)
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const propertiesPath = path.join(__dirname, '..', 'secrets', 'script-properties.json');

if (!fs.existsSync(propertiesPath)) {
  console.error(
    'Missing secrets/script-properties.json. Copy secrets/script-properties.example.json ' +
      'and fill in real values first.'
  );
  process.exit(1);
}

const properties = JSON.parse(fs.readFileSync(propertiesPath, 'utf8'));
const paramsJson = JSON.stringify([JSON.stringify(properties)]);

console.log('Pushing Script Properties via `clasp run setScriptProperties`...');
const result = spawnSync('npx', ['clasp', 'run', 'setScriptProperties', '--params', paramsJson], {
  stdio: 'inherit',
});

process.exit(result.status === null ? 1 : result.status);
