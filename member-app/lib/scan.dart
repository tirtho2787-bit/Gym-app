import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import 'api.dart';
import 'ui.dart';

class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key, required this.api, this.total});
  final Api api;
  final int? total;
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
      await HapticFeedback.mediumImpact();
      if (mounted) setState(() => _done = r);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
    _busy = false;
  }

  @override
  Widget build(BuildContext context) {
    if (_done != null) return CupertinoPageScaffold(child: CheckedIn(result: _done!, total: widget.total));
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.black,
      child: Stack(fit: StackFit.expand, children: [
        MobileScanner(
            controller: _camera,
            onDetect: _found,
            errorBuilder: (_, _) => const Center(
                child: Padding(padding: EdgeInsets.all(32), child: T('The camera is not available. Allow camera access for this app in your phone settings, or ask at the desk to check you in.', color: CupertinoColors.white, align: TextAlign.center)))),
        IgnorePointer(child: Center(child: Container(width: 250, height: 250, decoration: BoxDecoration(borderRadius: BorderRadius.circular(34), border: Border.all(color: CupertinoColors.white, width: 4))))),
        SafeArea(
          minimum: const EdgeInsets.all(16),
          child: Column(children: [
            Align(alignment: Alignment.centerLeft, child: CupertinoButton(padding: EdgeInsets.zero, onPressed: () => Navigator.pop(context), child: Semantics(label: 'Close', child: const Icon(CupertinoIcons.xmark_circle_fill, size: 36, color: CupertinoColors.white)))),
            const Spacer(),
            if (_error == null)
              Container(
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                  decoration: BoxDecoration(color: const Color(0x99000000), borderRadius: BorderRadius.circular(24)),
                  child: const T('Point at the poster by the door', color: CupertinoColors.white, weight: FontWeight.w500))
            else
              Panel(child: Column(children: [ErrorNote(_error!), BigButton('Scan again', onPressed: () => setState(() => _error = null))])),
          ]),
        ),
      ]),
    );
  }
}

class CheckedIn extends StatelessWidget {
  const CheckedIn({super.key, required this.result, this.total});
  final Map<String, dynamic> result;
  final int? total;
  @override
  Widget build(BuildContext context) {
    final status = result['status'] as String, due = result['due'] as int;
    return SafeArea(
      minimum: const EdgeInsets.all(24),
      child: Column(children: [
        Expanded(
          child: Center(
            child: SingleChildScrollView(
              child: Column(children: [
                DaysRing(status: status, days: result['days_left'] as int?, total: total, size: 200),
                const SizedBox(height: 30),
                T(result['already'] == true ? 'Already checked in today' : 'You are checked in', size: 30, weight: bold, align: TextAlign.center),
                const SizedBox(height: 8),
                if (status == 'expired') const T('Your plan has ended. Please renew it in the app or at the desk.', color: second, align: TextAlign.center)
                else if (status == 'none') const T('You have no plan yet. Please speak to the desk.', color: second, align: TextAlign.center)
                else if (due > 0) T('${rupees(due)} is still due.', color: second, align: TextAlign.center)
                else const T('Have a good workout.', color: second, align: TextAlign.center),
              ]),
            ),
          ),
        ),
        BigButton('Done', onPressed: () => Navigator.pop(context, true)),
      ]),
    );
  }
}
