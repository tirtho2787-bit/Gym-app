import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:gym_member/api.dart';
import 'package:gym_member/main.dart';
import 'package:gym_member/pay.dart';
import 'package:gym_member/scan.dart';
import 'package:gym_member/ui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

Map<String, dynamic> me({int due = 1200, int pending = 0, String upi = 'demo@upi'}) => {
      'id': 2, 'name': 'Priya Sen', 'phone': '9000000011', 'joined_on': '2026-11-18', 'plan_name': 'Quarterly', 'start_date': '2026-11-18', 'end_date': '2027-02-17', 'status': 'active', 'days_left': 51,
      'due': due, 'pending': pending, 'today': '2026-12-28',
      'payments': [{'id': 1, 'amount': 1500, 'status': 'confirmed', 'paid_on': '2026-12-28', 'receipt_token': 'abc', 'receipt_no': 2}],
      'checkins': [{'day': '2026-12-27', 'at': ''}, {'day': '2026-11-30', 'at': ''}],
      'notifications': [{'id': 7, 'kind': 'receipt', 'title': '₹1,500 received', 'body': 'Receipt R-0002 is in the app.', 'day': '2026-12-28'}],
      'plans': [{'id': 1, 'name': 'Monthly', 'length': 45, 'unit': 'day', 'price': 1000}],
      'gym': {'name': 'Demo Fitness', 'logo': null, 'rules': 'Carry a towel.\n\nRe-rack your weights.', 'upi_id': upi, 'upi_name': 'Demo Fitness'},
    };

