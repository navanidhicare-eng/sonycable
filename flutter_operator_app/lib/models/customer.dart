import 'package:cloud_firestore/cloud_firestore.dart';

class Customer {
  final String id;
  final String name;
  final String mobile;
  final String customerId;
  final String? stbId;
  final String? gtplId;
  final String area;
  final double balanceAmount;
  final DateTime? expiryDate;
  final DateTime? lastRechargeDate;
  final String adminId;
  final String? packageName;
  final String? customerType;
  final double? opticalPower;
  final DateTime? opticalPowerDate;
  final String? opticalPowerUpdatedBy;
  final String? opticalPowerRemarks;
  final String? fiberBoxId;
  final String? fiberBoxName;
  final int? fiberPortIndex;
  final String? district;
  final String? mandal;
  final String? village;
  final String? landmark;
  final String? openingDueNote;

  Customer({
    required this.id,
    required this.name,
    required this.mobile,
    required this.customerId,
    this.stbId,
    this.gtplId,
    required this.area,
    required this.balanceAmount,
    this.expiryDate,
    this.lastRechargeDate,
    required this.adminId,
    this.packageName,
    this.customerType,
    this.opticalPower,
    this.opticalPowerDate,
    this.opticalPowerUpdatedBy,
    this.opticalPowerRemarks,
    this.fiberBoxId,
    this.fiberBoxName,
    this.fiberPortIndex,
    this.district,
    this.mandal,
    this.village,
    this.landmark,
    this.openingDueNote,
  });

  factory Customer.fromFirestore(DocumentSnapshot doc) {
    final data = (doc.data() as Map<String, dynamic>?) ?? {};

    DateTime? parseDate(dynamic field) {
      if (field == null) return null;
      if (field is Timestamp) return field.toDate();
      if (field is String) return DateTime.tryParse(field);
      return null;
    }

    double parseDouble(dynamic field) {
      if (field == null) return 0.0;
      if (field is num) return field.toDouble();
      if (field is String) return double.tryParse(field) ?? 0.0;
      return 0.0;
    }

    double? parseNullableDouble(dynamic field) {
      if (field == null) return null;
      if (field is num) return field.toDouble();
      if (field is String) return double.tryParse(field);
      return null;
    }

    return Customer(
      id: doc.id,
      name: data['name'] ?? 'Unnamed',
      mobile: data['mobile'] ?? '',
      customerId: data['customerId'] ?? data['stbId'] ?? doc.id,
      stbId: data['stbId'],
      gtplId: data['gtplId'],
      area: data['area'] ?? '',
      balanceAmount: parseDouble(data['balanceAmount']),
      expiryDate: parseDate(data['expiryDate']),
      lastRechargeDate: parseDate(data['lastRechargeDate']),
      adminId: data['adminId'] ?? data['userId'] ?? '',
      packageName: data['packageName']?.toString() ?? data['plan']?.toString(),
      customerType: data['customerType']?.toString() ?? data['connectionType']?.toString(),
      opticalPower: parseNullableDouble(data['opticalPower']),
      opticalPowerDate: parseDate(data['opticalPowerDate']),
      opticalPowerUpdatedBy: data['opticalPowerUpdatedBy']?.toString(),
      opticalPowerRemarks: data['opticalPowerRemarks']?.toString(),
      fiberBoxId: data['fiberBoxId']?.toString(),
      fiberBoxName: data['fiberBoxName']?.toString(),
      fiberPortIndex: (data['fiberPortIndex'] as num?)?.toInt(),
      district: data['district']?.toString(),
      mandal: data['mandal']?.toString(),
      village: data['village']?.toString(),
      landmark: data['landmark']?.toString(),
      openingDueNote: data['openingDueNote']?.toString(),
    );
  }

  /// Scale:
  /// >= -6.0 dBm -> Good / Normal (Green)
  /// >= -10.0 dBm -> Warning / Low (Orange)
  /// < -10.0 dBm (e.g. -11, -12, -15) -> Critical / Loss (Red)
  String? get opticalPowerStatus {
    if (opticalPower == null) return null;
    if (opticalPower! >= -6.0) return 'Good';
    if (opticalPower! >= -10.0) return 'Low';
    return 'Critical';
  }

  bool get isInternetCustomer {
    final type = (customerType ?? '').toUpperCase();
    final pkg = (packageName ?? '').toLowerCase();
    if (type.contains('INTERNET') || type.contains('BROADBAND') || type.contains('FIBER')) {
      return true;
    }
    if (pkg.contains('internet') || pkg.contains('broadband') || pkg.contains('fiber') || pkg.contains('mbps') || pkg.contains('wifi')) {
      return true;
    }
    return false;
  }

  bool get isDthCustomer {
    final type = (customerType ?? '').toUpperCase();
    final areaLower = area.toLowerCase();
    final idUpper = customerId.toUpperCase();
    return type.contains('DTH') ||
        type.contains('DISH') ||
        areaLower.contains('dish') ||
        areaLower.contains('dth') ||
        RegExp(r'^D\d+').hasMatch(idUpper) ||
        (district ?? '').trim().isNotEmpty ||
        (mandal ?? '').trim().isNotEmpty ||
        (village ?? '').trim().isNotEmpty;
  }

  String get dthLocationSummary {
    return [village, mandal, district]
        .where((part) => part != null && part.trim().isNotEmpty)
        .map((part) => part!.trim())
        .join(', ');
  }

