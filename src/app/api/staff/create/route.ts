import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";
import { logSystemEvent } from "@/lib/system-logger";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const headers = buildCorsHeaders(req);
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    const body = await req.json();
    const staffName = String(body?.staffName || "").trim();
    const mobileNumber = String(body?.mobileNumber || "").trim();
    const area = Array.isArray(body?.area) ? body.area.map((a: unknown) => String(a)) : [];
    const role = String(body?.role || "").trim();
    const commission = body?.commission !== undefined ? String(body.commission) : "0";
    const enrollmentCommission = Number(body?.enrollmentCommission ?? 0) || 0;
    const collectionLimit = Number(body?.collectionLimit ?? 0) || 0;
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");

    if (!staffName || mobileNumber.length < 10 || !role || !email || password.length < 6) {
      return NextResponse.json(
        { error: "Staff name, 10-digit mobile, role, email, and a 6+ character password are required." },
        { status: 400, headers }
      );
    }

    if (role.toLowerCase() === "superadmin" || role.toLowerCase() === "super admin") {
      return NextResponse.json(
        { error: "Cannot assign SuperAdmin role from staff provisioning." },
        { status: 403, headers }
      );
    }

    const adminDb = getAdminDb();
    const existingStaff = await adminDb
      .collection("staff")
      .where("email", "==", email)
      .limit(1)
      .get();

    if (!existingStaff.empty) {
      return NextResponse.json(
        { error: "A staff member with this email already exists." },
        { status: 409, headers }
      );
    }

    const adminAuth = getAdminAuth();
    let createdUserUid = "";
    try {
      const userRecord = await adminAuth.createUser({
        email,
        password,
        displayName: staffName,
      });
      createdUserUid = userRecord.uid;
    } catch (authErr: any) {
      if (authErr?.code === "auth/email-already-exists") {
        return NextResponse.json(
          { error: "This email address is already in use by another account." },
          { status: 409, headers }
        );
      }
      throw authErr;
    }

    // Atomic batch write with Auth rollback if Firestore persistence fails
    try {
      const staffRef = adminDb.collection("staff").doc();
      const userRef = adminDb.collection("users").doc(createdUserUid);
      const now = AdminTimestamp.now();

      const batch = adminDb.batch();
      batch.set(staffRef, {
        uid: createdUserUid,
        name: staffName,
        mobile: mobileNumber,
        area,
        role,
        commission,
        enrollmentCommission,
        collectionLimit,
        status: "active",
        email,
        adminId: auth.adminId,
        createdAt: now,
      });
      batch.set(userRef, {
        uid: createdUserUid,
        name: staffName,
        mobile: mobileNumber,
        email,
        role,
        adminId: auth.adminId,
        status: "active",
        createdAt: now,
      });
      await batch.commit();

      return NextResponse.json(
        { success: true, uid: createdUserUid, staffDocId: staffRef.id },
        { status: 201, headers }
      );
    } catch (dbErr) {
      await adminAuth.deleteUser(createdUserUid).catch(() => {});
      throw dbErr;
    }
  } catch (err: any) {
    await logSystemEvent({
      level: "error",
      category: "system",
      source: "/api/staff/create",
      message: err?.message || "Failed to provision staff operator.",
    });
    return NextResponse.json(
      { error: err?.message || "Failed to add staff operator." },
      { status: 500, headers }
    );
  }
}
