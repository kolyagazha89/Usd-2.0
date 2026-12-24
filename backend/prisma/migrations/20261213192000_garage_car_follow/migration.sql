CREATE TABLE "GarageCarFollow" (
  "userId" TEXT NOT NULL,
  "carId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GarageCarFollow_pkey" PRIMARY KEY ("userId", "carId"),
  CONSTRAINT "GarageCarFollow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "GarageCarFollow_carId_fkey" FOREIGN KEY ("carId") REFERENCES "Car"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "GarageCarFollow_carId_idx" ON "GarageCarFollow"("carId");
