import { useEffect, useState } from "react";
import { useAuth, useUser } from "@clerk/clerk-react";
import { http } from "../api";

export function useRole() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  const [role, setRole] = useState("USER");
  const [accountStatus, setAccountStatus] = useState("ACTIVE");
  const [roleResolved, setRoleResolved] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    if (!user) {
      setRole("USER");
      setAccountStatus("ACTIVE");
      setRoleResolved(true);
      return;
    }
    let cancelled = false;
    setRoleResolved(false);
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Token mancante");
        const { data } = await http.get("/account/role", { headers: { Authorization: `Bearer ${token}` } });
        if (cancelled) return;
        const resolvedRole = typeof data?.role === "string" ? data.role : "USER";
        setRole(resolvedRole);
        setAccountStatus(data?.accountStatus || "ACTIVE");
        setRoleResolved(true);
        if (user.unsafeMetadata?.role !== resolvedRole) {
          await user.update({ unsafeMetadata: { ...(user.unsafeMetadata || {}), role: resolvedRole } });
        }
      } catch (error) {
        if (cancelled) return;
        console.error("Impossibile sincronizzare ruolo account:", error);
        const metadataRole = String(user.unsafeMetadata?.role || "USER");
        setRole(metadataRole);
        setRoleResolved(true);
      }
    })();
    return () => { cancelled = true; };
  }, [getToken, isLoaded, user?.id, user?.unsafeMetadata?.role]);

  return { role, accountStatus, isLoaded: isLoaded && roleResolved };
}
