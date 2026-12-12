-- Only the fresh disposable candidate DB. Smoke command supplies fresh bcrypt hashes.
INSERT INTO "User" (id,email,"passwordHash",role,"isActive","emailVerifiedAt","updatedAt")
VALUES
 ('candidate-staff-admin','candidate-admin@example.invalid', :'admin_hash','ADMIN',true,now(),now()),
 ('candidate-staff-judge','candidate-judge@example.invalid', :'judge_hash','PARTICIPANT',true,now(),now());
UPDATE "Season" SET status = 'ACTIVE' WHERE id = 'rehearsal-season';
INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"registrationOpen","updatedAt")
VALUES ('3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645','rehearsal-season',2,'Synthetic live competition',now(),'PUBLISHED',false,now());
INSERT INTO "Class" (id,"directionId",code,name,"updatedAt")
VALUES ('fd906bcf-83de-4355-928e-ba9d8382a435','rehearsal-direction','CANDIDATE-JUDGING','Synthetic live class',now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d45e','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645','fd906bcf-83de-4355-928e-ba9d8382a435');
INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,"updatedAt")
VALUES ('default','{}','{}','{}','{}','{}',
 '{"email":"candidate-organizer@example.invalid"}','{}','{}',
 '{"legalApproved":true,"legalVersion":"synthetic-v1","ipName":"Synthetic organizer","operatorAddress":"Synthetic laboratory","personalDataEmail":"candidate-legal@example.invalid","privacyText":"Synthetic privacy","termsText":"Synthetic terms","consentText":"Synthetic consent","documents":{"officialProtocolConsent":{"targetId":"legal-document-officialProtocolConsent-candidate-only","url":"https://usd-staging.invalid/fixture-only.docx"}}}',
 '{}','{"rulesDocument":{"published":{"id":"candidate-rules","blocks":[{"type":"paragraph","text":"Synthetic rules"}]}}}',now())
ON CONFLICT (id) DO UPDATE SET contacts=excluded.contacts,legal=excluded.legal,registration=excluded.registration,"updatedAt"=excluded."updatedAt";

-- Separate stage so the real browser decision does not mutate the CLI fixture.
INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"registrationOpen","updatedAt")
VALUES ('3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646','rehearsal-season',3,'Synthetic browser inspection',now(),'PUBLISHED',false,now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d45f','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646','fd906bcf-83de-4355-928e-ba9d8382a435');
INSERT INTO "Direction" (id,name,"updatedAt") VALUES ('candidate-browser-bfspl','BFSPL',now());
INSERT INTO "Class" (id,"directionId",code,name,"updatedAt")
VALUES ('fd906bcf-83de-4355-928e-ba9d8382a436','candidate-browser-bfspl','CANDIDATE-JUDGING-EDIT','Synthetic replacement class',now());
INSERT INTO "StageClass" (id,"stageId","classId")
VALUES ('45ae8066-0d46-408b-8f7e-3c7513f8d460','3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646','fd906bcf-83de-4355-928e-ba9d8382a436');
