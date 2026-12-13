import 'dart:async';
import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../firebase_options.dart';
import '../models/models.dart';
import 'nxt_digital_service.dart';
import 'sms_service.dart';
import 'tenant_queries.dart';
import 'whatsapp_service.dart';

class TenantSubscription {
  final String plan;
  final String status;
  final DateTime? expiresAt;
  final String businessName;

  const TenantSubscription({
    required this.plan,
    required this.status,
    required this.expiresAt,
    required this.businessName,
  });

  bool get isExpired =>
      expiresAt != null && expiresAt!.isBefore(DateTime.now());

  bool get isSuspended => status == 'suspended';

  bool get isBlocked =>
      isSuspended || status == 'expired' || isExpired;

  int get daysRemaining {
    if (expiresAt == null) return 999;
    final diff = expiresAt!.difference(DateTime.now()).inDays;
    return diff < 0 ? 0 : diff;
  }
}

class AuthService extends ChangeNotifier {
  final FirebaseAuth _auth = FirebaseAuth.instance;
  final FirebaseFirestore _firestore = FirebaseFirestore.instance;

  bool _isRegistering = false;

  User? get currentUser => _isRegistering ? null : _auth.currentUser;
  OperatorModel? _currentOperator;
  OperatorModel? get currentOperator => _currentOperator;

  TenantSubscription? _subscription;
  TenantSubscription? get subscription => _subscription;

  bool _isLoading = true;
  bool get isLoading => _isLoading;

  Future<String?> sendPasswordReset(String email) async {
    try {
      await _auth.sendPasswordResetEmail(email: email.trim());
      return null;
    } on FirebaseAuthException catch (e) {
      return e.message ?? "Could not send password reset email.";
    } catch (e) {
      return e.toString();
    }
  }

  AuthService() {
    _init();
  }

  Future<void> _init() async {
    // Failsafe timer: Maximum 3 seconds for initial launch so app NEVER buffers infinitely
    Timer(const Duration(seconds: 3), () {
      if (_isLoading) {
        _isLoading = false;
        notifyListeners();
      }
    });

    _auth.authStateChanges().listen((user) async {
      if (_isRegistering) return;
      if (user != null) {
        try {
          await fetchOperatorProfile(user.uid).timeout(
            const Duration(seconds: 4),
            onTimeout: () => null,
          );
        } catch (_) {}
      } else {
        _currentOperator = null;
        _subscription = null;
      }
      _isLoading = false;
      notifyListeners();
    }, onError: (err) {
      debugPrint("Auth state listener error: $err");
      _isLoading = false;
      notifyListeners();
    });
  }

