/**
 * A port nothing uses, for a test's throwaway browser: Windows reserves blocks of ports (Hyper-V and WSL do) and
 * moves them after a reboot, so a fixed port can stop working. Asking for port 0 gets one Windows allows.
 */
import { createServer, type AddressInfo } from "node:net";

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}
