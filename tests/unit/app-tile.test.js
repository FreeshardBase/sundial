import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/env.js';

installDom();
const { appDisplayName, sortAppsForDisplay } = await import('../../js/components/app-tile.js');

const names = (apps) => sortAppsForDisplay(apps).map((a) => a.name);

test('sortAppsForDisplay orders by display name, not array order', () => {
  const apps = [{ name: 'zeta' }, { name: 'alpha' }, { name: 'mu' }];
  assert.deepEqual(names(apps), ['alpha', 'mu', 'zeta']);
});

test('sortAppsForDisplay sorts by display name, falling back to app name', () => {
  // pretty_name (nested under meta or flat) is what the user reads, so a later
  // name must not jump ahead just because its raw name sorts earlier.
  const apps = [
    { name: 'photos', meta: { pretty_name: 'Zephyr' } },
    { name: 'zoo', pretty_name: 'Aardvark' },
  ];
  assert.deepEqual(names(apps), ['zoo', 'photos']);
});

test('sortAppsForDisplay breaks display-name ties on the unique app name', () => {
  const apps = [
    { name: 'files-b', pretty_name: 'Files' },
    { name: 'files-a', pretty_name: 'Files' },
  ];
  assert.deepEqual(names(apps), ['files-a', 'files-b']);
});

test('sortAppsForDisplay returns a new array and leaves the input untouched', () => {
  const apps = [{ name: 'zeta' }, { name: 'alpha' }];
  const sorted = sortAppsForDisplay(apps);
  assert.notEqual(sorted, apps);
  assert.deepEqual(apps.map((a) => a.name), ['zeta', 'alpha']);
});

test('sortAppsForDisplay is a total order regardless of initial arrangement', () => {
  const apps = [
    { name: 'c', pretty_name: 'Gamma' },
    { name: 'a', pretty_name: 'Alpha' },
    { name: 'b', pretty_name: 'Beta' },
  ];
  const forward = names(apps);
  const reversed = names([...apps].reverse());
  assert.deepEqual(forward, reversed);
  assert.deepEqual(forward, ['a', 'b', 'c']);
});

test('appDisplayName prefers meta.pretty_name, then flat pretty_name, then name', () => {
  assert.equal(appDisplayName({ name: 'x', pretty_name: 'Flat', meta: { pretty_name: 'Nested' } }), 'Nested');
  assert.equal(appDisplayName({ name: 'x', pretty_name: 'Flat' }), 'Flat');
  assert.equal(appDisplayName({ name: 'x' }), 'x');
});
