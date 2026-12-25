/**
 * Whether a request was made to this computer's own address. The app has no password: it answers only here. A web
 * page elsewhere can point its own name at 127.0.0.1 (DNS rebinding) and ask as if it were the app, but its requests
 * still carry its own name in Host, so any other name is refused.
 */
export function isLocalHost(host: string | null): boolean {
  return !!host && /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i.test(host);
}
