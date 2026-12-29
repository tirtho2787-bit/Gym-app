import 'dart:convert';

import 'package:http/http.dart' as http;

const demoServer = 'https://demo.invalid';

/// Stands in for the gym server so the app can be tried before anything is online.
/// Nothing leaves the phone, and everything resets when the app is closed.
class DemoClient extends http.BaseClient {
  DemoClient() {
    _payments.add(_paid(1, 1500, _day(-40)));
    _note('₹1,200 fee due', 'You have ₹1,200 left to pay at Demo Fitness.', 'dues');
  }

  final _payments = <Map<String, dynamic>>[], _notes = <Map<String, dynamic>>[];
  final _visits = <String>[_day(-1), _day(-3), _day(-4), _day(-6)];
  static const _plans = [
    {'id': 1, 'name': 'Monthly', 'length': 1, 'unit': 'month', 'price': 1000},
    {'id': 2, 'name': 'Quarterly', 'length': 3, 'unit': 'month', 'price': 2700},
    {'id': 4, 'name': 'Yearly', 'length': 12, 'unit': 'month', 'price': 9000},
  ];
  static const _workout = {
    'id': 1, 'name': 'Push, pull, legs',
    'days': [
      {'name': 'Push', 'items': [{'ex': 'bench', 'name': 'Bench press', 'sets': 4, 'reps': '8'}, {'ex': 'press', 'name': 'Overhead press', 'sets': 3, 'reps': '8-10'}, {'ex': 'raise', 'name': 'Lateral raise', 'sets': 3, 'reps': '12'}, {'ex': 'triceps', 'name': 'Triceps extension', 'sets': 3, 'reps': '12'}]},
      {'name': 'Pull', 'items': [{'ex': 'deadlift', 'name': 'Deadlift', 'sets': 3, 'reps': '5'}, {'ex': 'pullup', 'name': 'Pull-up', 'sets': 3, 'reps': '6-8'}, {'ex': 'row', 'name': 'Bent-over row', 'sets': 3, 'reps': '10'}, {'ex': 'curl', 'name': 'Biceps curl', 'sets': 3, 'reps': '12'}]},
      {'name': 'Legs', 'items': [{'name': 'Cycling', 'sets': 1, 'reps': '10 min'}, {'ex': 'squat', 'name': 'Barbell squat', 'sets': 4, 'reps': '8'}, {'ex': 'lunge', 'name': 'Dumbbell lunge', 'sets': 3, 'reps': '10'}, {'ex': 'crunch', 'name': 'Crunch', 'sets': 3, 'reps': '15'}]},
    ],
  };
  int _due = 1200, _left = 5;
  DateTime? _confirmAt;

  static String _day(int n) => DateTime.now().add(Duration(days: n)).toIso8601String().substring(0, 10);
  static Map<String, dynamic> _paid(int id, int amount, String day) =>
      {'id': id, 'amount': amount, 'status': 'confirmed', 'paid_on': day, 'receipt_no': id, 'receipt_token': 'demo'};
  void _note(String title, String body, String kind) =>
      _notes.insert(0, {'id': _notes.length + 1, 'kind': kind, 'title': title, 'body': body, 'day': _day(0)});

  /// The real owner checks the bank and taps Confirm. The demo does that by itself after a few seconds.
  void _confirmIfReady() {
    if (_confirmAt == null || DateTime.now().isBefore(_confirmAt!)) return;
    _confirmAt = null;
    final p = _payments.first;
    p['status'] = 'confirmed';
    if (p['purpose'] == 'dues') {
      _due = 0;
    } else {
      _left += (_plans.firstWhere((x) => x['id'] == p['plan_id'])['length'] as int) * 30;
    }
    _note('Payment received', 'Receipt R-${'${p['id']}'.padLeft(4, '0')} for your payment is in the app.', 'receipt');
  }

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final body = request is http.Request && request.body.isNotEmpty ? jsonDecode(request.body) as Map<String, dynamic> : const <String, dynamic>{};
    final (status, data) = _answer(request.url, body);
    return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode(data))), status);
  }

  (int, Object) _answer(Uri url, Map<String, dynamic> body) {
    _confirmIfReady();
    final status = _left <= 7 ? 'expiring' : 'active';
    switch (url.path) {
      case '/api/login':
        return (200, {'token': 'demo'});
      case '/api/me':
        return (200, {
          'id': 2, 'name': 'Priya Sen', 'phone': '9000000011', 'joined_on': _day(-86), 'plan_name': 'Quarterly', 'start_date': _day(_left - 90), 'end_date': _day(_left), 'status': status, 'days_left': _left,
          'due': _due, 'pending': _confirmAt == null ? 0 : 1, 'today': _day(0), 'payments': _payments,
          'checkins': [for (final d in _visits) {'day': d}], 'notifications': _notes, 'plans': _plans, 'workout': _workout,
          'gym': {'name': 'Demo Fitness', 'logo': null, 'rules': 'Carry a clean towel and separate gym shoes.\nPut plates and dumbbells back after your set.', 'upi_id': 'demo-gym@example', 'upi_name': 'Demo Fitness'},
        });
      case '/api/me/payments':
        _payments.insert(0, {'id': _payments.length + 1, 'purpose': body['purpose'], 'plan_id': body['plan_id'], 'amount': body['amount'], 'status': 'pending', 'paid_on': _day(0)});
        _confirmAt = DateTime.now().add(const Duration(seconds: 10));
        return (201, {'ok': true});
      case '/api/me/checkin':
        if (!'${body['code']}'.startsWith('GYMDOOR:')) return (400, {'error': 'This is not the check-in code for your gym. Scan the poster at the door.'});
        final already = _visits.contains(_day(0));
        if (!already) _visits.insert(0, _day(0));
        return (200, {'already': already, 'status': status, 'days_left': _left, 'due': _due});
      case '/api/me/notifications':
        final after = int.parse(url.queryParameters['after'] ?? '0');
        return (200, [for (final n in _notes.reversed) if ((n['id'] as int) > after) n]);
      case '/api/me/pin' || '/api/me/logout':
        return (200, {'ok': true});
    }
    return (404, {'error': 'Not found.'});
  }
}
