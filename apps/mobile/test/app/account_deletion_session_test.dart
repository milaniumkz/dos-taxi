import 'dart:async';

import 'package:dartz/dartz.dart';
import 'package:dos_mobile/app/app.dart';
import 'package:dos_mobile/core/auth/auth_session_events.dart';
import 'package:dos_mobile/core/config/app_config.dart';
import 'package:dos_mobile/core/di/service_locator.dart';
import 'package:dos_mobile/core/errors/failure.dart';
import 'package:dos_mobile/features/auth/domain/repositories/auth_repository.dart';
import 'package:dos_mobile/features/auth/domain/usecases/send_otp_use_case.dart';
import 'package:dos_mobile/features/auth/domain/usecases/verify_otp_use_case.dart';
import 'package:dos_mobile/features/auth/presentation/cubit/auth_cubit.dart';
import 'package:dos_mobile/features/auth/presentation/screens/phone_input_screen.dart';
import 'package:dos_mobile/features/legal/presentation/screens/legal_screen.dart';
import 'package:dos_mobile/features/profile/presentation/cubit/profile_settings_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class _Repository extends Mock implements IAuthRepository {}

class _SendOtp extends Mock implements SendOtpUseCase {}

class _VerifyOtp extends Mock implements VerifyOtpUseCase {}

void main() {
  testWidgets(
    'real app preserves deletion confirmation when unauthorized events arrive',
    (tester) async {
      final repository = _Repository();
      final deletion = Completer<Either<Failure, Unit>>();
      when(
        () => repository.restoreSession(),
      ).thenAnswer((_) async => const Right(null));
      when(() => repository.deleteAccount()).thenAnswer((_) => deletion.future);
      final auth = AuthCubit(
        sendOtpUseCase: _SendOtp(),
        verifyOtpUseCase: _VerifyOtp(),
        authRepository: repository,
      );
      final events = AuthSessionEvents();
      final settings = ProfileSettingsCubit();
      final config = AppConfig.driver(
        flavor: AppFlavor.dev,
        appName: 'DOS Driver',
        apiBaseUrl: 'https://example.test/api/v1',
        wsBaseUrl: 'https://example.test',
      );
      serviceLocator.registerSingleton<AppConfig>(config);
      serviceLocator.registerSingleton<AuthCubit>(auth);
      serviceLocator.registerSingleton<AuthSessionEvents>(events);
      serviceLocator.registerSingleton<ProfileSettingsCubit>(settings);
      addTearDown(() async {
        events.dispose();
        await settings.close();
        await serviceLocator.reset();
      });
      await tester.pumpWidget(DosApp(config: config));
      await tester.pumpAndSettle();
      final router = GoRouter.of(tester.element(find.byType(PhoneInputScreen)));
      router.go(LegalScreen.privacyRoutePath);
      await tester.pumpAndSettle();

      final operation = auth.deleteAccount(waitForConfirmation: true);
      events.notifyUnauthorized();
      await tester.pumpAndSettle();
      expect(
        router.routeInformationProvider.value.uri.path,
        LegalScreen.privacyRoutePath,
      );
      deletion.complete(const Right(unit));
      await operation;
      unawaited(
        showDialog<void>(
          context: tester.element(find.byType(LegalScreen)),
          builder: (_) => const AlertDialog(content: Text('Deletion receipt')),
        ),
      );
      await tester.pumpAndSettle();
      events.notifyUnauthorized();
      await tester.pumpAndSettle();
      expect(find.text('Deletion receipt'), findsOneWidget);
      expect(
        router.routeInformationProvider.value.uri.path,
        LegalScreen.privacyRoutePath,
      );

      auth.confirmAccountDeletion();
      await tester.pumpAndSettle();
      expect(
        router.routeInformationProvider.value.uri.path,
        PhoneInputScreen.routePath,
      );
      expect(find.text('Deletion receipt'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
