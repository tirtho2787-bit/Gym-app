import 'dart:math' as math;

import 'package:flutter/material.dart';

const floor = Color(0xFFE4E8ED), ink = Color(0xFF1B2A41), soft = Color(0xFF526077), line = Color(0xFFD3D9E1);
const plateRed = Color(0xFFC1122F), plateYellow = Color(0xFFF2B705), plateGreen = Color(0xFF1F8A4C), plateBlue = Color(0xFF0B5CAD), steel = Color(0xFF8793A5);
const display = TextStyle(fontFamily: 'Barlow Condensed', fontWeight: FontWeight.w700, color: ink, height: 1.1);
const strong = TextStyle(fontWeight: FontWeight.w600);

final theme = ThemeData(
  useMaterial3: true,
  fontFamily: 'Barlow',
  scaffoldBackgroundColor: floor,
  colorScheme: ColorScheme.fromSeed(seedColor: plateBlue, primary: plateBlue, error: plateRed, surface: Colors.white, onSurface: ink),
  textTheme: const TextTheme(bodyMedium: TextStyle(fontSize: 17, height: 1.4), bodyLarge: TextStyle(fontSize: 18)).apply(bodyColor: ink, displayColor: ink),
  appBarTheme: const AppBarTheme(backgroundColor: floor, foregroundColor: ink, elevation: 0, scrolledUnderElevation: 0, titleTextStyle: TextStyle(fontFamily: 'Barlow Condensed', fontWeight: FontWeight.w700, fontSize: 28, color: ink)),
  filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), textStyle: const TextStyle(fontFamily: 'Barlow', fontSize: 18, fontWeight: FontWeight.w600), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)))),
  outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), side: const BorderSide(color: line, width: 2), textStyle: const TextStyle(fontFamily: 'Barlow', fontSize: 18, fontWeight: FontWeight.w600), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)))),
  inputDecorationTheme: const InputDecorationTheme(filled: true, fillColor: Colors.white, border: OutlineInputBorder(), enabledBorder: OutlineInputBorder(borderSide: BorderSide(color: steel, width: 1.5))),
);

String rupees(num n) {
  final s = n.toInt().toString();
  if (s.length <= 3) return '₹$s';
  final head = s.substring(0, s.length - 3).replaceAllMapped(RegExp(r'(\d)(?=(\d\d)+$)'), (m) => '${m[1]},');
  return '₹$head,${s.substring(s.length - 3)}';
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String niceDay(String d) {
  final p = d.split('-').map(int.parse).toList();
  return '${p[2]} ${_months[p[1] - 1]} ${p[0]}';
}

String planLength(Map<String, dynamic> p) => '${p['length']} ${p['unit']}${p['length'] == 1 ? '' : 's'}';

Color plateColor(String status) =>
    switch (status) { 'active' => plateGreen, 'expiring' => plateYellow, 'expired' => plateRed, _ => steel };

/// A bumper plate. The colour is the plan's state, the number is the days left,
/// and the bright part of the rim is how much of the plan remains.
class Plate extends StatelessWidget {
  const Plate({super.key, required this.status, required this.days, this.left = 1, this.size = 220});
  final String status;
  final int? days;
  final double size, left;
  @override
  Widget build(BuildContext context) {
    final n = days == null ? '–' : '${days! < 0 ? 0 : days}';
    return Semantics(
      label: '$n days left',
      excludeSemantics: true,
      child: SizedBox.square(
        dimension: size,
        child: CustomPaint(
          painter: _PlatePainter(plateColor(status), left),
          child: Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(n, textScaler: TextScaler.noScaling, style: display.copyWith(fontSize: size * .3, height: 1)),
              Text(days == 1 ? 'day left' : 'days left', textScaler: TextScaler.noScaling, style: TextStyle(fontSize: size * .075, color: soft)),
            ]),
          ),
        ),
      ),
    );
  }
}

class _PlatePainter extends CustomPainter {
  _PlatePainter(this.color, this.left);
  final Color color;
  final double left;
  @override
  void paint(Canvas c, Size s) {
    final o = s.center(Offset.zero), r = s.width / 2;
    c.drawCircle(o, r, Paint()..color = Color.lerp(color, ink, .62)!);
    c.drawArc(Rect.fromCircle(center: o, radius: r), -math.pi / 2, 2 * math.pi * left.clamp(0, 1), true, Paint()..color = color);
    c.drawCircle(o, r * .83, Paint()..color = Colors.black26..style = PaintingStyle.stroke..strokeWidth = r * .03);
    c.drawCircle(o, r * .66, Paint()..color = Colors.white);
  }

  @override
  bool shouldRepaint(_PlatePainter old) => old.color != color || old.left != left;
}

/// The last 14 days, today on the right. A filled plate is a day the member came.
class VisitStrip extends StatelessWidget {
  const VisitStrip({super.key, required this.today, required this.days});
  final String today;
  final Set<String> days;
  @override
  Widget build(BuildContext context) {
    final t = DateTime.parse('${today}T00:00:00Z');
    return ExcludeSemantics(
      child: Row(children: [
        for (var i = 13; i >= 0; i--)
          () {
            final d = t.subtract(Duration(days: i));
            final came = days.contains(d.toIso8601String().substring(0, 10));
            return Expanded(
              child: Column(children: [
                Container(
                  width: 17,
                  height: 17,
                  decoration: BoxDecoration(
                      shape: BoxShape.circle, color: came ? plateGreen : null, border: Border.all(color: came ? plateGreen : line, width: 2)),
                ),
                const SizedBox(height: 4),
                Text('MTWTFSS'[d.weekday - 1], textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 13, color: i == 0 ? ink : soft, fontWeight: i == 0 ? FontWeight.w600 : null)),
              ]),
            );
          }(),
      ]),
    );
  }
}

/// The dark panel at the top of the home screen. It matches the owner panel's Today screen.
class HomeHero extends StatelessWidget {
  const HomeHero({super.key, required this.children});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.fromLTRB(16, 24, 16, 16),
        decoration: BoxDecoration(color: ink, borderRadius: BorderRadius.circular(6)),
        child: DefaultTextStyle.merge(style: const TextStyle(color: Color(0xFFD9E0EA)), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)),
      );
}

final onDarkMain = FilledButton.styleFrom(backgroundColor: plateYellow, foregroundColor: ink);
final onDarkQuiet = OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: steel, width: 2));

/// Three plates on edge, the same mark as the owner panel.
class Mark extends StatelessWidget {
  const Mark({super.key});
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        for (final (c, h) in const [(plateGreen, 56.0), (plateYellow, 44.0), (plateRed, 31.0)])
          Container(width: 14, height: h, margin: const EdgeInsets.only(right: 4), decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(3))),
      ]);
}

class Sheet extends StatelessWidget {
  const Sheet({super.key, this.title, required this.children});
  final String? title;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(4)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (title != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(title!, style: display.copyWith(fontSize: 24))),
          ...children,
        ]),
      );
}

class ErrorNote extends StatelessWidget {
  const ErrorNote(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: const Color(0xFFFBE9EC), borderRadius: BorderRadius.circular(6)),
        child: Text(text, style: strong.copyWith(color: const Color(0xFF8F0C22))),
      );
}
