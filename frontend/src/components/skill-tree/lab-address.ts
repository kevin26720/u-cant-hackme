/**
 * The address a player opens to attack a running lab: its VPN IP plus the template's (first) port.
 * `ports` is the template's text ("8080", "80,443", "5000/tcp"); port 80 is left out (http default).
 * Without the port a lab on 8080 looked down: the browser went to port 80 and got "connection refused".
 */
export function labAddress(ip: string | null | undefined, ports?: string | null): string {
  if (!ip) return '';
  const first = (ports ?? '').split(/[,\s]+/)[0]?.split('/')[0]?.trim() ?? '';
  const port = /^\d+$/.test(first) ? first : '';
  return port && port !== '80' ? `http://${ip}:${port}` : `http://${ip}`;
}
