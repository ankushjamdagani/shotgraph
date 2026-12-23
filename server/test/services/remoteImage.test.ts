import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { fetchRemoteImage, isPublicAddress } from '../../src/services/remoteImage.js';

describe('remote images', () => {
  it('treats only public addresses as reachable', () => {
    for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(isPublicAddress(address), address).toBe(true);
    for (const address of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
      '255.255.255.255', '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fd00::1', 'fe80::1', '2002:7f00:1::', 'localhost',
    ]) expect(isPublicAddress(address), address).toBe(false);
  });

  it('never connects to this computer, by address, name or odd spelling', async () => {
    let hits = 0;
    const server = http.createServer((_req, res) => { hits++; res.end('x'); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      for (const host of ['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '[::1]', '[::ffff:127.0.0.1]']) {
        await expect(fetchRemoteImage(`http://${host}:${port}/a.png`, 1000), host).rejects.toThrow('private address');
      }
      expect(hits).toBe(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('takes only web links', async () => {
    for (const link of ['file:///etc/passwd', 'look.png', 'data:image/png;base64,AAAA']) {
      await expect(fetchRemoteImage(link, 1000), link).rejects.toThrow('Enter a full image link');
    }
  });
});
