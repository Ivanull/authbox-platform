-- CreateTable
CREATE TABLE "TotpAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'SHA1',
    "digits" INTEGER NOT NULL DEFAULT 6,
    "period" INTEGER NOT NULL DEFAULT 30,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TotpAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TotpAccount_userId_idx" ON "TotpAccount"("userId");

-- CreateIndex
CREATE INDEX "TotpAccount_tenantId_userId_idx" ON "TotpAccount"("tenantId", "userId");

-- AddForeignKey
ALTER TABLE "TotpAccount" ADD CONSTRAINT "TotpAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TotpAccount" ADD CONSTRAINT "TotpAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
