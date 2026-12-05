import 'package:flutter/material.dart';

import '../utils/cover_url_cleaner.dart';

class BookmarkCover extends StatefulWidget {
  const BookmarkCover({
    super.key,
    required this.sourceUrl,
    this.sourceHost,
    this.coverUrl,
    this.width = 72,
    this.height = 72,
    this.onImageError,
  });

  final String sourceUrl;
  final String? sourceHost;
  final String? coverUrl;
  final double width;
  final double height;
  final VoidCallback? onImageError;

  @override
  State<BookmarkCover> createState() => _BookmarkCoverState();
}

class _BookmarkCoverState extends State<BookmarkCover> {
  String? _reportedUrl;

  @override
  void didUpdateWidget(covariant BookmarkCover oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (cleanCoverUrl(oldWidget.coverUrl) != cleanCoverUrl(widget.coverUrl)) {
      _reportedUrl = null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final uri = Uri.tryParse(widget.sourceUrl.trim());
    final host = widget.sourceHost?.trim().isNotEmpty == true
        ? widget.sourceHost!.trim()
        : uri?.host.isNotEmpty == true
        ? uri!.host
        : '未知来源';
    final placeholder = Container(
      key: const Key('bookmark-cover-placeholder'),
      width: widget.width,
      height: widget.height,
      alignment: Alignment.center,
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.secondaryContainer,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        host,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        textAlign: TextAlign.center,
        style: Theme.of(context).textTheme.labelSmall,
      ),
    );
    final cleaned = cleanCoverUrl(widget.coverUrl);
    final imageUri = Uri.tryParse(cleaned ?? '');
    if (imageUri == null ||
        !imageUri.hasAuthority ||
        (imageUri.scheme != 'http' && imageUri.scheme != 'https')) {
      return placeholder;
    }
    final isBili =
        imageUri.host.toLowerCase().contains('hdslb.com') ||
        imageUri.host.toLowerCase().contains('bilibili.com');
    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: Image.network(
        imageUri.toString(),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          if (isBili) 'Referer': 'https://www.bilibili.com/',
        },
        key: const Key('bookmark-cover-image'),
        width: widget.width,
        height: widget.height,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) {
          WidgetsBinding.instance.addPostFrameCallback(
            (_) {
              if (_reportedUrl == imageUri.toString()) return;
              _reportedUrl = imageUri.toString();
              widget.onImageError?.call();
            },
          );
          return placeholder;
        },
      ),
    );
  }
}