  Future<OperatorModel?> fetchOperatorProfile(String uid) async {
    try {
      final snap = await _firestore
          .collection('staff')
          .where('uid', isEqualTo: uid)
          .limit(1)
          .get()
          .timeout(const Duration(seconds: 4));

      if (snap.docs.isNotEmpty) {
        final staffOp = OperatorModel.fromFirestore(snap.docs.first);
        final effectiveAdminId = staffOp.adminId.trim().isNotEmpty ? staffOp.adminId.trim() : uid;
        _currentOperator = OperatorModel(
          id: staffOp.id,
          uid: staffOp.uid,
          name: staffOp.name,
          email: staffOp.email,
          mobile: staffOp.mobile,
          role: staffOp.role,
          adminId: effectiveAdminId,
          areas: staffOp.areas,
          status: staffOp.status,
          businessName: staffOp.businessName,
          helpline: staffOp.helpline,
        );
        await TenantQueries.setAdminId(effectiveAdminId);
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString('operator_name', _currentOperator!.name);
        await prefs.setString('operator_role', _currentOperator!.role);
        await prefs.setString('admin_id', _currentOperator!.adminId);
        await prefs.setString('operator_business_name', _currentOperator!.businessName);
        await prefs.setString('operator_helpline', _currentOperator!.helpline);
        await prefs.setString('operator_mobile', _currentOperator!.mobile);
        notifyListeners();
        await _loadTenantSubscription(_currentOperator!.adminId);
        return _currentOperator;
      }

      // Check users/{uid} + tenants/{uid} for Tenant Admin / Owner accounts
      final userDoc = await _firestore
          .collection('users')
          .doc(uid)
          .get()
          .timeout(const Duration(seconds: 4));
      if (userDoc.exists) {
        final uData = userDoc.data() ?? {};
        final resolvedAdminId = (uData['adminId'] ?? uid).toString().trim();
        String businessName = (uData['businessName'] ?? uData['name'] ?? '').toString().trim();
        String helpline = (uData['mobile'] ?? '').toString().trim();

        if (businessName.isEmpty || helpline.isEmpty) {
          final tenantDoc = await _firestore
              .collection('tenants')
              .doc(resolvedAdminId)
              .get()
              .timeout(const Duration(seconds: 4));
          if (tenantDoc.exists) {
            final tData = tenantDoc.data() ?? {};
            if (businessName.isEmpty) {
              businessName = (tData['businessName'] ?? '').toString().trim();
            }
            if (helpline.isEmpty) {
              helpline = (tData['helpline'] ?? tData['mobile'] ?? '').toString().trim();
            }
          }
        }

        _currentOperator = OperatorModel(
          id: uid,
          uid: uid,
          name: (uData['name'] ?? _auth.currentUser?.email?.split('@').first ?? 'Admin').toString(),
          email: (uData['email'] ?? _auth.currentUser?.email ?? '').toString(),
          mobile: helpline,
          role: (uData['role'] ?? 'Admin').toString(),
          adminId: resolvedAdminId.isNotEmpty ? resolvedAdminId : uid,
          areas: [],
          status: (uData['status'] ?? 'active').toString(),
          businessName: businessName.isNotEmpty ? businessName : 'CableKhata',
          helpline: helpline,
        );
        await TenantQueries.setAdminId(_currentOperator!.adminId);
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString('operator_name', _currentOperator!.name);
        await prefs.setString('operator_role', _currentOperator!.role);
        await prefs.setString('admin_id', _currentOperator!.adminId);
        await prefs.setString('operator_business_name', _currentOperator!.businessName);
        await prefs.setString('operator_helpline', _currentOperator!.helpline);
        await prefs.setString('operator_mobile', _currentOperator!.mobile);
        notifyListeners();
        await _loadTenantSubscription(_currentOperator!.adminId);
        return _currentOperator;
      }
    } catch (e) {
      debugPrint('Error fetching operator profile from network: $e');
    }

    // Offline / fallback cache so operator is NEVER blocked
    try {
      final prefs = await SharedPreferences.getInstance();
      final cachedName = prefs.getString('operator_name') ?? 'Operator';
      final cachedRole = prefs.getString('operator_role') ?? 'Cable Operator';
      final cachedAdmin = prefs.getString('admin_id') ?? uid;
      final cachedBusiness = prefs.getString('operator_business_name') ?? 'CableKhata';
      final cachedHelpline = prefs.getString('operator_helpline') ?? '';
      final cachedMobile = prefs.getString('operator_mobile') ?? '';
      _currentOperator = OperatorModel(
        id: uid,
        uid: uid,
        name: cachedName,
        email: _auth.currentUser?.email ?? '9010@gmail.com',
        mobile: cachedMobile,
        role: cachedRole,
        adminId: cachedAdmin,
        areas: [],
        status: 'active',
        businessName: cachedBusiness,
        helpline: cachedHelpline,
      );
      notifyListeners();
      return _currentOperator;
    } catch (_) {}

    return null;
  }

