import 'package:flutter/cupertino.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'pay.dart';
import 'reminders.dart';
import 'scan.dart';
import 'ui.dart';
import 'workout.dart';

typedef Json = Map<String, dynamic>;
List<Json> _list(Object? v) => (v as List).cast<Json>();

/// Four tabs over one copy of the member's data.
class Home extends StatefulWidget {
  const Home({super.key, required this.api, required this.onSignedOut});
  final Api api;
  final Future<void> Function() onSignedOut;
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> with WidgetsBindingObserver {
  final _data = ValueNotifier<(Json?, String?)>((null, null));

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _data.dispose();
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
      if (mounted) _data.value = (me, null);
    } on ApiError catch (e) {
      if (e.signedOut) return widget.onSignedOut();
      if (mounted) _data.value = (_data.value.$1, e.message);
    }
  }

  Json get _me => _data.value.$1!;
  Future<R?> _push<R>(Widget screen) => Navigator.of(context, rootNavigator: true).push<R>(CupertinoPageRoute(fullscreenDialog: true, builder: (_) => screen));

  int? get _total => _me['end_date'] == null ? null : DateTime.parse(_me['end_date'] as String).difference(DateTime.parse(_me['start_date'] as String)).inDays + 1;

  Future<void> _checkIn() async {
    await _push<bool>(ScanScreen(api: widget.api, total: _total));
    await _load();
  }

  Future<void> _pay(String purpose, String title, int amount, [int? planId]) async {
    final sent = await _push<bool>(PayScreen(api: widget.api, gym: _me['gym'] as Json, purpose: purpose, title: title, amount: amount, planId: planId, memberId: _me['id'] as int));
    await _load();
    if (sent == true && mounted) await tell(context, 'Sent to your gym', 'You get a receipt here when they confirm it.');
  }

  @override
  Widget build(BuildContext context) => CupertinoTabScaffold(
        tabBar: CupertinoTabBar(activeColor: tint, inactiveColor: second, items: const [
          BottomNavigationBarItem(icon: Icon(CupertinoIcons.house_fill), label: 'Home'),
          BottomNavigationBarItem(icon: Icon(CupertinoIcons.flame_fill), label: 'Workout'),
          BottomNavigationBarItem(icon: Icon(CupertinoIcons.creditcard_fill), label: 'Payments'),
          BottomNavigationBarItem(icon: Icon(CupertinoIcons.person_crop_circle_fill), label: 'Account'),
        ]),
        tabBuilder: (_, tab) => ValueListenableBuilder(
          valueListenable: _data,
          builder: (context, value, _) {
            final (me, error) = value;
            return CupertinoPageScaffold(
              child: CustomScrollView(physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()), slivers: [
                CupertinoSliverNavigationBar(
                    heroTag: 'tab$tab', trailing: tab == 0 && me != null ? _logo(me['gym'] as Json) : null, transitionBetweenRoutes: false, border: null,
                    largeTitle: Text(switch (tab) { 0 => me == null ? 'My Gym' : (me['gym'] as Json)['name'] as String, 1 => 'Workout', 2 => 'Payments', _ => 'Account' })),
                CupertinoSliverRefreshControl(onRefresh: _load),
                SliverSafeArea(
                  top: false,
                  sliver: SliverPadding(
                    padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
                    sliver: SliverList.list(children: [
                      if (error != null) ErrorNote(error),
                      if (me == null && error == null) const Padding(padding: EdgeInsets.all(80), child: CupertinoActivityIndicator(radius: 14)),
                      if (me == null && error != null) BigButton('Try again', onPressed: _load),
                      if (me != null) ...switch (tab) { 0 => _home(me), 1 => [WorkoutTab(workout: me['workout'] as Json?, today: me['today'] as String)], 2 => _payments(me), _ => _account(me) },
                    ]),
                  ),
                ),
              ]),
            );
          },
        ),
      );

  Widget? _logo(Json gym) => gym['logo'] == null
      ? null
      : ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: ColoredBox(
              color: CupertinoColors.white,
              child: Image.network('${widget.api.server}${gym['logo']}', width: 34, height: 34, cacheWidth: 136, fit: BoxFit.contain, excludeFromSemantics: true, errorBuilder: (_, _, _) => const SizedBox.shrink())));

  // ---- Home ----
  List<Widget> _home(Json me) {
    final due = me['due'] as int, days = _list(me['checkins']).map((v) => v['day'] as String).toSet();
    final here = days.contains(me['today']);
    final month = (me['today'] as String).substring(0, 7), visits = days.where((d) => d.startsWith(month)).length;
    final notes = _list(me['notifications']);
    return [
      MemberCard(me: me, total: _total),
      const SizedBox(height: 14),
      BigButton(here ? 'Checked in today' : 'Check in', icon: here ? CupertinoIcons.checkmark_circle_fill : CupertinoIcons.qrcode_viewfinder, quiet: here, onPressed: _checkIn),
      const SizedBox(height: 14),
      if (due > 0 || (me['pending'] as int) > 0) _dueCard(me),
      Panel(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [const Expanded(child: T('This week', weight: semibold)), T('$visits this month', size: 15, color: second)]),
          const SizedBox(height: 14),
          Week(today: DateTime.parse(me['today'] as String), visits: days),
        ]),
      ),
      if (notes.isNotEmpty) ...[
        const Heading('Messages'),
        Rows(children: [for (final n in notes.take(8)) RowItem(title: n['title'] as String, sub: '${n['body']}\n${niceDay(n['day'] as String)}')]),
      ],
      if (widget.api.isDemo) const T('Demo with made-up data. A payment you send is confirmed after about 10 seconds. Pull down to see it.', size: 14, color: second, align: TextAlign.center),
    ];
  }

  Widget _dueCard(Json me) {
    final due = me['due'] as int;
    if ((me['pending'] as int) > 0) {
      return const Panel(
          child: Row(children: [
        Icon(CupertinoIcons.clock_fill, color: Color(0xFFFF9F0A), size: 28),
        SizedBox(width: 12),
        Expanded(child: T('Your payment is waiting for the gym to confirm it.')),
      ]));
    }
    return Panel(
      child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const T('Fees due', size: 15, color: second), T(rupees(due), size: 28, weight: bold)])),
        if (_canPay(me))
          CupertinoButton(
              color: solid, borderRadius: BorderRadius.circular(22), padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 10),
              onPressed: () => _pay('dues', 'Fees due', due), child: const T('Pay now', color: CupertinoColors.white, weight: semibold))
        else
          const T('Pay at the desk', size: 15, color: second),
      ]),
    );
  }

  bool _canPay(Json me) => ((me['gym'] as Json)['upi_id'] as String).isNotEmpty;

  // ---- Payments ----
  List<Widget> _payments(Json me) {
    final pays = _list(me['payments']), plans = _list(me['plans']).where((p) => (p['price'] as int) > 0).toList();
    final waiting = (me['pending'] as int) > 0;
    return [
      if (waiting || (me['due'] as int) > 0) _dueCard(me),
      if (!waiting && plans.isNotEmpty) ...[
        Heading(me['end_date'] == null ? 'Choose a plan' : 'Renew'),
        Rows(
            foot: !_canPay(me)
                ? 'Pay your fees at the front desk.'
                : me['end_date'] != null && me['status'] != 'expired' ? 'A new plan starts when your current one ends, so you lose no days.' : null,
            children: [
              for (final p in plans)
                RowItem(
                    title: p['name'] as String, sub: planLength(p), end: rupees(p['price'] as int), endColor: CupertinoColors.label,
                    onTap: _canPay(me) ? () => _pay('renewal', '${p['name']} plan', p['price'] as int, p['id'] as int) : null),
            ]),
      ],
      const Heading('History'),
      Rows(children: [
        if (pays.isEmpty) const RowItem(title: 'No payments yet', color: second),
        for (final p in pays)
          p['status'] == 'confirmed'
              ? RowItem(title: rupees(p['amount'] as int), sub: niceDay(p['paid_on'] as String), end: 'Receipt', endColor: tint, onTap: () => _receipt(p))
              : RowItem(title: rupees(p['amount'] as int), sub: niceDay(p['paid_on'] as String), end: switch (p['status']) { 'pending' => 'Waiting', 'rejected' => 'Not found', _ => 'Cancelled' }),
      ]),
    ];
  }

  Future<void> _receipt(Json p) async {
    if (widget.api.isDemo) return tell(context, 'Receipt R-${'${p['receipt_no']}'.padLeft(4, '0')}', '${rupees(p['amount'] as int)} received on ${niceDay(p['paid_on'] as String)}. The full receipt opens here once your gym is online.');
    await launchUrl(Uri.parse('${widget.api.server}/r/${p['receipt_token']}'), mode: LaunchMode.externalApplication);
  }

  List<String> _rules(Json me) => [for (final r in ((me['gym'] as Json)['rules'] as String? ?? '').split('\n')) if (r.trim().isNotEmpty) r.trim()];

  // ---- Account ----
  List<Widget> _account(Json me) => [
        Panel(
          child: Row(children: [
            Container(
                width: 60, height: 60, alignment: Alignment.center,
                decoration: const BoxDecoration(shape: BoxShape.circle, color: Color(0xFF636366)),
                child: T((me['name'] as String).trim().split(RegExp(r'\s+')).take(2).map((w) => w.characters.first).join().toUpperCase(), size: 22, weight: semibold, color: CupertinoColors.white)),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [T(me['name'] as String, size: 21, weight: semibold), T(me['phone'] as String, color: second)])),
          ]),
        ),
        Rows(children: [
          RowItem(title: 'Gym', end: (me['gym'] as Json)['name'] as String),
          if (me['joined_on'] != null) RowItem(title: 'Member since', end: niceDay(me['joined_on'] as String)),
        ]),
        Rows(foot: widget.api.isDemo ? 'Shows how a plan reminder looks on this phone.' : null, children: [
          RowItem(title: 'Change PIN', onTap: () => _push<void>(ChangePin(api: widget.api))),
          if (widget.api.isDemo) const RowItem(title: 'Show a sample reminder', color: tint, onTap: showSample, chevron: false),
        ]),
        if (_rules(me).isNotEmpty) ...[const Heading('Gym rules'), Rows(children: [for (final r in _rules(me)) RowItem(title: r)])],
        Rows(children: [
          RowItem(title: 'Sign out', color: redText, chevron: false, onTap: () async {
            await widget.api.signOut();
            await widget.onSignedOut();
          }),
        ]),
      ];
}

