// Checks that index.html and js/version.js carry the same version: node test/version.mjs
import { readFileSync } from 'node:fs';
import { VERSION } from '../js/version.js';
const page = (readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/name="xdlib-version" content="([^"]+)"/) || [])[1];
if (page !== VERSION) { console.log(`FAIL index.html has ${page}, js/version.js has ${VERSION}`); process.exit(1); }
console.log(`PASS version ${VERSION} in both`);
