import 'dart:math';

import 'package:flutter/cupertino.dart';

const _font = 'Inter';
const tint = CupertinoDynamicColor.withBrightness(color: Color(0xFF0066D6), darkColor: Color(0xFF4BA3FF));
const solid = Color(0xFF0071E3);
const page = CupertinoColors.systemGroupedBackground, card = CupertinoColors.secondarySystemGroupedBackground;
const second = CupertinoDynamicColor.withBrightness(color: Color(0xFF636368), darkColor: Color(0xFFA1A1A8));
const redText = CupertinoDynamicColor.withBrightness(color: Color(0xFFD01C12), darkColor: Color(0xFFFF6961));
const greenText = CupertinoDynamicColor.withBrightness(color: Color(0xFF1C7A35), darkColor: Color(0xFF4CD964));

TextStyle _base(double size, FontWeight w, [double spacing = -.2]) =>
    TextStyle(fontFamily: _font, fontSize: size, fontWeight: w, letterSpacing: spacing, color: CupertinoColors.label);
final theme = CupertinoThemeData(
  primaryColor: tint,
  scaffoldBackgroundColor: page,
  textTheme: CupertinoTextThemeData(
    textStyle: _base(17, FontWeight.w400),
    actionTextStyle: _base(17, FontWeight.w400).copyWith(color: tint),
    navActionTextStyle: _base(17, FontWeight.w400).copyWith(color: tint),
    navTitleTextStyle: _base(17, FontWeight.w600),
    navLargeTitleTextStyle: _base(33, FontWeight.w700, -.8),
    tabLabelTextStyle: _base(11, FontWeight.w500, 0),
  ),
);

/// Text in the app's own sizes, following light and dark mode.
class T extends StatelessWidget {
  const T(this.text, {super.key, this.size = 17, this.weight = FontWeight.w400, this.color = CupertinoColors.label, this.align});
  final String text;
  final double size;
  final FontWeight weight;
  final Color color;
  final TextAlign? align;
  @override
  Widget build(BuildContext context) => Text(text,
      textAlign: align,
      style: TextStyle(
          fontFamily: _font, fontSize: size, fontWeight: weight, height: size > 24 ? 1.15 : 1.35, letterSpacing: size > 24 ? -size * .024 : -.2,
          fontFeatures: const [FontFeature.tabularFigures()], color: CupertinoDynamicColor.resolve(color, context)));
}

const semibold = FontWeight.w600, bold = FontWeight.w700;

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

Color ringColor(String status) => switch (status) {
      'active' => const Color(0xFF30D158),
      'expiring' => const Color(0xFFFF9F0A),
      'expired' => const Color(0xFFFF453A),
      _ => const Color(0xFFAEAEB2),
    };

/// Days left on the plan, as a ring that empties while the plan runs.
class DaysRing extends StatelessWidget {
  const DaysRing({super.key, required this.status, required this.days, this.total, this.size = 104, this.textColor = CupertinoColors.label, this.track});
  final String status;
  final int? days, total;
  final double size;
  final Color textColor;
  final Color? track;
  @override
  Widget build(BuildContext context) {
    final left = max(0, days ?? 0);
    final part = days == null || days! < 0 ? 0.0 : min(1.0, (left + 1) / max(1, total ?? 30));
    final label = CupertinoDynamicColor.resolve(textColor, context);
    TextStyle style(double s, FontWeight w) => TextStyle(fontFamily: _font, fontSize: s, fontWeight: w, height: 1.05, letterSpacing: -.5, color: label);
    return Semantics(
      label: days == null ? 'No plan' : '$left days left',
      excludeSemantics: true,
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: part),
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 900),
        curve: Curves.easeOutCubic,
        builder: (context, v, child) => CustomPaint(
            painter: _RingPainter(v, ringColor(status), track ?? CupertinoColors.systemFill.resolveFrom(context), size * .095), child: child),
        child: SizedBox.square(
          dimension: size,
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text(days == null ? '–' : '$left', textScaler: TextScaler.noScaling, style: style(size * .31, bold)),
            Text(left == 1 ? 'day left' : 'days left', textScaler: TextScaler.noScaling, style: style(size * .115, FontWeight.w500).copyWith(letterSpacing: 0)),
          ]),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.part, this.color, this.track, this.width);
  final double part, width;
  final Color color, track;
  @override
  void paint(Canvas c, Size s) {
    final r = Rect.fromLTWH(0, 0, s.width, s.height).deflate(width / 2);
    final p = Paint()..style = PaintingStyle.stroke..strokeWidth = width..strokeCap = StrokeCap.round;
    c.drawArc(r, 0, 2 * pi, false, p..color = track);
    if (part > 0) c.drawArc(r, -pi / 2, 2 * pi * part, false, p..color = color);
  }

  @override
  bool shouldRepaint(_RingPainter o) => o.part != part || o.color != color || o.track != track;
}

