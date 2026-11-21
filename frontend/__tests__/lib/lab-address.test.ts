/** The address shown for a running lab carries the template's port (a lab on 8080 looked down without it). */
import { labAddress } from '@/components/skill-tree/lab-address';

describe('labAddress', () => {
  it('adds the first port unless it is 80', () => {
    expect(labAddress('172.20.35.5', '8080')).toBe('http://172.20.35.5:8080');
    expect(labAddress('172.20.35.5', '5000/tcp')).toBe('http://172.20.35.5:5000');
    expect(labAddress('172.20.35.5', '3000,80')).toBe('http://172.20.35.5:3000');
    expect(labAddress('172.20.35.5', '80')).toBe('http://172.20.35.5');
    expect(labAddress('172.20.35.5', '80, 443')).toBe('http://172.20.35.5');
  });

  it('without a usable port, just the IP; without an IP, nothing', () => {
    expect(labAddress('172.20.35.5', undefined)).toBe('http://172.20.35.5');
    expect(labAddress('172.20.35.5', 'abc')).toBe('http://172.20.35.5');
    expect(labAddress(null, '8080')).toBe('');
  });
});
