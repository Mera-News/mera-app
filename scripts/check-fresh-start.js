#!/usr/bin/env node
/**
 * Run before publishing: `node scripts/check-fresh-start.js`. Fails while FRESH_START_AT
 * (lib/subscription/fresh-start.ts) is still its far-ahead placeholder, lies ahead, or is not on a whole
 * hour (the free days are recognised by that hour). Not part of the test suite, which must pass before it is set.
 */
const fs = require('fs');
const path = require('path');

/** What is wrong with the date, or null. */
function problem(date, now = Date.now()) {
    const at = Date.parse(date);
    if (!Number.isFinite(at) || at % 3_600_000 !== 0) return `FRESH_START_AT is not on a whole hour: ${date}`;
    if (at > now) return `FRESH_START_AT lies ahead, so the setup tour would never open by itself: ${date}`;
    return null;
}

if (require.main === module) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'subscription', 'fresh-start.ts'), 'utf8');
    const date = /FRESH_START_AT = '([^']*)'/.exec(source)?.[1];
    const wrong = problem(date);
    console.log(wrong ?? `FRESH_START_AT is ${date}`);
    process.exit(wrong ? 1 : 0);
}

module.exports = { problem };
