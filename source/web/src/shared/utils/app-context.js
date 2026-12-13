export function getAppContext() {
  const basePath = new URL(import.meta.env.BASE_URL, window.location.origin).pathname;
  const appName = window.location.pathname
    .slice(basePath.length)
    .split("/")
    .filter(Boolean)[0] || "";

  return {
    appName,
    appBasePath: `${basePath}${appName ? `${appName}/` : ""}`
  };
}
