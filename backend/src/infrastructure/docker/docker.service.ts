import { Injectable, Logger } from '@nestjs/common';
import Dockerode from 'dockerode';

export interface CreateContainerOptions {
  image: string;
  name: string;
  networkId: string;
  cpuLimit: number;
  memoryLimit: string;
  /** If false, do not publish any container ports to the host. */
  exposeToHost?: boolean;
  /** comma-separated container ports e.g. "80" or "22,80" */
  ports?: string;
  /**
   * Ephemeral volume mounts (Actividad B-15).
   * Format: "<containerPath>" — tmpfs mounts so data vanishes with the container.
   * Example: ["/tmp", "/var/log"]
   */
  ephemeralVolumes?: string[];
}

@Injectable()
export class DockerService {
  private readonly docker: Dockerode;
  private readonly logger = new Logger(DockerService.name);
  /** Sequential counter to assign deterministic /24 subnets inside 172.16.x.0 */
  private subnetCounter = 1;
  // Second octet only — third octet cycles per network within it (see below).
  private subnetSecondOctet = 16;

  constructor() {
    const host = process.env.DOCKER_HOST;
    if (host && host.startsWith('tcp://')) {
      const parts = host.replace('tcp://', '').split(':');
      this.docker = new Dockerode({ host: parts[0], port: parseInt(parts[1] || '2375', 10) });
    } else {
      this.docker = new Dockerode({ socketPath: '/var/run/docker.sock' });
    }
  }

