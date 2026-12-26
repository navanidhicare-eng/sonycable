import 'dart:convert';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'nxt_http_client_stub.dart'
    if (dart.library.io) 'nxt_http_client_io.dart';
import 'tenant_queries.dart';

class NxtLoginResult {
  final bool isSuccess;
  final String? operatorName;
  final String? lcoCode;
  final String? subuserCode;
  final String? balance;
  final String? error;
  final int statusCode;

  NxtLoginResult({
    required this.isSuccess,
    this.operatorName,
    this.lcoCode,
    this.subuserCode,
    this.balance,
    this.error,
    required this.statusCode,
  });
}

class NxtRetrackResult {
  final bool isSuccess;
  final String? transactionId;
  final String message;
  final String? error;
  final String? errorCode;
  final int latencyMs;
  final String rawResponse;
  final int statusCode;

  NxtRetrackResult({
    required this.isSuccess,
    this.transactionId,
    required this.message,
    this.error,
    this.errorCode,
    required this.latencyMs,
    required this.rawResponse,
    required this.statusCode,
  });
}

class NxtTrackResult {
  final bool isSuccess;
  final String? customerName;
  final String? lcoCode;
  final String? canNumber;
  final String? casType;
  final String? itemCode;
  final String rawMessage;
  final String? error;
  final int latencyMs;
  final String rawResponse;

  NxtTrackResult({
    required this.isSuccess,
    this.customerName,
    this.lcoCode,
    this.canNumber,
    this.casType,
    this.itemCode,
    required this.rawMessage,
    this.error,
    required this.latencyMs,
    required this.rawResponse,
  });
}

class NxtPlan {
  final String planId;
  final String planName;
  final String planType; // BASE, PACKAGE
  final String planCode;
  final double lcoPrice;
  final double ncfPrice;
  final String tariffPeriod;
  final String numChannels;

  NxtPlan({
    required this.planId,
    required this.planName,
    required this.planType,
    required this.planCode,
    required this.lcoPrice,
    required this.ncfPrice,
    required this.tariffPeriod,
    required this.numChannels,
  });

  double get totalLcoCost => lcoPrice + ncfPrice;

  factory NxtPlan.fromJson(Map<String, dynamic> json) {
    double parseNum(dynamic v) => double.tryParse(v?.toString() ?? '') ?? 0.0;
    return NxtPlan(
      planId: (json['planid'] ?? '').toString().trim(),
      planName: (json['planname'] ?? '').toString().trim(),
      planType: (json['plantype'] ?? 'BASE').toString().trim().toUpperCase(),
      planCode: (json['plancode'] ?? '').toString().trim(),
      lcoPrice: parseNum(json['lco_content_price'] ?? json['lcoprice']),
      ncfPrice: parseNum(json['lco_ncf_price'] ?? json['ncfprice']),
      tariffPeriod: (json['tariffperiod'] ?? '1').toString().trim(),
      numChannels: (json['numchannels'] ?? '0').toString().trim(),
    );
  }

  Map<String, dynamic> toStorageMap() => {
        'planid': planId,
        'planname': planName,
        'plantype': planType,
        'plancode': planCode,
        'lcoprice': lcoPrice,
        'ncfprice': ncfPrice,
        'tariffperiod': tariffPeriod,
      };
}

class NxtRechargeResult {
  final bool isSuccess;
  final String message;
  final String? validity;
  final double totalPlanPrice;
  final List<String> activationIds;
  final List<String> errors;
  final String? customerCan;
  final String? error;
  final String rawResponse;
  final int statusCode;

  bool get hasPartialSuccess => !isSuccess && activationIds.isNotEmpty;

  NxtRechargeResult({
    required this.isSuccess,
    required this.message,
    this.validity,
    this.totalPlanPrice = 0.0,
    this.activationIds = const [],
    this.errors = const [],
    this.customerCan,
    this.error,
    this.rawResponse = '',
    required this.statusCode,
  });
}

class NxtDigitalService {
  static const String _keyUsername = 'nxt_username';
  static const String _keyPassword = 'nxt_password';
  static const String _baseUrl = 'https://lcoportalnew6.nxtdigital.in';
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage();

  static String? _cachedSessionCookie;
  static List<NxtPlan>? _cachedPlans;
  static String? _cachedWalletBalance;
  static String _cachedScope = '';

  static String credentialKey(String base, String tenantId) => '${base}_$tenantId';

  static String _resolveTenantScope([String? explicitTenantId]) {
    if (explicitTenantId != null && explicitTenantId.trim().isNotEmpty) {
      return explicitTenantId.trim();
    }
    final resolved = TenantQueries.resolveAdminId().trim();
    if (resolved.isNotEmpty) return resolved;
    return FirebaseAuth.instance.currentUser?.uid.trim() ?? '';
  }

  static void clearSessionCache() {
    _cachedSessionCookie = null;
    _cachedPlans = null;
    _cachedWalletBalance = null;
    _cachedScope = '';
  }

