import 'package:flutter/material.dart';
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
  final _utr = TextEditingController();
  String? _error;
  bool _busy = false;

  late final _link = upiLink(
      upiId: widget.gym['upi_id'] as String, name: widget.gym['upi_name'] as String, amount: widget.amount, note: 'Gym fee, member ${widget.memberId}');

  @override
  void dispose() {
    _utr.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    if (widget.api.isDemo) return setState(() => _error = 'This is a demo, so no real payment opens. Enter any 12 digits below to see what happens next.');
    var ok = false;
    try {
      ok = await launchUrl(_link, mode: LaunchMode.externalApplication);
    } on PlatformException catch (_) {}
    if (!ok && mounted) setState(() => _error = 'No UPI app opened. Scan the code below from another phone, or pay to the UPI ID.');
  }

  Future<void> _send() async {
    final utr = _utr.text.replaceAll(RegExp(r'\s'), '');
    if (!RegExp(r'^\d{12}$').hasMatch(utr)) return setState(() => _error = 'The UTR is the 12-digit number shown in your UPI app after paying.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.reportPayment(purpose: widget.purpose, planId: widget.planId, amount: widget.amount, utr: utr);
      if (mounted) Navigator.pop(context, true);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Pay by UPI')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          if (_error != null) ErrorNote(_error!),
          Sheet(children: [
            Text(widget.title),
            Text(rupees(widget.amount), style: display.copyWith(fontSize: 52)),
            const SizedBox(height: 14),
            FilledButton(onPressed: _open, child: const Text('Open UPI app')),
            const SizedBox(height: 20),
            const Text('Or scan this with any UPI app'),
            const SizedBox(height: 8),
            Center(child: QrImageView(data: widget.api.isDemo ? 'Demo only. No payment.' : _link.toString(), size: 190)),
            Row(children: [
              Expanded(child: Text(widget.gym['upi_id'] as String, style: strong)),
              TextButton(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: widget.gym['upi_id'] as String));
                    if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('UPI ID copied')));
                  },
                  child: const Text('Copy UPI ID')),
            ]),
          ]),
          Sheet(title: 'After you pay', children: [
            const Text('Enter the 12-digit UTR number from your UPI app. It may be called UPI transaction ID or reference number.'),
            const SizedBox(height: 12),
            TextField(
                controller: _utr,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d ]'))],
                decoration: const InputDecoration(labelText: 'UTR number')),
            const SizedBox(height: 12),
            FilledButton(onPressed: _busy ? null : _send, child: Text(_busy ? 'Sending…' : 'Send to gym')),
          ]),
        ]),
      );
}