  Future<String?> login(String email, String password) async {
    NxtDigitalService.clearSessionCache();
    try {
      // Note: We intentionally do NOT set _isLoading = true here to avoid unmounting LoginScreen in main.dart.
      // LoginScreen has its own _isSubmitting button spinner.

      final credential = await _auth.signInWithEmailAndPassword(
        email: email.trim(),
        password: password.trim(),
      ).timeout(
        const Duration(seconds: 12),
        onTimeout: () => throw TimeoutException("Connection timed out. Please check your internet connection."),
      );

      final user = credential.user;
      if (user == null) return "Login failed: User not found";

      try {
        await fetchOperatorProfile(user.uid).timeout(
          const Duration(seconds: 4),
          onTimeout: () => null,
        );
      } catch (_) {}

      notifyListeners();
      return null; // success
    } on FirebaseAuthException catch (e) {
      debugPrint("FirebaseAuthException: ${e.code} - ${e.message}");
      if (e.code == 'user-not-found' || e.code == 'wrong-password' || e.code == 'invalid-credential') {
        return "Invalid Email or Password.";
      }
      if (e.code == 'network-request-failed') {
        return "Network connection failed. Please check your internet or Wi-Fi.";
      }
      return e.message ?? "Login failed. Please check credentials.";
    } on TimeoutException catch (e) {
      return e.message ?? "Connection timed out. Please try again.";
    } catch (e) {
      return "Login error: ${e.toString()}";
    }
  }

  String _resolveApiBaseUrl() {
    const definedBaseUrl = String.fromEnvironment('PUBLIC_BASE_URL');
    if (definedBaseUrl.isNotEmpty) return definedBaseUrl;
    return (DefaultFirebaseOptions.isStaging ||
            (kIsWeb && Uri.base.host == 'localhost'))
        ? 'http://localhost:9002'
        : WhatsAppService.publicBaseUrl;
  }

