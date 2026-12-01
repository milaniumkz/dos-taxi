import 'dart:async';

import 'package:dos_mobile/core/l10n/app_localizations.dart';
import 'package:dos_mobile/features/auth/presentation/cubit/auth_cubit.dart';
import 'package:dos_mobile/features/executor/presentation/widgets/driver_delete_account_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class _AuthCubit extends Mock implements AuthCubit {}

void main() {
  late _AuthCubit auth;

  setUp(() {
    auth = _AuthCubit();
    when(() => auth.stream).thenAnswer((_) => const Stream<AuthState>.empty());
    when(() => auth.state).thenReturn(const AuthIdle());
  });

  Future<void> open(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('ru'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: BlocProvider<AuthCubit>.value(
          value: auth,
          child: const Scaffold(body: DriverDeleteAccountButton()),
        ),
      ),
    );
    await tester.tap(find.text('Удалить аккаунт'));
    await tester.pumpAndSettle();
  }

  testWidgets('cancel does not delete the account', (tester) async {
    await open(tester);
    await tester.tap(find.text('Отмена'));
    await tester.pumpAndSettle();
    verifyNever(() => auth.deleteAccount(waitForConfirmation: true));
  });

  testWidgets('failure stays in confirmation and allows a successful retry', (
    tester,
  ) async {
    var attempt = 0;
    when(
      () => auth.deleteAccount(waitForConfirmation: true),
    ).thenAnswer((_) async => ++attempt > 1);
    await open(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Удалить аккаунт'));
    await tester.pumpAndSettle();
    expect(find.text('Аккаунт удалён'), findsNothing);
    expect(find.textContaining('Не удалось удалить аккаунт'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Удалить аккаунт'));
    await tester.pumpAndSettle();
    expect(find.text('Аккаунт удалён'), findsOneWidget);
    expect(find.text('Закрыть'), findsOneWidget);
    verify(() => auth.deleteAccount(waitForConfirmation: true)).called(2);
  });

  testWidgets('blocks duplicate requests while deletion is pending', (
    tester,
  ) async {
    final pending = Completer<bool>();
    when(
      () => auth.deleteAccount(waitForConfirmation: true),
    ).thenAnswer((_) => pending.future);
    await open(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Удалить аккаунт'));
    await tester.pump();
    expect(
      tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
      isNull,
    );
    expect(
      tester
          .widget<TextButton>(find.widgetWithText(TextButton, 'Отмена'))
          .onPressed,
      isNull,
    );
    pending.complete(true);
    await tester.pumpAndSettle();
    verify(() => auth.deleteAccount(waitForConfirmation: true)).called(1);
  });
}
