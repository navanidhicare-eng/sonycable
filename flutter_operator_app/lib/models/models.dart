import 'package:cloud_firestore/cloud_firestore.dart';

class OperatorModel {
  final String id;
  final String uid;
  final String name;
  final String email;
  final String mobile;
  final String role;
  final String adminId;
  final List<String> areas;
  final String status;
  final String businessName;
  final String helpline;

  OperatorModel({
    required this.id,
    required this.uid,
    required this.name,
    required this.email,
    required this.mobile,
    required this.role,
    required this.adminId,
    required this.areas,
    required this.status,
    required this.businessName,
    required this.helpline,
  });

  factory OperatorModel.fromFirestore(DocumentSnapshot doc) {
    final data = (doc.data() as Map<String, dynamic>?) ?? {};
    final rawName = (data['name'] ?? '').toString().trim();
    final rawMobile = (data['mobile'] ?? data['helpline'] ?? '').toString().trim();
    final customBusiness = (data['businessName'] ?? data['networkName'] ?? '').toString().trim();

    final resolvedBusiness = customBusiness.isNotEmpty
        ? customBusiness
        : (rawName.toLowerCase() == 'prasad'
            ? 'Sony Cable Network'
            : (rawName.isNotEmpty ? '$rawName Cable Network' : 'Sony Cable Network'));

    final resolvedHelpline = rawMobile.isNotEmpty ? rawMobile : '9010737882';

    return OperatorModel(
      id: doc.id,
      uid: data['uid'] ?? '',
      name: rawName,
      email: data['email'] ?? '',
      mobile: rawMobile,
      role: data['role'] ?? 'Cable Operator',
      adminId: data['adminId'] ?? data['userId'] ?? '',
      areas: (data['area'] is List)
          ? List<String>.from(data['area'])
          : [],
      status: data['status'] ?? 'active',
      businessName: resolvedBusiness,
      helpline: resolvedHelpline,
    );
  }
}

class CablePackage {
  final String id;
  final String name;
  final double price; // Customer Retail Price
  final double msoAmount; // MSO Wholesale Cost (Operator Expense)
  final int durationDays;
  final double? threeMonthPrice;
  final double? sixMonthPrice;
  final double? twelveMonthPrice;
  final String? type;
  final String? operatorUid;
  final List<Map<String, dynamic>> nxtPlans;

  CablePackage({
    required this.id,
    required this.name,
    required this.price,
    this.msoAmount = 0.0,
    this.durationDays = 30,
    this.threeMonthPrice,
    this.sixMonthPrice,
    this.twelveMonthPrice,
    this.type,
    this.operatorUid,
    this.nxtPlans = const [],
  });

  bool get hasNxtPlans => nxtPlans.isNotEmpty;

  List<String> get nxtPlanIds => nxtPlans
      .map((p) => p['planid']?.toString() ?? '')
      .where((id) => id.isNotEmpty)
      .toList();

  /// Effective MSO cost configured on the package (0 if not set, never hardcoded).
  double get effectiveMsoAmount => msoAmount > 0 ? msoAmount : 0.0;

  /// Expected profit per recharge
  double get profitMargin => price - effectiveMsoAmount;

  factory CablePackage.fromFirestore(DocumentSnapshot doc) {
    final data = (doc.data() as Map<String, dynamic>?) ?? {};

    double parseDouble(dynamic val) {
      if (val == null) return 0.0;
      if (val is num) return val.toDouble();
      if (val is String) return double.tryParse(val) ?? 0.0;
      return 0.0;
    }

    // Support Next.js/Firestore fields ('packageName', 'packageAmount') and Flutter legacy ('name', 'price')
    final name = (data['packageName'] ?? data['name'] ?? 'Standard Package').toString();
    final price = parseDouble(data['packageAmount'] ?? data['price'] ?? data['amount']);
    final mso = parseDouble(data['msoAmount'] ?? data['msoCost'] ?? data['operatorCost']);
    final p3 = parseDouble(data['threeMonthAmount']);
    final p6 = parseDouble(data['sixMonthAmount']);
    final p12 = parseDouble(data['twelveMonthAmount']);
    final rawNxt = data['nxtPlans'];
    final parsedNxtPlans = rawNxt is List
        ? rawNxt
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList()
        : <Map<String, dynamic>>[];

    return CablePackage(
      id: doc.id,
      name: name,
      price: price > 0 ? price : 250.0,
      msoAmount: mso,
      durationDays: data['durationDays'] is int ? data['durationDays'] : 30,
      threeMonthPrice: p3 > 0 ? p3 : null,
      sixMonthPrice: p6 > 0 ? p6 : null,
      twelveMonthPrice: p12 > 0 ? p12 : null,
      type: data['type']?.toString(),
      operatorUid: data['operatorUid']?.toString(),
      nxtPlans: parsedNxtPlans,
    );
  }
}

class RechargeRecord {
  final String id;
  final String customerId;
  final String customerName;
  final String packageName;
  final String packageId;
  final double amount; // Billed to Customer
  final double msoCost; // Expense paid to MSO
  final double profit; // Customer amount - MSO Cost
  final int months;
  final DateTime rechargeDate;
  final String rechargedBy;
  final String adminId;

  RechargeRecord({
    required this.id,
    required this.customerId,
    required this.customerName,
    required this.packageName,
    required this.packageId,
    required this.amount,
    required this.msoCost,
    required this.profit,
    required this.months,
    required this.rechargeDate,
    required this.rechargedBy,
    required this.adminId,
  });