  static void _ensureScopeMatch(String scope) {
    if (_cachedScope != scope) {
      clearSessionCache();
      _cachedScope = scope;
    }
  }

  /// Purges any legacy un-scoped global NXT credentials so they can never leak
  /// across different operator accounts on the same device.
  static Future<void> _purgeLegacyGlobalCredentials() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.containsKey(_keyUsername) || prefs.containsKey(_keyPassword)) {
        await prefs.remove(_keyUsername);
        await prefs.remove(_keyPassword);
      }
      final globalU = await _secureStorage.read(key: _keyUsername);
      final globalP = await _secureStorage.read(key: _keyPassword);
      if (globalU != null || globalP != null) {
        await _secureStorage.delete(key: _keyUsername);
        await _secureStorage.delete(key: _keyPassword);
      }
    } catch (e) {
      debugPrint('Legacy global NXT credential purge skipped: $e');
    }
  }

  /// Check if operator credentials are saved in hardware-backed secure storage for the active tenant
  static Future<bool> hasCredentials({String? tenantId}) async {
    final creds = await getCredentials(tenantId: tenantId);
    return (creds['username'] ?? '').trim().isNotEmpty &&
        (creds['password'] ?? '').trim().isNotEmpty;
  }

  /// Get saved credentials scoped strictly to the active operator/tenant
  static Future<Map<String, String>> getCredentials({String? tenantId}) async {
    await _purgeLegacyGlobalCredentials();
    final scope = _resolveTenantScope(tenantId);
    if (scope.isEmpty) {
      clearSessionCache();
      return {'username': '', 'password': ''};
    }
    _ensureScopeMatch(scope);
    try {
      final username = await _secureStorage.read(key: credentialKey(_keyUsername, scope)) ?? '';
      final password = await _secureStorage.read(key: credentialKey(_keyPassword, scope)) ?? '';
      return {'username': username, 'password': password};
    } catch (e) {
      debugPrint('Failed reading secure NXT credentials: $e');
      return {'username': '', 'password': ''};
    }
  }

  /// Save credentials scoped strictly to the active operator/tenant
  static Future<void> saveCredentials(
    String username,
    String password, {
    String? tenantId,
  }) async {
    final scope = _resolveTenantScope(tenantId);
    if (scope.isEmpty) {
      throw Exception('No active operator session. Please log in again.');
    }
    await _secureStorage.write(key: credentialKey(_keyUsername, scope), value: username.trim());
    await _secureStorage.write(key: credentialKey(_keyPassword, scope), value: password.trim());
    await _purgeLegacyGlobalCredentials();
    clearSessionCache();
    _cachedScope = scope;
  }

  /// Helper to send HTTP request (handles Web proxy vs native Android direct)
  static Future<Map<String, dynamic>> _sendRequest({
    required String endpoint,
    required String method,
    Map<String, String>? headers,
    Map<String, dynamic>? body,
    bool isFormData = false,
  }) async {
    if (kIsWeb) {
      // On Web, proxy through Next.js API route to bypass browser CORS
      final host = Uri.base.host.isNotEmpty ? Uri.base.host : 'localhost';
      final scheme = Uri.base.scheme.isNotEmpty ? Uri.base.scheme : 'http';
      final isLocal = host == 'localhost' || host == '127.0.0.1';
      final proxyUrl = isLocal
          ? Uri.parse('$scheme://$host:9002/api/nxt-proxy')
          : Uri.parse('${Uri.base.origin}/api/nxt-proxy');
      final idToken = await FirebaseAuth.instance.currentUser?.getIdToken();
      final res = await http
          .post(
            proxyUrl,
            headers: {
              'Content-Type': 'application/json',
              if (idToken != null && idToken.isNotEmpty) 'Authorization': 'Bearer $idToken',
            },
            body: jsonEncode({
              'endpoint': endpoint,
              'method': method,
              'headers': headers ?? {},
              'body': body,
              'isFormData': isFormData,
            }),
          )
          .timeout(const Duration(seconds: 50));
      if (res.statusCode == 200) {
        return jsonDecode(res.body) as Map<String, dynamic>;
      } else {
        throw Exception("Proxy error: ${res.statusCode}");
      }
    } else {
      // Native Android: Direct HTTPS call to NXT Digital
      final url = Uri.parse('$_baseUrl$endpoint');
      final reqHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Referer': '$_baseUrl/',
        'Origin': _baseUrl,
        if (headers != null) ...headers,
      };

      final client = createNxtHttpClient();
      try {
        if (method == 'POST') {
          if (isFormData && body != null) {
            final request = http.MultipartRequest('POST', url);
            request.headers.addAll(reqHeaders);
            body.forEach((key, val) => request.fields[key] = val.toString());
            final streamed = await client.send(request).timeout(const Duration(seconds: 45));
            final res = await http.Response.fromStream(streamed);

            return {
              'status': res.statusCode,
              'cookies': [res.headers['set-cookie'] ?? ''],
              'body': res.body,
            };
          } else {
            final res = await client.post(
              url,
              headers: reqHeaders,
              body: body != null ? jsonEncode(body) : null,
            ).timeout(const Duration(seconds: 45));
            return {
              'status': res.statusCode,
              'cookies': [res.headers['set-cookie'] ?? ''],
              'body': res.body,
            };
          }
        } else if (method == 'DELETE') {
          final res = await client.delete(url, headers: reqHeaders).timeout(const Duration(seconds: 10));
          return {
            'status': res.statusCode,
            'cookies': [res.headers['set-cookie'] ?? ''],
            'body': res.body,
          };
        } else {
          final res = await client.get(url, headers: reqHeaders).timeout(const Duration(seconds: 10));
          return {
            'status': res.statusCode,
            'cookies': [res.headers['set-cookie'] ?? ''],
            'body': res.body,
          };
        }
      } finally {
        client.close();
      }
    }
  }

  /// Authenticate with NXT Digital portal
  static Future<NxtLoginResult> login({String? username, String? password}) async {
    try {
      String u = username ?? '';
      String p = password ?? '';

      if (u.isEmpty || p.isEmpty) {
        final creds = await getCredentials();
        u = creds['username'] ?? '';
        p = creds['password'] ?? '';
      }

      if (u.isEmpty || p.isEmpty) {
        return NxtLoginResult(
          isSuccess: false,
          error: "NXT Digital credentials not found. Please configure in Settings.",
          statusCode: 400,
        );
      }

      final isSubuser = !u.endsWith(".01");
      final endpoint = isSubuser
          ? '/lco/v1/subuser/login?frcode=${Uri.encodeComponent(u)}&password=${Uri.encodeComponent(p)}&logintype=WEB'
          : '/lco/v1/login.php?frcode=${Uri.encodeComponent(u)}&password=${Uri.encodeComponent(p)}&logintype=WEB';

      final res = await _sendRequest(endpoint: endpoint, method: 'GET');
      final int status = res['status'] ?? 0;
      final rawText = res['body']?.toString() ?? '';

      // Extract the authenticated session cookie
      // Note: NXT Digital issues two Set-Cookie headers on login:
      // 1) Pre-auth session (e.g. PHPSESSID=aaa)
      // 2) Post-auth session (e.g. PHPSESSID=bbb)
      // On native Android, Dart joins multiple Set-Cookie headers into one comma-separated string.
      // We must extract the LAST PHPSESSID token, which is the authenticated session!
      final dynamic cookiesData = res['cookies'];
      List<String> cookiesList = [];
      if (cookiesData is List) {
        cookiesList = cookiesData.map((e) => e.toString()).toList();
      } else if (cookiesData is String) {
        cookiesList = [cookiesData];
      }

      final combinedCookies = cookiesList.join(', ');
      final allSessionMatches = RegExp(r'PHPSESSID=([^;, ]+)').allMatches(combinedCookies);
      if (allSessionMatches.isNotEmpty) {
        final lastToken = allSessionMatches.last.group(1);
        if (lastToken != null && lastToken.isNotEmpty) {
          _cachedSessionCookie = 'PHPSESSID=$lastToken';
        }
      }

      Map<String, dynamic> json = {};
      try {
        json = jsonDecode(rawText) as Map<String, dynamic>;
      } catch (_) {}

      if (json.containsKey('error') && json['error'] != null) {
        return NxtLoginResult(
          isSuccess: false,
          error: json['error'].toString(),
          statusCode: status,
        );
      }

      if (status == 200 && (json.containsKey('frcode') || json.containsKey('lcosubuserid') || json.containsKey('lcoid'))) {
        final bal = json['credit']?.toString() ?? json['amount']?.toString() ?? '0.00';
        _cachedWalletBalance = bal;
        return NxtLoginResult(
          isSuccess: true,
          operatorName: json['contactname']?.toString() ?? json['lconame']?.toString() ?? 'NXT Operator',
          lcoCode: json['frcode']?.toString() ?? '',
          subuserCode: json['subuserfrcode']?.toString() ?? u,
          balance: bal,
          statusCode: status,
        );
      }

      return NxtLoginResult(
        isSuccess: false,
        error: rawText.isNotEmpty ? rawText : "Invalid response from NXT Digital server",
        statusCode: status,
      );
    } catch (e) {
      return NxtLoginResult(
        isSuccess: false,
        error: "Network connection error: $e",
        statusCode: 500,
      );
    }
  }

  /// Ensure we have an active session
  static Future<bool> _ensureSession() async {
    if (_cachedSessionCookie != null && _cachedSessionCookie!.isNotEmpty) {
      return true;
    }
    final loginRes = await login();
    return loginRes.isSuccess;
  }

  static const String osdAvoidDisconnectionTemplate = 'OSD_AVOID_DISC';
  static const String osdAvoidDisconnectionText =
      'Dear Subscriber, pay your subscription immediately to avoid disconnection';

  /// 1-Click STB Refresh (Retrack API)
  static Future<NxtRetrackResult> retrackStb(String deviceId) {
    return _executeHardwareAction(
      deviceId: deviceId,
      endpoint: '/lco/v1/hardware/retrack',
      body: {'deviceid': deviceId.trim()},
      successMessage:
          "STB Refresh Command Sent Successfully!\nActivation signal fired to customer TV box.",
    );
  }

  /// Send On-Screen Display (OSD) payment reminder directly to subscriber TV box
  static Future<NxtRetrackResult> sendOsdStb(
    String deviceId, {
    String messageTemplate = osdAvoidDisconnectionTemplate,
  }) {
    final cleanId = deviceId.trim();
    return _executeHardwareAction(
      deviceId: cleanId,
      endpoint: '/lco/v1/hardware/osd',
      body: {
        'customerno': cleanId,
        'messagetemplate': messageTemplate,
      },
      successMessage:
          "OSD Sent to TV Box!\n\"$osdAvoidDisconnectionText\" will appear on the TV screen.",
    );
  }

  static Future<NxtRetrackResult> _executeHardwareAction({
    required String deviceId,
    required String endpoint,
    required Map<String, dynamic> body,
    required String successMessage,
  }) async {
    final cleanId = deviceId.trim();
    if (cleanId.isEmpty) {
      return NxtRetrackResult(
        isSuccess: false,
        message: "STB / VC Number cannot be empty.",
        latencyMs: 0,
        rawResponse: "No device ID provided",
        statusCode: 400,
      );
    }

    final hasSession = await _ensureSession();
    if (!hasSession) {
      return NxtRetrackResult(
        isSuccess: false,
        message: "NXT Digital Login Failed. Please check your credentials in Settings.",
        error: "Authentication Failed",
        latencyMs: 0,
        rawResponse: "Failed to establish authenticated session with NXT Digital",
        statusCode: 401,
      );
    }

    final stopwatch = Stopwatch()..start();

    try {
      final res = await _sendRequest(
        endpoint: endpoint,
        method: 'POST',
        headers: {
          if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
        },
        body: body,
        isFormData: true,
      );

      final latency = stopwatch.elapsedMilliseconds;
      final int status = res['status'] ?? 0;
      final rawText = res['body']?.toString() ?? '';

      // If session expired (401), re-login once and retry
      if (status == 401 || rawText.contains("No valid session")) {
        _cachedSessionCookie = null;
        final relogin = await login();
        if (relogin.isSuccess) {
          return await _executeHardwareAction(
            deviceId: cleanId,
            endpoint: endpoint,
            body: body,
            successMessage: successMessage,
          );
        } else {
          return NxtRetrackResult(
            isSuccess: false,
            message: "Session expired and re-login failed. Please verify password.",
            error: "Session Expired",
            latencyMs: latency,
            rawResponse: rawText,
            statusCode: 401,
          );
        }
      }

      Map<String, dynamic> json = {};
      try {
        json = jsonDecode(rawText) as Map<String, dynamic>;
      } catch (_) {}

      final rawError = json['error']?.toString().trim();
      if (rawError != null && rawError.isNotEmpty) {
        final errCode = json['errorcode']?.toString();

        String friendlyMessage = rawError;
        if (rawError.toLowerCase().contains("invalid customer")) {
          friendlyMessage =
              "Box Not Mapped: This STB/VC ($cleanId) does not belong to your NXT Digital operator account.";
        }

        return NxtRetrackResult(
          isSuccess: false,
          message: friendlyMessage,
          error: rawError,
          errorCode: errCode,
          latencyMs: latency,
          rawResponse: rawText,
          statusCode: status,
        );
      }

      final statusStr = json['status']?.toString().toUpperCase();
      if (statusStr == 'SUCCESS' ||
          json.containsKey('success') ||
          (status == 200 && json['message'] != null)) {
        final txId =
            json['success']?.toString() ?? json['message']?.toString() ?? 'OK';
        return NxtRetrackResult(
          isSuccess: true,
          transactionId: txId,
          message: successMessage,
          latencyMs: latency,
          rawResponse: rawText,
          statusCode: status,
        );
      }

      return NxtRetrackResult(
        isSuccess: false,
        message: rawText.isNotEmpty ? rawText : "Unexpected response from NXT Digital server",
        latencyMs: latency,
        rawResponse: rawText,
        statusCode: status,
      );
    } catch (e) {
      return NxtRetrackResult(
        isSuccess: false,
        message: "Failed to connect to NXT Digital: $e",
        error: e.toString(),
        latencyMs: stopwatch.elapsedMilliseconds,
        rawResponse: e.toString(),
        statusCode: 500,
      );
    }
  }

  /// STB Locator / Track STB API
  static Future<NxtTrackResult> trackStb(String deviceId) async {
    final cleanId = deviceId.trim();
    if (cleanId.isEmpty) {
      return NxtTrackResult(
        isSuccess: false,
        rawMessage: "Please enter a valid STB or VC Number.",
        latencyMs: 0,
        rawResponse: "",
      );
    }

    final hasSession = await _ensureSession();
    if (!hasSession) {
      return NxtTrackResult(
        isSuccess: false,
        rawMessage: "NXT Digital authentication failed. Please check credentials in Settings.",
        error: "Auth Failed",
        latencyMs: 0,
        rawResponse: "",
      );
    }

    final stopwatch = Stopwatch()..start();

    try {
      // 1. Call devicetrack
      final trackRes = await _sendRequest(
        endpoint: '/lco/v1/hardware/devicetrack?deviceid=${Uri.encodeComponent(cleanId)}',
        method: 'GET',
        headers: {
          if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
        },
      );

      final latency = stopwatch.elapsedMilliseconds;
      final rawTrack = trackRes['body']?.toString() ?? '';

      // If session expired or invalid, re-login once and retry
      if (trackRes['status'] == 401 || rawTrack.contains("No valid session") || rawTrack.contains("Session expired")) {
        _cachedSessionCookie = null;
        final relogin = await login();
        if (relogin.isSuccess) {
          return await trackStb(cleanId);
        }
      }

      Map<String, dynamic> trackJson = {};
      try {
        trackJson = jsonDecode(rawTrack) as Map<String, dynamic>;
      } catch (_) {}

      // 2. Also call getdevicedetails to get CAS and CAN numbers
      String? canNo;
      String? casType;
      String? itemCode;
      try {
        final detailsRes = await _sendRequest(
          endpoint: '/lco/v1/hardware/getdevicedetails?customerno=${Uri.encodeComponent(cleanId)}',
          method: 'GET',
          headers: {
            if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
          },
        );
        final detailsText = detailsRes['body']?.toString() ?? '';
        final detailsJson = jsonDecode(detailsText) as Map<String, dynamic>;
        canNo = detailsJson['customercan']?.toString();
        casType = detailsJson['castype']?.toString();
        itemCode = detailsJson['stbitemcode']?.toString();
      } catch (_) {}

      String? customerName;
      String? lcoCode;
      final msg = trackJson['error']?.toString() ?? trackJson['message']?.toString() ?? rawTrack;

      // Extract customer name if in "STB is with customer [NAME] and LCO code is [LCO]"
      if (msg.contains("STB is with customer")) {
        final match = RegExp(r'STB is with customer\s+(.+?)\s+and LCO code is\s+(.+)').firstMatch(msg);
        if (match != null) {
          customerName = match.group(1)?.trim();
          lcoCode = match.group(2)?.trim();
        }
      }

      final isLocated = customerName != null || canNo != null || trackJson['status'] == 'SUCCESS';

      return NxtTrackResult(
        isSuccess: isLocated,
        customerName: customerName,
        lcoCode: lcoCode,
        canNumber: canNo,
        casType: casType,
        itemCode: itemCode,
        rawMessage: msg,
        error: isLocated ? null : msg,
        latencyMs: latency,
        rawResponse: rawTrack,
      );
    } catch (e) {
      return NxtTrackResult(
        isSuccess: false,
        rawMessage: "Error locating box: $e",
        error: e.toString(),
        latencyMs: stopwatch.elapsedMilliseconds,
        rawResponse: e.toString(),
      );
    }
  }

  static bool _isSessionInvalid(int status, String body) {
    return status == 401 ||
        body.contains("No valid session") ||
        body.contains("Session expired");
  }

  /// Fetch active BASE & INDIGITAL (Addon/Local) plans from NXT Digital portal
  static Future<List<NxtPlan>> fetchPlans({bool forceRefresh = false}) async {
    if (!forceRefresh && _cachedPlans != null && _cachedPlans!.isNotEmpty) {
      return _cachedPlans!;
    }

    final hasSession = await _ensureSession();
    if (!hasSession) {
      throw Exception("NXT Digital authentication failed. Please check credentials in Settings.");
    }

    final Map<String, NxtPlan> byId = {};

    Future<void> loadCategory(String planTypeParam) async {
      for (int page = 1; page <= 12; page++) {
        final endpoint =
            '/lco/v1/plan.php?plantype=$planTypeParam&region=NXTDIGITAL${page == 1 ? '' : '&page=$page'}';
        var res = await _sendRequest(
          endpoint: endpoint,
          method: 'GET',
          headers: {
            if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
          },
        );

        var body = res['body']?.toString() ?? '';
        if (_isSessionInvalid(res['status'] ?? 0, body)) {
          _cachedSessionCookie = null;
          final relogin = await login();
          if (!relogin.isSuccess) {
            throw Exception(relogin.error ?? "NXT Digital session expired.");
          }
          res = await _sendRequest(
            endpoint: endpoint,
            method: 'GET',
            headers: {
              if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
            },
          );
          body = res['body']?.toString() ?? '';
        }

        dynamic decoded;
        try {
          decoded = jsonDecode(body);
        } catch (_) {
          break;
        }

        if (decoded is! List || decoded.isEmpty) {
          break;
        }

        int addedOnPage = 0;
        for (final item in decoded) {
          if (item is Map<String, dynamic>) {
            final status = (item['status'] ?? '').toString().toUpperCase();
            if (status == 'ACTIVE' || status.isEmpty) {
              final plan = NxtPlan.fromJson(item);
              if (plan.planId.isNotEmpty && !byId.containsKey(plan.planId)) {
                byId[plan.planId] = plan;
                addedOnPage++;
              }
            }
          }
        }

        if (addedOnPage == 0) {
          break;
        }
      }
    }

    await loadCategory('BASE');
    await loadCategory('INDIGITAL');
    await loadCategory('BROADCASTER');
    await loadCategory('ALACARTE');
    await loadCategory('ADDON');

    final list = byId.values.toList()
      ..sort((a, b) {
        if (a.planType != b.planType) {
          return a.planType == 'BASE' ? -1 : 1;
        }
        return a.planName.toLowerCase().compareTo(b.planName.toLowerCase());
      });

    if (list.isNotEmpty) {
      _cachedPlans = list;
    }
    return list;
  }

  /// Extract top-level JSON objects from NXT checkout's chunked response
  /// (e.g. `{...}/ r/ n{...}/ r/ nnull`).
  static List<Map<String, dynamic>> _parseChunkedJsonObjects(String raw) {
    final List<Map<String, dynamic>> objects = [];
    int depth = 0;
    int start = -1;
    bool inString = false;
    bool escaped = false;

    for (int i = 0; i < raw.length; i++) {
      final ch = raw[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch == '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch == '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (ch == '{') {
        if (depth == 0) start = i;
        depth++;
      } else if (ch == '}') {
        depth--;
        if (depth == 0 && start != -1) {
          final slice = raw.substring(start, i + 1);
          try {
            final parsed = jsonDecode(slice);
            if (parsed is Map<String, dynamic>) {
              objects.add(parsed);
            }
          } catch (_) {}
          start = -1;
        }
      }
    }
    return objects;
  }

  /// Recharge or Renew an STB/VC on NXT Digital portal using mapped planIds
  static Future<NxtRechargeResult> rechargeStb({
    required String stbOrVcNumber,
    required List<String> planIds,
    String activationType = 'NEW',
    bool retriedAuth = false,
  }) async {
    final cleanId = stbOrVcNumber.trim();
    if (cleanId.isEmpty) {
      return NxtRechargeResult(
        isSuccess: false,
        message: "Customer STB/VC number is missing.",
        error: "Missing STB/VC",
        statusCode: 400,
      );
    }
    final cleanPlans = planIds.map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    if (cleanPlans.isEmpty) {
      return NxtRechargeResult(
        isSuccess: false,
        message: "No NXT Digital packs linked to this package.",
        error: "No plans linked",
        statusCode: 400,
      );
    }

    final hasSession = await _ensureSession();
    if (!hasSession) {
      return NxtRechargeResult(
        isSuccess: false,
        message: "NXT Digital authentication failed. Please check credentials in Settings.",
        error: "Auth Failed",
        statusCode: 401,
      );
    }

    try {
      // Step 1: Fetch customer CAN (customerid) from STB/VC number
      final detailsRes = await _sendRequest(
        endpoint: '/lco/v1/hardware/getdevicedetails?customerno=${Uri.encodeComponent(cleanId)}',
        method: 'GET',
        headers: {
          if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
        },
      );
      final detailsBody = detailsRes['body']?.toString() ?? '';
      if (!retriedAuth && _isSessionInvalid(detailsRes['status'] ?? 0, detailsBody)) {
        _cachedSessionCookie = null;
        final relogin = await login();
        if (relogin.isSuccess) {
          return await rechargeStb(
            stbOrVcNumber: cleanId,
            planIds: cleanPlans,
            activationType: activationType,
            retriedAuth: true,
          );
        }
      }

      String? customerCan;
      String? detailsError;
      try {
        final dJson = jsonDecode(detailsBody);
        if (dJson is Map<String, dynamic>) {
          customerCan = dJson['customercan']?.toString().trim();
          if (dJson['error'] != null) {
            detailsError = dJson['error'].toString();
          }
        }
      } catch (_) {}

      if (customerCan == null || customerCan.isEmpty || customerCan == 'null') {
        return NxtRechargeResult(
          isSuccess: false,
          message: detailsError ?? "Box Not Found / Not Mapped on NXT Digital ($cleanId).",
          error: detailsError ?? "CAN not found",
          statusCode: detailsRes['status'] ?? 404,
        );
      }

      // Step 1.5: Clear any leftover items in NXT cart so another STB is never checked out
      try {
        await _sendRequest(
          endpoint: '/lco/v1/cart',
          method: 'DELETE',
          headers: {
            if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
          },
        );
      } catch (_) {}

      // Verify cart does not still contain items for a different STB
      try {
        final preCartRes = await _sendRequest(
          endpoint: '/lco/v1/cart',
          method: 'GET',
          headers: {
            if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
          },
        );
        final preCartBody = preCartRes['body']?.toString() ?? '';
        final decodedCart = jsonDecode(preCartBody);
        if (decodedCart is List && decodedCart.isNotEmpty) {
          final foreignItems = decodedCart.where((item) {
            if (item is Map) {
              final eid = item['enteredid']?.toString().trim() ?? '';
              return eid.isNotEmpty && eid != cleanId;
            }
            return true;
          }).toList();
          if (foreignItems.isNotEmpty) {
            return NxtRechargeResult(
              isSuccess: false,
              message: "NXT Portal 'MY CART' already has another box's packs. Please clear MY CART on NXT website first.",
              error: "Foreign items in NXT cart",
              customerCan: customerCan,
              statusCode: 409,
            );
          }
        }
      } catch (_) {}

      String effectiveType =
          activationType.toUpperCase() == 'RENEW' ? 'RENEW' : 'NEW';
      List<String> plansToSend = List<String>.from(cleanPlans);

      if (effectiveType == 'RENEW') {
        final renewInfoRes = await _sendRequest(
          endpoint:
              '/lco/v1/plan/subscriber?activationtype=RENEWAL&type=RENEW&subscriberid=${Uri.encodeComponent(cleanId)}',
          method: 'GET',
          headers: {
            if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
          },
        );
        final renewBody = renewInfoRes['body']?.toString() ?? '';
        try {
          final rJson = jsonDecode(renewBody);
          if (rJson is Map<String, dynamic>) {
            final subCan = rJson['subscriberid']?.toString().trim() ?? '';
            if (subCan.isNotEmpty && subCan != 'null') {
              customerCan = subCan;
            }
            final subStatus = (rJson['status'] ?? '').toString().trim().toUpperCase();
            final planList = rJson['planlist'] is List ? rJson['planlist'] as List : const [];
            final nonRenewable = rJson['nonrenewable'] == true;
            if (subStatus == 'A' && (nonRenewable || planList.isEmpty)) {
              return NxtRechargeResult(
                isSuccess: false,
                message:
                    "NXT Portal says this box is not yet eligible for Renewal (14 Days Left rule).",
                error: "Renewal locked on NXT Portal",
                customerCan: customerCan,
                statusCode: 400,
              );
            }
            if (subStatus == 'A' && planList.isNotEmpty) {
              final activePlanIds = planList
                  .whereType<Map>()
                  .map((p) => (p['planid'] ?? '').toString().trim())
                  .where((id) => id.isNotEmpty)
                  .toSet()
                  .toList();
              if (activePlanIds.isNotEmpty) {
                plansToSend = activePlanIds;
              }
            }
            if (subStatus.isNotEmpty && subStatus != 'A') {
              effectiveType = 'NEW';
            }
          }
        } catch (_) {}
      }

      // Step 2: Add all mapped packs to NXT cart in a single request
      final Map<String, dynamic> cartBody = {
        for (int i = 0; i < plansToSend.length; i++) 'planlist[$i]': plansToSend[i],
        'customerid': customerCan,
        'type': effectiveType,
        'enteredid': cleanId,
      };

      final cartRes = await _sendRequest(
        endpoint: '/lco/v1/cart',
        method: 'POST',
        isFormData: true,
        body: cartBody,
        headers: {
          if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
        },
      );
      final cartStatus = cartRes['status'] ?? 0;
      final cartText = cartRes['body']?.toString() ?? '';
      if (cartStatus >= 400) {
        return NxtRechargeResult(
          isSuccess: false,
          message: "Failed to add packs to NXT cart ($cartStatus).",
          error: cartText,
          customerCan: customerCan,
          statusCode: cartStatus,
        );
      }
      try {
        final cJson = jsonDecode(cartText);
        if (cJson is Map<String, dynamic> && cJson['error'] != null) {
          return NxtRechargeResult(
            isSuccess: false,
            message: cJson['error'].toString(),
            error: cJson['error'].toString(),
            customerCan: customerCan,
            statusCode: cartStatus,
          );
        }
      } catch (_) {}

      // Step 3: Checkout cart (empty POST using authenticated session cookie)
      final checkoutRes = await _sendRequest(
        endpoint: '/lco/v1/cart/checkout',
        method: 'POST',
        headers: {
          if (_cachedSessionCookie != null) 'Cookie': _cachedSessionCookie!,
        },
      );
      final checkoutStatus = checkoutRes['status'] ?? 0;
      final checkoutText = checkoutRes['body']?.toString() ?? '';

      final chunks = _parseChunkedJsonObjects(checkoutText);
      if (chunks.isEmpty) {
        return NxtRechargeResult(
          isSuccess: false,
          message: checkoutText.isNotEmpty
              ? "NXT Checkout error: $checkoutText"
              : "Empty response from NXT Checkout.",
          error: checkoutText,
          customerCan: customerCan,
          statusCode: checkoutStatus,
        );
      }

      final List<String> activationIds = [];
      final List<String> errors = [];
      String? validity;
      double totalPlanPrice = 0.0;

      for (final chunk in chunks) {
        final resObj = chunk['result'];
        if (resObj is Map<String, dynamic>) {
          if (resObj['error'] != null) {
            errors.add(resObj['error'].toString());
          } else if (resObj['failed'] != null) {
            errors.add(resObj['failed'].toString());
          } else if (resObj['success'] != null) {
            final actId = resObj['activationid']?.toString();
            if (actId != null && actId.isNotEmpty) {
              activationIds.add(actId);
            }
            if (resObj['validity'] != null) {
              validity = resObj['validity'].toString();
            }
            final priceVal = double.tryParse(resObj['planprice']?.toString() ?? '');
            if (priceVal != null) {
              totalPlanPrice += priceVal;
            }
          }
        } else if (chunk['error'] != null) {
          errors.add(chunk['error'].toString());
        }
      }

      if (activationIds.isNotEmpty && errors.isEmpty) {
        _cachedWalletBalance = null; // Force fresh wallet balance after recharge
        return NxtRechargeResult(
          isSuccess: true,
          message: "NXT Recharge Successful (${activationIds.length}/${plansToSend.length} packs activated)",
          validity: validity,
          totalPlanPrice: totalPlanPrice,
          activationIds: activationIds,
          customerCan: customerCan,
          rawResponse: checkoutText,
          statusCode: checkoutStatus,
        );
      }

      if (activationIds.isNotEmpty) {
        _cachedWalletBalance = null; // Partial activation still deducted wallet balance
      }

      return NxtRechargeResult(
        isSuccess: false,
        message: errors.isNotEmpty
            ? "NXT Recharge Failed: ${errors.join(' | ')}"
            : "NXT Recharge did not return activation confirmation.",
        error: errors.join(' | '),
        activationIds: activationIds,
        errors: errors,
        validity: validity,
        totalPlanPrice: totalPlanPrice,
        customerCan: customerCan,
        rawResponse: checkoutText,
        statusCode: checkoutStatus,
      );
    } catch (e) {
      return NxtRechargeResult(
        isSuccess: false,
        message: "NXT Digital connection error: $e",
        error: e.toString(),
        statusCode: 500,
      );
    }
  }

  /// Records failed or partial NXT recharge outcomes to Firestore `nxt_logs` with
  /// 90-day TTL (`expiresAt`). Clean successes already live in `recharges`.
  static Future<void> logRechargeAttempt({
    required String adminId,
    required String operatorUid,
    required String customerId,
    required String customerName,
    required String stbId,
    required String packageId,
    required String packageName,
    required List<String> planIds,
    required double amount,
    required NxtRechargeResult result,
  }) async {
    if (result.isSuccess) return;
    try {
      final status = result.hasPartialSuccess ? 'partial_success' : 'failed';
      final expiresAt = DateTime.now().add(const Duration(days: 90));
      await FirebaseFirestore.instance.collection('nxt_logs').add({
        'adminId': adminId,
        'operatorUid': operatorUid,
        'customerId': customerId,
        'customerName': customerName,
        'stbId': stbId,
        'packageId': packageId,
        'packageName': packageName,
        'planIds': planIds,
        'amount': amount,
        'status': status,
        'isSuccess': false,
        'hasPartialSuccess': result.hasPartialSuccess,
        'activationIds': result.activationIds,
        'errors': result.errors,
        'errorMessage': result.error ?? '',
        'message': result.message,
        'validity': result.validity,
        'totalPlanPrice': result.totalPlanPrice,
        'customerCan': result.customerCan,
        'statusCode': result.statusCode,
        'rawResponse': result.rawResponse.length > 1500
            ? result.rawResponse.substring(0, 1500)
            : result.rawResponse,
        'createdAt': FieldValue.serverTimestamp(),
        'expiresAt': Timestamp.fromDate(expiresAt),
      });
    } catch (e) {
      debugPrint('[NxtDigitalService] Non-blocking nxt_logs write skipped: $e');
    }
  }

  /// Fetch current NXT Digital LCO wallet balance
  static Future<String?> fetchWalletBalance({bool forceRefresh = false}) async {
    if (!forceRefresh && _cachedWalletBalance != null) {
      return _cachedWalletBalance;
    }
    if (!await hasCredentials()) return null;
    final res = await login();
    if (res.isSuccess) {
      return res.balance;
    }
    return _cachedWalletBalance;
  }
}

