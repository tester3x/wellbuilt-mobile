// Synthetic interoperability fixture only; never use an account credential here.
const crypto = require('crypto');
const fixture = 'synthetic-interoperability-fixture-not-a-credential';
console.log(crypto.createHash('sha256').update(fixture, 'utf8').digest('hex'));
