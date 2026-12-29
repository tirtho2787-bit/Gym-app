import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'demo.dart';

/// Set when building: flutter build apk --dart-define=API_URL=https://your-worker.workers.dev
const builtInServer = String.fromEnvironment('API_URL');

/// The sign-in token is kept encrypted, with its key in the phone's own key store.
const _vault = FlutterSecureStorage();

/// A computer on the same Wi-Fi, used only for testing.
bool isLocal(String host) =>
    host == 'localhost' || RegExp(r'^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$').hasMatch(host);

/// Adds the missing part of an address someone typed: https, or http for a computer on the same Wi-Fi.
String fullAddress(String typed) {
  final s = typed.trim().replaceAll(RegExp(r'/+$'), '');
  if (s.isEmpty || s.contains('://')) return s;
  return '${isLocal(s.split(RegExp(r'[:/]')).first) ? 'http' : 'https'}://$s';
}

class ApiError implements Exception {
  ApiError(this.message, {this.signedOut = false});
  final String message;
  final bool signedOut;
  @override
  String toString() => message;
}

class Api {
  Api({http.Client? client}) : _client = client ?? http.Client();
  http.Client _client;
  bool get isDemo => _client is DemoClient;
  String server = builtInServer;
  String? token;

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    try {
      token = await _vault.read(key: 'token');
    } on PlatformException {
      token = null; // The phone lost its key, for example after a restore. Signing in again fixes it.
    }
    server = p.getString('server') ?? builtInServer;
  }

  Future<Map<String, dynamic>> _send(String method, String path, [Object? body]) async =>
      await _raw(method, path, body) as Map<String, dynamic>;

  Future<dynamic> _raw(String method, String path, [Object? body]) async {
    final uri = Uri.tryParse('$server/api$path');
    if (uri == null || !uri.isScheme('https') && !uri.isScheme('http')) {
      throw ApiError('Enter the server address your gym gave you.');
    }
    // A PIN or token must never cross the internet unencrypted.
    if (uri.isScheme('http') && !isLocal(uri.host)) throw ApiError('This address is not secure. Use one that starts with https.');
    final req = http.Request(method, uri)..headers['Content-Type'] = 'application/json';
    if (token != null) req.headers['Authorization'] = 'Bearer $token';
    if (body != null) req.body = jsonEncode(body);
    http.Response res;
    try {
      res = await http.Response.fromStream(await _client.send(req)).timeout(const Duration(seconds: 20));
    } catch (_) {
      throw ApiError('No connection. Check the internet and try again.');
    }
    dynamic data;
    try {
      data = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      throw ApiError('The server gave an unexpected answer. Check the server address.');
    }
    if (res.statusCode >= 400) {
      throw ApiError(data is Map && data['error'] is String ? data['error'] as String : 'Something went wrong. Try again.',
          signedOut: res.statusCode == 401);
    }
    return data;
  }

  /// Uses made-up data on this phone. It is not saved, so the next start shows sign-in again.
  void startDemo() {
    _client = DemoClient();
    server = demoServer;
    token = 'demo';
  }

  Future<void> signIn(String phone, String pin) async {
    token = null;
    final r = await _send('POST', '/login', {'phone': phone, 'pin': pin});
    token = r['token'] as String;
    final p = await SharedPreferences.getInstance();
    await _vault.write(key: 'token', value: token);
    await p.setString('server', server);
  }

  Future<void> signOut() async {
    try {
      await _send('POST', '/me/logout', {});
    } catch (_) {} // Signing out on this phone must work offline too.
    await forget();
  }

  Future<void> forget() async {
    token = null;
    if (isDemo) {
      _client = http.Client();
      server = builtInServer;
    }
    final p = await SharedPreferences.getInstance();
    await _vault.delete(key: 'token');
    await p.remove('seen');
    await p.remove('sets');
  }

  Future<Map<String, dynamic>> me() => _send('GET', '/me');
  Future<Map<String, dynamic>> checkIn(String code) => _send('POST', '/me/checkin', {'code': code});
  Future<void> changePin(String current, String next) => _send('POST', '/me/pin', {'current': current, 'next': next});
  Future<void> reportPayment({required String purpose, int? planId, required int amount, required String utr}) =>
      _send('POST', '/me/payments', {'purpose': purpose, 'plan_id': planId, 'amount': amount, 'utr': utr});
  Future<List<Map<String, dynamic>>> newNotifications(int after) async =>
      (await _raw('GET', '/me/notifications?after=$after') as List).cast<Map<String, dynamic>>();
}
