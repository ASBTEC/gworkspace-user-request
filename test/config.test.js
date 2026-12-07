const { installGasMocks } = require('./mocks/gasGlobals');

let Config;

beforeAll(() => {
  installGasMocks();
  Config = require('../src/Config.js');
});

beforeEach(() => {
  installGasMocks();
});

describe('Config.assertConfigured', () => {
  test('throws listing every missing required property', () => {
    expect(() => Config.assertConfigured()).toThrow(/WORKSPACE_DOMAIN/);
  });

  test('does not throw once every required property is set', () => {
    const props = global.PropertiesService.getScriptProperties();
    Config.REQUIRED_PROPERTIES.forEach((key) => props.setProperty(key, 'value'));
    expect(() => Config.assertConfigured()).not.toThrow();
  });
});

describe('Config.getAllowedGroups', () => {
  test('returns a non-empty identifier -> group email map', () => {
    const groups = Config.getAllowedGroups();
    expect(Object.keys(groups).length).toBeGreaterThan(0);
    Object.values(groups).forEach((email) => expect(email).toMatch(/@/));
  });
});
