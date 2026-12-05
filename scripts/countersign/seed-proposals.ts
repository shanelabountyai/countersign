import { pathToFileURL } from 'node:url';
import type { OrgCtx } from '@/core/authz/guards';
import { db } from '@/core/db'; // importing it is what refuses a cloud database (INV-18, INV-27)
import { asSystem } from '@/core/db/rls';
import { recordView, signLink } from '@/lib/proposal/signing';
import { createProposal, saveDraft, sendProposal, type DraftInput, type LineInput } from '@/lib/proposal/store';

// Countersign D-84: the deployed demo opens on a populated Acme Studio, not an empty one. Run after seed-demo (it needs
// Acme's owner). Two proposals, each made by the real send and sign path, so their PDFs, hashes, audit rows and
// certificate are what the app itself would have stored: one signed (with an add-on the client chose), one sent and
// waiting. Idempotent by title. Synthetic: fictional clients on `.test` addresses, a documentation IP (RFC 5737).

export const SIGNED_TITLE = 'Website refresh and online booking';
export const SENT_TITLE = 'Quarterly SEO retainer';
const META = { ip: '203.0.113.10', userAgent: 'Countersign demo seed (synthetic client)' };

const line = (over: Partial<LineInput>): LineInput => ({
  kind: 'fixed', description: '', unitPriceCents: 0, quantityMilli: 1000, taxRateBps: 0, discount: null, optional: false, selected: false, ...over,
});
const sections = (scopeTitle: string): DraftInput['sections'] => [
  { kind: 'section', title: scopeTitle, body: 'Acme Studio will deliver {{scope}} for {{client}}.' },
  { kind: 'section', title: 'Timeline', body: '{{timeline}} from signature.' },
  { kind: 'terms', title: 'Terms', body: '50% on signature, 50% on delivery. Net 15. Synthetic demo proposal: no real client or price.' },
];

const SIGNED: DraftInput = {
  title: SIGNED_TITLE, clientName: 'Harbor Street Dental (fictional)', clientEmail: 'office@harborstreet.test',
  scope: 'a five-page site refresh and an online booking flow', timeline: 'Six weeks', discount: null,
  sections: sections('Scope'),
  lines: [
    line({ description: 'Design and build, five pages', unitPriceCents: 480_000, taxRateBps: 825 }),
    line({ kind: 'hourly', description: 'Booking integration', unitPriceCents: 12_500, quantityMilli: 16_000, taxRateBps: 825 }),
    line({ kind: 'per_unit', description: 'Extra landing page', unitPriceCents: 45_000, quantityMilli: 2_000, taxRateBps: 825, optional: true }),
    line({ kind: 'hourly', description: 'Monthly care plan', unitPriceCents: 9_000, quantityMilli: 4_000, optional: true }),
  ],
};
const SENT: DraftInput = {
  title: SENT_TITLE, clientName: 'Prairie Lantern Books (fictional)', clientEmail: 'hello@prairielantern.test',
  scope: 'a quarterly search and content retainer', timeline: 'Three months', discount: { type: 'percent', bps: 1000 },
  sections: sections('Scope'),
  lines: [
    line({ description: 'Technical SEO audit', unitPriceCents: 150_000 }),
    line({ kind: 'per_unit', description: 'Articles, edited and published', unitPriceCents: 35_000, quantityMilli: 6_000 }),
    line({ description: 'Local listings clean-up', unitPriceCents: 60_000, optional: true, selected: true }),
  ],
};

async function draftAndSend(ctx: OrgCtx, d: DraftInput) {
  const id = await createProposal(ctx, { templateId: null, title: d.title, clientName: d.clientName });
  await saveDraft(ctx, id, { version: 1, revision: 1 }, d);
  const r = await sendProposal(ctx, id, { version: 1, revision: 2 }, 90);
  return { id, ...r, token: r.url.split('/sign/')[1]! };
}

// D-86: `--drafts` stops at the saved draft. A hosted database must get its PDFs rendered by the deployed app, because a
// laptop render does not re-derive on Vercel (D-85); `scripts/countersign/hosted-send-sign.ts` then sends and signs.
export async function seedDrafts(ctx: OrgCtx, titles: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const d of [SIGNED, SENT]) {
    if (titles.includes(d.title)) { out.push(`kept: "${d.title}"`); continue; }
    const id = await createProposal(ctx, { templateId: null, title: d.title, clientName: d.clientName });
    await saveDraft(ctx, id, { version: 1, revision: 1 }, d);
    out.push(`draft: "${d.title}"`);
  }
  return out;
}

export async function seedProposals(slug = 'acme', draftsOnly = false): Promise<string[]> {
  const found = await asSystem(async (sys) => {
    const org = await sys.org.findUnique({ where: { slug }, select: { id: true } });
    const owner = org && (await sys.membership.findFirst({ where: { orgId: org.id, role: 'owner' }, select: { userId: true } }));
    const titles = org ? (await sys.proposalVersion.findMany({ where: { orgId: org.id, number: 1 }, select: { title: true } })).map((v) => v.title) : [];
    return org && owner ? { orgId: org.id, userId: owner.userId, titles } : null;
  });
  if (!found) throw new Error(`No org "${slug}" with an owner: run seed-demo first.`);
  // Seed-only context: the store reads orgId, userId and role; no session exists outside a request.
  const ctx = { orgId: found.orgId, userId: found.userId, slug, role: 'owner', session: undefined } as unknown as OrgCtx;
  if (draftsOnly) return seedDrafts(ctx, found.titles);
  const out: string[] = [];

  if (!found.titles.includes(SIGNED_TITLE)) {
    const r = await draftAndSend(ctx, SIGNED);
    await recordView(r.token, META, { version: r.version, pdfSha256: r.pdfSha256 });
    const addOn = await asSystem((sys) =>
      sys.proposalLine.findFirstOrThrow({ where: { version: { proposalId: r.id, number: 1 }, description: 'Extra landing page' }, select: { id: true } }),
    );
    await signLink(r.token, META, {
      version: r.version, pdfSha256: r.pdfSha256, signerName: 'Dana Whitfield', method: 'typed', signatureData: 'Dana Whitfield', consent: true, selected: [addOn.id],
    });
    out.push(`signed: "${SIGNED_TITLE}" (one add-on chosen by the client)`);
  } else out.push(`kept: "${SIGNED_TITLE}"`);

  if (!found.titles.includes(SENT_TITLE)) {
    await draftAndSend(ctx, SENT);
    out.push(`sent: "${SENT_TITLE}" (use "Replace the link" on its page to get a fresh signing link)`);
  } else out.push(`kept: "${SENT_TITLE}"`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lines = await seedProposals('acme', process.argv.includes('--drafts'));
  console.log(`Seeded Acme Studio's demo proposals:\n  ${lines.join('\n  ')}`);
  await db.$disconnect();
}
