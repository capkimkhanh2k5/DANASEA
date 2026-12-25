import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/data/review_repository.dart';

void main() {
  test('Missing or invalid customer ratings do not become stars', () {
    for (final rating in [null, 0, 3.5, 6]) {
      expect(
        () => ReviewRepository.reviewFromJson({'id': 'r', 'rating': rating}),
        throwsA(isA<AuthFailure>()),
      );
    }
    expect(ReviewRepository.reviewFromJson({'id': 'r', 'rating': 4}).rating, 4);
  });
}