/// The membership as a card, like a pass in a phone wallet. Dark in both modes.
class MemberCard extends StatelessWidget {
  const MemberCard({super.key, required this.me, required this.total});
  final Json me;
  final int? total;
  @override
  Widget build(BuildContext context) {
    final end = me['end_date'] as String?, status = me['status'] as String;
    const faint = Color(0xFFB4B4BA), white = CupertinoColors.white;
    Widget fact(String k, String v) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [T(k, size: 14, color: faint), T(v, weight: semibold, color: white)]);
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(22),
          gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF3A3A3F), Color(0xFF17171A)])),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [T(me['name'] as String, size: 26, weight: bold, color: white), const SizedBox(height: 2), T(end == null ? 'No plan yet' : '${me['plan_name']} plan', color: faint)])),
          const SizedBox(width: 12),
          DaysRing(status: status, days: me['days_left'] as int?, total: total, textColor: white, track: const Color(0x2EFFFFFF)),
        ]),
        if (end != null) ...[
          const SizedBox(height: 20),
          Row(children: [Expanded(child: fact('Started', niceDay(me['start_date'] as String))), Expanded(child: fact(status == 'expired' ? 'Ended' : 'Ends', niceDay(end)))]),
        ],
      ]),
    );
  }
}

/// Monday to Sunday, filled on the days the member came.
class Week extends StatelessWidget {
  const Week({super.key, required this.today, required this.visits});
  final DateTime today;
  final Set<String> visits;
  @override
  Widget build(BuildContext context) {
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    return Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
      for (var i = 0; i < 7; i++)
        Builder(builder: (context) {
          final d = DateTime(today.year, today.month, today.day - today.weekday + 1 + i), now = i == today.weekday - 1;
          final came = visits.contains('${d.year}-${'${d.month}'.padLeft(2, '0')}-${'${d.day}'.padLeft(2, '0')}');
          return Semantics(
            label: '${names[i]}, ${came ? 'visited' : 'no visit'}',
            excludeSemantics: true,
            child: Column(children: [
              T(names[i][0], size: 13, weight: now ? bold : FontWeight.w500, color: now ? CupertinoColors.label : second),
              const SizedBox(height: 6),
              Container(
                  width: 34, height: 34,
                  decoration: BoxDecoration(
                      shape: BoxShape.circle, color: came ? const Color(0xFF30D158) : CupertinoColors.tertiarySystemFill.resolveFrom(context),
                      border: now && !came ? Border.all(color: const Color(0xFF30D158), width: 2) : null),
                  child: came ? const Icon(CupertinoIcons.checkmark_alt, size: 20, color: CupertinoColors.black) : null),
            ]),
          );
        }),
    ]);
  }
}

