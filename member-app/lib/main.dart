import 'dart:async';

import 'package:flutter/cupertino.dart';

import 'api.dart';
import 'home.dart';
import 'reminders.dart';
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
  Widget build(BuildContext context) => CupertinoApp(
        title: 'My Gym',
        theme: theme,
        debugShowCheckedModeBanner: false,
        home: _in
            ? Home(
                api: widget.api,
                onSignedOut: () async {
                  await widget.api.forget();
                  await widget.stopBackground();
                  if (mounted) setState(() => _in = false);
                })
            : SignIn(
                api: widget.api,
                onSignedIn: () {
                  setState(() => _in = true);
                  unawaited(widget.startBackground());
                }),
      );
}

class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.api, required this.onSignedIn});
  final Api api;
  final VoidCallback onSignedIn;
  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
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
    var s = _server.text.trim().replaceAll(RegExp(r'/+$'), '');
    if (s.isNotEmpty && !s.contains('://')) s = 'https://$s';
    widget.api.server = s;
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
  Widget build(BuildContext context) => CupertinoPageScaffold(
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(children: [
                ClipRRect(borderRadius: BorderRadius.circular(19), child: Image.asset('assets/icon.png', width: 84, height: 84, excludeFromSemantics: true)),
                const SizedBox(height: 18),
                const T('Welcome to your gym', size: 29, weight: bold, align: TextAlign.center),
                const SizedBox(height: 4),
                const T('Sign in with the PIN your gym gave you.', color: second, align: TextAlign.center),
                const SizedBox(height: 26),
                if (_error != null) ErrorNote(_error!),
                Rows(children: [
                  Input(label: 'Mobile', controller: _phone, keyboard: TextInputType.phone, hint: '10 digits'),
                  Input(label: 'PIN', controller: _pin, keyboard: TextInputType.number, secret: true, max: 6, hint: '6 digits', done: _go),
                  if (_showServer) Input(label: 'Server', controller: _server, keyboard: TextInputType.url, hint: 'Address from your gym'),
                ]),
                BigButton(_busy ? 'Signing in…' : 'Sign in', onPressed: _busy ? null : _go),
                if (builtInServer.isEmpty) ...[
                  const SizedBox(height: 10),
                  BigButton('Try the demo',
                      quiet: true,
                      onPressed: _busy
                          ? null
                          : () {
                              widget.api.startDemo();
                              widget.onSignedIn();
                            }),
                ],
                if (!_showServer) CupertinoButton(onPressed: () => setState(() => _showServer = true), child: const T('Change server', size: 15, color: tint)),
              ]),
            ),
          ),
        ),
      );
}
