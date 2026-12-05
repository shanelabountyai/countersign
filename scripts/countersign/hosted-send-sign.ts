import { chromium, type Browser, type Page } from '@playwright/test';

// D-86: after `npm run seed:hosted` (drafts only), send and sign the demo proposals ON the deployed app, so every stored
// PDF is a Vercel render, then check both signed documents on /verify. Run: `npm run hosted:send-sign`.
// Reads APP_URL, DEMO_ACCESS_PASSWORD from .env.hosted. Not idempotent: run once on freshly seeded drafts.
const APP = process.env.APP_URL!;
const httpCredentials = { username: 'demo', password: process.env.DEMO_ACCESS_PASSWORD! };
if (!APP || !httpCredentials.password) throw new Error('APP_URL and DEMO_ACCESS_PASSWORD must be set (.env.hosted).');
const SIGNED = 'Website refresh and online booking';
const SENT = 'Quarterly SEO retainer';

const ctx = async (b: Browser) => (await b.newContext({ baseURL: APP, httpCredentials })).newPage();

async function send(owner: Page, title: string): Promise<string> {
  await owner.getByRole('navigation').getByRole('link', { name: 'Proposals' }).click();
  await owner.getByRole('link', { name: title }).first().click();
  await owner.getByRole('heading', { level: 1, name: title }).waitFor();
  await owner.waitForLoadState('networkidle'); // a click before hydration submits the form as a plain GET
  await owner.getByRole('button', { name: 'Send version 1' }).click();
  await owner.getByRole('status').filter({ hasText: '/sign/' }).waitFor({ timeout: 60_000 });
  const url = /(http\S+\/sign\/\S+)/.exec((await owner.getByRole('status').textContent()) ?? '')?.[1];
  if (!url?.startsWith(`${APP}/sign/`)) throw new Error(`No signing link for "${title}"`);
  return new URL(url).pathname;
}

async function verify(b: Browser, name: string, bytes: Buffer) {
  const p = await ctx(b);
  await p.goto('/verify');
  await p.waitForLoadState('networkidle');
  await p.getByLabel('Proposal PDF or completion certificate').setInputFiles({ name, mimeType: 'application/pdf', buffer: bytes });
  await p.getByRole('button', { name: 'Check this file' }).click();
  const verdict = await p.getByRole('status').getAttribute('data-verdict');
  console.log(`  /verify ${name}: ${verdict}`);
  return verdict === 'verified';
}

const b = await chromium.launch();
try {
  const owner = await ctx(b);
  await owner.goto('/demo');
  await owner.getByRole('button', { name: 'owner@acme.demo.test' }).click();
  await owner.getByRole('link', { name: 'Acme Studio' }).click();

  const path = await send(owner, SIGNED);
  console.log(`sent: "${SIGNED}"`);
  const client = await ctx(b);
  await client.goto(path);
  await client.waitForLoadState('networkidle');
  await client.getByRole('button', { name: 'Open proposal' }).click();
  await client.waitForLoadState('networkidle');
  await client.getByLabel(/Optional: Extra landing page/).check();
  await client.getByLabel('Full name').fill('Dana Whitfield');
  await client.getByRole('checkbox', { name: /I agree to use electronic records and signatures/ }).check();
  await client.getByRole('button', { name: /^Sign for/ }).click();
  await client.getByRole('heading', { name: 'Signed. Thank you.' }).waitFor({ timeout: 60_000 });
  console.log(`signed: "${SIGNED}" by Dana Whitfield, one add-on`);
  const pdf = Buffer.from(await (await client.request.get(`${path}/pdf`)).body());
  const cert = Buffer.from(await (await client.request.get(`${path}/certificate`)).body());
  const ok = (await verify(b, 'signed.pdf', pdf)) && (await verify(b, 'certificate.pdf', cert));

  await send(owner, SENT);
  console.log(`sent: "${SENT}" (waiting for signature)`);
  if (!ok) { console.error('VERIFY FAILED'); process.exitCode = 1; }
} finally {
  await b.close();
}