class ChangePin extends StatefulWidget {
  const ChangePin({super.key, required this.api});
  final Api api;
  @override
  State<ChangePin> createState() => _ChangePinState();
}

class _ChangePinState extends State<ChangePin> {
  final _old = TextEditingController(), _new = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _old.dispose();
    _new.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!RegExp(r'^\d{6}$').hasMatch(_new.text)) return setState(() => _error = 'The new PIN must be 6 digits.');
    try {
      await widget.api.changePin(_old.text, _new.text);
      if (!mounted) return;
      await tell(context, 'PIN changed');
      if (mounted) Navigator.pop(context);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) => CupertinoPageScaffold(
        navigationBar: CupertinoNavigationBar(
            middle: const Text('Change PIN'),
            leading: CupertinoButton(padding: EdgeInsets.zero, onPressed: () => Navigator.pop(context), child: const T('Cancel', color: tint)),
            trailing: CupertinoButton(padding: EdgeInsets.zero, onPressed: _save, child: const T('Save', color: tint, weight: semibold))),
        child: SafeArea(
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 20, 16, 16), children: [
            if (_error != null) ErrorNote(_error!),
            Rows(foot: 'Other phones signed in to your account are signed out.', children: [
              Input(label: 'Current PIN', controller: _old, keyboard: TextInputType.number, secret: true, max: 6, hint: '6 digits'),
              Input(label: 'New PIN', controller: _new, keyboard: TextInputType.number, secret: true, max: 6, hint: '6 digits', done: _save),
            ]),
          ]),
        ),
      );
}
