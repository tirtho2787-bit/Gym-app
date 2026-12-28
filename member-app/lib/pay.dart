import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'ui.dart';

/// The UPI ID keeps its plain @ because some UPI apps reject an encoded one. The server checks its characters.
/// Opens the member's own UPI app, so there is no gateway fee. The gym confirms the money arrived.
Uri upiLink({required String upiId, required String name, required int amount, required String note}) => Uri.parse(
    'upi://pay?pa=$upiId&pn=${Uri.encodeComponent(name)}&am=$amount.00&cu=INR&tn=${Uri.encodeComponent(note)}');

class PayScreen extends StatefulWidget {
  const PayScreen({super.key, required this.api, required this.gym, required this.purpose, required this.title, required this.amount, required this.memberId, this.planId});
  final Api api;
  final Map<String, dynamic> gym;
  final String purpose, title;
  final int amount, memberId;
  final int? planId;
  @override
  State<PayScreen> createState() => _PayScreenState();
}

class _PayScreenState extends State<PayScreen> {
  final _utr = TextEditingController(), _scroll = ScrollController();
  String? _error;
  bool _busy = false, _copied = false;

  late final _link = upiLink(
      upiId: widget.gym['upi_id'] as String, name: widget.gym['upi_name'] as String, amount: widget.amount, note: 'Gym fee, member ${widget.memberId}');

  @override
  void dispose() {
    _utr.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _fail(String text) {
    setState(() => _error = text);
    if (_scroll.hasClients) _scroll.animateTo(0, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
  }

  Future<void> _open() async {
    if (widget.api.isDemo) return _fail('This is a demo, so no real payment opens. Enter any 12 digits below to see what happens next.');
    var ok = false;
    try {
      ok = await launchUrl(_link, mode: LaunchMode.externalApplication);
    } on PlatformException catch (_) {}
    if (!ok && mounted) _fail('No UPI app opened. Scan the code from another phone, or pay to the UPI ID.');
  }

  Future<void> _send() async {
    final utr = _utr.text.replaceAll(RegExp(r'\s'), '');
    if (!RegExp(r'^\d{12}$').hasMatch(utr)) return _fail('The UTR is the 12-digit number shown in your UPI app after paying.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.reportPayment(purpose: widget.purpose, planId: widget.planId, amount: widget.amount, utr: utr);
      if (mounted) Navigator.pop(context, true);
    } on ApiError catch (e) {
      if (mounted) _fail(e.message);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => CupertinoPageScaffold(
        navigationBar: CupertinoNavigationBar(
            middle: const Text('Pay by UPI'),
            leading: CupertinoButton(padding: EdgeInsets.zero, onPressed: () => Navigator.pop(context), child: const T('Cancel', color: tint))),
        child: SafeArea(
          bottom: false,
          child: ListView(controller: _scroll, padding: const EdgeInsets.fromLTRB(16, 18, 16, 32), children: [
            if (_error != null) ErrorNote(_error!),
            T(widget.title, color: second, align: TextAlign.center),
            T(rupees(widget.amount), size: 56, weight: bold, align: TextAlign.center),
            const SizedBox(height: 20),
            BigButton('Open UPI app', onPressed: _open),
            const Heading('Or scan to pay'),
            Panel(
                child: Center(
                    child: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(color: CupertinoColors.white, borderRadius: BorderRadius.circular(12)),
                        child: QrImageView(data: widget.api.isDemo ? 'Demo only. No payment.' : _link.toString(), size: 180, padding: EdgeInsets.zero)))),
            Rows(children: [
              RowItem(
                  title: widget.gym['upi_id'] as String, end: _copied ? 'Copied' : 'Copy', endColor: tint, chevron: false,
                  onTap: () async {
                    await Clipboard.setData(ClipboardData(text: widget.gym['upi_id'] as String));
                    if (mounted) setState(() => _copied = true);
                  }),
            ]),
            const Heading('After you pay'),
            Rows(
                foot: 'Your UPI app shows this 12-digit number after paying. It may be called UPI transaction ID or reference number.',
                children: [Input(label: 'UTR', controller: _utr, keyboard: TextInputType.number, hint: '12 digits', done: _send)]),
            BigButton(_busy ? 'Sending…' : 'Send to gym', onPressed: _busy ? null : _send),
          ]),
        ),
      );
}
