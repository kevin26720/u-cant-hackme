import { NODE_COUNT, SCENE_MS, SCENE_PERIOD_MS, STILL, IMPACT_MS, sceneAt } from '@/components/landing/panther-timeline';
import { NODES, Z_CAMERA_MAX, Z_END, centerX, centerY, project, radiusAt } from '@/components/landing/tunnel-geometry';

describe('inaugural scene — timeline', () => {
  const samples = Array.from({ length: SCENE_MS / 20 + 1 }, (_, i) => sceneAt(i * 20));

  it('uses at most five nodes and a 20 s cycle with a short play and a long rest', () => {
    expect(NODE_COUNT).toBeLessThanOrEqual(5);
    expect(NODES).toHaveLength(NODE_COUNT);
    expect(SCENE_PERIOD_MS).toBe(20_000);
    expect(SCENE_MS).toBeLessThan(SCENE_PERIOD_MS / 2);
  });

  it('starts and ends black (it fades in and out), and is fully lit in between', () => {
    expect(sceneAt(0).fade).toBe(0);
    expect(sceneAt(SCENE_MS).fade).toBe(0);
    expect(Math.max(...samples.map((s) => s.fade))).toBe(1);
  });

  it('the camera only moves forward, accelerating, through the five nodes in order, and ends inside the mouth', () => {
    for (let i = 1; i < samples.length; i++) expect(samples[i].z).toBeGreaterThanOrEqual(samples[i - 1].z);
    expect(sceneAt(IMPACT_MS).z).toBeCloseTo(Z_CAMERA_MAX, 5);
    expect(Z_CAMERA_MAX).toBeLessThan(Z_END);
    expect(sceneAt(1000).speed).toBeLessThan(sceneAt(6500).speed);
    const when = (n: number) => samples.findIndex((s) => s.passed > n);
    for (let n = 0; n < NODE_COUNT; n++) expect(when(n)).toBeGreaterThan(-1);
    for (let n = 1; n < NODE_COUNT; n++) expect(when(n)).toBeGreaterThan(when(n - 1));
    expect(samples[samples.length - 1].passed).toBe(NODE_COUNT);
  });

  it('flashes at the impact (not before) and trembles right after it', () => {
    expect(sceneAt(IMPACT_MS - 50).flash).toBe(0);
    expect(Math.max(...samples.map((s) => s.flash))).toBeGreaterThan(0.95);
    expect(sceneAt(IMPACT_MS + 100).shake).toBeGreaterThan(0);
    expect(sceneAt(IMPACT_MS - 100).shake).toBe(0);
  });

  it('the still picture (reduced motion) shows the whole scene with the camera at the start', () => {
    expect(STILL).toMatchObject({ fade: 1, z: 0, flash: 0, speed: 0, passed: 0 });
  });
});

describe('inaugural scene — geometry', () => {
  it('the tunnel bends but lands exactly on the axis (the mouth) and narrows towards it', () => {
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(centerX(i * 2))))).toBeGreaterThan(8); // it really curves
    expect(centerX(Z_END)).toBeCloseTo(0, 6);
    expect(centerY(Z_END)).toBeCloseTo(0, 6);
    expect(radiusAt(Z_END)).toBeLessThan(radiusAt(10));
  });

  it('perspective: the farther, the smaller and the closer to the centre', () => {
    const near = project(10, 5, 10, 270, 350, 170);
    const far = project(10, 5, 50, 270, 350, 170);
    expect(near.s).toBeGreaterThan(far.s);
    expect(Math.abs(near.x - 350)).toBeGreaterThan(Math.abs(far.x - 350));
    expect(project(0, 0, 30, 270, 350, 170)).toMatchObject({ x: 350, y: 170 });
  });
});
