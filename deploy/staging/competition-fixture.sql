-- Only the fresh disposable candidate DB. Smoke command supplies fresh bcrypt hashes.
INSERT INTO "User" (id,email,"passwordHash",role,"isActive","emailVerifiedAt","updatedAt")
VALUES
 ('candidate-staff-admin','candidate-admin@example.invalid', :'admin_hash','ADMIN',true,now(),now()),
 ('candidate-staff-judge','candidate-judge@example.invalid', :'judge_hash','PARTICIPANT',true,now(),now());
INSERT INTO "Season" (id,name,year,status,"updatedAt")
VALUES ('0c186039-4b2f-4fa2-91d2-8c919074ab53','Synthetic competition report season',2097,'ACTIVE',now());
INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"registrationOpen","updatedAt")
VALUES ('3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645','0c186039-4b2f-4fa2-91d2-8c919074ab53',2,'Synthetic live competition',now(),'PUBLISHED',false,now());
INSERT INTO "Class" (id,"directionId",code,name,"updatedAt")
VALUES ('fd906bcf-83de-4355-928e-ba9d8382a435','rehearsal-direction','CANDIDATE-JUDGING','Synthetic live class',now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d45e','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645','fd906bcf-83de-4355-928e-ba9d8382a435');
INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,"updatedAt")
VALUES ('default','{}','{}','{}','{}','{}',
 '{"email":"candidate-organizer@example.invalid"}','{}','{}',
 '{"legalApproved":true,"legalVersion":"synthetic-v1","ipName":"Synthetic organizer","operatorAddress":"Synthetic laboratory","personalDataEmail":"candidate-legal@example.invalid","privacyText":"Synthetic privacy","termsText":"Synthetic terms","consentText":"Synthetic consent","documents":{"photoProfileConsent":{"targetId":"legal-document-photoProfileConsent-garage-only","url":"https://usd-staging.invalid/fixture-garage.docx"},"officialProtocolConsent":{"targetId":"legal-document-officialProtocolConsent-candidate-only","url":"https://usd-staging.invalid/fixture-only.docx"}}}',
 '{}','{"rulesDocument":{"published":{"id":"candidate-rules","blocks":[{"type":"paragraph","text":"Synthetic rules"}]}}}',now())
ON CONFLICT (id) DO UPDATE SET contacts=excluded.contacts,legal=excluded.legal,registration=excluded.registration,"updatedAt"=excluded."updatedAt";

-- Separate stage so the real browser decision does not mutate the CLI fixture.
INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"registrationOpen","updatedAt")
VALUES ('3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646','0c186039-4b2f-4fa2-91d2-8c919074ab53',3,'Synthetic browser inspection',now(),'PUBLISHED',false,now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d45f','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646','fd906bcf-83de-4355-928e-ba9d8382a435');
INSERT INTO "Direction" (id,name,"updatedAt") VALUES ('candidate-browser-bfspl','BFSPL',now());
INSERT INTO "Class" (id,"directionId",code,name,"updatedAt")
VALUES ('fd906bcf-83de-4355-928e-ba9d8382a436','candidate-browser-bfspl','CANDIDATE-JUDGING-EDIT','Synthetic replacement class',now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d460','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646','fd906bcf-83de-4355-928e-ba9d8382a436');

-- A prior season with a stage date deliberately not in that year. Its distinct
-- direction proves archive lookup is by season ownership, not the current filter or date.
INSERT INTO "Season" (id,name,year,status,"updatedAt")
VALUES ('0c186039-4b2f-4fa2-91d2-8c919074ab54','Synthetic earlier competition season',2024,'ACTIVE',now());
INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"registrationOpen","updatedAt")
VALUES ('3a3fdd51-9cb8-4dcb-ae07-71afd3bdc647','0c186039-4b2f-4fa2-91d2-8c919074ab54',2,'Synthetic earlier competition',now(),'PUBLISHED',false,now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d461','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc647','fd906bcf-83de-4355-928e-ba9d8382a436');

-- Rehearsal owner explicitly opts in to public car/profile visibility for this
-- disposable journal pilot. No legal setting or consent is imported from production.
UPDATE "Participant" SET "publicationConsent"='{"identity":true,"car":true,"carPhoto":true}',
 "publicationConsentAt"=now(), "publicationConsentVersion"='publication-vsynthetic-v1@legal-document-photoProfileConsent-garage-only'
WHERE id='rehearsal-athlete';

-- Independent opted-in commenter. Keep the synthetic judge unlinked so that
-- the smoke proves both rejection for staff without a public participant
-- and the complete two-author comment lifecycle under current consent.
INSERT INTO "Participant" (id,"firstName","lastName","birthDate","isPublic","publicationConsent","publicationConsentAt","publicationConsentVersion","updatedAt")
VALUES ('candidate-public-commenter','Commenter','Synthetic','1990-01-01',true,'{"identity":true}',now(),
 'publication-vsynthetic-v1@legal-document-photoProfileConsent-garage-only',now());
INSERT INTO "User" (id,email,"passwordHash",role,"isActive","emailVerifiedAt","participantId","updatedAt")
VALUES ('candidate-commenter-user','candidate-commenter@example.invalid', :'judge_hash','PARTICIPANT',true,now(),'candidate-public-commenter',now());

-- Equipment catalog and event-day snapshot, only in the isolated candidate.
UPDATE "SiteSettings" SET catalogs=COALESCE(catalogs,'{}'::jsonb)||'{"componentBrands":[{"id":"candidate-equipment-brand","name":"Synthetic audio","category":"SUBWOOFER","isActive":true}],"componentModels":[{"id":"candidate-equipment-model","brand":"Synthetic audio","model":"Reference 12","category":"SUBWOOFER","isActive":true,"evidence":{"url":"https://manufacturer.example/reference","checkedOn":"2026-12-13"},"specs":[{"name":"Размер","value":"12 дюймов"}]}]}'::jsonb WHERE id='default';
UPDATE "Participant" SET "publicationConsent"="publicationConsent"||'{"results":true}'::jsonb WHERE id='rehearsal-athlete';
INSERT INTO "CarAudioComponent" (id,"versionId","catalogEntryId",brand,model,type,direction)
VALUES ('candidate-equipment-install','rehearsal-version','candidate-equipment-model','Synthetic audio','Reference 12','SUBWOOFER','SUB');
UPDATE "Registration" SET "configurationSnapshot"="configurationSnapshot"||'{"audioComponents":[{"catalogEntryId":"candidate-equipment-model","type":"SUBWOOFER"}]}'::jsonb
WHERE id='rehearsal-registration';
