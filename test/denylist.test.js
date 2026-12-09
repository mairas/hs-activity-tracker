// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const denylist = require('../ActivityTracker.spoon2/lib/denylist.js')

const rules = {
  bundleIds: ['com.1password.1password', 'com.apple.SecurityAgent'],
  patterns: ['Private Browsing', 'Incognito'],
}

test('passes null and empty titles through', () => {
  assert.equal(denylist.scrub('com.apple.Safari', null, rules), null)
  assert.equal(denylist.scrub('com.apple.Safari', '', rules), '')
})

test('scrubs on an exact bundle ID match only', () => {
  assert.equal(denylist.scrub('com.1password.1password', 'Vault', rules), null)
  assert.equal(denylist.scrub('com.1password.helper', 'Title', rules), 'Title')
})

test('scrubs titles matching a pattern', () => {
  assert.equal(denylist.scrub('com.apple.Safari', 'Private Browsing - Apple', rules), null)
  assert.equal(denylist.scrub('com.google.Chrome', 'New Incognito Tab', rules), null)
})

test('patterns are regular expressions', () => {
  assert.equal(denylist.scrub('x', 'Bank – Statement 12', { bundleIds: [], patterns: ['^Bank\\b'] }), null)
})

test('passes titles through when nothing matches', () => {
  assert.equal(denylist.scrub('com.apple.Safari', 'Inbox - Gmail', rules), 'Inbox - Gmail')
  assert.equal(denylist.scrub(null, 'Title', { bundleIds: [], patterns: [] }), 'Title')
})