void main() {
  final sent = <http.Request>[];
  Future<void> open(WidgetTester t, Map<String, dynamic> data, {String? token = 't', int status = 200}) async {
    SharedPreferences.setMockInitialValues({'server': 'https://gym.test'});
    FlutterSecureStorage.setMockInitialValues({'token': ?token});
    sent.clear();
    final api = Api(client: MockClient((r) async {
      sent.add(r);
      final body = r.url.path == '/api/login' ? {'token': 'new'} : r.url.path == '/api/me' ? data : {'ok': true};
      return http.Response.bytes(utf8.encode(jsonEncode(status == 200 ? body : {'error': 'Your sign-in has ended. Sign in again.'})), status);
    }));
    await api.load();
    t.view.physicalSize = const Size(360, 740);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.pumpWidget(GymApp(api: api));
    await t.pumpAndSettle();
  }

  testWidgets('home shows the plan, days left and dues', (t) async {
    await open(t, me());
    expect(find.text('51'), findsOneWidget);
    expect(find.text('17 Feb 2027'), findsOneWidget);
    expect(find.text('₹1,200'), findsOneWidget);
    expect(find.text('Pay now'), findsOneWidget);
    expect(find.text('1 this month'), findsOneWidget);
  });

  testWidgets('paying dues sends the UTR, and a short UTR is caught first', (t) async {
    await open(t, me());
    await t.tap(find.text('Pay now'));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Send to gym'), 200, scrollable: find.byType(Scrollable).first);
    await t.enterText(find.byType(CupertinoTextField), '123');
    await t.tap(find.text('Send to gym'));
    await t.pumpAndSettle();
    expect(sent.where((r) => r.url.path == '/api/me/payments'), isEmpty);
    await t.scrollUntilVisible(find.text('Send to gym'), 200, scrollable: find.byType(Scrollable).first);
    await t.enterText(find.byType(CupertinoTextField), '4123 4567 8901');
    await t.tap(find.text('Send to gym'));
    await t.pumpAndSettle();
    final r = sent.firstWhere((r) => r.url.path == '/api/me/payments');
    expect(jsonDecode(r.body), {'purpose': 'dues', 'plan_id': null, 'amount': 1200, 'utr': '412345678901'});
    expect(r.headers['Authorization'], 'Bearer t');
  });

  testWidgets('a waiting payment hides the pay buttons', (t) async {
    await open(t, me(pending: 1));
    expect(find.textContaining('waiting for the gym'), findsOneWidget);
    expect(find.text('Pay now'), findsNothing);
  });

  testWidgets('without a UPI ID the member is sent to the desk', (t) async {
    await open(t, me(upi: ''));
    expect(find.text('Pay at the desk'), findsOneWidget);
    expect(find.text('Pay now'), findsNothing);
    await t.tap(find.text('Payments'));
    await t.pumpAndSettle();
    expect(find.text('Pay your fees at the front desk.'), findsOneWidget);
  });

  testWidgets('renewing starts from the Payments tab', (t) async {
    await open(t, me(due: 0));
    await t.tap(find.text('Payments'));
    await t.pumpAndSettle();
    await t.tap(find.text('Monthly'));
    await t.pumpAndSettle();
    expect(find.text('Monthly plan'), findsOneWidget);
    expect(find.text('Open UPI app'), findsOneWidget);
  });

  testWidgets('the gym rules and its own plan lengths are shown', (t) async {
    await open(t, me());
    await t.tap(find.text('Payments'));
    await t.pumpAndSettle();
    expect(find.text('45 days'), findsOneWidget);
    await t.tap(find.text('Account'));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Re-rack your weights.'), 200, scrollable: find.byType(Scrollable).hitTestable().first);
    expect(find.text('Carry a towel.'), findsOneWidget);
  });

  testWidgets('a PIN is never sent to an unencrypted internet address', (t) async {
    await open(t, me(), token: null);
    await t.tap(find.text('Change server').hitTestable());
    await t.pumpAndSettle();
    await t.enterText(find.byType(CupertinoTextField).at(2), 'http://gym.example.com');
    await t.ensureVisible(find.text('Sign in'));
    await t.tap(find.text('Sign in'));
    await t.pumpAndSettle();
    expect(find.textContaining('not secure'), findsOneWidget);
    expect(sent, isEmpty);
  });

  testWidgets('sign in opens home', (t) async {
    await open(t, me(), token: null);
    await t.enterText(find.byType(CupertinoTextField).at(0), '9000000011');
    await t.enterText(find.byType(CupertinoTextField).at(1), '123456');
    await t.tap(find.text('Sign in'));
    await t.pumpAndSettle();
    expect(find.text('Priya Sen'), findsOneWidget);
  });

  testWidgets('the demo works without a server', (t) async {
    await open(t, me(), token: null);
    await t.tap(find.text('Try the demo'));
    await t.pumpAndSettle();
    expect(sent, isEmpty);
    await t.tap(find.text('Pay now'));
    await t.pumpAndSettle();
    await t.tap(find.text('Open UPI app'));
    await t.pumpAndSettle();
    expect(find.textContaining('no real payment opens'), findsOneWidget);
    await t.scrollUntilVisible(find.text('Send to gym'), 200, scrollable: find.byType(Scrollable).first);
    await t.enterText(find.byType(CupertinoTextField), '412345678901');
    await t.tap(find.text('Send to gym'));
    await t.pumpAndSettle();
    expect(find.textContaining('waiting for the gym'), findsOneWidget);
    expect(sent, isEmpty);
  });

  testWidgets('an ended session returns to sign-in', (t) async {
    await open(t, me(), status: 401);
    expect(find.text('Welcome to your gym'), findsOneWidget);
  });

  testWidgets('check-in result warns when the plan has ended', (t) async {
    await t.pumpWidget(CupertinoApp(theme: theme, home: const CheckedIn(result: {'already': false, 'status': 'expired', 'days_left': -3, 'due': 0})));
    expect(find.text('You are checked in'), findsOneWidget);
    expect(find.textContaining('Your plan has ended'), findsOneWidget);
    expect(find.text('0'), findsOneWidget);
  });

  test('typed server addresses', () {
    expect(fullAddress(' gym-app.example.workers.dev/ '), 'https://gym-app.example.workers.dev');
    expect(fullAddress('192.168.0.4:8787'), 'http://192.168.0.4:8787');
    expect(fullAddress('10.evil.com'), 'https://10.evil.com');
    expect(isLocal('172.32.0.1'), isFalse);
  });

  test('money, dates and the UPI link', () {
    expect(rupees(999), '₹999');
    expect(rupees(123456), '₹1,23,456');
    expect(niceDay('2026-02-05'), '5 Feb 2026');
    expect(upiLink(upiId: 'a@b', name: 'Fit & Co', amount: 1200, note: 'Gym fee, member 2').toString(),
        'upi://pay?pa=a@b&pn=Fit%20%26%20Co&am=1200.00&cu=INR&tn=Gym%20fee%2C%20member%202');
  });
}
