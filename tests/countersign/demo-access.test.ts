import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { admit, ownCredential } from '@/lib/demo-access';

// D-80: the deployed demo's password gate. Before this file and src/proxy.ts, nothing in Countersign called core's gate,
// so a public URL with DEMO_MODE=1 would have let anyone sign in from /demo as a demo org's owner.
const basic = (userPass: string) => `Basic ${Buffer.from(userPass).toString('base64')}`;
const deployed = { DEMO_ACCESS_PASSWORD: 'a-long-shared-demo-password', VERCEL: '1' };

describe('the Countersign demo gate', () => {
  it('on Vercel, every page (signing and /verify included) asks for the password and admits the right one', () => {
    for (const path of ['/', '/demo', '/api/health', '/o/acme/proposals', '/sign/tok', '/sign/tok/review', '/verify', '/api/cronx', '/api/v1'])
      expect(admit(path, null, deployed)?.status).toBe(401);
    expect(admit('/sign/tok', basic('anyone:a-long-shared-demo-password'), deployed)).toBeNull();
    expect(admit('/demo', basic('anyone:wrong'), deployed)?.status).toBe(401);
  });

  it('fails closed (503) on Vercel with no password; open off Vercel', () => {
    expect(admit('/demo', null, { VERCEL: '1' })?.status).toBe(503);
    expect(admit('/demo', null, {})).toBeNull();
  });

  it('leaves open only the routes with their own credential: the cron and the bearer-key API', () => {
    expect(ownCredential('/api/cron')).toBe(true);
    expect(ownCredential('/api/v1/projects')).toBe(true);
    for (const p of ['/api/cron/', '/api/health', '/demo', '/verify', '/api/v1']) expect(ownCredential(p)).toBe(false);
    expect(admit('/api/cron', null, { VERCEL: '1' })).toBeNull();
  });

  it('src/proxy.ts runs admit on every path but static files', () => {
    const src = readFileSync('src/proxy.ts', 'utf8');
    expect(src).toMatch(/admit\(req\.nextUrl\.pathname, req\.headers\.get\('authorization'\)\)/);
    expect(src).toMatch(/matcher: '\/\(\(\?!_next\/static\|_next\/image\|favicon\.ico\)\.\*\)'/);
  });
});
