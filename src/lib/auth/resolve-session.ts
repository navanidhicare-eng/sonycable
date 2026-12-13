import { User } from "firebase/auth";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";

export interface ResolvedUserSession {
  userRole: string;
  shopName: string;
  userStatus: string;
  adminId: string;
  destination: string;
}

/**
 * Resolves a Firebase-authenticated user's role, tenant adminId, business name,
 * and account status from Firestore without hardcoded admin emails.
 */
export async function resolveUserSession(
  user: User,
  fallback?: { role?: string | null; shopName?: string | null; status?: string | null }
): Promise<ResolvedUserSession> {
  // 1. Primary lookup: users/{uid} (Admin, SuperAdmin, or Tenant Owner)
  const userSnap = await getDoc(doc(db, "users", user.uid));
  if (userSnap.exists()) {
    const uData = userSnap.data();
    const role = (uData.role || "Admin").toString();
    const adminId = (uData.adminId || user.uid).toString();
    const status = (uData.status || "active").toString();
    let shopName = (uData.businessName || uData.name || "").toString().trim();

    if (!shopName) {
      const tenantSnap = await getDoc(doc(db, "tenants", adminId));
      if (tenantSnap.exists()) {
        shopName = (tenantSnap.data().businessName || "").toString().trim();
      }
    }

    return {
      userRole: role,
      shopName: shopName || "CableKhata",
      userStatus: status,
      adminId,
      destination: "/dashboard",
    };
  }

  // 2. Staff / Operator lookup
  let staffSnap = await getDocs(query(collection(db, "staff"), where("uid", "==", user.uid)));
  if (staffSnap.empty && user.email) {
    staffSnap = await getDocs(query(collection(db, "staff"), where("email", "==", user.email)));
  }
  if (!staffSnap.empty) {
    const sData = staffSnap.docs[0].data();
    return {
      userRole: (sData.role || "Staff").toString(),
      shopName: (sData.name || "Staff Member").toString(),
      userStatus: (sData.status || "active").toString(),
      adminId: (sData.adminId || user.uid).toString(),
      destination: "/dashboard",
    };
  }

  // 3. DishTV Dealer lookup
  let dealerSnap = await getDocs(
    query(collection(db, "dishtv_dealers"), where("uid", "==", user.uid))
  );
  if (dealerSnap.empty && user.email) {
    dealerSnap = await getDocs(
      query(collection(db, "dishtv_dealers"), where("formattedEmail", "==", user.email))
    );
  }
  if (!dealerSnap.empty) {
    const dData = dealerSnap.docs[0].data();
    if (dData.status === "Inactive") {
      throw new Error("auth/account-inactive");
    }
    return {
      userRole: "Dealer",
      shopName: (dData.dealerName || "Dealer").toString(),
      userStatus: "active",
      adminId: user.uid,
      destination: "/dashboard",
    };
  }

  // 4. DishTV Retailer lookup
  let retailerSnap = await getDocs(
    query(collection(db, "dishtv_retailers"), where("uid", "==", user.uid))
  );
  if (retailerSnap.empty && user.email) {
    retailerSnap = await getDocs(
      query(collection(db, "dishtv_retailers"), where("formattedEmail", "==", user.email))
    );
  }
  if (!retailerSnap.empty) {
    const rData = retailerSnap.docs[0].data();
    if (rData.status === "Inactive") {
      throw new Error("auth/account-inactive");
    }
    return {
      userRole: "Retailer",
      shopName: (rData.retailerName || rData.contactPerson || "Retailer").toString(),
      userStatus: "active",
      adminId: user.uid,
      destination: "/dashboard",
    };
  }

  // 5. Block legacy @sonycable.local customer Firebase Auth accounts without operator/staff profile
  if (user.email?.toLowerCase().endsWith("@sonycable.local")) {
    throw new Error("auth/unauthorized-user");
  }

  // 6. Safe fallback for valid Firebase Auth users
  return {
    userRole: fallback?.role || "Staff",
    shopName:
      fallback?.shopName ||
      user.displayName ||
      user.email?.split("@")[0] ||
      "CableKhata",
    userStatus: fallback?.status || "active",
    adminId: user.uid,
    destination: "/dashboard",
  };
}
