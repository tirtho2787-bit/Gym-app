import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import 'api.dart';
import 'ui.dart';

class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key, required this.api});
  final Api api;
  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  final _camera = MobileScannerController(formats: const [BarcodeFormat.qrCode]);
  Map<String, dynamic>? _done;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _camera.dispose();
    super.dispose();
  }

  Future<void> _found(BarcodeCapture c) async {
    final code = c.barcodes.firstOrNull?.rawValue;
    if (code == null || _busy || _error != null || _done != null) return;
    _busy = true;
    try {
      final r = await widget.api.checkIn(code);
      if (mounted) setState(() => _done = r);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
    _busy = false;
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Check in')),
        body: _done != null
            ? CheckedIn(result: _done!)
            : Column(children: [
                Expanded(
                    child: MobileScanner(
                        controller: _camera,
                        onDetect: _found,
                        errorBuilder: (_, _) => const Center(
                            child: Padding(padding: EdgeInsets.all(24), child: Text('The camera is not available. Allow camera access for this app in your phone settings, or ask at the desk to check you in.'))))),
                Padding(
                    padding: const EdgeInsets.all(20),
                    child: _error == null
                        ? const Text('Point the camera at the QR poster by the door.')
                        : Column(children: [ErrorNote(_error!), FilledButton(onPressed: () => setState(() => _error = null), child: const Text('Scan again'))])),
              ]),
      );
}

class CheckedIn extends StatelessWidget {
  const CheckedIn({super.key, required this.result});
  final Map<String, dynamic> result;
  @override
  Widget build(BuildContext context) {
    final status = result['status'] as String, due = result['due'] as int;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(children: [
          Plate(status: status, days: result['days_left'] as int?),
          const SizedBox(height: 24),
          Text(result['already'] == true ? 'Already checked in today' : 'You are checked in', style: display.copyWith(fontSize: 32), textAlign: TextAlign.center),
          const SizedBox(height: 10),
          if (status == 'expired') const Text('Your plan has ended. Please renew it in the app or at the desk.', textAlign: TextAlign.center),
          if (status == 'none') const Text('You have no plan yet. Please speak to the desk.', textAlign: TextAlign.center),
          if (due > 0) Text('${rupees(due)} is still due.', textAlign: TextAlign.center),
          const SizedBox(height: 24),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Done')),
        ]),
      ),
    );
  }
}
