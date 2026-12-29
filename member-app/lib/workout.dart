import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:webview_flutter/webview_flutter.dart';

import 'home.dart' show Json;
import 'ui.dart';

const _hot = CupertinoDynamicColor.withBrightness(color: Color(0xFFC4290F), darkColor: Color(0xFFFF8A6E));
const _stage = CupertinoDynamicColor.withBrightness(color: Color(0xFFE6E8ED), darkColor: Color(0xFF2B2C31));

/// The 12 exercises that come with the app. The list, pictures and 3D figure are made by workout-3d/build.mjs.
class Exercise {
  Exercise(Json j) : id = j['id'] as String, name = j['name'] as String, works = (j['works'] as List).join(', '), tips = (j['tips'] as List).cast<String>();
  final String id, name, works;
  final List<String> tips;
}

Map<String, Exercise>? _exercises;
Future<Map<String, Exercise>> loadExercises() async => _exercises ??= {
      for (final e in (jsonDecode(await rootBundle.loadString('assets/workout/exercises.json', cache: false)) as List).cast<Json>()) e['id'] as String: Exercise(e),
    };

/// Sets ticked off today. Kept on this phone only, and cleared the next day or when the gym changes the workout.
class Ticks {
  Ticks(this.workout, this.today);
  final Json workout;
  final String today;
  int day = 0;
  final _done = <String, int>{};
  String get _plan => '${workout['id']}:${jsonEncode(workout['days']).hashCode}';
  int get days => (workout['days'] as List).length;

  Future<void> load() async {
    final saved = (await SharedPreferences.getInstance()).getString('sets');
    if (saved == null) return;
    final j = jsonDecode(saved) as Json, sameDay = j['date'] == today;
    if (j['id'] != workout['id']) return;
    // The next visit opens on the day after the one last done.
    day = ((j['day'] as int) + (sameDay ? 0 : 1)) % days;
    if (sameDay && j['plan'] == _plan) _done.addAll((j['done'] as Map).cast<String, int>());
  }

  int of(int item) => _done['$day.$item'] ?? 0;
  Future<void> set(int item, int sets) async {
    _done['$day.$item'] = sets;
    await (await SharedPreferences.getInstance()).setString('sets', jsonEncode({'date': today, 'id': workout['id'], 'plan': _plan, 'day': day, 'done': _done}));
  }
}

class WorkoutTab extends StatefulWidget {
  const WorkoutTab({super.key, required this.workout, required this.today});
  final Json? workout;
  final String today;
  @override
  State<WorkoutTab> createState() => _WorkoutTabState();
}

class _WorkoutTabState extends State<WorkoutTab> {
  Map<String, Exercise> _all = const {};
  Ticks? _ticks;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  @override
  void didUpdateWidget(WorkoutTab old) {
    super.didUpdateWidget(old);
    if (old.today != widget.today || jsonEncode(old.workout) != jsonEncode(widget.workout)) unawaited(_load());
  }

  Future<void> _load() async {
    final w = widget.workout, ticks = w == null ? null : Ticks(w, widget.today);
    final all = _exercises ?? await loadExercises();
    await ticks?.load();
    if (mounted && w == widget.workout) {
      setState(() {
        _all = all;
        _ticks = ticks;
      });
    }
  }

  Future<void> _open(Exercise? e, {Json? item, int index = 0}) async {
    await Navigator.of(context, rootNavigator: true).push<void>(CupertinoPageRoute(
        builder: (_) => ExerciseScreen(exercise: e, item: item, done: item == null ? 0 : _ticks!.of(index), onDone: (n) => unawaited(_ticks!.set(index, n)))));
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final ticks = _ticks, w = ticks?.workout;
    if (_all.isEmpty) return const Padding(padding: EdgeInsets.all(80), child: CupertinoActivityIndicator(radius: 14));
    final days = w == null ? const <Json>[] : (w['days'] as List).cast<Json>();
    final items = ticks == null ? const <Json>[] : (days[ticks.day]['items'] as List).cast<Json>();
    final total = items.fold(0, (n, i) => n + (i['sets'] as int));
    final done = [for (final (n, i) in items.indexed) min(ticks!.of(n), i['sets'] as int)].fold(0, (a, b) => a + b);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (w == null)
        const Panel(child: T('Your gym has not given you a workout yet. Ask your trainer, or look through the exercises below.', color: second))
      else ...[
        Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 12), child: T(w['name'] as String, color: second)),
        if (days.length > 1)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              for (final (n, d) in days.indexed)
                Padding(
                  padding: const EdgeInsets.only(right: 8, bottom: 14),
                  child: Semantics(
                    selected: n == ticks!.day,
                    child: CupertinoButton(
                        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8), minimumSize: const Size(44, 44), borderRadius: BorderRadius.circular(22),
                        color: n == ticks.day ? CupertinoColors.label.resolveFrom(context) : CupertinoColors.tertiarySystemFill.resolveFrom(context),
                        onPressed: () => setState(() => ticks.day = n),
                        child: T(d['name'] as String, size: 16, weight: semibold, color: n == ticks.day ? CupertinoColors.systemBackground : CupertinoColors.label)),
                  ),
                ),
            ]),
          ),
        Rows(foot: done == 0 ? 'Tap an exercise to see it in 3D and tick off your sets.' : done == total ? 'All sets done. Well done!' : '$done of $total sets done today.', children: [
          for (final (n, i) in items.indexed)
            RowItem(
                leading: _Picture(i['ex'] as String?), title: i['name'] as String, sub: '${i['sets']} × ${i['reps']}',
                end: ticks!.of(n) == 0 ? null : ticks.of(n) >= (i['sets'] as int) ? 'Done' : '${ticks.of(n)} of ${i['sets']}', endColor: greenText,
                onTap: () => _open(_all[i['ex']], item: i, index: n)),
        ]),
      ],
      const Heading('All exercises'),
      Rows(children: [for (final e in _all.values) RowItem(leading: _Picture(e.id), title: e.name, sub: e.works, onTap: () => _open(e))]),
    ]);
  }
}

