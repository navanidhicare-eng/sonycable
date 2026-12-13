import { getAdminDb } from "@/lib/firebase-admin";
import { buildSaasPlansConfig, SaasPlansConfig } from "./saas-plans";

export async function fetchLiveSaasPlansServer(): Promise<SaasPlansConfig> {
  try {
    const snap = await getAdminDb().collection("app_config").doc("saas_plans").get();
    if (snap.exists) {
      return buildSaasPlansConfig(snap.data());
    }
  } catch {
    // Fall back to defaults cleanly
  }
  return buildSaasPlansConfig();
}
