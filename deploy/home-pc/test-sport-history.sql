-- Synthetic, disposable PostgreSQL 18 fixtures only.
INSERT INTO "Participant" (id,"firstName","lastName","updatedAt") VALUES ('rehearsal-athlete','Synthetic','Athlete',now());
INSERT INTO "User" (id,email,"passwordHash","participantId","updatedAt") VALUES ('rehearsal-user','rehearsal@example.invalid','not-a-password','rehearsal-athlete',now());
INSERT INTO "Direction" (id,name,"updatedAt") VALUES ('rehearsal-direction','SPL',now());
INSERT INTO "Class" (id,"directionId",code,name,"updatedAt") VALUES ('rehearsal-class','rehearsal-direction','REHEARSAL','Synthetic class',now());
INSERT INTO "Season" (id,name,year,"updatedAt") VALUES ('rehearsal-season','Synthetic season',2025,now());
INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"resultsPublishedAt","updatedAt") VALUES ('rehearsal-stage','rehearsal-season',1,'Synthetic stage','2025-08-01','COMPLETED',now(),now());
INSERT INTO "Car" (id,"participantId",brand,model,"registrationNumber","updatedAt") VALUES ('rehearsal-car','rehearsal-athlete','Lada','Vesta','A123AA72',now());
INSERT INTO "CarConfiguration" (id,"carId",name,"updatedAt") VALUES ('rehearsal-config','rehearsal-car','Historical configuration',now());
INSERT INTO "CarConfigurationVersion" (id,"configurationId",version,"additionalDescription") VALUES ('rehearsal-version','rehearsal-config',1,'Preserve this history');
INSERT INTO "Registration" (id,"stageId","participantId","carId","configurationVersionId","configurationSnapshot","participantNumber",source) VALUES ('rehearsal-registration','rehearsal-stage','rehearsal-athlete','rehearsal-car','rehearsal-version','{"historical":true}',42,'IMPORT');
INSERT INTO "RegistrationNumber" (id,"stageId","registrationId",number,"isPrimary") VALUES ('rehearsal-number','rehearsal-stage','rehearsal-registration',42,true);
INSERT INTO "RegistrationClass" (id,"registrationId","classId","numberId") VALUES ('rehearsal-regclass','rehearsal-registration','rehearsal-class','rehearsal-number');
INSERT INTO "Result" (id,"registrationId","registrationClassId",value,unit,place,"isHistorical","verificationStatus","updatedAt") VALUES ('rehearsal-result','rehearsal-registration','rehearsal-regclass',154.120,'DB',1,true,'VERIFIED',now());
