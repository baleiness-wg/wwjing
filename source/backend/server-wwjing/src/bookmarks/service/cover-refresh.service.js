const itemMapper = require("../mapper/bookmark-item.mapper");
const metadataService = require("./bookmark-metadata.service");
const { logger } = require("@wwj/logger");

const log = logger.child({ module: "cover-refresh" });

let running = false;

async function refreshMissingCovers() {
  if (running) return;
  running = true;
  let scanned = 0;
  let updated = 0;
  try {
    const items = [
      ...(await itemMapper.findItemsMissingImages(100)),
      ...(await itemMapper.findItemsWithImages(100))
    ];
    for (const item of items) {
      scanned += 1;
      try {
        const metadata = await metadataService.fetchMetadata({ sourceUrl: item.sourceUrl });
        if (metadata?.coverUrl) {
          await itemMapper.updateImages(item.id, [metadata.coverUrl]);
          updated += 1;
        }
      } catch (error) {
        log.warn({ itemId: item.id, err: error }, "scheduled cover refresh skipped item");
      }
    }
    log.info({ scanned, updated }, "scheduled cover refresh completed");
  } catch (error) {
    log.error({ err: error }, "scheduled cover refresh failed");
  } finally {
    running = false;
  }
}

// 每天凌晨 4 点扫描一次缺少封面的收藏。
function scheduleCoverRefresh() {
  const scheduleNext = () => {
    const now = new Date();
    const next = new Date(now);
    next.setHours(4, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    const delay = next.getTime() - now.getTime();
    setTimeout(async () => {
      await refreshMissingCovers();
      scheduleNext();
    }, delay).unref?.();
  };
  scheduleNext();
}

module.exports = { refreshMissingCovers, scheduleCoverRefresh };