class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.margin = const EdgeInsets.only(bottom: 14)});
  final Widget child;
  final EdgeInsets padding, margin;
  @override
  Widget build(BuildContext context) => Container(
      width: double.infinity, margin: margin, padding: padding,
      decoration: BoxDecoration(color: card.resolveFrom(context), borderRadius: BorderRadius.circular(18)), child: child);
}

class Heading extends StatelessWidget {
  const Heading(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(4, 14, 4, 10), child: Semantics(header: true, child: T(text, size: 22, weight: bold)));
}

/// Rows in one rounded card, with hairlines between them.
class Rows extends StatelessWidget {
  const Rows({super.key, required this.children, this.foot});
  final List<Widget> children;
  final String? foot;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Panel(
          padding: EdgeInsets.zero,
          margin: EdgeInsets.only(bottom: foot == null ? 14 : 8),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(18),
            child: Column(children: [
              for (final (i, c) in children.indexed) ...[
                if (i > 0) Container(height: .5, margin: const EdgeInsetsDirectional.only(start: 16), color: CupertinoColors.separator.resolveFrom(context)),
                c,
              ],
            ]),
          ),
        ),
        if (foot != null) Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 18), child: T(foot!, size: 14, color: second)),
      ]);
}

class RowItem extends StatelessWidget {
  const RowItem({super.key, required this.title, this.sub, this.end, this.endColor = second, this.onTap, this.color = CupertinoColors.label, this.chevron = true, this.leading});
  final String title;
  final String? sub, end;
  final Color color, endColor;
  final VoidCallback? onTap;
  final bool chevron;
  final Widget? leading;
  @override
  Widget build(BuildContext context) {
    final row = Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(children: [
        if (leading != null) ...[leading!, const SizedBox(width: 12)],
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [T(title, color: color, weight: sub == null ? FontWeight.w400 : semibold), if (sub != null) T(sub!, size: 15, color: second)])),
        if (end != null) Padding(padding: const EdgeInsets.only(left: 10), child: T(end!, color: endColor, weight: sub == null ? FontWeight.w400 : semibold)),
        if (onTap != null && chevron) Padding(padding: const EdgeInsets.only(left: 6), child: Icon(CupertinoIcons.chevron_right, size: 16, color: CupertinoColors.tertiaryLabel.resolveFrom(context))),
      ]),
    );
    if (onTap == null) return row;
    return CupertinoButton(padding: EdgeInsets.zero, minimumSize: const Size(44, 48), borderRadius: BorderRadius.zero, onPressed: onTap, child: row);
  }
}

class BigButton extends StatelessWidget {
  const BigButton(this.label, {super.key, required this.onPressed, this.quiet = false, this.icon});
  final String label;
  final VoidCallback? onPressed;
  final bool quiet;
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final color = quiet ? tint : CupertinoColors.white;
    return SizedBox(
      width: double.infinity,
      child: CupertinoButton(
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 16),
        borderRadius: BorderRadius.circular(14),
        color: quiet ? CupertinoColors.tertiarySystemFill.resolveFrom(context) : solid,
        disabledColor: solid.withValues(alpha: .4),
        onPressed: onPressed,
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          if (icon != null) ...[Icon(icon, size: 22, color: CupertinoDynamicColor.resolve(color, context)), const SizedBox(width: 8)],
          Flexible(child: T(label, weight: semibold, color: color, align: TextAlign.center)),
        ]),
      ),
    );
  }
}

/// A labelled text box that sits inside [Rows].
class Input extends StatelessWidget {
  const Input({super.key, required this.label, required this.controller, this.keyboard, this.secret = false, this.max, this.done, this.hint = 'Required'});
  final String label, hint;
  final TextEditingController controller;
  final TextInputType? keyboard;
  final bool secret;
  final int? max;
  final VoidCallback? done;
  @override
  Widget build(BuildContext context) => CupertinoTextField(
        controller: controller, keyboardType: keyboard, obscureText: secret, maxLength: max, autocorrect: false, enableSuggestions: !secret,
        onSubmitted: done == null ? null : (_) => done!(),
        textInputAction: done == null ? TextInputAction.next : TextInputAction.done,
        prefix: Padding(padding: const EdgeInsets.only(left: 16), child: T(label)),
        placeholder: hint, textAlign: TextAlign.end, padding: const EdgeInsets.fromLTRB(12, 15, 16, 15), decoration: const BoxDecoration(),
      );
}

class ErrorNote extends StatelessWidget {
  const ErrorNote(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Container(
      width: double.infinity, margin: const EdgeInsets.only(bottom: 14), padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: const Color(0x26FF453A), borderRadius: BorderRadius.circular(14)),
      child: Semantics(liveRegion: true, child: T(text, size: 16, weight: FontWeight.w500, color: redText)));
}

Future<void> tell(BuildContext context, String title, [String? text]) => showCupertinoDialog<void>(
    context: context,
    builder: (c) => CupertinoAlertDialog(title: Text(title), content: text == null ? null : Text(text), actions: [CupertinoDialogAction(isDefaultAction: true, onPressed: () => Navigator.pop(c), child: const Text('OK'))]));
