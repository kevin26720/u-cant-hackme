import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as path from 'path';
import Dockerode from 'dockerode';

const execAsync = promisify(exec);

@Injectable()
export class VpnService {
  private readonly logger = new Logger(VpnService.name);
  private readonly pkiPath = '/etc/openvpn/pki';
  private readonly docker: Dockerode;
  // Fallback to node1 if specific name not provided, to connect labs to the VPN cluster
  private readonly vpnNodes = ['openvpn-node1', 'openvpn-node2', 'openvpn-node3', 'haproxy-lb'];

  constructor(private readonly config: ConfigService) {
    const host = process.env.DOCKER_HOST;
    if (host && host.startsWith('tcp://')) {
      const parts = host.replace('tcp://', '').split(':');
      this.docker = new Dockerode({ host: parts[0], port: parseInt(parts[1] || '2375', 10) });
    } else {
      this.docker = new Dockerode({ socketPath: '/var/run/docker.sock' });
    }
  }

  async generateClientCert(userId: string): Promise<void> {
    this.logger.log(`Generating VPN cert for user (Decoupled PKI): ${userId}`);
    try {
      const certPath = path.join(this.pkiPath, 'issued', `${userId}.crt`);
      const keyPath = path.join(this.pkiPath, 'private', `${userId}.key`);

      // Idempotency: If certificate and private key already exist, no need to recreate
      const certExists = await fs.stat(certPath).then((s) => s.size > 0).catch(() => false);
      const keyExists = await fs.stat(keyPath).then((s) => s.size > 0).catch(() => false);
      if (certExists && keyExists) {
        this.logger.log(`VPN cert already exists and is valid for user: ${userId}`);
        return;
      }

      // Ensure easyrsa PKI directory structure exists
      await fs.mkdir(path.join(this.pkiPath, 'issued'), { recursive: true });
      await fs.mkdir(path.join(this.pkiPath, 'private'), { recursive: true });
      await fs.mkdir(path.join(this.pkiPath, 'reqs'), { recursive: true });
      await fs.mkdir(path.join(this.pkiPath, 'certs_by_serial'), { recursive: true });
      
      const caKeyPrivate = path.join(this.pkiPath, 'private', 'ca.key');
      const caKeyRoot = path.join(this.pkiPath, 'ca.key');
      try {
        await fs.access(caKeyPrivate);
      } catch {
        if (await fs.stat(caKeyRoot).then(() => true).catch(() => false)) {
          await fs.copyFile(caKeyRoot, caKeyPrivate);
        }
      }
      const indexFile = path.join(this.pkiPath, 'index.txt');
      try {
        await fs.access(indexFile);
      } catch {
        await fs.writeFile(indexFile, '');
      }
      const serialFile = path.join(this.pkiPath, 'serial');
      try {
        await fs.access(serialFile);
      } catch {
        await fs.writeFile(serialFile, '1000\n');
      }

      // Execute easyrsa locally inside the backend container's shared volume
      await execAsync(`easyrsa --batch build-client-full ${userId} nopass`, {
        env: { ...process.env, EASYRSA_PKI: this.pkiPath }
      });
      this.logger.log(`VPN cert generated successfully for: ${userId}`);
    } catch (err) {
      this.logger.error(`Failed to generate VPN cert for ${userId}`, err);
      throw err;
    }
  }

  async getOvpnConfig(userId: string): Promise<string> {
    this.logger.log(`Retrieving .ovpn config for user: ${userId}`);
    try {
      const caPath = path.join(this.pkiPath, 'ca.crt');
      const certPath = path.join(this.pkiPath, 'issued', `${userId}.crt`);
      const keyPath = path.join(this.pkiPath, 'private', `${userId}.key`);
      const tlsCryptPath = path.join(this.pkiPath, 'tls-crypt.key');
      const taPath = path.join(this.pkiPath, 'ta.key');

      const [ca, cert, key, tlsCrypt, ta] = await Promise.all([
        fs.readFile(caPath, 'utf8'),
        fs.readFile(certPath, 'utf8'),
        fs.readFile(keyPath, 'utf8'),
        fs.readFile(tlsCryptPath, 'utf8').catch(() => ''),
        fs.readFile(taPath, 'utf8').catch(() => ''),
      ]);

      const serverUrl = this.config.get<string>('VPN_SERVER_URL') || 'tcp://localhost:1194';
      const [proto, hostPort] = serverUrl.split('://');
      const [host, port] = hostPort ? hostPort.split(':') : ['localhost', '1194'];

      let ovpn = `client
dev tun
proto ${proto || 'tcp'}
remote ${host} ${port || '1194'}
resolv-retry infinite
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
tls-cipher TLS-ECDHE-RSA-WITH-AES-256-GCM-SHA384:TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384:TLS-DHE-RSA-WITH-AES-256-GCM-SHA384
verb 3
<ca>
${ca.trim()}
</ca>
<cert>
${cert.trim()}
</cert>
<key>
${key.trim()}
</key>
`;
      if (tlsCrypt) {
        ovpn += `<tls-crypt>\n${tlsCrypt.trim()}\n</tls-crypt>\n`;
      } else if (ta) {
        ovpn += `<tls-auth>\n${ta.trim()}\n</tls-auth>\nkey-direction 1\n`;
      }
      
      return ovpn;
    } catch (err) {
      this.logger.error(`Failed to read OVPN config for ${userId}`, err);
      throw new Error('Invalid .ovpn output or missing certificates');
    }
  }

  async revokeCert(userId: string): Promise<void> {
    this.logger.log(`Revoking VPN cert for user: ${userId}`);
    try {
      await execAsync(`easyrsa --batch revoke ${userId}`, {
        env: { ...process.env, EASYRSA_PKI: this.pkiPath }
      });
      // Generate the new CRL
      await execAsync(`easyrsa gen-crl`, {
        env: { ...process.env, EASYRSA_PKI: this.pkiPath }
      });
      this.logger.log(`VPN cert revoked for user: ${userId}`);
    } catch (err) {
      this.logger.warn(`Failed to revoke VPN cert for ${userId}`, err);
    }
  }

  async connectNetworkToVpn(networkId: string): Promise<void> {
    try {
      const network = this.docker.getNetwork(networkId);
      for (const nodeName of this.vpnNodes) {
        try {
          await network.connect({ Container: nodeName });
          this.logger.log(`Connected ${nodeName} to network: ${networkId}`);
        } catch (e) {
          // Ignore if already connected or container doesn't exist
        }
      }
    } catch (err) {
      this.logger.warn(`Could not connect VPN nodes to network ${networkId}`, err);
    }
  }

  async disconnectNetworkFromVpn(networkId: string): Promise<void> {
    try {
      const network = this.docker.getNetwork(networkId);
      for (const nodeName of this.vpnNodes) {
        try {
          await network.disconnect({ Container: nodeName });
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore
    }
  }

  async isAvailable(): Promise<boolean> {
    // For decoupled architecture, it's always available if the backend is running
    // In a real scenario, you'd ping HAProxy or check if the volume is mounted
    return true;
  }
}
