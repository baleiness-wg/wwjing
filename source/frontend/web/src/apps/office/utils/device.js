export function identifyOfficeDevice(info) {
  const ua = String(info?.userAgent || "");
  let browser = "未知浏览器";
  if (/Edg(?:e|A|iOS)?\//i.test(ua)) browser = "Edge";
  else if (/SamsungBrowser\//i.test(ua)) browser = "Samsung Internet";
  else if (/(?:OPR|OPT|Opera)\//i.test(ua)) browser = "Opera";
  else if (/(?:Firefox|FxiOS)\//i.test(ua)) browser = "Firefox";
  else if (/(?:Chrome|CriOS)\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  let deviceType = "unknown";
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && Number(info?.maxTouchPoints) > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) deviceType = "tablet";
  else if (/(?:iPhone|iPod|Android.+Mobile|Windows Phone)/i.test(ua)) deviceType = "phone";
  else if (/(?:Windows NT|Macintosh|Mac OS X|X11|Linux)/i.test(ua)) deviceType = "desktop";
  return { browser, deviceType };
}

export function officeDeviceLabel(member) {
  const browser = ["Edge", "Chrome", "Firefox", "Safari", "Opera", "Samsung Internet"].includes(member.browser) ? member.browser : "未知浏览器";
  const type = { desktop: "电脑", phone: "手机", tablet: "平板", unknown: "未知设备" }[member.deviceType] || "未知设备";
  return `${browser} · ${type}`;
}