class _Picture extends StatelessWidget {
  const _Picture(this.id);
  final String? id;
  static final _none = Icon(CupertinoIcons.flame, color: CupertinoColors.systemGrey);
  @override
  Widget build(BuildContext context) => Container(
      width: 54, height: 54, clipBehavior: Clip.antiAlias, decoration: BoxDecoration(color: _stage.resolveFrom(context), borderRadius: BorderRadius.circular(12)),
      // An exercise added to the server after this app was made has no picture here yet.
      child: id == null ? _none : Image.asset('assets/workout/$id.webp', excludeFromSemantics: true, errorBuilder: (_, _, _) => _none));
}

class ExerciseScreen extends StatefulWidget {
  const ExerciseScreen({super.key, this.exercise, this.item, this.done = 0, required this.onDone});
  final Exercise? exercise;
  final Json? item;
  final int done;
  final ValueChanged<int> onDone;
  @override
  State<ExerciseScreen> createState() => _ExerciseScreenState();
}

class _ExerciseScreenState extends State<ExerciseScreen> {
  late int _done = widget.done;

  void _tap(int n) {
    HapticFeedback.lightImpact();
    setState(() => _done = n == _done ? n - 1 : n);
    widget.onDone(_done);
  }

  @override
  Widget build(BuildContext context) {
    final e = widget.exercise, item = widget.item, size = MediaQuery.sizeOf(context);
    return CupertinoPageScaffold(
      navigationBar: CupertinoNavigationBar(middle: Text(e?.name ?? item!['name'] as String), previousPageTitle: 'Workout'),
      child: SafeArea(
        child: Column(children: [
          if (e != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: ClipRRect(borderRadius: BorderRadius.circular(22), child: SizedBox(height: min(size.width, size.height * .46), width: double.infinity, child: Figure(id: e.id, name: e.name))),
            ),
          Expanded(
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 24), children: [
              if (e != null) Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 14), child: T(e.works, weight: semibold, color: _hot)),
              if (item != null)
                Panel(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    T('${item['sets']} ${item['sets'] == 1 ? 'set' : 'sets'} of ${item['reps']}', size: 20, weight: bold),
                    const SizedBox(height: 12),
                    Wrap(spacing: 10, runSpacing: 10, children: [for (var n = 1; n <= (item['sets'] as int); n++) _set(n)]),
                  ]),
                ),
              if (e != null) Rows(children: [for (final t in e.tips) RowItem(title: t)]),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _set(int n) {
    final on = n <= _done;
    return Semantics(
      label: 'Set $n', checked: on, button: true, excludeSemantics: true, onTap: () => _tap(n),
      child: CupertinoButton(
          key: ValueKey('set$n'), padding: EdgeInsets.zero, minimumSize: const Size(48, 48), borderRadius: BorderRadius.circular(24),
          color: on ? const Color(0xFF30D158) : CupertinoColors.tertiarySystemFill.resolveFrom(context), onPressed: () => _tap(n),
          child: on ? const Icon(CupertinoIcons.checkmark_alt, color: CupertinoColors.black) : T('$n', weight: semibold)),
    );
  }
}

/// The moving 3D figure. It is a web page inside the app, so it works offline. The still picture shows until it is ready, or if it cannot run.
class Figure extends StatefulWidget {
  const Figure({super.key, required this.id, required this.name});
  final String id, name;
  @override
  State<Figure> createState() => _FigureState();
}

class _FigureState extends State<Figure> {
  WebViewController? _web;
  bool _ready = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_web != null || WebViewPlatform.instance == null) return;
    final mode = CupertinoTheme.brightnessOf(context) == Brightness.dark ? 'dark' : 'light';
    final web = _web = WebViewController();
    unawaited(web.setJavaScriptMode(JavaScriptMode.unrestricted));
    unawaited(web.setBackgroundColor(_stage.resolveFrom(context)));
    unawaited(web.setNavigationDelegate(NavigationDelegate(onPageFinished: (_) async {
      if (!mounted) return;
      // Android does not report a script error, so the page says itself whether the figure started. If not, the still picture stays.
      final answer = await web.runJavaScriptReturningResult("(() => { try { start('${widget.id}', '$mode'); return 'ok'; } catch (e) { return 'no'; } })()");
      if (mounted && '$answer'.contains('ok')) setState(() => _ready = true);
    })));
    unawaited(web.loadFlutterAsset('assets/workout/player.html'));
  }

  @override
  void dispose() {
    unawaited(_web?.loadRequest(Uri.parse('about:blank'))); // Stops the drawing at once.
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ColoredBox(
        color: _stage.resolveFrom(context),
        child: Stack(fit: StackFit.expand, children: [
          if (_web != null) WebViewWidget(controller: _web!),
          if (!_ready) ColoredBox(color: _stage.resolveFrom(context), child: Image.asset('assets/workout/${widget.id}.webp', semanticLabel: widget.name, fit: BoxFit.contain)),
        ]),
      );
}