  /// Sends a 6-digit verification code to [email] before creating an account.
  Future<String?> sendSignupOtp({required String email}) async {
    try {
      final baseUrl = _resolveApiBaseUrl();
      final res = await http
          .post(
            Uri.parse('$baseUrl/api/auth/send-signup-otp'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'email': email.trim()}),
          )
          .timeout(const Duration(seconds: 20));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && data['success'] == true) {
        return null;
      }
      return data['error']?.toString() ?? 'Could not send verification code.';
    } catch (e) {
      debugPrint('sendSignupOtp error: $e');
      return 'Unable to send verification code. Check your internet and try again.';
    }
  }

  /// Verifies the 6-digit OTP on the server, creates the verified operator account,
  /// and signs in using the server-minted Firebase custom token.
  Future<String?> verifySignupOtpAndRegister({
    required String email,
    required String otp,
    required String ownerName,
    required String businessName,
    required String mobile,
    required String password,
    String state = '',
    String district = '',
    String mandal = '',
    String village = '',
  }) async {
    _isRegistering = true;
    try {
      final baseUrl = _resolveApiBaseUrl();
      final res = await http
          .post(
            Uri.parse('$baseUrl/api/auth/verify-signup-otp'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'email': email.trim(),
              'otp': otp.trim(),
              'ownerName': ownerName.trim(),
              'businessName': businessName.trim(),
              'mobile': mobile.trim(),
              'password': password.trim(),
              'state': state.trim(),
              'district': district.trim(),
              'mandal': mandal.trim(),
              'village': village.trim(),
            }),
          )
          .timeout(const Duration(seconds: 25));

      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode < 200 || res.statusCode >= 300 || data['success'] != true) {
        _isRegistering = false;
        return data['error']?.toString() ?? 'Verification failed. Please try again.';
      }

      final uid = data['uid']?.toString() ?? '';
      if (uid.isEmpty) {
        _isRegistering = false;
        return 'Registration succeeded, but sign-in failed. Please log in.';
      }

      await _auth.signInWithEmailAndPassword(
        email: email.trim(),
        password: password.trim(),
      );
      await fetchOperatorProfile(uid);
      _isRegistering = false;
      Future.microtask(notifyListeners);
      return null;
    } catch (e) {
      _isRegistering = false;
      debugPrint('verifySignupOtpAndRegister error: $e');
      return 'Unable to verify code right now. Check your internet and try again.';
    }
  }

  Future<String?> registerTenantOperator({
    required String ownerName,
    required String businessName,
    required String mobile,
    required String email,
    required String password,
    String state = '',
    String district = '',
    String mandal = '',
    String village = '',
  }) async {
    _isRegistering = true;
    try {
      final credential = await _auth
          .createUserWithEmailAndPassword(
            email: email.trim(),
            password: password.trim(),
          )
          .timeout(const Duration(seconds: 12));

      final user = credential.user;
      if (user == null) {
        _isRegistering = false;
        return "Signup failed: Could not create user.";
      }

      final uid = user.uid;
      int trialDays = 14;
      try {
        final plansDoc = await _firestore
            .collection('app_config')
            .doc('saas_plans')
            .get()
            .timeout(const Duration(seconds: 3));
        if (plansDoc.exists) {
          final rawTrial = plansDoc.data()?['trialDays'];
          if (rawTrial is int && rawTrial > 0) {
            trialDays = rawTrial;
          } else if (rawTrial != null) {
            trialDays = int.tryParse(rawTrial.toString()) ?? 14;
          }
        }
      } catch (_) {}

      final now = DateTime.now();
      final trialEndsAt = now.add(Duration(days: trialDays));

      await _firestore.collection('users').doc(uid).set({
        'uid': uid,
        'email': email.trim(),
        'name': ownerName.trim(),
        'businessName': businessName.trim(),
        'mobile': mobile.trim(),
        'state': state.trim(),
        'district': district.trim(),
        'mandal': mandal.trim(),
        'village': village.trim(),
        'role': 'Admin',
        'adminId': uid,
        'status': 'active',
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });

      await _firestore.collection('tenants').doc(uid).set({
        'adminId': uid,
        'ownerName': ownerName.trim(),
        'ownerEmail': email.trim(),
        'businessName': businessName.trim(),
        'helpline': mobile.trim(),
        'state': state.trim(),
        'district': district.trim(),
        'mandal': mandal.trim(),
        'village': village.trim(),
        'plan': 'trial',
        'status': 'trial',
        'trialEndsAt': Timestamp.fromDate(trialEndsAt),
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });

      await fetchOperatorProfile(uid);
      _isRegistering = false;
      Future.microtask(notifyListeners);
      return null;
    } on FirebaseAuthException catch (e) {
      _isRegistering = false;
      if (e.code == 'email-already-in-use') {
        return "This email is already registered. Please sign in.";
      }
      if (e.code == 'weak-password') {
        return "Password must be at least 6 characters.";
      }
      return e.message ?? "Signup failed.";
    } catch (e) {
      _isRegistering = false;
      return "Signup error: ${e.toString()}";
    }
  }

  Future<void> _loadTenantSubscription(String adminId) async {
    if (adminId.trim().isEmpty) return;
    try {
      final doc = await _firestore
          .collection('tenants')
          .doc(adminId)
          .get()
          .timeout(const Duration(seconds: 4));

      if (!doc.exists) {
        _subscription = null;
        notifyListeners();
        return;
      }

      final data = doc.data() ?? {};
      DateTime? parseTs(dynamic val) {
        if (val is Timestamp) return val.toDate();
        if (val is String) return DateTime.tryParse(val);
        return null;
      }

      final validUntil = parseTs(data['validUntil']);
      final trialEndsAt = parseTs(data['trialEndsAt']);

      _subscription = TenantSubscription(
        plan: (data['plan'] ?? 'trial').toString(),
        status: (data['status'] ?? 'trial').toString(),
        expiresAt: validUntil ?? trialEndsAt,
        businessName: (data['businessName'] ?? 'CableKhata').toString(),
      );
      notifyListeners();
    } catch (e) {
      debugPrint('Error loading tenant subscription: $e');
    }
  }

  Future<void> refreshSubscription() async {
    final adminId = _currentOperator?.adminId ?? _auth.currentUser?.uid ?? '';
    await _loadTenantSubscription(adminId);
  }

  Future<void> logout() async {
    NxtDigitalService.clearSessionCache();
    WhatsAppService.hasPaymentGateway = false;
    WhatsAppService.businessName = 'SONY CABLE & DTH SERVICE';
    SmsService.businessName = 'SONY CABLE & DTH SERVICE';
    await _auth.signOut();
    await TenantQueries.setAdminId('');
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('operator_name');
    await prefs.remove('operator_role');
    await prefs.remove('admin_id');
    await prefs.remove('operator_business_name');
    await prefs.remove('operator_helpline');
    await prefs.remove('operator_mobile');
    _currentOperator = null;
    _subscription = null;
    notifyListeners();
  }
}
