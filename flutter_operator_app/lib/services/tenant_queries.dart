import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:shared_preferences/shared_preferences.dart';

class TenantQueries {
  static String _cachedAdminId = '';

  static Future<void> setAdminId(String adminId) async {
    _cachedAdminId = adminId.trim();
  }

  static Future<String> loadAdminId() async {
    if (_cachedAdminId.isNotEmpty) return _cachedAdminId;
    final prefs = await SharedPreferences.getInstance();
    final saved = (prefs.getString('admin_id') ?? '').trim();
    if (saved.isNotEmpty) {
      _cachedAdminId = saved;
      return saved;
    }
    return FirebaseAuth.instance.currentUser?.uid ?? '';
  }

  static String resolveAdminId([String? explicitAdminId]) {
    if (explicitAdminId != null && explicitAdminId.trim().isNotEmpty) {
      return explicitAdminId.trim();
    }
    if (_cachedAdminId.isNotEmpty) return _cachedAdminId;
    return FirebaseAuth.instance.currentUser?.uid ?? '';
  }

  static Stream<QuerySnapshot> customersStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('customers')
        .where('adminId', isEqualTo: id)
        .snapshots();
  }

  static Future<QuerySnapshot> customersGet([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('customers')
        .where('adminId', isEqualTo: id)
        .get();
  }

  static Stream<QuerySnapshot> paymentsStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('payments')
        .where('adminId', isEqualTo: id)
        .snapshots();
  }

  static Stream<QuerySnapshot> rechargesStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('recharges')
        .where('adminId', isEqualTo: id)
        .snapshots();
  }

  static Stream<QuerySnapshot> complaintsStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('complaints')
        .where('adminId', isEqualTo: id)
        .snapshots();
  }

  static Stream<QuerySnapshot> packagesStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('packages')
        .where('operatorUid', isEqualTo: id)
        .snapshots();
  }

  static Future<QuerySnapshot> packagesGet([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('packages')
        .where('operatorUid', isEqualTo: id)
        .get();
  }

  static Stream<QuerySnapshot> areasStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('areas')
        .where('operatorUid', isEqualTo: id)
        .snapshots();
  }

  static Future<QuerySnapshot> areasGet([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('areas')
        .where('operatorUid', isEqualTo: id)
        .get();
  }

  static Stream<QuerySnapshot> fiberBoxesStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('fiber_boxes')
        .where('operatorUid', isEqualTo: id)
        .snapshots();
  }

  static Stream<QuerySnapshot> wdmPortsStream([String? adminId]) {
    final id = resolveAdminId(adminId);
    return FirebaseFirestore.instance
        .collection('wdm_ports')
        .where('operatorUid', isEqualTo: id)
        .snapshots();
  }
}
