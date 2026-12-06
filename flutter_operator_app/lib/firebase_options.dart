import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

/// Default [FirebaseOptions] for use with your CableKhata Firebase project.
/// Pass `--dart-define=STAGING=true` to connect to `cablekhata-staging`.
class DefaultFirebaseOptions {
  static const bool _useStaging = bool.fromEnvironment('STAGING');
  static bool get isStaging => _useStaging;

  static FirebaseOptions get currentPlatform {
    if (_useStaging) {
      if (kIsWeb) return stagingWeb;
      switch (defaultTargetPlatform) {
        case TargetPlatform.android:
          return stagingAndroid;
        case TargetPlatform.iOS:
          return stagingIos;
        default:
          return stagingAndroid;
      }
    }

    if (kIsWeb) {
      return web;
    }
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      case TargetPlatform.iOS:
        return ios;
      default:
        return android;
    }
  }

  static const FirebaseOptions stagingWeb = FirebaseOptions(
    apiKey: 'AIzaSyBmugji0YphQJb9hBv6m_JYCIOtrzrgULc',
    appId: '1:702685742641:web:83331720b40004fdce7710',
    messagingSenderId: '702685742641',
    projectId: 'cablekhata-staging',
    authDomain: 'cablekhata-staging.firebaseapp.com',
    storageBucket: 'cablekhata-staging.firebasestorage.app',
  );

  static const FirebaseOptions stagingAndroid = FirebaseOptions(
    apiKey: 'AIzaSyBmugji0YphQJb9hBv6m_JYCIOtrzrgULc',
    appId: '1:702685742641:web:83331720b40004fdce7710',
    messagingSenderId: '702685742641',
    projectId: 'cablekhata-staging',
    storageBucket: 'cablekhata-staging.firebasestorage.app',
  );

  static const FirebaseOptions stagingIos = FirebaseOptions(
    apiKey: 'AIzaSyBmugji0YphQJb9hBv6m_JYCIOtrzrgULc',
    appId: '1:702685742641:web:83331720b40004fdce7710',
    messagingSenderId: '702685742641',
    projectId: 'cablekhata-staging',
    storageBucket: 'cablekhata-staging.firebasestorage.app',
  );

  static const FirebaseOptions web = FirebaseOptions(
    apiKey: 'AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc',
    appId: '1:519372037423:web:aa5618a6f79350546ed5da',
    messagingSenderId: '519372037423',
    projectId: 'sony-cable-network',
    authDomain: 'sony-cable-network.firebaseapp.com',
    storageBucket: 'sony-cable-network.firebasestorage.app',
  );

  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc',
    appId: '1:519372037423:android:aa5618a6f79350546ed5da',
    messagingSenderId: '519372037423',
    projectId: 'sony-cable-network',
    storageBucket: 'sony-cable-network.firebasestorage.app',
  );

  static const FirebaseOptions ios = FirebaseOptions(
    apiKey: 'AIzaSyAO-uwNtzknX2sDQREZbdSO-BTL9ZuoLDc',
    appId: '1:519372037423:ios:aa5618a6f79350546ed5da',
    messagingSenderId: '519372037423',
    projectId: 'sony-cable-network',
    storageBucket: 'sony-cable-network.firebasestorage.app',
  );
}
