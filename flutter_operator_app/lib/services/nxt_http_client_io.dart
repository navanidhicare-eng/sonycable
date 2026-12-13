import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

http.Client createNxtHttpClient() {
  return IOClient(HttpClient());
}
