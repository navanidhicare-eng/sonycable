import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

http.Client createNxtHttpClient() {
  final ioClient = HttpClient()
    ..badCertificateCallback = (X509Certificate cert, String host, int port) =>
        host == 'lcoportalnew6.nxtdigital.in';
  return IOClient(ioClient);
}
