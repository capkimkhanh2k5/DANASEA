import 'package:mobile/shared/widgets/voucher_label.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/data/assistant_repository.dart';
import 'package:mobile/core/data/review_repository.dart';
import 'package:mobile/features/chat/presentation/screens/assistant_details.dart';
import 'package:mobile/features/reviews/presentation/screens/my_reviews_screen.dart';

class _Reviews extends Fake implements ReviewRepository {
  @override
  Future<ReviewPage> getCustomerReviews({int page = 0, int size = 20}) async =>
      ReviewPage(
        content: [
          ReviewRepository.reviewFromJson({
            'id': 'r$page',
            'serviceName': 'Tour $page',
            'comment': 'Good $page',
            'rating': 5,
            'vendorReply': 'Reply $page',
          }),
        ],
        page: page,
        size: 1,
        totalElements: 2,
        totalPages: 2,
      );
}

class _Assistant extends Fake implements AssistantRepository {
  int version = 2;
  @override
  Future<AiSavedItineraryModel> getItinerary(String id) async =>
      AiSavedItineraryModel(
        id: id,
        version: version,
        status: 'READY',
        lifecycle: 'DRAFT',
        totalPrice: 500,
        items: const [],
      );
  @override
  Future<List<Map<String, dynamic>>> listItineraryProposals(String id) async =>
      [
        {
          'id': 'proposal',
          'state': version == 2 ? 'PENDING' : 'ACCEPTED',
          'baseVersion': 2,
          'plan': {
            'items': [
              {'serviceName': 'Kayak', 'quantity': 2},
            ],
            'totalPrice': 500,
          },
        },
      ];
  @override
  Future<List<Map<String, dynamic>>> listItineraryRevisions(String id) async =>
      [
        {'version': 1, 'lifecycle': 'DRAFT', 'reason': 'Change date'},
      ];
  @override
  Future<AiSavedItineraryModel> acceptItineraryProposal({
    required String id,
    required String proposalId,
    required int expectedVersion,
  }) async {
    expect(id, 'trip');
    expect(proposalId, 'proposal');
    expect(expectedVersion, 2);
    version++;
    return getItinerary(id);
  }

  @override
  Future<AiSupportRequestModel> getSupportRequest(String id) async =>
      AiSupportRequestModel(
        id: id,
        orderId: 'o',
        kind: 'REFUND',
        message: 'Check my refund',
        status: 'RESOLVED',
        version: 1,
        responseNote: 'Resolved by partner',
      );
}

class _EmptyProposal extends _Assistant {
  @override
  Future<List<Map<String, dynamic>>> listItineraryProposals(String id) async =>
      [
        {
          'id': 'p',
          'baseVersion': 2,
          'state': 'PENDING',
          'plan': {
            'items': [],
            'totalPrice': 0,
            'unresolvedConstraints': ['NO_FEASIBLE_CURRENT_SLOTS'],
          },
        },
      ];
}

void main() {
  testWidgets('Voucher code and itinerary labels follow the active locale', (
    tester,
  ) async {
    for (final en in [false, true]) {
      await tester.pumpWidget(
        MaterialApp(
          locale: Locale(en ? 'en' : 'vi'),
          supportedLocales: const [Locale('en'), Locale('vi')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(
            body: Builder(
              builder: (context) => Column(
                children: [
                  const VoucherLabel('Mã DANABEACH10 -10% • Đơn từ 1tr'),
                  const VoucherLabel('Mã SUP-20 -20K'),
                  for (final code in ['DRAFT', 'REJECTED', 'DRAFT_CREATED'])
                    Text(itineraryLabel(context, code)),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.text(
          en
              ? 'Code DANABEACH10 -10% • Min. 1M VND'
              : 'Mã DANABEACH10 -10% • Đơn từ 1tr',
        ),
        findsOneWidget,
      );
      expect(
        find.text(en ? 'Code SUP-20 -20K VND' : 'Mã SUP-20 -20K'),
        findsOneWidget,
      );
      expect(find.text(en ? 'Draft' : 'Bản nháp'), findsOneWidget);
      expect(find.text(en ? 'Rejected' : 'Đã từ chối'), findsOneWidget);
      expect(
        find.text(en ? 'Draft created' : 'Đã tạo bản nháp'),
        findsOneWidget,
      );
    }
  });

  testWidgets(
    'empty proposal explains the constraint without offering a zero price',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: AssistantDetails.itinerary(
            repository: _EmptyProposal(),
            id: 'trip',
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('v2 · Pending approval'));
      await tester.pumpAndSettle();
      expect(find.textContaining('No matching time slots'), findsOneWidget);
      expect(find.text('0 ₫'), findsNothing);
      expect(find.byType(FilledButton), findsNothing);
    },
  );

  testWidgets(
    'customer reviews show service names and replies and load another page',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(home: MyReviewsScreen(repository: _Reviews())),
      );
      await tester.pumpAndSettle();
      expect(find.text('Tour 0'), findsOneWidget);
      expect(find.text('Reply 0'), findsOneWidget);
      await tester.tap(find.byType(OutlinedButton));
      await tester.pumpAndSettle();
      expect(find.text('Good 1'), findsOneWidget);
      expect(find.text('Good 0'), findsOneWidget);
    },
  );
  testWidgets(
    'itinerary reads history and accepts the displayed proposal version',
    (tester) async {
      final repo = _Assistant();
      await tester.pumpWidget(
        MaterialApp(
          home: AssistantDetails.itinerary(repository: repo, id: 'trip'),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('v1 · Draft'), findsOneWidget);
      await tester.tap(find.text('v2 · Pending approval'));
      await tester.pumpAndSettle();
      expect(find.text('Kayak'), findsOneWidget);
      await tester.ensureVisible(find.byType(FilledButton));
      await tester.tap(find.byType(FilledButton));
      await tester.pumpAndSettle();
      expect(find.text('v2 · Accepted'), findsOneWidget);
      expect(repo.version, 3);
    },
  );
  testWidgets('support request shows response', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: AssistantDetails.support(repository: _Assistant(), id: 'request'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Resolved by partner'), findsOneWidget);
  });
}