  async createNetwork(name: string): Promise<string> {
    this.logger.log(`Creating network: ${name}`);
    // Assign a deterministic /24 subnet so it always falls inside the VPN's
    // pushed route (172.16.0.0/12, see openvpn-cluster/config/server-nodeN.conf)
    // — any 172.16-172.31.x.x block works for that, it doesn't have to be
    // 172.20 specifically. This used to hardcode 172.20.x.0/24, which on a
    // shared dev machine collided with a *different*, unrelated project's
    // own Docker network that happened to claim the entire 172.20.0.0/16
    // block — every attempt failed with "Pool overlaps", regardless of
    // which /24 inside it we tried, since the whole /16 was already taken.
    // Retrying across a few second-octets (still within the pushed /12)
    // routes around that instead of us needing to know what else is
    // running on the host.
    let lastErr: unknown;
    for (let attempt = 0; attempt < 16; attempt++) {
      const octet = this.subnetCounter % 255 || 1;
      this.subnetCounter++;
      const second = this.subnetSecondOctet;
      const subnet = `172.${second}.${octet}.0/24`;
      const gateway = `172.${second}.${octet}.1`;
      this.logger.log(`Assigning subnet ${subnet} to network ${name}`);
      try {
        const network = await this.docker.createNetwork({
          Name: name,
          Driver: 'bridge',
          Internal: false,
          IPAM: {
            Driver: 'default',
            Config: [{ Subnet: subnet, Gateway: gateway }],
          },
        });
        return network.id;
      } catch (err) {
        lastErr = err;
        const message = err instanceof Error ? err.message : String(err);
        if (!message.includes('Pool overlaps')) throw err;
        this.logger.warn(`Subnet ${subnet} overlaps an existing network — trying the next one.`);
        // A whole /16 being claimed by something else means every /24
        // inside it will overlap too — skip straight to a different
        // second octet instead of burning through 254 doomed retries.
        this.subnetSecondOctet = this.subnetSecondOctet >= 31 ? 16 : this.subnetSecondOctet + 1;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Could not allocate a lab network subnet');
  }

  async createContainer(opts: CreateContainerOptions): Promise<{
    containerId: string;
    ipAddress: string;
    hostPort: number;
  }> {
    this.logger.log(`Creating container: ${opts.name} from ${opts.image}`);

    const memoryBytes = this.parseMemory(opts.memoryLimit);
    const nanoCpus = Math.floor(opts.cpuLimit * 1e9);

    // Build port bindings — bind the FIRST port to a random host port (0 = auto)
    const shouldExposeToHost = opts.exposeToHost ?? true;
    const containerPorts = (opts.ports || '80').split(',').map((p) => p.trim());
    const primaryPort = containerPorts[0];
    const ExposedPorts: Record<string, object> = {};
    const PortBindings: Record<string, object[]> = {};
    if (shouldExposeToHost) {
      for (const p of containerPorts) {
        ExposedPorts[`${p}/tcp`] = {};
        PortBindings[`${p}/tcp`] = [{ HostIp: '0.0.0.0', HostPort: '0' }]; // 0 = auto
      }
    }

    // Build tmpfs mounts for ephemeral volumes (Actividad B-15)
    // Tmpfs means the volume exists only in RAM and disappears when the container stops.
    const Tmpfs: Record<string, string> = {};
    if (opts.ephemeralVolumes && opts.ephemeralVolumes.length > 0) {
      for (const vol of opts.ephemeralVolumes) {
        Tmpfs[vol] = 'rw,noexec,nosuid,size=64m';
      }
    }

    // Use the lab network directly as NetworkMode so the container gets an IP
    // inside the deterministic 172.20.x.0/24 subnet that the VPN can route to.
    // When using a custom network as NetworkMode, host port bindings still work.
    // Attacker containers (kali-based) need raw-socket capabilities for nmap/scapy
    const isAttackerContainer = /attacker|kali/i.test(opts.image + opts.name);
    const capAdd = isAttackerContainer ? ['NET_ADMIN', 'NET_RAW'] : [];

    const container = await this.docker.createContainer({
      Image: opts.image,
      name: opts.name,
      ...(shouldExposeToHost ? { ExposedPorts } : {}),
      HostConfig: {
        NetworkMode: opts.networkId,
        NanoCpus: nanoCpus,
        Memory: memoryBytes,
        Privileged: false,
        ReadonlyRootfs: false,
        ...(capAdd.length > 0 ? { CapAdd: capAdd } : {}),
        ...(shouldExposeToHost ? { PortBindings } : {}),
        ...(Object.keys(Tmpfs).length > 0 ? { Tmpfs } : {}),
      },
    });

    await container.start();

    const info = await container.inspect();

    // Read the auto-assigned host port for the primary container port
    let hostPort = 0;
    if (shouldExposeToHost) {
      const bindings = info.NetworkSettings.Ports[`${primaryPort}/tcp`];
      if (bindings && bindings.length > 0) {
        hostPort = parseInt(bindings[0].HostPort, 10);
      }
    }

    // Get the container IP on the lab network.
    const networks = info.NetworkSettings.Networks;
    let ipAddress = '';

    for (const net of Object.values(networks)) {
      if (net.IPAddress) {
        ipAddress = net.IPAddress;
        break;
      }
    }

    return { containerId: container.id, ipAddress, hostPort };
  }

  async removeContainer(containerId: string): Promise<void> {
    this.logger.log(`Removing container: ${containerId}`);
    try {
      const container = this.docker.getContainer(containerId);
      try {
        await container.stop({ t: 5 });
      } catch {
        // already stopped
      }
      await container.remove({ force: true });
    } catch (err) {
      this.logger.error(`Failed to remove container ${containerId}`, err);
    }
  }

  async removeNetwork(networkId: string): Promise<void> {
    this.logger.log(`Removing network: ${networkId}`);
    try {
      const network = this.docker.getNetwork(networkId);
      await network.remove();
    } catch (err) {
      this.logger.error(`Failed to remove network ${networkId}`, err);
    }
  }

  /**
   * Retrieves the last `tail` lines of stdout+stderr from a running/stopped
   * container (Actividad B-12 — container log endpoint).
   */
  async getLogs(containerId: string, tail = 200): Promise<string[]> {
    this.logger.log(`Fetching logs for container: ${containerId} (tail=${tail})`);
    try {
      const container = this.docker.getContainer(containerId);
      const stream = await container.logs({
        stdout: true,
        stderr: true,
        tail,
        follow: false,
        timestamps: true,
      });

      // Dockerode returns a Buffer with Docker's multiplexed stream format.
      // Each frame has an 8-byte header: [stream_type(1), 0, 0, 0, size(4)].
      // We strip those headers to get plain text lines.
      const raw: Buffer = Buffer.isBuffer(stream)
        ? stream
        : Buffer.from(stream as unknown as string, 'binary');

      const lines: string[] = [];
      let offset = 0;
      while (offset < raw.length) {
        if (offset + 8 > raw.length) break;
        const size = raw.readUInt32BE(offset + 4);
        const payload = raw.subarray(offset + 8, offset + 8 + size).toString('utf-8');
        lines.push(...payload.split('\n').filter((l) => l.trim() !== ''));
        offset += 8 + size;
      }
      return lines;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes('configured logging driver does not support reading')) {
        this.logger.warn(
          `Container ${containerId} uses a non-readable logging driver. ` +
          'Switch to json-file or recreate the container with readable log settings.',
        );
        return [
          '[logs-unavailable] Docker logging driver for this container does not support reading via docker logs.',
        ];
      }
      this.logger.error(`Failed to fetch logs for container ${containerId}`, err);
      return [];
    }
  }

  async pullImage(image: string): Promise<void> {
    this.logger.log(`Pulling image: ${image}`);
    return new Promise((resolve, reject) => {
      this.docker.pull(image, (err: Error | null, stream: NodeJS.ReadableStream) => {
        if (err) return reject(err);
        this.docker.modem.followProgress(stream, (err2: Error | null) => {
          if (err2) return reject(err2);
          resolve();
        });
      });
    });
  }

  async buildImage(contextPath: string, imageName: string): Promise<void> {
    this.logger.log(`Building image ${imageName} from ${contextPath}`);
    const stream = await this.docker.buildImage(
      { context: contextPath, src: ['.'] },
      { t: imageName, nocache: false },
    );
    return new Promise((resolve, reject) => {
      let buildStreamError: string | null = null;
      this.docker.modem.followProgress(
        stream as NodeJS.ReadableStream,
        (err: Error | null) => {
          if (err || buildStreamError) {
            const finalError = err ?? new Error(buildStreamError ?? `Build failed for ${imageName}`);
            this.logger.error(`Build failed for ${imageName}`, finalError instanceof Error ? finalError.stack : String(finalError));
            return reject(finalError);
          }
          this.logger.log(`Image ${imageName} built successfully`);
          resolve();
        },
        (event: { stream?: string; error?: string; errorDetail?: { message?: string } }) => {
          const eventError = event.errorDetail?.message || event.error;
          if (eventError) {
            buildStreamError = eventError;
          }
          if (event.stream) {
            const line = event.stream.trim();
            if (line) this.logger.debug(line);
          }
        },
      );
    });
  }

  async imageExists(image: string): Promise<boolean> {
    try {
      await this.docker.getImage(image).inspect();
      return true;
    } catch {
      return false;
    }
  }

  private parseMemory(limit: string): number {
    const match = limit.match(/^(\d+)([kmg]?)$/i);
    if (!match) return 256 * 1024 * 1024;
    const val = parseInt(match[1], 10);
    switch (match[2].toLowerCase()) {
      case 'k': return val * 1024;
      case 'm': return val * 1024 * 1024;
      case 'g': return val * 1024 * 1024 * 1024;
      default: return val;
    }
  }
}