  String get displayId {
    if (customerId.isNotEmpty) return customerId;
    if (stbId != null && stbId!.isNotEmpty) return stbId!;
    return id;
  }
}

class CustomerSearchHelper {
  /// Intelligently filters and ranks customers by relevance.
  /// 
  /// Priority order:
  /// 1. Exact numeric or string Customer ID match (e.g. typing "21" matches ID "21", "021", "0021") -> TOP PRIORITY
  /// 2. Customer ID starts with query (e.g. "21" matches "215", "210")
  /// 3. Exact mobile or STB match
  /// 4. Customer Name starts with query or word in name starts with query
  /// 5. Mobile number or STB starts with query
  /// 6. Customer ID contains query anywhere (e.g. ID "721")
  /// 7. Substring in mobile or STB: ONLY checked if query is at least 4 digits
  ///    (prevents random 1-3 digit queries from matching the middle of 16-digit STBs or 10-digit phones).
  static List<Customer> filterAndRank(List<Customer> list, String rawQuery) {
    final query = rawQuery.trim().toLowerCase();
    if (query.isEmpty) return list;

    final isNumeric = int.tryParse(query) != null;
    final int? queryNum = int.tryParse(query);

    final scored = <_ScoredCustomer>[];

    for (final c in list) {
      final score = _calculateScore(c, query, isNumeric, queryNum);
      if (score > 0) {
        scored.add(_ScoredCustomer(c, score));
      }
    }

    scored.sort((a, b) {
      // 1. Higher relevance score first
      final scoreCmp = b.score.compareTo(a.score);
      if (scoreCmp != 0) return scoreCmp;

      // 2. Tie-breaker for numeric searches: sort by numeric ID ascending
      if (isNumeric) {
        final aNum = int.tryParse(a.customer.customerId) ?? 999999;
        final bNum = int.tryParse(b.customer.customerId) ?? 999999;
        final numCmp = aNum.compareTo(bNum);
        if (numCmp != 0) return numCmp;
      }

      // 3. Default tie-breaker: alphabetical by customer name
      return a.customer.name.trim().toLowerCase().compareTo(b.customer.name.trim().toLowerCase());
    });

    return scored.map((s) => s.customer).toList();
  }

  static int _calculateScore(Customer c, String q, bool isNumeric, int? queryNum) {
    int score = 0;

    final cIdLower = c.customerId.trim().toLowerCase();
    final dIdLower = c.displayId.trim().toLowerCase();
    final nameLower = c.name.trim().toLowerCase();
    final mobile = c.mobile.trim();
    final stb = (c.stbId ?? '').trim().toLowerCase();
    final areaLower = c.area.trim().toLowerCase();

    final cIdNum = int.tryParse(cIdLower);

    // 1. EXACT ID MATCH (e.g. typing "21" matches ID "21", "021", "0021")
    if (cIdLower == q || dIdLower == q) {
      score += 10000;
    } else if (isNumeric && queryNum != null && cIdNum != null && cIdNum == queryNum) {
      score += 10000;
    }

    // 2. ID STARTS WITH QUERY (e.g. "21" matches "215", "210")
    else if (cIdLower.startsWith(q) || dIdLower.startsWith(q)) {
      score += 5000;
    } else if (isNumeric && queryNum != null && cIdNum != null && cIdNum.toString().startsWith(queryNum.toString())) {
      score += 4800;
    }

    // 3. ID CONTAINS QUERY ANYWHERE (e.g. "21" in "121", "721")
    else if (cIdLower.contains(q) || dIdLower.contains(q)) {
      score += 2000;
    }

    // 4. EXACT PHONE OR STB MATCH
    if (mobile == q) {
      score += 8000;
    } else if (stb.isNotEmpty && stb == q) {
      score += 8000;
    }

    // 5. PHONE STARTS WITH QUERY
    else if (mobile.startsWith(q)) {
      score += 3000;
    }

    // 6. STB STARTS WITH QUERY
    else if (stb.isNotEmpty && stb.startsWith(q)) {
      score += 2500;
    }

    // 7. NAME MATCHES
    if (nameLower == q) {
      score += 7000;
    } else if (nameLower.startsWith(q)) {
      score += 4000;
    } else {
      // Check individual words in name (e.g. "Satyam" in "Gorli Satyam Naidu")
      final words = nameLower.split(RegExp(r'\s+'));
      if (words.any((w) => w.startsWith(q))) {
        score += 3500;
      } else if (nameLower.contains(q)) {
        score += 1500;
      }
    }

    // 8. AREA MATCHES
    if (areaLower == q) {
      score += 1000;
    } else if (areaLower.startsWith(q)) {
      score += 600;
    } else if (areaLower.contains(q)) {
      score += 300;
    }

    // 9. SUBSTRING IN PHONE OR STB
    // (Only matched when query has at least 4 digits to prevent false positives like "21" in 16-digit STBs)
    if (q.length >= 4) {
      if (mobile.endsWith(q)) {
        score += 800; // Last 4+ digits of phone
      } else if (mobile.contains(q)) {
        score += 200;
      }

      if (stb.isNotEmpty) {
        if (stb.endsWith(q)) {
          score += 700; // Last 4+ digits of STB
        } else if (stb.contains(q)) {
          score += 150;
        }
      }
    }

    return score;
  }
}

class _ScoredCustomer {
  final Customer customer;
  final int score;
  _ScoredCustomer(this.customer, this.score);
}
