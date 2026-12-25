import 'package:flutter/material.dart';

class MissingServiceImage extends StatelessWidget {
  const MissingServiceImage({super.key});

  @override
  Widget build(BuildContext context) {
    return const ColoredBox(
      color: Color(0xFFECEFF1),
      child: Center(child: Icon(Icons.image_not_supported_outlined)),
    );
  }
}
