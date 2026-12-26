import 'package:flutter_test/flutter_test.dart';
import 'package:wwjing_bookmark/constants/app_config.dart';

void main() {
  test('应用使用统一名称并支持随机推荐', () {
    expect(AppConfig.current.appName, 'Whaleland');
    expect(AppConfig.current.supportsRandom, isTrue);
  });
}
