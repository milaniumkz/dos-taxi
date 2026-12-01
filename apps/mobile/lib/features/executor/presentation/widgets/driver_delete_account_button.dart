import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/l10n/app_localizations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../auth/presentation/cubit/auth_cubit.dart';
import '../../../auth/presentation/screens/phone_input_screen.dart';
import '../cubit/executor_status_cubit.dart';
import '../cubit/incoming_order_cubit.dart';

/// Available before verification as well as from the driver's profile.
class DriverDeleteAccountButton extends StatelessWidget {
  const DriverDeleteAccountButton({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return TextButton.icon(
      style: TextButton.styleFrom(foregroundColor: AppColors.danger),
      icon: const Icon(Icons.delete_forever_rounded),
      label: Text(l10n.accountDeleteTitle),
      onPressed: () => showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => _DeleteAccountDialog(
          authCubit: context.read<AuthCubit>(),
          onDeleted: () {
            if (!context.mounted) return;
            context.read<IncomingOrderCubit>().stopListening();
            context.read<ExecutorStatusCubit>().resetLocalSession();
            context.read<AuthCubit>().confirmAccountDeletion();
            context.go(PhoneInputScreen.routePath);
          },
        ),
      ),
    );
  }
}

class _DeleteAccountDialog extends StatefulWidget {
  const _DeleteAccountDialog({
    required this.authCubit,
    required this.onDeleted,
  });

  final AuthCubit authCubit;
  final VoidCallback onDeleted;

  @override
  State<_DeleteAccountDialog> createState() => _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends State<_DeleteAccountDialog> {
  bool _busy = false;
  bool _deleted = false;
  bool _failed = false;

  Future<void> _delete() async {
    setState(() {
      _busy = true;
      _failed = false;
    });
    final deleted = await widget.authCubit.deleteAccount(
      waitForConfirmation: true,
    );
    if (!mounted) return;
    setState(() {
      _busy = false;
      _deleted = deleted;
      _failed = !deleted;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return PopScope(
      canPop: !_busy && !_deleted,
      child: AlertDialog(
        title: Text(
          _deleted ? l10n.accountDeletedTitle : l10n.accountDeleteConfirmTitle,
        ),
        content: _content(l10n),
        actions: _actions(context, l10n),
      ),
    );
  }

  Widget _content(AppLocalizations l10n) => SingleChildScrollView(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          _deleted ? l10n.accountDeletedBody : l10n.accountDeleteConfirmBody,
        ),
        if (_busy) ...[
          const SizedBox(height: 16),
          const Center(child: CircularProgressIndicator()),
        ],
        if (_failed) ...[
          const SizedBox(height: 16),
          Text(
            l10n.accountDeleteFailed,
            style: const TextStyle(color: AppColors.danger),
          ),
        ],
      ],
    ),
  );

  List<Widget> _actions(BuildContext context, AppLocalizations l10n) => _deleted
      ? [
          TextButton(
            onPressed: () {
              Navigator.of(context).pop();
              widget.onDeleted();
            },
            child: Text(l10n.commonClose),
          ),
        ]
      : [
          TextButton(
            onPressed: _busy ? null : () => Navigator.of(context).pop(),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: _busy ? null : _delete,
            child: Text(l10n.accountDeleteAction),
          ),
        ];
}
