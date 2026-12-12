require('reflect-metadata');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const find=pattern=>{
  const paths=execFileSync('find',['/app/dist','-path',pattern],{encoding:'utf8'}).trim().split('\n');
  assert.equal(paths.length,1);
  assert.ok(paths[0].startsWith('/app/dist/'));
  return paths[0];
};
const {PrismaClient}=require(find('*/generated/prisma/client.js'));
const {PrismaPg}=require('@prisma/adapter-pg');
const {MediaService}=require(find('*/media/media.service.js'));
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
const media = new MediaService(db);
const owner = 'rollback-owner';
const type = 'EXTERNAL_ACHIEVEMENT_PROOF';
const bytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 2\n0000000000 65535 f\n0000000009 00000 n\ntrailer\n<< /Size 2 /Root 1 0 R >>\nstartxref\n43\n%%EOF\n');

async function upload() {
  for (let attempt = 0; attempt < 45; attempt++) {
    const ready = await fetch(process.env.S3_ENDPOINT + '/health/ready', {
      signal: AbortSignal.timeout(2000),
    }).catch(() => null);
    if (ready?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  const bucket = await fetch(media.presignedUrl('PUT', '', null, 60), {method: 'PUT'});
  assert.ok(bucket.ok, 'Cannot create private fixture bucket: ' + bucket.status);
  const prepared = await media.prepare(owner, 'PARTICIPANT', type, 'me', 'application/pdf');
  assert.equal(prepared.objectUrl, undefined);
  const put = await fetch(prepared.uploadUrl, {
    method: 'PUT', body: bytes, headers: {'Content-Type': 'application/pdf'},
  });
  assert.ok(put.ok, 'PDF upload failed: ' + put.status);
  const {proofUploadId} = await media.complete(owner, 'PARTICIPANT', prepared.uploadToken);
  assert.ok(proofUploadId);
  await db.externalAchievement.create({data: {
    id: 'rollback-award', userId: owner, proofUploadId, fingerprint: 'synthetic',
    format: 'Synthetic', event: 'Rollback', year: 2026, direction: 'SPL',
    className: 'Fixture', result: '150', evidenceUrl: '',
  }});
}

async function check() {
  const phase = process.env.PHASE;
  assert.ok(['upload', 'rollback', 'restored'].includes(phase));
  if (phase === 'upload') await upload();
  const result = await db.result.findUniqueOrThrow({
    where: {id: 'rehearsal-result'}, include: {registration: true},
  });
  assert.equal(result.isHistorical, true);
  assert.equal(result.verificationStatus, 'VERIFIED');
  assert.equal(result.value.toFixed(3), '154.120');
  assert.equal(result.place, 1);
  assert.equal(result.registration.participantNumber, 42);
  assert.deepEqual(result.registration.configurationSnapshot, {historical: true});
  const version = await db.carConfigurationVersion.findUniqueOrThrow({
    where: {id: result.registration.configurationVersionId},
  });
  assert.equal(version.additionalDescription, 'Preserve this history');
  console.log('PASS: ' + phase + ' verified historical result, registration and configuration');
  const expected = ['CAR_PHOTO', 'PARTICIPANT_PHOTO', 'SITE_ASSET'].map(kind => ['media-' + kind, kind]);
  const inventory = rows => rows.map(row => [row.id, row.targetType]).sort();
  assert.deepEqual(inventory(await db.mediaUpload.findMany()), expected);
  assert.deepEqual(inventory((await media.listMediaLibrary('ADMIN')).items), expected);
  if (phase === 'rollback') {
    // Deleting a synthetic account with the old API must retain the receipt
    // for deferred cleanup. The attached document belongs to a different user.
    await db.user.delete({where: {id: 'rollback-orphan'}});
    const rows = await db.$queryRaw`SELECT id, "userId" FROM "ExternalAchievementProofUpload"`;
    assert.equal(rows.length, 2);
    assert.equal(rows.find(r => r.id === 'rollback-deleted-owner-proof').userId, null);
    assert.equal(rows.filter(r => r.userId === owner).length, 1);
    console.log('PASS: actual old Prisma and MediaService read ordinary media only, private receipts retained');
    return;
  }
  const award = await db.externalAchievement.findUniqueOrThrow({
    where: {id: 'rollback-award'}, include: {proofUpload: true},
  });
  assert.equal(award.userId, owner);
  assert.equal(award.proofUpload.userId, owner);
  const anonymous = await fetch(media.objectUrl(award.proofUpload.objectKey));
  assert.equal(anonymous.status, 403);
  const file = await media.getPrivateMediaFile(owner, 'PARTICIPANT', type, award.id);
  assert.equal(file.contentType, 'application/pdf');
  assert.deepEqual(file.body, bytes);
  console.log('PASS: ' + phase + ' private RustFS PDF bytes and ownership intact, anonymous access denied');
}
check().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
