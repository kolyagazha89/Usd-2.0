CREATE TABLE "CommunityAthleteFollow" (
 "userId" TEXT NOT NULL, "participantId" TEXT NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("userId","participantId"),
 CONSTRAINT "CommunityAthleteFollow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CommunityAthleteFollow_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "Participant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityAthleteFollow_participantId_idx" ON "CommunityAthleteFollow"("participantId");
CREATE TABLE "CommunityTeamFollow" (
 "userId" TEXT NOT NULL, "teamId" TEXT NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("userId","teamId"),
 CONSTRAINT "CommunityTeamFollow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "CommunityTeamFollow_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CommunityTeamFollow_teamId_idx" ON "CommunityTeamFollow"("teamId");
