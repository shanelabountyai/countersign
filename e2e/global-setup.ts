import { execSync } from 'node:child_process';

// D-86: the demo accounts are seeded once per run, here, before any spec starts. Seven specs used to run the seed in
// their own beforeAll; with more than one worker on an empty database those seeds ran at the same time and all but one
// failed on `Org_slug_key`. The seed is idempotent (upserts), so an already-seeded database is fine too.
// Run as a child process, as the specs did: a clone's seed may import `next/navigation`, which Playwright's loader
// cannot resolve (F-08). It inherits this process's environment (`npm run test:e2e` loads .env.test; CI sets it).
export default function globalSetup() {
  execSync('npm run seed:demo:test', { stdio: ['ignore', 'ignore', 'inherit'] });
}
