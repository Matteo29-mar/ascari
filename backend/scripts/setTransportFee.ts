import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const value = Number(process.argv[2]);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("Uso: npx ts-node scripts/setTransportFee.ts 150");
  }

  const fee = Math.round(value);
  const setting = await prisma.platformSetting.upsert({
    where: { key: "TRANSPORT_FEE_EUR" },
    create: { key: "TRANSPORT_FEE_EUR", value: String(fee) },
    update: { value: String(fee) },
  });

  console.log(`Tariffa trasporto ASCARI aggiornata a ${setting.value} EUR`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
