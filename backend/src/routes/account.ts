import { Router } from "express";
import { getAuth } from "@clerk/express";
import { prisma } from "../prisma";

const router = Router();

router.get("/role", async (req, res) => {
  try {
    const { userId: clerkId } = getAuth(req);
    if (!clerkId) return res.status(401).json({ error: "Non autenticato" });
    const user = await prisma.user.findUnique({
      where: { clerkId },
      select: {
        dealerProfile: { select: { id: true } },
        inspectorProfile: { select: { id: true } },
        transporterProfile: { select: { id: true } },
        accountStatus: true,
      },
    });
    const role = user?.dealerProfile ? "CONCESSIONARIO"
      : user?.inspectorProfile ? "PERIZIATORE"
        : user?.transporterProfile ? "TRASPORTATORE" : "USER";
    return res.json({ role, accountStatus: user?.accountStatus ?? "ACTIVE" });
  } catch (error) {
    console.error("GET /api/account/role error:", error);
    return res.status(500).json({ error: "Impossibile leggere il profilo account." });
  }
});

export default router;
