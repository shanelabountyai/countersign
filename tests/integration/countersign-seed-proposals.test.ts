import { beforeEach, describe, expect, it } from 'vitest';
import { dbSystem as db } from '@/core/db/system';
import { verifyPdf } from '@/lib/proposal/verify';
import { seedDemo } from '../../scripts/seed-demo';
import { SENT_TITLE, SIGNED_TITLE, seedProposals } from '../../scripts/countersign/seed-proposals';
import { resetAuthTables } from '../helpers/auth';

// D-84: the deployed demo's seeded proposals go through the real send and sign path, so /verify accepts them.
const META = { ip: '198.51.100.77', userAgent: 'Mozilla/5.0 (Test) Countersign' };
const version = (title: string) => db.proposalVersion.findFirstOrThrow({ where: { title, number: 1 } });

describe('seed-proposals (D-84)', () => {
  beforeEach(async () => {
    await resetAuthTables();
    await seedDemo();
  });

  it('seeds one signed and one sent proposal in Acme; the signed PDF and certificate verify; a rerun adds nothing', async () => {
    await seedProposals();
    const signed = await version(SIGNED_TITLE);
    expect(signed.status).toBe('signed');
    expect((await version(SENT_TITLE)).status).toBe('sent');

    const docs = await db.proposalDocument.findMany({ where: { versionId: signed.id } });
    for (const kind of ['proposal', 'certificate'] as const) {
      const doc = docs.find((d) => d.kind === kind)!;
      expect(await verifyPdf(Buffer.from(doc.bytes), META)).toMatchObject({ verdict: 'verified', kind });
    }

    const before = await db.proposalVersion.count();
    expect(await seedProposals()).toEqual([`kept: "${SIGNED_TITLE}"`, `kept: "${SENT_TITLE}"`]);
    expect(await db.proposalVersion.count()).toBe(before);
  });

  it('drafts only (D-86): both proposals saved as drafts, no document rendered, a rerun adds nothing', async () => {
    expect(await seedProposals('acme', true)).toEqual([`draft: "${SIGNED_TITLE}"`, `draft: "${SENT_TITLE}"`]);
    for (const t of [SIGNED_TITLE, SENT_TITLE]) expect((await version(t)).status).toBe('draft');
    expect(await db.proposalDocument.count()).toBe(0);
    expect(await seedProposals('acme', true)).toEqual([`kept: "${SIGNED_TITLE}"`, `kept: "${SENT_TITLE}"`]);
  });

  it('refuses before seed-demo has made the org', async () => {
    await resetAuthTables();
    await expect(seedProposals()).rejects.toThrow(/run seed-demo first/);
  });
});
