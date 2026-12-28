import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'pay.dart';
import 'reminders.dart';
import 'scan.dart';
import 'ui.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = Api();
  await api.load();
  runApp(GymApp(api: api, startBackground: startReminders, stopBackground: stopReminders));
}

Future<void> _nothing() async {}

class GymApp extends StatefulWidget {
  const GymApp({super.key, required this.api, this.startBackground = _nothing, this.stopBackground = _nothing});
  final Api api;
  final Future<void> Function() startBackground, stopBackground;
  @override
  State<GymApp> createState() => _GymAppState();
}

class _GymAppState extends State<GymApp> {
  late bool _in = widget.api.token != null;

  @override
  void initState() {
    super.initState();
    if (_in) unawaited(widget.startBackground());
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'My Gym',
        theme: theme,
        debugShowCheckedModeBanner: false,
        builder: (_, child) => AnnotatedRegion<SystemUiOverlayStyle>(
            value: SystemUiOverlayStyle.dark.copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: floor, systemNavigationBarIconBrightness: Brightness.dark), child: child!),
        home: _in
            ? HomeScreen(
                api: widget.api,
                onSignedOut: () async {
                  await widget.api.forget();
                  await widget.stopBackground();
                  if (mounted) setState(() => _in = false);
                })
            : SignInScreen(
                api: widget.api,
                onSignedIn: () {
                  setState(() => _in = true);
                  unawaited(widget.startBackground());
                }),
      );
}

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key, required this.api, required this.onSignedIn});
  final Api api;
  final VoidCallback onSignedIn;
  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _phone = TextEditingController(), _pin = TextEditingController();
  late final _server = TextEditingController(text: widget.api.server);
  late bool _showServer = widget.api.server.isEmpty;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _phone.dispose();
    _pin.dispose();
    _server.dispose();
    super.dispose();
  }

  Future<void> _go() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    widget.api.server = fullAddress(_server.text);
    try {
      await widget.api.signIn(_phone.text, _pin.text.trim());
      widget.onSignedIn();
    } on ApiError catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Mark(),
                const SizedBox(height: 18),
                Text('Sign in to your gym', style: display.copyWith(fontSize: 38)),
                const SizedBox(height: 6),
                const Text('Use the PIN your gym gave you.', style: TextStyle(color: soft)),
                const SizedBox(height: 22),
                if (_error != null) ErrorNote(_error!),
                TextField(controller: _phone, keyboardType: TextInputType.phone, textInputAction: TextInputAction.next, decoration: const InputDecoration(labelText: 'Mobile number')),
                const SizedBox(height: 14),
                TextField(controller: _pin, keyboardType: TextInputType.number, obscureText: true, maxLength: 6, onSubmitted: (_) => _go(), decoration: const InputDecoration(labelText: '6-digit PIN', counterText: '')),
                const SizedBox(height: 14),
                if (_showServer) ...[
                  TextField(controller: _server, keyboardType: TextInputType.url, autocorrect: false, decoration: const InputDecoration(labelText: 'Server address')),
                  const SizedBox(height: 14),
                ],
                FilledButton(onPressed: _busy ? null : _go, child: Text(_busy ? 'Signing in…' : 'Sign in')),
                if (builtInServer.isEmpty) ...[
                  const SizedBox(height: 10),
                  OutlinedButton(
                      onPressed: _busy
                          ? null
                          : () {
                              widget.api.startDemo();
                              widget.onSignedIn();
                            },
                      child: const Text('Try the demo')),
                ],
                if (!_showServer) Center(child: TextButton(onPressed: () => setState(() => _showServer = true), child: const Text('Change server'))),
              ]),
            ),
          ),
        ),
      );
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final Future<void> Function() onSignedOut;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  Map<String, dynamic>? _me;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
  }

  Future<void> _load() async {
    try {
      final me = await widget.api.me();
      final notes = me['notifications'] as List;
      if (notes.isNotEmpty) await markSeen(notes.first['id'] as int);
      if (mounted) {
        setState(() {
          _me = me;
          _error = null;
        });
      }
    } on ApiError catch (e) {
      if (e.signedOut) return widget.onSignedOut();
      if (mounted) setState(() => _error = e.message);
    }
  }

  void _say(String s) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s)));

  Future<void> _pay(String purpose, String title, int amount, [int? planId]) async {
    final sent = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => PayScreen(api: widget.api, gym: _me!['gym'] as Map<String, dynamic>, purpose: purpose, title: title, amount: amount, planId: planId, memberId: _me!['id'] as int)));
    if (sent == true && mounted) _say('Sent. You get a receipt here when the gym confirms it.');
    await _load();
  }

  Future<void> _choosePlan() async {
    final plans = (_me!['plans'] as List).cast<Map<String, dynamic>>().where((p) => (p['price'] as int) > 0);
    final p = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 20, 16, 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Choose a plan', style: display.copyWith(fontSize: 26)),
            for (final p in plans)
              ListTile(contentPadding: EdgeInsets.zero, title: Text(p['name'] as String, style: strong), subtitle: Text(planLength(p)), trailing: Text(rupees(p['price'] as int), style: display.copyWith(fontSize: 24)), onTap: () => Navigator.pop(c, p)),
          ]),
        ),
      ),
    );
    if (p != null) await _pay('renewal', '${p['name']} plan', p['price'] as int, p['id'] as int);
  }

  Future<void> _checkIn() async {
    await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => ScanScreen(api: widget.api)));
    await _load();
  }

  Future<void> _changePin() async {
    final a = TextEditingController(), b = TextEditingController();
    InputDecoration d(String l) => InputDecoration(labelText: l, counterText: '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Change PIN'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: a, obscureText: true, maxLength: 6, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly], decoration: d('Current PIN')),
          const SizedBox(height: 12),
          TextField(controller: b, obscureText: true, maxLength: 6, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly], decoration: d('New 6-digit PIN')),
        ]),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')), TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Change PIN'))],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.changePin(a.text, b.text);
      if (mounted) _say('PIN changed');
    } on ApiError catch (e) {
      if (mounted) _say(e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = _me;
    return Scaffold(
      appBar: AppBar(title: me == null ? const Text('My Gym') : _gymName(me['gym'] as Map), actions: [
        PopupMenuButton<String>(
          tooltip: 'Menu',
          onSelected: (v) async {
            if (v == 'pin') return _changePin();
            if (v == 'sample') return showSample();
            await widget.api.signOut();
            await widget.onSignedOut();
          },
          itemBuilder: (_) => [if (widget.api.isDemo) const PopupMenuItem(value: 'sample', child: Text('Show a sample reminder')), const PopupMenuItem(value: 'pin', child: Text('Change PIN')), const PopupMenuItem(value: 'out', child: Text('Sign out'))],
        ),
      ]),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
          if (_error != null) ...[ErrorNote(_error!), if (me == null) FilledButton(onPressed: _load, child: const Text('Try again'))],
          if (me == null && _error == null) const Padding(padding: EdgeInsets.all(60), child: Center(child: CircularProgressIndicator())),
          if (me != null && widget.api.isDemo) const Padding(padding: EdgeInsets.only(bottom: 12), child: Text('Demo with made-up data. The gym confirms a payment about 10 seconds after you send it; pull down to refresh.', style: TextStyle(color: soft))),
          if (me != null) ..._content(me),
        ]),
      ),
      bottomNavigationBar: me == null ? null : SafeArea(minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: FilledButton.icon(onPressed: _checkIn, icon: const Icon(Icons.qr_code_scanner), label: const Text('Scan to check in'))),
    );
  }

  Widget _gymName(Map gym) => Row(children: [
        if (gym['logo'] != null) ...[
          ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: Image.network('${widget.api.server}${gym['logo']}', width: 40, height: 40, cacheWidth: 160, fit: BoxFit.contain, excludeFromSemantics: true, errorBuilder: (_, _, _) => const SizedBox.shrink())),
          const SizedBox(width: 12),
        ],
        Flexible(child: Text(gym['name'] as String, overflow: TextOverflow.ellipsis)),
      ]);

  List<Widget> _content(Map<String, dynamic> me) {
    final status = me['status'] as String, due = me['due'] as int, pending = (me['pending'] as int) > 0;
    final canPay = ((me['gym'] as Map)['upi_id'] as String).isNotEmpty;
    final payments = (me['payments'] as List).cast<Map<String, dynamic>>();
    final visits = (me['checkins'] as List).cast<Map<String, dynamic>>();
    final notes = (me['notifications'] as List).cast<Map<String, dynamic>>();
    final month = (me['today'] as String).substring(0, 7);
    final thisMonth = visits.where((v) => (v['day'] as String).startsWith(month)).length;
    final start = me['start_date'] as String?, end = me['end_date'] as String?;
    final rules = ((me['gym'] as Map)['rules'] as String? ?? '').split('\n').where((r) => r.trim().isNotEmpty);
    final total = start == null || end == null ? 1 : DateTime.parse(end).difference(DateTime.parse(start)).inDays + 1;
    return [
      HomeHero(children: [
        Center(child: Plate(status: status, days: me['days_left'] as int?, left: status == 'none' ? 1 : ((me['days_left'] as int) + 1) / total)),
        const SizedBox(height: 16),
        Center(child: Text(me['name'] as String, style: display.copyWith(fontSize: 32, color: Colors.white), textAlign: TextAlign.center)),
        Center(child: Text(end == null ? 'You have no plan yet' : '${me['plan_name']} plan, ${status == 'expired' ? 'ended' : 'ends'} ${niceDay(end)}', textAlign: TextAlign.center)),
        if (due > 0) Padding(padding: const EdgeInsets.only(top: 6), child: Center(child: Text('${rupees(due)} due', style: strong.copyWith(color: plateYellow, fontSize: 20)))),
        const SizedBox(height: 16),
        if (pending)
          const Text('Your payment is waiting for the gym to confirm it. The receipt will show here.', textAlign: TextAlign.center)
        else if (!canPay)
          const Text('Pay your fees at the front desk.', textAlign: TextAlign.center)
        else ...[
          if (due > 0) ...[FilledButton(style: onDarkMain, onPressed: () => _pay('dues', 'Fees due', due), child: Text('Pay ${rupees(due)}')), const SizedBox(height: 10)],
          OutlinedButton(style: onDarkQuiet, onPressed: _choosePlan, child: Text(end == null ? 'Choose a plan' : 'Renew plan')),
        ],
      ]),
      Sheet(title: 'Visits this month: $thisMonth', children: [
        VisitStrip(today: me['today'] as String, days: {for (final v in visits) v['day'] as String}),
        const SizedBox(height: 12),
        Text(visits.isEmpty ? 'Scan the QR poster by the door on your next visit.' : 'Last visit ${niceDay(visits.first['day'] as String)}'),
      ]),
      if (payments.isNotEmpty)
        Sheet(title: 'Payments', children: [
          for (final p in payments)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(rupees(p['amount'] as int), style: strong), Text(niceDay(p['paid_on'] as String), style: const TextStyle(color: soft))])),
                if (p['status'] == 'confirmed')
                  TextButton(onPressed: () => widget.api.isDemo ? _say('Receipts open here once the gym is online') : launchUrl(Uri.parse('${widget.api.server}/r/${p['receipt_token']}'), mode: LaunchMode.externalApplication), child: const Text('View receipt'))
                else
                  Text(switch (p['status']) { 'pending' => 'Waiting', 'rejected' => 'Not found', _ => 'Cancelled' }, style: const TextStyle(color: soft)),
              ]),
            ),
        ]),
      if (notes.isNotEmpty)
        Sheet(title: 'Messages', children: [
          for (final n in notes.take(10))
            Padding(padding: const EdgeInsets.only(bottom: 12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(n['title'] as String, style: strong), Text(n['body'] as String), Text(niceDay(n['day'] as String), style: const TextStyle(color: soft, fontSize: 15))])),
        ]),
      if (rules.isNotEmpty)
        Sheet(title: 'Gym rules', children: [
          for (final r in rules) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(r.trim())),
        ]),
    ];
  }
}
