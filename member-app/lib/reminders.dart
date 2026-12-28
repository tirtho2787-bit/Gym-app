import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';

import 'api.dart';

// Free reminders with no push service: Android wakes the app about once an hour,
// it asks the gym server what is new, and shows that as a phone notification.
const _task = 'check-reminders';
final _plugin = FlutterLocalNotificationsPlugin();

Future<void> _init() => _plugin.initialize(
    settings: const InitializationSettings(android: AndroidInitializationSettings('ic_notify')));

@pragma('vm:entry-point')
void backgroundMain() {
  Workmanager().executeTask((_, _) async {
    try {
      final api = Api();
      await api.load();
      if (api.token != null) await showNew(api);
      return true;
    } on ApiError {
      return true; // Offline or signed out. The next hourly run tries again.
    }
  });
}

Future<void> showNew(Api api) async {
  final p = await SharedPreferences.getInstance();
  await p.reload();
  final seen = p.getInt('seen') ?? 0;
  final items = await api.newNotifications(seen);
  if (items.isEmpty) return;
  await _init();
  for (final n in items) {
    final body = n['body'] as String;
    await _plugin.show(
      id: n['id'] as int,
      title: n['title'] as String,
      body: body,
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails('reminders', 'Plan and fee reminders',
            importance: Importance.high, priority: Priority.high, styleInformation: BigTextStyleInformation(body)),
      ),
    );
    await p.setInt('seen', n['id'] as int);
  }
}

/// What the member has already read in the app should not also pop up later.
Future<void> markSeen(int id) async {
  final p = await SharedPreferences.getInstance();
  if (id > (p.getInt('seen') ?? 0)) await p.setInt('seen', id);
}

Future<void> startReminders() async {
  await _init();
  await _plugin
      .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
      ?.requestNotificationsPermission();
  await Workmanager().initialize(backgroundMain);
  await Workmanager().registerPeriodicTask(_task, _task,
      frequency: const Duration(hours: 1),
      existingWorkPolicy: ExistingPeriodicWorkPolicy.keep,
      constraints: Constraints(networkType: NetworkType.connected));
}

/// Demo only: shows what a reminder looks like on this phone.
Future<void> showSample() async {
  await _init();
  const body = 'Your Quarterly plan at Demo Fitness ends in 3 days. Renew in the app to keep training.';
  await _plugin.show(
    id: 0,
    title: 'Your plan ends in 3 days',
    body: body,
    notificationDetails: const NotificationDetails(
        android: AndroidNotificationDetails('reminders', 'Plan and fee reminders', importance: Importance.high, priority: Priority.high, styleInformation: BigTextStyleInformation(body))),
  );
}

Future<void> stopReminders() async {
  await Workmanager().cancelAll();
  await _plugin.cancelAll();
}
