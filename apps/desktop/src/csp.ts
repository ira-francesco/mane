/**
 * Angular puts the component styles in `<style>` elements, so inline styles are
 * allowed; inline scripts are not. The development server also needs a socket
 * to reload the page.
 */
export function contentSecurityPolicy(devUrl: string | null): string {
  const connect = devUrl ? `'self' ws://${new URL(devUrl).host}` : "'self'";
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect}`,
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