  factory RechargeRecord.fromFirestore(DocumentSnapshot doc, {Map<String, CablePackage>? packageMap}) {
    final data = (doc.data() as Map<String, dynamic>?) ?? {};

    double parseDouble(dynamic val) {
      if (val == null) return 0.0;
      if (val is num) return val.toDouble();
      if (val is String) return double.tryParse(val) ?? 0.0;
      return 0.0;
    }

    DateTime parseDate(dynamic val) {
      if (val is Timestamp) return val.toDate();
      if (val is String) return DateTime.tryParse(val) ?? DateTime.now();
      return DateTime.now();
    }

    final amount = parseDouble(data['amount']);
    final packageId = data['packageId']?.toString() ?? '';
    final months = (data['months'] is int) ? (data['months'] as int) : 1;

    // Determine MSO cost:
    // 1. Explicitly recorded in transaction
    // 2. Or from package definition
    double mso = parseDouble(data['msoCost'] ?? data['msoAmount']);
    if (mso <= 0 && packageMap != null && packageMap.containsKey(packageId)) {
      mso = packageMap[packageId]!.effectiveMsoAmount * months;
    }

    return RechargeRecord(
      id: doc.id,
      customerId: data['customerId']?.toString() ?? '',
      customerName: data['customerName']?.toString() ?? 'Customer',
      packageName: data['packageName']?.toString() ?? 'Standard Pack',
      packageId: packageId,
      amount: amount,
      msoCost: mso,
      profit: amount - mso,
      months: months,
      rechargeDate: parseDate(data['rechargeDate'] ?? data['createdAt']),
      rechargedBy: data['rechargedBy']?.toString() ?? '',
      adminId: data['adminId']?.toString() ?? '',
    );
  }
}

class ComplaintModel {
  final String id;
  final String ticketNumber;
  final String customerId;
  final String customerName;
  final String customerMobile;
  final String? customerAddress;
  final String complaintText;
  final String status;
  final DateTime createdAt;
  final String adminId;

  ComplaintModel({
    required this.id,
    required this.ticketNumber,
    required this.customerId,
    required this.customerName,
    required this.customerMobile,
    this.customerAddress,
    required this.complaintText,
    required this.status,
    required this.createdAt,
    required this.adminId,
  });

  factory ComplaintModel.fromFirestore(DocumentSnapshot doc) {
    final data = (doc.data() as Map<String, dynamic>?) ?? {};
    DateTime parseDate(dynamic val) {
      if (val is Timestamp) return val.toDate();
      if (val is String) return DateTime.tryParse(val) ?? DateTime.now();
      return DateTime.now();
    }
    final rawTicket = data['ticketNumber'] ?? data['complaintNumber'];
    String cleanTicket;
    if (rawTicket != null && rawTicket.toString().trim().isNotEmpty) {
      cleanTicket = rawTicket.toString().trim();
    } else {
      final cust = (data['customerDisplayId'] ?? data['customerId'] ?? '').toString().replaceAll(RegExp(r'[^a-zA-Z0-9]'), '');
      if (cust.isNotEmpty && cust.length <= 8) {
        cleanTicket = "CMP-$cust";
      } else {
        final idPart = doc.id.length > 6 ? doc.id.substring(doc.id.length - 6) : doc.id;
        cleanTicket = "CMP-${idPart.toUpperCase()}";
      }
    }

    return ComplaintModel(
      id: doc.id,
      ticketNumber: cleanTicket,
      customerId: data['customerDisplayId'] ?? data['customerId'] ?? '',
      customerName: data['customerName'] ?? 'Customer',
      customerMobile: data['customerMobile'] ?? data['mobile'] ?? '',
      customerAddress: data['customerAddress'] ?? data['address'] ?? data['area'],
      complaintText: data['complaint'] ?? data['complaintText'] ?? data['issue'] ?? '',
      status: data['status'] ?? 'Pending',
      createdAt: parseDate(data['createdAt']),
      adminId: data['adminId'] ?? data['userId'] ?? '',
    );
  }
}

class PaymentModel {
  final String id;
  final String customerId;
  final String customerName;
  final double amount;
  final String method;
  final String collectedBy;
  final DateTime collectionDate;
  final String adminId;

  PaymentModel({
    required this.id,
    required this.customerId,
    required this.customerName,
    required this.amount,
    required this.method,
    required this.collectedBy,
    required this.collectionDate,
    required this.adminId,
  });

  factory PaymentModel.fromFirestore(DocumentSnapshot doc) {
    final data = (doc.data() as Map<String, dynamic>?) ?? {};
    double parseDouble(dynamic val) {
      if (val == null) return 0.0;
      if (val is num) return val.toDouble();
      if (val is String) return double.tryParse(val) ?? 0.0;
      return 0.0;
    }
    DateTime parseDate(dynamic val) {
      if (val is Timestamp) return val.toDate();
      if (val is String) return DateTime.tryParse(val) ?? DateTime.now();
      return DateTime.now();
    }
    return PaymentModel(
      id: doc.id,
      customerId: data['customerId'] ?? '',
      customerName: data['customerName'] ?? '',
      amount: parseDouble(data['amount']),
      method: data['method'] ?? 'Cash',
      collectedBy: data['collectedBy'] ?? '',
      collectionDate: parseDate(data['collectionDate']),
      adminId: data['adminId'] ?? '',
    );
  }
}
